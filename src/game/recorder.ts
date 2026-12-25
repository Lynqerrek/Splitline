import { ArrayBufferTarget, Muxer } from 'mp4-muxer';

export interface SavedRecording {
  blob: Blob;
  url: string;
  mimeType: string;
  extension: 'mp4' | 'webm';
  durationSec: number;
  sizeBytes: number;
  createdAt: number;
}

const REC_WIDTH = 760;
const REC_HEIGHT = 600;
const TARGET_FPS = 60;
const MIN_FRAME_INTERVAL_SEC = 1 / TARGET_FPS;
const VIDEO_BITRATE = 3_800_000;

const H264_CANDIDATES = [
  'avc1.42001f', // Baseline Level 3.1 (broadest player support)
  'avc1.4d002a', // Main Level 4.2
  'avc1.640028', // High Level 4.0
  'avc1.42E01E',
];

const FALLBACK_WEBM_CANDIDATES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

type EncoderBackend = 'webcodecs-mp4' | 'mediarecorder-webm' | 'none';

export class RunRecorder {
  private sourceCanvas: HTMLCanvasElement;
  private offscreen: HTMLCanvasElement;
  private offCtx: CanvasRenderingContext2D | null;
  private onChange: (recording: SavedRecording | null, saving: boolean) => void;

  private backend: EncoderBackend = 'none';
  private h264Codec: string | null = null;
  private webmMime: string | null = null;

  // Session state
  private isRecording = false;
  private isPaused = false;
  private sessionId = 0;
  private captureTimeSec = 0;
  private lastEncodedSec = -1;
  private frameIndex = 0;
  private lastRecording: SavedRecording | null = null;
  private pendingTailTimer: number | null = null;

  // WebCodecs + mp4-muxer state
  private encoder: VideoEncoder | null = null;
  private muxer: Muxer<ArrayBufferTarget> | null = null;
  private muxTarget: ArrayBufferTarget | null = null;
  private encoderFailed = false;

  // MediaRecorder fallback state (non-fragmented WebM)
  private fallbackRecorder: MediaRecorder | null = null;
  private fallbackStream: MediaStream | null = null;
  private fallbackChunks: Blob[] = [];
  private fallbackScore = 0;

  constructor(
    sourceCanvas: HTMLCanvasElement,
    onChange: (recording: SavedRecording | null, saving: boolean) => void,
  ) {
    this.sourceCanvas = sourceCanvas;
    this.onChange = onChange;

    this.offscreen = document.createElement('canvas');
    this.offscreen.width = REC_WIDTH;
    this.offscreen.height = REC_HEIGHT;
    this.offCtx = this.offscreen.getContext('2d', { alpha: false });

    this.detectBackend();
  }

  private async detectBackend() {
    if (
      typeof window !== 'undefined' &&
      typeof VideoEncoder !== 'undefined' &&
      typeof VideoFrame !== 'undefined'
    ) {
      for (const codec of H264_CANDIDATES) {
        try {
          const res = await VideoEncoder.isConfigSupported({
            codec,
            width: REC_WIDTH,
            height: REC_HEIGHT,
            bitrate: VIDEO_BITRATE,
            framerate: TARGET_FPS,
            latencyMode: 'realtime',
          });
          if (res.supported) {
            this.h264Codec = codec;
            this.backend = 'webcodecs-mp4';
            return;
          }
        } catch {
          // Try next codec candidate
        }
      }
    }

    if (
      typeof window !== 'undefined' &&
      typeof MediaRecorder !== 'undefined' &&
      typeof this.offscreen.captureStream === 'function'
    ) {
      for (const mime of FALLBACK_WEBM_CANDIDATES) {
        try {
          if (MediaRecorder.isTypeSupported(mime)) {
            this.webmMime = mime;
            this.backend = 'mediarecorder-webm';
            return;
          }
        } catch {
          // Try next mime candidate
        }
      }
    }

    this.backend = 'none';
  }

