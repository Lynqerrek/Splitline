# Splitline — Raw Gameplay Spec

## Arena & Controls
- Arena: `760x600` white canvas, black `2.5px` border, opaque rendering, zero trails/shake/flash.
- Player: black circle (`r=10.5`), 1:1 pointer tracking, clamped inside arena (and wall-slides smoothly against map walls when Maps are ON).
- Spawn grace: `0.55s`. Hit forgiveness: `1.6px`. Graze ring: `+22px` around contact radius.
- No dash/invincibility.
- Keys: `W/A/S/D` (on-cursor prompt when Keys ON), `←/→` (`A/D` when Keys OFF) for Cognitive Drill, `F` fullscreen, `P` pause, `M` mute, `Space/Enter/R` skip death spotlight or restart on Game Over (after quiz is answered/skipped), `Esc` close modal / skip quiz / pause.
- Score: survival time in seconds (`0.1s` precision).

## Modes (`Max | Classic`)
- **Max (`iq_max`)**: 9 threat archetypes + 9 wave events + anti-camp dual-Seeker lock (`1.55s` open, `1.05s` within `92px` of wall, movement anchor radius `56px`). Fixed curve starts at `elapsed+40` (`0–8s`: 8 threats; `8s+`: Sniper unlocked). Tiers: `01 Fracture (0s)`, `02 Volley (8s)`, `03 Crossfire (22s)`, `04 Apex (38s)`.
- **Classic (`classic`)**: `standard` gray spheres only, no waves, no anti-camp. Fixed curve starts at `elapsed+40`. Tiers: `01 Swarm (0s)`, `02 Overdrive (14s)`, `03 Endurance (32s)`.

## Spawning & Physics
- 4x3 sector occupancy grid (`pickLeastOccupiedTarget()`): sums current + `0.85s` projected positions; edge spawns aim at least-occupied sectors (`minCount+1` pool).
- Continuous spawn loop; no crowd slow-down.
- **Bounce (solid)**: bounce off each other keeping original speeds (`standard`, `bouncer`, `splitter`, `mine`).
- **Phase**: pass straight through all balls (`seeker`, `weaver`, `sniper`, `charger`, `orbiter`, `shard`).

## Threat Archetypes (Max)
- `standard` (Drift, bounce, `r=11.5`): straight linear path.
- `bouncer` (Bouncer, bounce, `r=12.5`): rebounds off walls (`1` bounce; `2` when Adaptive `>=48` or fixed `elapsed>8s`).
- `splitter` (Splitter, bounce, `r=14.5`): splits after `1.15–2.3s` into 3 `shard` balls (`r=7.5`, phase, `±0.95 rad`).
- `mine` (Burst, bounce, `r=13.5`): slows after `0.9–1.6s`, counts down `1.05s`, pops into 6 radial `shard` balls (`r=7.2`).
- `seeker` (Seeker, phase, `r=11.5`): telegraphed spawn; leads player velocity (`0.55x`).
- `weaver` (Weaver, phase, `r=12`): sine-wave path (`amp=34–60`, `freq=3.2–4.6 rad/s`) perpendicular to travel vector.
- `sniper` (Sniper, phase, `r=8.5`): `0.62s` dashed line telegraph, fast straight dart (`410–485 * mult`).
- `charger` (Lunger, phase, `r=12`): enters `0.65–1.0s`, stops/locks `0.48s` (stops tracking at `0.22s`), lunges `2.35x`.
- `orbiter` (Curver, phase, `r=11.5`): constant angular turn (`0.9–1.4 rad/s`) curving toward player side on entry.

## Wave Events (Max)
1. Sweeping Curtain (line w/ `86px` gap)
2. Sector Fan (7 balls, 2 seekers)
3. Pincer (top+bottom lines, offset `86px` gaps)
4. Converging Ring (12 radial balls w/ safe arc)
5. Crossfire (5 sniper telegraphs)
6. Thread Gate (dense line w/ `78px` gap)
7. Box Squeeze (4-wall closing box w/ `96px` gaps)
8. Minefield (3 `mine` balls)
9. Ambush (3 `charger` balls)

