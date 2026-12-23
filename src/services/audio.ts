/**
 * Echo's audio engine (spec 8). Every sound is synthesised with the Web Audio API, so there are no
 * audio files to license or download. Sounds placed in the world are panned left/right and quieter
 * with distance from the listener (the player), so headphone players can locate threats by ear.
 *
 * All methods are safe to call before the engine is unlocked or when audio is unavailable.
 */

type Ctx = BaseAudioContext;

interface Spatial {
  readonly pan: number;
  readonly gain: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Each zone's music (spec 8: "minimal ambient drones per zone that rise in intensity when a
 * creature is alerted"): a slow pad that moves through a few chords, and sparse notes on top.
 * Tension makes the notes come faster, the pad brighter, and adds a low pulse.
 */
export interface ZoneMusic {
  /** Lowest pad note, Hz (kept above ~200 Hz so phone speakers play it). */
  readonly root: number;
  /** Scale for the notes, in semitones above the root. */
  readonly scale: readonly number[];
  /** Chord roots, in semitones above the root, one per chord. */
  readonly chords: readonly number[];
  /** Pad voicing, semitones above each chord root. */
  readonly voicing: readonly number[];
  /** Seconds per chord. */
  readonly chordSeconds: number;
  /** Seconds between notes when calm, and when hunted. */
  readonly noteCalm: number;
  readonly noteHunted: number;
  /** Partials of a note: [frequency ratio, level]. */
  readonly bell: readonly (readonly [number, number])[];
}

export const ZONE_MUSIC: Readonly<Record<number, ZoneMusic>> = {
  // 1. The Caves: A minor, dark and slow, with a stony bell.
  1: {
    root: 220,
    scale: [0, 3, 5, 7, 10, 12, 15, 19],
    chords: [0, -4, 3, -2],
    voicing: [0, 7, 12, 15],
    chordSeconds: 12,
    noteCalm: 3.2,
    noteHunted: 0.9,
    bell: [
      [1, 1],
      [2.76, 0.28],
      [5.4, 0.08],
    ],
  },
  // 2. The Flooded Tunnels: D dorian, rounder, watery notes.
  2: {
    root: 233.1,
    scale: [0, 2, 3, 7, 9, 12, 14, 19],
    chords: [0, 5, -2, 3],
    voicing: [0, 7, 14, 15],
    chordSeconds: 14,
    noteCalm: 2.8,
    noteHunted: 0.8,
    bell: [
      [1, 1],
      [2, 0.35],
      [3.01, 0.1],
    ],
  },
  // 3. The Crystal Depths: E lydian, glassy and bright.
  3: {
    root: 246.9,
    scale: [0, 4, 6, 7, 11, 12, 16, 18],
    chords: [0, 2, -5, 4],
    voicing: [0, 7, 11, 16],
    chordSeconds: 10,
    noteCalm: 2.4,
    noteHunted: 0.7,
    bell: [
      [1, 1],
      [3.98, 0.3],
      [8.1, 0.12],
    ],
  },
};

const semis = (root: number, s: number): number => root * Math.pow(2, s / 12);

export class AudioEngine {
  private ctx: Ctx | null = null;
  /** The real-time context (null when rendering offline for measurements). */
  private live: AudioContext | null = null;
  private offline = false;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  /** Music and ambience bus (the "Music" setting). */
  private music: GainNode | null = null;
  private sfxOn = true;
  private musicOn = true;
  private reverb: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private echoDelay: DelayNode | null = null;
  private noise: AudioBuffer | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private droneTension: GainNode | null = null;
  private tensionFilter: BiquadFilterNode | null = null;
  private nextDripAt = 0;
  private chargeOsc: OscillatorNode | null = null;
  private chargeGain: GainNode | null = null;
  private flood: { gain: GainNode; filter: BiquadFilterNode } | null = null;
  private hums = new Map<string, { gain: GainNode; pan: StereoPannerNode }>();
  private zone: ZoneMusic = ZONE_MUSIC[1] as ZoneMusic;
  private chordIndex = 0;
  private nextChordAt = 0;
  private nextNoteAt = 0;
  private nextPulseAt = 0;
  private lastNote = -1;
  private musicTension = 0;
  private padFilter: BiquadFilterNode | null = null;
  private listenerX = 0;
  private listenerY = 0;
  private muted = false;
  private stepFlip = false;

  /** Must be called from a user gesture (tap) the first time: browsers start audio suspended. */
  unlock(): void {
    try {
      if (!this.ctx) this.build();
      if (this.live && this.live.state === 'suspended') void this.live.resume();
    } catch {
      this.ctx = null;
      this.live = null;
    }
  }