  public isSupported(): boolean {
    if (this.backend !== 'none') return true;
    return (
      typeof window !== 'undefined' &&
      ((typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined') ||
        (typeof MediaRecorder !== 'undefined' &&
          typeof this.offscreen.captureStream === 'function'))
    );
  }

  public getExtension(): 'mp4' | 'webm' {
    if (this.backend === 'mediarecorder-webm') return 'webm';
    return 'mp4';
  }

  public start() {
    this.abort();
    if (!this.offCtx) return;

    this.sessionId += 1;
    this.captureTimeSec = 0;
    this.lastEncodedSec = -1;
    this.frameIndex = 0;
    this.encoderFailed = false;
    this.isPaused = false;

    if (this.backend === 'webcodecs-mp4' && this.h264Codec) {
      this.startWebCodecs(this.h264Codec);
    } else if (this.backend === 'mediarecorder-webm' && this.webmMime) {
      this.startFallbackWebM(this.webmMime);
    } else if (
      typeof VideoEncoder !== 'undefined' &&
      typeof VideoFrame !== 'undefined'
    ) {
      // Backend probe may still be resolving on immediate first play
      this.startWebCodecs(H264_CANDIDATES[0]);
    }
  }

  private startWebCodecs(codec: string) {
    try {
      const target = new ArrayBufferTarget();
      const muxer = new Muxer({
        target,
        video: {
          codec: 'avc',
          width: REC_WIDTH,
          height: REC_HEIGHT,
        },
        fastStart: 'in-memory',
      });

      const encoder = new VideoEncoder({
        output: (chunk, meta) => {
          try {
            muxer.addVideoChunk(chunk, meta);
          } catch {
            this.encoderFailed = true;
          }
        },
        error: () => {
          this.encoderFailed = true;
        },
      });

      encoder.configure({
        codec,
        width: REC_WIDTH,
        height: REC_HEIGHT,
        bitrate: VIDEO_BITRATE,
        framerate: TARGET_FPS,
        latencyMode: 'realtime',
      });

      this.muxTarget = target;
      this.muxer = muxer;
      this.encoder = encoder;
      this.isRecording = true;
      this.backend = 'webcodecs-mp4';
      this.onChange(this.lastRecording, false);
    } catch {
      this.encoder = null;
      this.muxer = null;
      this.muxTarget = null;
      this.isRecording = false;
      if (this.webmMime) {
        this.startFallbackWebM(this.webmMime);
      }
    }
  }

  private startFallbackWebM(mime: string) {
    try {
      // Non-timesliced MediaRecorder produces clean WebM without broken fMP4 durations
      const stream = this.offscreen.captureStream(TARGET_FPS);
      const recorder = new MediaRecorder(stream, {
        mimeType: mime,
        videoBitsPerSecond: VIDEO_BITRATE,
      });

      this.fallbackStream = stream;
      this.fallbackRecorder = recorder;
      this.fallbackChunks = [];

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          this.fallbackChunks.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(this.fallbackChunks, { type: mime });
        this.fallbackChunks = [];
        this.releaseFallbackStream();
        this.fallbackRecorder = null;
        this.isRecording = false;

        if (blob.size > 0) {
          this.commitRecording(blob, mime, 'webm', this.fallbackScore);
        } else {
          this.onChange(this.lastRecording, false);
        }
      };

      recorder.onerror = () => {
        this.fallbackChunks = [];
        this.releaseFallbackStream();
        this.fallbackRecorder = null;
        this.isRecording = false;
        this.onChange(this.lastRecording, false);
      };

      recorder.start();
      this.isRecording = true;
      this.onChange(this.lastRecording, false);
    } catch {
      this.releaseFallbackStream();
      this.fallbackRecorder = null;
      this.isRecording = false;
    }
  }