## Toggleable Additions (Independent, Persisted)
- **Adaptive (`On/Off`, default `On`, per-mode profile `0..120`)**:
  - Starts at `rating=40` (all 9 threats live at `40+`, ~`1.76x` speed).
  - Intra-run live offset climbs `+1.05/s` (`<15s`), `+1.4/s` (`>=15s`), cap `+48`. Graze `+0.65`, Mark hit `+0.85`, Key hit `+0.55`, Drill 3-streak `+2.0` / 3-miss `-1.0`.
  - Post-run delta: `<6s: -2`, `<11s: -1`, `<15s: +1 (+1 if grazes>=4)`, `15–24s: +3..+4.5`, `24–35s: +6..+9`, `>35s: +9.5..+15`. Drill `>=4` answered: `acc>=80% & >=10s: +2`, `acc<50%: -1`.
  - Ratchet floor: `max(32, peakRating - 8)`.
  - Bands: `01 Pressure(0)`, `02 Drive(30)`, `03 Crossfire(40)`, `04 Sharp(52)`, `05 Peak(66)`, `06 Apex(82)`, `07 Brutal(98)`, `08 Limit(112)`.
  - Wave pool: `<36: 5`, `<44: 7`, `44+: 9`.
- **Marks (`On/Off`, default `On`)**:
  - One active objective at a time; strictly alternates **Light-Blue Orb → Dashed Zone → Light-Blue Orb**.
  - Breather between objectives: `max(0.8, 1.15 - streak*0.03)s` after hit; `1.05s` after miss (`0.85s` initial delay).
  - **Light-Blue Orb**: `r=15`, sky-blue w/ `+` mark, drawn above hazards, bounces off outer arena edges (`8px` pad) and procedural map walls, phases through hazards, spawns `>=210px` from player avoiding clusters and walls. Speed: `185–230 + min(60, streak*8) px/s`. Duration: `max(4.4, 6.2 - streak*0.12)s`. Catch radius: `playerR + r + 2`.
  - **Dashed Zone**: `r=22`, hollow dashed ring + center dot, drawn below hazards, spawns `>=220px` from player (`68px` pad, clear of map walls). Duration: `max(4.4, 6.2 - streak*0.12)s`.
  - Countdown ring turns `#DC2626` under `35%` time (orb fill `#FECACA` under `20%`).
  - Miss: **instant Game Over** (`Missed Blue Orb` / `Missed Zone`).
- **Keys (`On/Off`, default `On`)**:
  - On-cursor white `W/A/S/D` inside player dot + outer countdown ring (`r+6`, red under `35%`). No immediate repeats. Ignores `e.repeat`.
  - Duration: `max(0.95, 1.65 - streak*0.07)s`. Breather: `max(0.75, 1.05 - streak*0.03)s` hit, `1.1s` initial.
  - Takes priority over Drill `A/D` keys while active.
  - Wrong key or timeout: **instant Game Over** (`Wrong Key (X)` / `Missed Key (X)`).
- **Maps (`On/Off`, default `On`)**:
  - Procedural seeded arena layouts drawn with hatched concrete walls, crisp `#111111` ink borders, subtle floor dot grid, and soft ground shadow.
  - 8 map kinds (`src/game/maps.ts`): `Octagon Pit`, `Diamond Keep`, `Cross Vault`, `Four Pillars`, `Gatehouse`, `Twin Rooms`, `Broken Sanctum`, `Baffle Hall`.
  - Player movement uses multi-step circle-vs-rect/triangle collision sliding (`movePlayerWithMapCollision`).
  - Solid (`bounce`) hazards and the Light-Blue catch orb rebound off map walls; `phase` hazards pass straight through.
  - Reroll button cycles to a new seed/layout (disabled during Daily Challenge).
- **Cognitive Drill (`Off | Math | Stroop | Recall`, default `Off`)**:
  - Bar above arena. Left/Right answer (`←/→`, or `A/D` if Keys off).
  - `Math`: true/false `+/-/×` (scales up every 4 streak, max lvl 3).
  - `Stroop`: ink color matches color word (`RED/BLUE/GREEN/BLACK`).
  - `Recall`: 1-back symbol match (`2,4,6,7,9,▲,■,◆`; first item baseline).