  /** Pause all audio (app in background). */
  suspend(): void {
    if (this.live && this.live.state === 'running') void this.live.suspend();
  }

  resume(): void {
    if (this.live && this.live.state === 'suspended') void this.live.resume();
  }

  /** Mute everything (sound setting off, or the phone is on silent). */
  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx)
      this.master.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }

  /** The player's settings: sound effects and music/ambience, each on or off. */
  setEnabled(sound: boolean, music: boolean): void {
    this.sfxOn = sound;
    this.musicOn = music;
    const t = this.ctx?.currentTime ?? 0;
    this.sfx?.gain.setTargetAtTime(sound ? 1 : 0, t, 0.05);
    this.music?.gain.setTargetAtTime(music ? 1 : 0, t, 0.3);
  }

  get isMuted(): boolean {
    return this.muted;
  }

  setListener(x: number, y: number): void {
    this.listenerX = x;
    this.listenerY = y;
  }

  // Building blocks ---------------------------------------------------------------------------

  private build(): void {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor({ latencyHint: 'interactive' });
    this.live = ctx;
    this.attach(ctx);
  }

  /**
   * Render into an OfflineAudioContext instead of the speakers (used to measure how loud each
   * sound is on a phone speaker; see scripts/audio-levels.mjs).
   */
  attachOffline(ctx: OfflineAudioContext, ambience = true): void {
    this.offline = true;
    this.attach(ctx, ambience);
  }

  private attach(ctx: Ctx, ambience = true): void {
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.9;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    master.connect(limiter).connect(ctx.destination);
    this.master = master;

    this.sfx = ctx.createGain();
    this.sfx.gain.value = this.sfxOn ? 1 : 0;
    this.sfx.connect(master);
    this.music = ctx.createGain();
    this.music.gain.value = this.musicOn ? 1 : 0;
    this.music.connect(master);

    // A cave: long, dark reverb.
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(2.8, 2.6);
    const reverbOut = ctx.createGain();
    reverbOut.gain.value = 0.55;
    this.reverb.connect(reverbOut).connect(this.sfx);
    this.reverbSend = ctx.createGain();
    this.reverbSend.connect(this.reverb);

    // Sonar-style echo for pings.
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.13;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.38;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2400;
    delay.connect(tone).connect(feedback).connect(delay);
    tone.connect(this.reverbSend);
    tone.connect(this.sfx);
    this.echoDelay = delay;

    this.noise = this.makeNoise(1.5);
    if (ambience) this.startDrone();
    this.startMusic();
  }

  private makeNoise(seconds: number): AudioBuffer {
    const ctx = this.ctx as Ctx;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Deterministic noise (no Math.random needed for sound, but it keeps output reproducible).
    let s = 0x12345678;
    for (let i = 0; i < data.length; i++) {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      data[i] = ((s >>> 0) / 4294967296) * 2 - 1;
    }
    return buffer;
  }

  private makeImpulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx as Ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, len, ctx.sampleRate);
    let s = 0x9e3779b9;
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        const n = ((s >>> 0) / 4294967296) * 2 - 1;
        data[i] = n * Math.pow(1 - i / len, decay);
      }
    }
    return buffer;
  }

  private spatial(x: number, y: number): Spatial {
    const dx = x - this.listenerX;
    const dy = y - this.listenerY;
    const d = Math.hypot(dx, dy);
    return { pan: Math.max(-1, Math.min(1, dx / 5)), gain: 1 / (1 + (d / 4) ** 2) };
  }

  /** A gain → panner chain into the sfx bus (and optionally the reverb). */
  private out(pan: number, gain: number, reverb = 0, bus: GainNode | null = this.sfx): GainNode {
    const ctx = this.ctx as Ctx;
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(bus as GainNode);
    if (reverb > 0) {
      const send = ctx.createGain();
      send.gain.value = reverb;
      p.connect(send).connect(this.reverbSend as GainNode);
    }
    return g;
  }

  private tone(
    dest: AudioNode,
    type: OscillatorType,
    f0: number,
    f1: number,
    start: number,
    dur: number,
    peak: number,
    attack = 0.004,
  ): void {
    const ctx = this.ctx as Ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), start + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(peak, start + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(env).connect(dest);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  private burst(
    dest: AudioNode,
    filter: BiquadFilterType,
    freq: number,
    q: number,
    start: number,
    dur: number,
    peak: number,
    freqEnd?: number,
  ): void {
    const ctx = this.ctx as Ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(freq, start);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, start + dur);
    f.Q.value = q;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(peak, start + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(f).connect(env).connect(dest);
    src.start(start, (start * 7.3) % 1);
    src.stop(start + dur + 0.05);
  }

  private ready(): Ctx | null {
    if (!this.ctx || this.muted) return null;
    return this.offline || this.ctx.state === 'running' ? this.ctx : null;
  }

  // Ambience ----------------------------------------------------------------------------------

  /**
   * The cave ambience: a low hum, moving air and the odd distant drip. Phone speakers reproduce
   * almost nothing below ~250 Hz, so every layer has audible content above that; the deep notes
   * are there for headphones.
   */
  private startDrone(): void {
    const ctx = this.ctx as Ctx;
    const bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(this.music as GainNode);

    // Hum: detuned saws through a slowly breathing low-pass (harmonics up to ~700 Hz).
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 2;
    const hum = ctx.createGain();
    hum.gain.value = 0.075;
    filter.connect(hum).connect(bus);
    for (const [type, f, detune, level] of [
      ['sawtooth', 55, -7, 0.6],
      ['sawtooth', 55, 6, 0.6],
      ['triangle', 110, 3, 0.8],
      ['sine', 164.8, 0, 0.5],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = level;
      o.connect(g).connect(filter);
      o.start();
    }
    const breath = ctx.createOscillator();
    breath.frequency.value = 0.06;
    const breathDepth = ctx.createGain();
    breathDepth.gain.value = 160;
    breath.connect(breathDepth).connect(filter.frequency);
    breath.start();

    // Air: looped noise, band-passed, with a slow sweep, like wind through the tunnels.
    const air = ctx.createBufferSource();
    air.buffer = this.noise;
    air.loop = true;
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'bandpass';
    airFilter.frequency.value = 520;
    airFilter.Q.value = 0.9;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.11;
    air.connect(airFilter).connect(airGain).connect(bus);
    const airSend = ctx.createGain();
    airSend.gain.value = 0.3;
    airGain.connect(airSend).connect(this.reverbSend as GainNode);
    air.start();
    const sweep = ctx.createOscillator();
    sweep.frequency.value = 0.045;
    const sweepDepth = ctx.createGain();
    sweepDepth.gain.value = 260;
    sweep.connect(sweepDepth).connect(airFilter.frequency);
    sweep.start();

    // Tension: two close, uneasy tones that fade in when something hunts you.
    const tension = ctx.createGain();
    tension.gain.value = 0;
    const tFilter = ctx.createBiquadFilter();
    tFilter.type = 'lowpass';
    tFilter.frequency.value = 500;
    tFilter.Q.value = 4;
    // A slow tremolo makes it throb rather than hum.
    const tremoloGain = ctx.createGain();
    tremoloGain.gain.value = 0.65;
    tFilter.connect(tension).connect(tremoloGain).connect(bus);
    for (const f of [116.5, 123.5, 233]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(tFilter);
      o.start();
    }
    const tremolo = ctx.createOscillator();
    tremolo.frequency.value = 5.5;
    const tremoloDepth = ctx.createGain();
    tremoloDepth.gain.value = 0.35;
    tremolo.connect(tremoloDepth).connect(tremoloGain.gain);
    tremolo.start();

    this.droneFilter = filter;
    this.droneTension = tension;
    this.tensionFilter = tFilter;
    this.nextDripAt = ctx.currentTime + 2;
  }

  /** 0 = calm, 1 = something is right behind you. Call every frame (it also schedules drips). */
  setTension(t: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.droneFilter || !this.droneTension || !this.tensionFilter) return;
    const k = clamp01(t);
    const now = ctx.currentTime;
    this.droneFilter.frequency.setTargetAtTime(420 + 500 * k, now, 0.4);
    this.droneTension.gain.setTargetAtTime(0.11 * k * k, now, 0.3);
    this.tensionFilter.frequency.setTargetAtTime(500 + 1100 * k, now, 0.3);
    if (now >= this.nextDripAt) {
      this.drip();
      this.nextDripAt = now + 2.5 + Math.random() * 5;
    }
    this.musicTension = k;
    this.scheduleMusic(0.25);
  }

  // Music ---------------------------------------------------------------------------------------

  private startMusic(): void {
    const ctx = this.ctx as Ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.Q.value = 0.7;
    filter.connect(this.music as GainNode);
    const send = ctx.createGain();
    send.gain.value = 0.5;
    filter.connect(send).connect(this.reverbSend as GainNode);
    this.padFilter = filter;
    this.chordIndex = 0;
    this.nextChordAt = ctx.currentTime + 0.5;
    this.nextNoteAt = ctx.currentTime + 2;
    this.nextPulseAt = ctx.currentTime;
  }

  /** The zone whose music plays (1 = the Caves). Changing zone moves to its first chord. */
  setZone(zone: number): void {
    const next = ZONE_MUSIC[zone] ?? ZONE_MUSIC[1];
    if (!next || next === this.zone) return;
    this.zone = next;
    this.chordIndex = 0;
    if (this.ctx) this.nextChordAt = this.ctx.currentTime + 0.5;
  }

  /**
   * Plays the music for `seconds` without the game running (for measuring its level offline;
   * see scripts/audio-levels.mjs).
   */
  previewMusic(seconds: number, tension: number): void {
    this.musicTension = clamp01(tension);
    this.scheduleMusic(seconds);
  }

  /** Schedules the pad chords, notes and pulse that start within `horizon` seconds. */
  private scheduleMusic(horizon: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.padFilter || (!this.offline && ctx.state !== 'running')) return;
    const z = this.zone;
    const k = this.musicTension;
    const now = ctx.currentTime;
    const until = now + horizon;
    this.padFilter.frequency.setTargetAtTime(900 + 1300 * k, now, 0.8);
    // After a long pause, don't play the backlog.
    if (this.nextChordAt < now - 1) this.nextChordAt = now;
    if (this.nextNoteAt < now - 1) this.nextNoteAt = now;
    if (this.nextPulseAt < now - 1) this.nextPulseAt = now;

    while (this.nextChordAt < until) {
      const chord = z.chords[this.chordIndex % z.chords.length] ?? 0;
      this.chordIndex++;
      this.padChord(z, chord, this.nextChordAt, z.chordSeconds + 3);
      this.nextChordAt += z.chordSeconds;
    }
    while (this.nextNoteAt < until) {
      this.bellNote(z, this.nextNoteAt, 0.5 + 0.5 * k);
      const gap = z.noteCalm + (z.noteHunted - z.noteCalm) * k;
      this.nextNoteAt += gap * (0.6 + Math.random() * 0.8);
    }
    // A low, muffled pulse under the music while something hunts you.
    while (this.nextPulseAt < until) {
      if (k > 0.3) this.pulseNote(z, this.nextPulseAt, (k - 0.3) / 0.7);
      this.nextPulseAt += 0.75 - 0.3 * k;
    }
  }

  private padChord(z: ZoneMusic, chord: number, t: number, length: number): void {
    const ctx = this.ctx as Ctx;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.009, t + 3);
    env.gain.setValueAtTime(0.009, t + length - 3);
    env.gain.linearRampToValueAtTime(0, t + length);
    env.connect(this.padFilter as BiquadFilterNode);
    for (const v of z.voicing) {
      const f = semis(z.root, chord + v);
      for (const detune of [-5, 5]) {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.value = f;
        o.detune.value = detune;
        o.connect(env);
        o.start(t);
        o.stop(t + length + 0.05);
      }
    }
  }

  private bellNote(z: ZoneMusic, t: number, level: number): void {
    const ctx = this.ctx as Ctx;
    let i = Math.floor(Math.random() * z.scale.length);
    if (i === this.lastNote) i = (i + 1 + Math.floor(Math.random() * 2)) % z.scale.length;
    this.lastNote = i;
    const f = semis(z.root * 2, z.scale[i] ?? 0);
    const pan = Math.random() * 1.2 - 0.6;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.022 * level, t + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0005, t + 3);
    env.connect(p).connect(this.music as GainNode);
    const send = ctx.createGain();
    send.gain.value = 0.7;
    p.connect(send).connect(this.reverbSend as GainNode);
    for (const [ratio, v] of z.bell) {
      const o = ctx.createOscillator();
      o.frequency.value = f * ratio;
      const g = ctx.createGain();
      g.gain.value = v;
      o.connect(g).connect(env);
      o.start(t);
      o.stop(t + 3.05);
    }
  }

  private pulseNote(z: ZoneMusic, t: number, level: number): void {
    const ctx = this.ctx as Ctx;
    const chord = z.chords[(this.chordIndex + z.chords.length - 1) % z.chords.length] ?? 0;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = semis(z.root, chord);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 700;
    f.Q.value = 3;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.045 * level, t + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0005, t + 0.35);
    o.connect(f)
      .connect(env)
      .connect(this.music as GainNode);
    o.start(t);
    o.stop(t + 0.4);
  }

  /** A distant water drip somewhere in the cave. */
  private drip(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const pan = Math.random() * 1.6 - 0.8;
    const f = 900 + Math.random() * 900;
    const dest = this.out(pan, 0.05 + Math.random() * 0.05, 0, this.music);
    this.tone(dest, 'sine', f, f * 1.9, t, 0.07, 0.7, 0.002);
  }

  // Sound effects -----------------------------------------------------------------------------

  /** The echo pulse: tap = crisp ping, full charge = deep sonar boom. */
  ping(charge: number, first = false): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + 0.005;
    const c = clamp01(charge);
    const dry = this.out(0, 1, 0.5 + 0.4 * c);
    const echo = ctx.createGain();
    echo.gain.value = 0.55;
    dry.connect(echo).connect(this.echoDelay as DelayNode);

    const f0 = 1750 - 900 * c;
    this.tone(dry, 'sine', f0, f0 * 0.66, t, 0.32 + 0.6 * c, 0.42);
    this.tone(dry, 'sine', f0 * 2.01, f0 * 1.3, t, 0.12, 0.08);
    this.burst(dry, 'highpass', 3200, 0.7, t, 0.018, 0.25);
    if (c > 0.35 || first) {
      // Sub thump and a whoosh for the big ping.
      const k = first ? 1 : c;
      this.tone(dry, 'sine', 80, 38, t, 0.7, 0.55 * k, 0.01);
      this.burst(dry, 'bandpass', 500, 1.2, t, 0.6, 0.12 * k, 2400);
    }
    if (first) {
      // The first ping of a level: a shimmering cascade on top.
      [1, 1.5, 2, 3].forEach((m, i) =>
        this.tone(dry, 'sine', 660 * m, 640 * m, t + 0.15 + i * 0.11, 1.4, 0.05),
      );
    }
  }

  /**
   * Echo returns: soft ticks as the ring reaches walls, panned towards them and lower when
   * further away. `hits` are (delay s, x, y, strength 0..1).
   */
  echoes(hits: readonly { delay: number; x: number; y: number; strength: number }[]): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const h of hits) {
      const s = this.spatial(h.x, h.y);
      const d = Math.hypot(h.x - this.listenerX, h.y - this.listenerY);
      const dest = this.out(s.pan, 0.12 * h.strength, 0.6);
      this.tone(dest, 'sine', 2600 - d * 150, 2100 - d * 140, t + h.delay, 0.07, 0.6);
    }
  }

  chargeStart(): void {
    const ctx = this.ready();
    if (!ctx || this.chargeOsc) return;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 220;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    g.gain.exponentialRampToValueAtTime(0.04, ctx.currentTime + 0.08);
    osc
      .connect(f)
      .connect(g)
      .connect(this.sfx as GainNode);
    osc.start();
    this.chargeOsc = osc;
    this.chargeGain = g;
  }

  chargeUpdate(charge: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.chargeOsc || !this.chargeGain) return;
    const c = clamp01(charge);
    this.chargeOsc.frequency.setTargetAtTime(220 + 440 * c, ctx.currentTime, 0.03);
    this.chargeGain.gain.setTargetAtTime(0.03 + 0.05 * c, ctx.currentTime, 0.05);
  }

  chargeStop(): void {
    const ctx = this.ctx;
    if (!ctx || !this.chargeOsc || !this.chargeGain) return;
    this.chargeGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.02);
    this.chargeOsc.stop(ctx.currentTime + 0.1);
    this.chargeOsc = null;
    this.chargeGain = null;
  }

  playerStep(pace: 'sneak' | 'walk' | 'run', water = false): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.stepFlip = !this.stepFlip;
    if (water) {
      this.splash(this.out(this.stepFlip ? -0.08 : 0.08, 1, 0.3), t, pace === 'run' ? 1.3 : 1);
      return;
    }
    const [freq, gain] = pace === 'sneak' ? [700, 1] : pace === 'walk' ? [1000, 2.2] : [1500, 4];
    const dest = this.out(this.stepFlip ? -0.08 : 0.08, 1, 0.1);
    const f = freq * (this.stepFlip ? 1 : 0.88);
    // A soft scuff (body) and a small grit click (what a phone speaker carries best).
    this.burst(dest, 'lowpass', f, 0.8, t, pace === 'run' ? 0.11 : 0.085, gain);
    this.burst(dest, 'bandpass', 2200, 1.5, t, 0.025, gain * 0.35);
  }

  /** A splash: water underfoot is loud (spec 5). */
  private splash(dest: AudioNode, t: number, k: number): void {
    this.burst(dest, 'bandpass', 1300, 0.9, t, 0.16, 2.4 * k, 700);
    this.burst(dest, 'highpass', 3500, 0.7, t + 0.02, 0.12, 0.5 * k);
    this.tone(dest, 'sine', 520, 900, t + 0.03, 0.06, 0.15 * k);
  }

  /**
   * A creature's footstep. Each kind sounds different (spec 4): the Listener pads, a rushing
   * Sleeper scrabbles, the Stalker drags, the Mimic's steps have a faint metallic ring.
   */
  creatureStep(
    x: number,
    y: number,
    alerted: boolean,
    kind: 'listener' | 'sleeper' | 'stalker' | 'mimic' = 'listener',
    water = false,
  ): void {
    const ctx = this.ready();
    if (!ctx) return;
    const s = this.spatial(x, y);
    if (s.gain < 0.03) return;
    const t = ctx.currentTime;
    const dest = this.out(s.pan, s.gain * (alerted ? 1.5 : 1), 0.4);
    if (water) this.splash(dest, t, 0.8);
    switch (kind) {
      case 'sleeper':
        this.burst(dest, 'lowpass', 900, 1, t, 0.06, 3);
        this.burst(dest, 'lowpass', 800, 1, t + 0.07, 0.06, 2.6);
        this.tone(dest, 'triangle', 240, 150, t, 0.06, 0.8);
        break;
      case 'stalker':
        // A slow drag across the floor.
        this.burst(dest, 'bandpass', 420, 2, t, 0.22, 3.6, 950);
        this.tone(dest, 'triangle', 180, 120, t, 0.1, 0.6);
        break;
      default:
        this.burst(dest, 'lowpass', 650, 1, t, 0.12, 3.2);
        this.tone(dest, 'sine', 95, 60, t, 0.12, 0.3);
        this.tone(dest, 'triangle', 210, 140, t, 0.08, 0.9);
        if (kind === 'mimic') this.tone(dest, 'sine', 1240, 1180, t, 0.18, 0.05);
    }
  }

  /** A Sleeper breathing in its sleep: a slow, low hiss you can follow by ear. */
  sleeperBreath(x: number, y: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const s = this.spatial(x, y);
    if (s.gain < 0.03) return;
    const t = ctx.currentTime;
    const dest = this.out(s.pan, s.gain, 0.3);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(420, t);
    f.frequency.linearRampToValueAtTime(700, t + 0.7);
    f.frequency.linearRampToValueAtTime(380, t + 1.5);
    f.Q.value = 1.4;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.4, t + 0.7);
    env.gain.linearRampToValueAtTime(0.0001, t + 1.5);
    src.connect(f).connect(env).connect(dest);
    src.start(t, 0.3);
    src.stop(t + 1.6);
    this.tone(dest, 'sine', 92, 80, t + 0.1, 1.2, 0.1, 0.5);
  }

  /** A Sleeper woke: a short, rising shriek. */
  sleeperWake(x: number, y: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const s = this.spatial(x, y);
    const t = ctx.currentTime;
    const dest = this.out(s.pan, Math.max(0.35, s.gain), 0.6);
    this.tone(dest, 'sawtooth', 520, 1500, t, 0.3, 0.5, 0.02);
    this.tone(dest, 'sawtooth', 535, 1450, t, 0.3, 0.4, 0.02);
    this.burst(dest, 'bandpass', 1800, 3, t, 0.3, 3, 3200);
  }

  /** "It heard you": two dry clicks and a low growl from the creature's direction. */
  creatureAlert(x: number, y: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const s = this.spatial(x, y);
    const t = ctx.currentTime;
    const dest = this.out(s.pan, Math.max(0.25, s.gain), 0.5);
    this.burst(dest, 'bandpass', 2600, 6, t, 0.03, 0.5);
    this.burst(dest, 'bandpass', 2300, 6, t + 0.07, 0.03, 0.4);
    this.tone(dest, 'sawtooth', 62, 48, t + 0.05, 0.55, 0.13, 0.08);
  }

  /** A pulse caught a creature: an uneasy low beating tone from its direction. */
  creatureRevealed(x: number, y: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const s = this.spatial(x, y);
    const t = ctx.currentTime;
    const dest = this.out(s.pan, Math.max(0.3, s.gain), 0.6);
    this.tone(dest, 'sine', 116, 110, t, 0.7, 0.16, 0.02);
    this.tone(dest, 'sine', 123, 117, t, 0.7, 0.12, 0.02);
  }

  /** One heartbeat: "lub-dub", louder with intensity 0..1. Audible on phone speakers too. */
  heartbeat(intensity: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const k = 0.4 + 0.6 * clamp01(intensity);
    const dest = this.out(0, k, 0);
    for (const [at, level] of [
      [0, 1],
      [0.19, 0.65],
    ] as const) {
      // Deep body (headphones) + a muffled knock with energy around 150-400 Hz (speakers).
      this.tone(dest, 'sine', 62, 42, t + at, 0.16, 0.7 * level, 0.008);
      this.tone(dest, 'triangle', 150, 90, t + at, 0.11, 1.6 * level, 0.004);
      this.tone(dest, 'sine', 300, 180, t + at, 0.07, 0.6 * level, 0.003);
      this.burst(dest, 'lowpass', 500, 1.2, t + at, 0.1, 4.5 * level);
    }
  }

  caught(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = this.out(0, 1, 0.5);
    this.burst(dest, 'bandpass', 3200, 0.8, t, 0.55, 2.8, 250);
    this.tone(dest, 'sawtooth', 240, 38, t, 0.7, 0.9, 0.005);
    this.tone(dest, 'square', 2300, 1500, t, 0.28, 0.1);
  }

  escaped(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = this.out(0, 1, 0.8);
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      this.tone(dest, 'sine', f, f, t + i * 0.09, 0.9, 0.12, 0.01),
    );
  }

  /** A stone leaves your hand. */
  stoneThrow(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.burst(this.out(0, 1, 0.1), 'bandpass', 700, 1.2, t, 0.22, 1.8, 2600);
  }

  /** A stone lands: a sharp clack that rings round the cave (the noise that lures creatures). */
  stoneLand(x: number, y: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const s = this.spatial(x, y);
    const t = ctx.currentTime;
    const dest = this.out(s.pan, Math.max(0.3, s.gain), 0.8);
    const echo = ctx.createGain();
    echo.gain.value = 0.4;
    dest.connect(echo).connect(this.echoDelay as DelayNode);
    this.burst(dest, 'bandpass', 1900, 4, t, 0.05, 8);
    this.burst(dest, 'bandpass', 2700, 5, t + 0.07, 0.04, 4.5);
    this.tone(dest, 'triangle', 820, 600, t, 0.06, 0.9);
  }

  pickup(kind: 'stone' | 'key' | 'firefly'): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = this.out(0, 1, 0.4);
    if (kind === 'stone') {
      this.burst(dest, 'bandpass', 2400, 5, t, 0.03, 5);
      this.burst(dest, 'bandpass', 1800, 5, t + 0.06, 0.03, 3.6);
    } else if (kind === 'key') {
      [1800, 2400, 3100].forEach((f, i) =>
        this.tone(dest, 'triangle', f, f * 0.98, t + i * 0.05, 0.25, 0.1),
      );
    } else {
      this.tone(dest, 'sine', 1200, 1650, t, 0.35, 0.25, 0.02);
      this.tone(dest, 'sine', 2400, 3300, t + 0.08, 0.4, 0.1, 0.02);
    }
  }

  /** A lever: a heavy metal clank, loud on purpose (spec 5). */
  lever(x: number, y: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const s = this.spatial(x, y);
    const t = ctx.currentTime;
    const dest = this.out(s.pan, Math.max(0.5, s.gain), 0.7);
    this.tone(dest, 'square', 190, 120, t, 0.16, 0.45);
    this.burst(dest, 'bandpass', 1400, 8, t, 0.3, 7.5);
    this.tone(dest, 'sine', 2950, 2900, t, 0.5, 0.2);
  }

  /** A door grinds open. */
  doorOpen(x: number, y: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const s = this.spatial(x, y);
    const t = ctx.currentTime + 0.15;
    const dest = this.out(s.pan, Math.max(0.3, s.gain), 0.6);
    this.burst(dest, 'bandpass', 300, 1.5, t, 0.9, 2.2, 900);
    this.burst(dest, 'lowpass', 500, 1, t + 0.85, 0.15, 3);
  }

  /** A key turns in a lock. */
  unlockDoor(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = this.out(0, 1, 0.3);
    this.burst(dest, 'bandpass', 3000, 6, t, 0.03, 2.8);
    this.burst(dest, 'bandpass', 1500, 6, t + 0.09, 0.05, 3.2);
  }

  /** A checkpoint beacon lights: a warm, calm chord. */
  checkpoint(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = this.out(0, 1, 0.8);
    [392, 587.33, 783.99].forEach((f, i) =>
      this.tone(dest, 'sine', f, f, t + i * 0.06, 1.3, 0.1, 0.05),
    );
  }

  /** Something lies to you: a ping from somewhere else, slightly off-key (the Mimic). */
  fakePing(x: number, y: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const s = this.spatial(x, y);
    const t = ctx.currentTime;
    const dest = this.out(s.pan, Math.max(0.5, s.gain), 0.8);
    this.tone(dest, 'sine', 1640, 1080, t, 0.4, 0.8);
    this.tone(dest, 'sine', 1700, 1120, t, 0.4, 0.3);
    this.burst(dest, 'highpass', 3200, 0.7, t, 0.018, 0.2);
  }

  /** The exit's call: a soft bell every few seconds. The Mimic imitates it (spec 4). */
  exitCall(x: number, y: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const s = this.spatial(x, y);
    if (s.gain < 0.02) return;
    const t = ctx.currentTime;
    const dest = this.out(s.pan, s.gain, 0.9);
    this.tone(dest, 'sine', 880, 878, t, 1.4, 0.18, 0.01);
    this.tone(dest, 'sine', 1320, 1318, t, 1.0, 0.08, 0.01);
    this.tone(dest, 'sine', 1760, 1755, t, 0.7, 0.05, 0.01);
  }

  /** The rising flood: a roar that grows as the water gets closer (0 = none). */
  setFlood(level: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const k = clamp01(level);
    if (!this.flood) {
      if (k === 0 || !this.ready()) return;
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 600;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src
        .connect(filter)
        .connect(gain)
        .connect(this.sfx as GainNode);
      src.start();
      this.flood = { gain, filter };
    }
    const now = ctx.currentTime;
    this.flood.gain.gain.setTargetAtTime(0.3 * k, now, 0.2);
    this.flood.filter.frequency.setTargetAtTime(500 + 1500 * k, now, 0.2);
  }

  /** A steady hum made of `partials` ([Hz, level]), faded to `level` (0..1) and panned. */
  private setHum(
    key: string,
    partials: readonly (readonly [number, number])[],
    max: number,
    level: number,
    pan: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const k = clamp01(level);
    let hum = this.hums.get(key);
    if (!hum) {
      if (k === 0 || !this.ready()) return;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const p = ctx.createStereoPanner();
      gain.connect(p).connect(this.sfx as GainNode);
      for (const [f, v] of partials) {
        const o = ctx.createOscillator();
        o.frequency.value = f;
        const g = ctx.createGain();
        g.gain.value = v;
        o.connect(g).connect(gain);
        o.start();
      }
      hum = { gain, pan: p };
      this.hums.set(key, hum);
    }
    const now = ctx.currentTime;
    hum.gain.gain.setTargetAtTime(max * k, now, 0.15);
    hum.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.1);
  }

  /** A firefly's faint hum when you are near one (0 = none; pan -1..1). */
  setFireflyHum(level: number, pan: number): void {
    this.setHum(
      'firefly',
      [
        [1180, 0.5],
        [1187, 0.5],
        [2365, 0.2],
      ],
      0.02,
      level,
      pan,
    );
  }

  /** The exit's warm hum as you get close (spec 8; 0 = none; pan -1..1). */
  setExitHum(level: number, pan: number): void {
    this.setHum(
      'exit',
      [
        [392, 0.5],
        [393.5, 0.4],
        [587.3, 0.35],
        [784, 0.15],
      ],
      0.035,
      level,
      pan,
    );
  }

  /** A star lands on the level-complete screen: rising bell notes, brighter for each star. */
  star(index: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const f = [784, 988, 1175][index] ?? 1175;
    const dest = this.out(0, 1, 0.45);
    this.tone(dest, 'sine', f, f, t, 0.6, 0.26, 0.005);
    this.tone(dest, 'triangle', f * 2, f * 2, t, 0.35, 0.08, 0.005);
    this.burst(dest, 'highpass', 4000, 0.7, t, 0.12, 0.05, 9000);
  }

  /** You slip into a hiding alcove: a soft hush. */
  hide(): void {
    const ctx = this.ready();
    if (!ctx) return;
    this.burst(this.out(0, 1, 0.2), 'highpass', 2500, 0.7, ctx.currentTime, 0.3, 0.25, 5000);
  }

  /** The cooldown isn't over yet: a dull, muted tick. */
  denied(): void {
    const ctx = this.ready();
    if (!ctx) return;
    this.tone(this.out(0, 1), 'sine', 180, 150, ctx.currentTime, 0.06, 0.12);
  }
}

export const audio = new AudioEngine();