  /**
   * Called once per rendered PLAYING frame with the exact gameplay delta (sec).
   * Guarantees strictly zero-based, monotonic timestamps and even H.264 dimensions.
   */
  public captureFrame(dt: number) {
    if (!this.isRecording || this.isPaused || !this.offCtx) return;

    const safeDt = dt > 0.05 ? 0.05 : dt < 0.001 ? 0.001 : dt;
    this.captureTimeSec += safeDt;

    if (
      this.lastEncodedSec >= 0 &&
      this.captureTimeSec - this.lastEncodedSec < MIN_FRAME_INTERVAL_SEC * 0.92
    ) {
      return;
    }

    // Copy display canvas onto fixed even-sized opaque offscreen canvas
    this.offCtx.drawImage(this.sourceCanvas, 0, 0, REC_WIDTH, REC_HEIGHT);

    if (this.encoder && !this.encoderFailed && this.encoder.state === 'configured') {
      // Backpressure guard so video encoding never spikes RAM or drops game FPS
      if (this.encoder.encodeQueueSize > 8) return;

      const deltaSec =
        this.lastEncodedSec < 0
          ? MIN_FRAME_INTERVAL_SEC
          : Math.max(MIN_FRAME_INTERVAL_SEC * 0.5, this.captureTimeSec - this.lastEncodedSec);
      const timestampUs = Math.round(
        (this.lastEncodedSec < 0 ? 0 : this.captureTimeSec) * 1_000_000,
      );
      const durationUs = Math.round(deltaSec * 1_000_000);

      this.encodeOffscreenFrame(timestampUs, durationUs);
      this.lastEncodedSec = this.lastEncodedSec < 0 ? 0 : this.captureTimeSec;
    }
  }

  private encodeOffscreenFrame(timestampUs: number, durationUs: number) {
    if (!this.encoder || this.encoder.state !== 'configured' || this.encoderFailed) {
      return;
    }
    try {
      const frame = new VideoFrame(this.offscreen, {
        timestamp: timestampUs,
        duration: durationUs,
      });
      const keyFrame = this.frameIndex % TARGET_FPS === 0;
      this.encoder.encode(frame, { keyFrame });
      frame.close();
      this.frameIndex += 1;
    } catch {
      this.encoderFailed = true;
    }
  }

  public pause() {
    this.isPaused = true;
    if (this.fallbackRecorder && this.fallbackRecorder.state === 'recording') {
      try {
        this.fallbackRecorder.pause();
      } catch {
        // ignore
      }
    }
  }

  public resume() {
    this.isPaused = false;
    if (this.fallbackRecorder && this.fallbackRecorder.state === 'paused') {
      try {
        this.fallbackRecorder.resume();
      } catch {
        // ignore
      }
    }
  }

  /** Stops an in-progress run without overwriting the last completed clip. */
  public abort() {
    this.cancelTailTimer();
    this.isRecording = false;
    this.isPaused = false;

    if (this.encoder) {
      try {
        if (this.encoder.state !== 'closed') {
          this.encoder.close();
        }
      } catch {
        // ignore
      }
      this.encoder = null;
    }
    this.muxer = null;
    this.muxTarget = null;
    this.encoderFailed = false;

    if (this.fallbackRecorder) {
      this.fallbackRecorder.onstop = null;
      this.fallbackRecorder.ondataavailable = null;
      this.fallbackRecorder.onerror = null;
      if (this.fallbackRecorder.state !== 'inactive') {
        try {
          this.fallbackRecorder.stop();
        } catch {
          // ignore
        }
      }
      this.fallbackRecorder = null;
    }
    this.fallbackChunks = [];
    this.releaseFallbackStream();
    this.onChange(this.lastRecording, false);
  }

  /**
   * Finalizes the run video with a short crisp hold of the Game Over impact
   * frame so the exact collision is clearly visible at the end of the clip.
   */
  public stopWithTail(finalScore: number, tailMs = 600) {
    if (!this.isRecording) return;
    const activeSession = this.sessionId;
    this.isRecording = false;
    this.isPaused = false;
    this.fallbackScore = finalScore;
    this.cancelTailTimer();
    this.onChange(this.lastRecording, true);

    // Draw the exact final Game Over frame (with red highlight ring)
    if (this.offCtx) {
      this.offCtx.drawImage(this.sourceCanvas, 0, 0, REC_WIDTH, REC_HEIGHT);
    }

    if (this.encoder && this.muxer && this.muxTarget) {
      const encoder = this.encoder;
      const muxer = this.muxer;
      const target = this.muxTarget;
      this.encoder = null;
      this.muxer = null;
      this.muxTarget = null;

      void this.finalizeWebCodecs(encoder, muxer, target, finalScore, tailMs, activeSession);
      return;
    }

    if (this.fallbackRecorder && this.fallbackRecorder.state !== 'inactive') {
      if (this.fallbackRecorder.state === 'paused') {
        try {
          this.fallbackRecorder.resume();
        } catch {
          // ignore
        }
      }
      this.pendingTailTimer = window.setTimeout(() => {
        this.pendingTailTimer = null;
        if (this.fallbackRecorder && this.fallbackRecorder.state !== 'inactive') {
          try {
            this.fallbackRecorder.stop();
          } catch {
            this.releaseFallbackStream();
            this.fallbackRecorder = null;
            this.onChange(this.lastRecording, false);
          }
        }
      }, tailMs);
      return;
    }

    this.onChange(this.lastRecording, false);
  }

