const TIER_UP_NOTES = [440, 554.37, 659.25] as const;

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean = false;
  private lastGrazeAt = 0;
  private lastBounceAt = 0;
  private lastTelegraphAt = 0;

  public setMuted(muted: boolean) {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          this.ctx = new AudioCtx({ latencyHint: 'interactive' });
        } catch {
          try {
            this.ctx = new AudioCtx();
          } catch {
            this.ctx = null;
          }
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private getContext(): AudioContext | null {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') {
      return null;
    }
    return this.ctx;
  }

  public playStart() {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.09);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playGraze(streak: number) {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastGrazeAt < 0.045) return;
    this.lastGrazeAt = now;

    const semitone = streak > 12 ? 12 : streak;
    const freq = 580 * Math.pow(2, semitone / 18);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.18, now + 0.055);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  public playDash() {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.14);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playTelegraph() {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastTelegraphAt < 0.05) return;
    this.lastTelegraphAt = now;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(740, now + 0.05);
    gain.gain.setValueAtTime(0.025, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  public playTierUp() {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = 0; i < TIER_UP_NOTES.length; i++) {
      const freq = TIER_UP_NOTES[i];
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const start = now + i * 0.055;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.05, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.22);
    }
  }

  public playSplit() {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.08);
    gain.gain.setValueAtTime(0.022, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playBounce() {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastBounceAt < 0.04) return;
    this.lastBounceAt = now;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(130, now + 0.045);
    gain.gain.setValueAtTime(0.025, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playHit() {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 0. Frame-0 anticipation hitstop tick (dead-stop razor cut at t=0.00s)
    const tick = ctx.createOscillator();
    const tickGain = ctx.createGain();
    tick.type = 'square';
    tick.frequency.setValueAtTime(1850, now);
    tick.frequency.exponentialRampToValueAtTime(420, now + 0.032);
    tickGain.gain.setValueAtTime(0.09, now);
    tickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    tick.connect(tickGain);
    tickGain.connect(ctx.destination);
    tick.start(now);
    tick.stop(now + 0.04);

    // 1. Shatter crack erupting right as whiteout slash hits (t=0.09s)
    const blastAt = now + 0.09;
    try {
      const noiseLen = Math.floor(ctx.sampleRate * 0.34);
      const buffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.065));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(3200, blastAt);
      bp.frequency.exponentialRampToValueAtTime(180, blastAt + 0.28);
      bp.Q.value = 0.9;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.28, blastAt);
      nGain.gain.exponentialRampToValueAtTime(0.001, blastAt + 0.32);

      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(blastAt);
      noise.stop(blastAt + 0.34);
    } catch {
      // ignore audio buffer allocation errors
    }

    // 2. Massive sub-bass anime "BWOOM" drop (t=0.09s -> long chest-punch tail)
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(132, blastAt);
    sub.frequency.exponentialRampToValueAtTime(24, blastAt + 1.15);
    subGain.gain.setValueAtTime(0.001, blastAt);
    subGain.gain.linearRampToValueAtTime(0.36, blastAt + 0.018);
    subGain.gain.exponentialRampToValueAtTime(0.001, blastAt + 1.38);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(blastAt);
    sub.stop(blastAt + 1.42);

    // 3. Aggressive sawtooth slash tear synced with black genga impact frame (t=0.16s)
    const gengaAt = now + 0.16;
    const tear = ctx.createOscillator();
    const tearFilter = ctx.createBiquadFilter();
    const tearGain = ctx.createGain();
    tear.type = 'sawtooth';
    tear.frequency.setValueAtTime(210, gengaAt);
    tear.frequency.exponentialRampToValueAtTime(30, gengaAt + 0.56);
    tearFilter.type = 'lowpass';
    tearFilter.frequency.setValueAtTime(1800, gengaAt);
    tearFilter.frequency.exponentialRampToValueAtTime(75, gengaAt + 0.54);
    tearGain.gain.setValueAtTime(0.18, gengaAt);
    tearGain.gain.exponentialRampToValueAtTime(0.001, gengaAt + 0.6);
    tear.connect(tearFilter);
    tearFilter.connect(tearGain);
    tearGain.connect(ctx.destination);
    tear.start(gengaAt);
    tear.stop(gengaAt + 0.62);

    // 4. Secondary slam synced to the crimson inversion frame (t=0.29s)
    const crimsonAt = now + 0.29;
    const slam = ctx.createOscillator();
    const slamGain = ctx.createGain();
    slam.type = 'triangle';
    slam.frequency.setValueAtTime(118, crimsonAt);
    slam.frequency.exponentialRampToValueAtTime(28, crimsonAt + 0.28);
    slamGain.gain.setValueAtTime(0.001, crimsonAt);
    slamGain.gain.linearRampToValueAtTime(0.22, crimsonAt + 0.012);
    slamGain.gain.exponentialRampToValueAtTime(0.001, crimsonAt + 0.32);
    slam.connect(slamGain);
    slamGain.connect(ctx.destination);
    slam.start(crimsonAt);
    slam.stop(crimsonAt + 0.34);

    // 5. Crisp glass ping on negative flash (t=0.36s)
    const pingAt = now + 0.36;
    const ping = ctx.createOscillator();
    const pingGain = ctx.createGain();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(1640, pingAt);
    ping.frequency.exponentialRampToValueAtTime(1320, pingAt + 0.35);
    pingGain.gain.setValueAtTime(0.001, pingAt);
    pingGain.gain.linearRampToValueAtTime(0.05, pingAt + 0.01);
    pingGain.gain.exponentialRampToValueAtTime(0.001, pingAt + 0.38);
    ping.connect(pingGain);
    pingGain.connect(ctx.destination);
    ping.start(pingAt);
    ping.stop(pingAt + 0.4);

    // 6. Eerie slow-mo atmospheric shimmer chord tail (0.36s -> 2.3s)
    const shimmerNotes = [1960, 2936] as const;
    for (let i = 0; i < shimmerNotes.length; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(shimmerNotes[i], pingAt);
      osc.frequency.exponentialRampToValueAtTime(shimmerNotes[i] * 0.94, pingAt + 1.9);
      gain.gain.setValueAtTime(0.0005, pingAt);
      gain.gain.linearRampToValueAtTime(i === 0 ? 0.015 : 0.008, pingAt + 0.25);
      gain.gain.exponentialRampToValueAtTime(0.0003, pingAt + 2.0);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(pingAt);
      osc.stop(pingAt + 2.05);
    }
  }

  public playZoneHit(streak: number) {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const semitone = streak > 10 ? 10 : streak;
    const base = 520 * Math.pow(2, semitone / 14);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.25, now + 0.08);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playBlueHit(streak: number) {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const semitone = streak > 10 ? 10 : streak;
    const base = 660 * Math.pow(2, semitone / 14);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.35, now + 0.07);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playKeyHit(streak: number) {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const semitone = streak > 10 ? 10 : streak;
    const freq = 480 * Math.pow(2, semitone / 16);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.15, now + 0.045);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  public playZoneMiss() {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.12);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playReviewCue(
    grade:
      | 'quadrilliant'
      | 'best'
      | 'tricky'
      | 'great'
      | 'optimal'
      | 'sharp'
      | 'solid'
      | 'slip'
      | 'blunder',
  ) {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (grade === 'quadrilliant') {
      // Mythic shimmering 5-note prestige chord
      [587.33, 880, 1174.66, 1479.98, 1760].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = i === 4 ? 'sine' : 'triangle';
        const start = now + i * 0.045;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.042, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.36);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.38);
      });
      return;
    }
    if (grade === 'best') {
      [784, 1046.5, 1318.5, 1568].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        const start = now + i * 0.04;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.038, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.26);
      });
      return;
    }
    if (grade === 'tricky') {
      // Quick cheeky up-down-up glide for genuine feints & baits
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(493.88, now);
      osc.frequency.exponentialRampToValueAtTime(739.99, now + 0.055);
      osc.frequency.exponentialRampToValueAtTime(587.33, now + 0.11);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.17);
      gain.gain.setValueAtTime(0.042, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.24);
      return;
    }
    if (grade === 'great' || grade === 'optimal' || grade === 'sharp') {
      const freqs =
        grade === 'great'
          ? [659.25, 987.77]
          : grade === 'optimal'
            ? [587.33, 880]
            : [523.25, 659.25];
      freqs.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const start = now + i * 0.04;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.032, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.18);
      });
      return;
    }
    if (grade === 'blunder') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(195, now);
      osc.frequency.exponentialRampToValueAtTime(105, now + 0.18);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
      return;
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const f = grade === 'slip' ? 300 : 440;
    osc.frequency.setValueAtTime(f, now);
    gain.gain.setValueAtTime(0.028, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }
}

export const soundEngine = new SoundEngine();