## Daily Challenge
- Deterministic daily challenge keyed by local date (`splitline-daily:YYYY-MM-DD`, FNV-1a hash + Mulberry32 PRNG).
- Picks a title (`Adjective Noun`), mode (`72% Max / 28% Classic`), map (`85%` chance across all 8 map kinds), and `Marks`/`Keys` toggles (guarantees at least one twist active).
- Adaptive difficulty is forced OFF for daily runs so every retry uses the identical seeded run.
- Calibrated survival targets for **Bronze / Silver / Gold** medals (`bronze` floors at `8s`, lowered by modifiers).
- Tracks daily attempts, best score/grazes, highest medal, active streak, best streak, and 7-day history chip strip (retains last 60 daily records).

## Death Moment (Player-Controlled Cinematic Impact Finale)
- On run end, plays a full **7-beat sakuga impact finale** (`deathMomentActive`) that **never auto-advances** — it lingers in a living, breathing end-scene until the player clicks the canvas or presses `Space`/`Enter`/`R`/`Esc` (after a `0.45s` accidental-input lock):
  1. **Anticipation Hitstop (`0.00–0.09s`)**: dead-stop freeze with a hairline crimson cut slicing through impact.
  2. **Whiteout Slash (`0.09–0.16s`)**: stark `#FFFFFF` flash, tapered black/crimson slash arc, silhouettes, and early fracture cracks.
  3. **Inverted Genga Impact Frame (`0.16–0.29s`)**: pure `#0A0A0A` black canvas, 112 radial speed-lines (*shuchu-sen*), jagged star flare, branching white lightning cracks, and offset crimson double-exposure silhouettes.
  4. **Crimson Inversion Snap (`0.29–0.36s`)**: full `#DC2626` flash with black speed-lines, inverted flare, white slash core, and heavy fracture cracks.
  5. **Negative Flash (`0.36–0.40s`)**: 2-frame pure white ink-negative snap with heavy black cracks and red flare.
  6. **Shattered Slow-Mo Bloom (`0.40s+`)**: smooth camera push-in (`1.25× → 1.10×`) with decaying shake and subtle breathing drift, 78 time-dilated debris shards, 3 staggered shockwave rings, fading slash scar, dashed incoming vector trace for ball deaths, and 34 continuously drifting ash/crimson embers.
  7. **Theatrical Letterbox End Card**: matte `#0A0A0A` bars with center-expanding crimson hairlines reveal the mode header, eyebrow, bold cause title, count-up survival score, active run stats strip, and (from `1.45s+`) a softly breathing `CONTINUE ▸ SPACE OR CLICK` prompt.
- `soundEngine.playHit()` syncs a frame-0 hitstop tick, delayed noise shatter + sub-bass drop (`132Hz → 24Hz`), sawtooth tear, crimson-frame slam, negative-flash glass ping, and long atmospheric shimmer chord tail.
- `prefers-reduced-motion` skips strobe inversions, shake, speed-lines, embers, and zoom while keeping the clean spotlight and letterbox end card.
- Video recording captures through `2.5s` (or until manual advance) and finalizes once via `onDeathMomentComplete` (`350ms` tail hold).

## Post-Run Blue Orb Recall Quiz
- Trigger: shown on Game Over (after the Death Moment completes) only when `blueBallsSpawned >= 1` (counts only light-blue catch orbs that actually spawned during that active run; reset on start/menu).
- Input: auto-focused numeric input asking for the total blue orbs spawned. `Enter` / `Check` submits; `Esc` / `Skip` bypasses so `Space`/`Enter`/`R` restarts normally (restart shortcuts are ignored while the input is focused).
- Feedback: `Exact!` (`diff=0`, green), `Close — off by 1` (`diff=1`, amber), or `Off by N` (`diff>=2`, red), plus current exact streak and cumulative `exact/answered`.

## Recording & Storage
- Recording: WebCodecs H.264 + `mp4-muxer` (`fastStart: 'in-memory'`, even `760x600`, zero-based monotonic microsecond timestamps, `600ms` Game Over spotlight tail frame). Non-timesliced `.webm` fallback.
- Storage key: `mousedash_iq_stats_v1` in `localStorage` (best scores/grazes/IQ, recent 10 runs, mode, `adaptiveEnabled`, `zonesEnabled`, `keysEnabled`, `mapsEnabled`, `muted`, per-mode `adaptiveProfiles`, `blueQuizStats`, and `dailyStats`).
- In-app guide modal: `?` button in header. Daily modal: `Daily` button in header or teaser card on title screen.