  private async finalizeWebCodecs(
    encoder: VideoEncoder,
    muxer: Muxer<ArrayBufferTarget>,
    target: ArrayBufferTarget,
    finalScore: number,
    tailMs: number,
    activeSession: number,
  ) {
    try {
      // Append crisp held Game Over impact frames at strict 60fps spacing
      const tailFrames = Math.max(1, Math.round((tailMs / 1000) * TARGET_FPS));
      const frameDurUs = Math.round(MIN_FRAME_INTERVAL_SEC * 1_000_000);
      let cursorUs = Math.round(
        (this.lastEncodedSec < 0 ? 0 : this.lastEncodedSec) * 1_000_000,
      );

      for (let i = 0; i < tailFrames; i++) {
        if (this.encoderFailed || encoder.state !== 'configured') break;
        cursorUs += frameDurUs;
        const frame = new VideoFrame(this.offscreen, {
          timestamp: cursorUs,
          duration: frameDurUs,
        });
        encoder.encode(frame, { keyFrame: i === 0 });
        frame.close();
      }

      if (encoder.state === 'configured') {
        await encoder.flush();
      }
      if (encoder.state !== 'closed') {
        encoder.close();
      }

      if (this.sessionId !== activeSession || this.encoderFailed) {
        this.onChange(this.lastRecording, false);
        return;
      }

      muxer.finalize();
      const buffer = target.buffer;
      if (buffer.byteLength > 0) {
        const blob = new Blob([buffer], { type: 'video/mp4' });
        this.commitRecording(blob, 'video/mp4', 'mp4', finalScore);
      } else {
        this.onChange(this.lastRecording, false);
      }
    } catch {
      try {
        if (encoder.state !== 'closed') encoder.close();
      } catch {
        // ignore
      }
      this.onChange(this.lastRecording, false);
    }
  }

  private commitRecording(
    blob: Blob,
    mimeType: string,
    extension: 'mp4' | 'webm',
    durationSec: number,
  ) {
    if (this.lastRecording) {
      URL.revokeObjectURL(this.lastRecording.url);
    }
    const url = URL.createObjectURL(blob);
    this.lastRecording = {
      blob,
      url,
      mimeType,
      extension,
      durationSec,
      sizeBytes: blob.size,
      createdAt: Date.now(),
    };
    this.onChange(this.lastRecording, false);
  }

  public downloadLastRun(modeLabel: string): boolean {
    const rec = this.lastRecording;
    if (!rec) return false;
    const scoreTag = rec.durationSec.toFixed(1).replace('.', '-');
    const a = document.createElement('a');
    a.href = rec.url;
    a.download = `splitline-${modeLabel.toLowerCase()}-${scoreTag}s.${rec.extension}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return true;
  }

  public dispose() {
    this.abort();
    if (this.lastRecording) {
      URL.revokeObjectURL(this.lastRecording.url);
      this.lastRecording = null;
    }
  }

  private cancelTailTimer() {
    if (this.pendingTailTimer !== null) {
      window.clearTimeout(this.pendingTailTimer);
      this.pendingTailTimer = null;
    }
  }

  private releaseFallbackStream() {
    if (this.fallbackStream) {
      const tracks = this.fallbackStream.getTracks();
      for (let i = 0; i < tracks.length; i++) {
        tracks[i].stop();
      }
      this.fallbackStream = null;
    }
  }
}
