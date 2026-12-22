/**
 * Echo's audio engine (spec 8). Every sound is synthesised with the Web Audio API, so there are no
 * audio files to license or download. Sounds placed in the world are panned left/right and quieter
 * with distance from the listener (the player), so headphone players can locate threats by ear.
 *
 * All methods are safe to call before the engine is unlocked or when audio is unavailable.
 */

type Ctx = AudioContext;

interface Spatial {
  readonly pan: number;
  readonly gain: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

class AudioEngine {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private echoDelay: DelayNode | null = null;
  private noise: AudioBuffer | null = null;
  private droneGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private droneTension: GainNode | null = null;
  private chargeOsc: OscillatorNode | null = null;
  private chargeGain: GainNode | null = null;
  private listenerX = 0;
  private listenerY = 0;
  private muted = false;
  private stepFlip = false;

  /** Must be called from a user gesture (tap) the first time: browsers start audio suspended. */
  unlock(): void {
    try {
      if (!this.ctx) this.build();
      if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  /** Pause all audio (app in background). */
  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** Mute everything (sound setting off, or the phone is on silent). */
  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx)
      this.master.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.05);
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
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.9;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    master.connect(limiter).connect(ctx.destination);
    this.master = master;

    this.sfx = ctx.createGain();
    this.sfx.connect(master);

    // A cave: long, dark reverb.
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(2.8, 2.6);
    const reverbOut = ctx.createGain();
    reverbOut.gain.value = 0.55;
    this.reverb.connect(reverbOut).connect(master);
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
    tone.connect(master);
    this.echoDelay = delay;

    this.noise = this.makeNoise(1.5);
    this.startDrone();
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
  private out(pan: number, gain: number, reverb = 0): GainNode {
    const ctx = this.ctx as Ctx;
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(this.sfx as GainNode);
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
    return this.ctx && this.ctx.state === 'running' && !this.muted ? this.ctx : null;
  }

  // Ambience ----------------------------------------------------------------------------------

  /** Low cave drone; `setTension` makes it darker and louder when a creature hunts. */
  private startDrone(): void {
    const ctx = this.ctx as Ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    const gain = ctx.createGain();
    gain.gain.value = 0.05;
    filter.connect(gain).connect(this.master as GainNode);
    for (const [type, f, detune] of [
      ['sine', 55, 0],
      ['triangle', 82.4, 6],
      ['sine', 110, -4],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = detune;
      o.connect(filter);
      o.start();
    }
    // Slow breathing.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.018;
    lfo.connect(lfoGain).connect(gain.gain);
    lfo.start();
    // A dissonant voice that fades in with tension.
    const tension = ctx.createGain();
    tension.gain.value = 0;
    const t1 = ctx.createOscillator();
    t1.type = 'sawtooth';
    t1.frequency.value = 58.3;
    const tf = ctx.createBiquadFilter();
    tf.type = 'lowpass';
    tf.frequency.value = 260;
    t1.connect(tf)
      .connect(tension)
      .connect(this.master as GainNode);
    t1.start();
    this.droneGain = gain;
    this.droneFilter = filter;
    this.droneTension = tension;
  }

  /** 0 = calm, 1 = something is right behind you. */
  setTension(t: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.droneFilter || !this.droneTension || !this.droneGain) return;
    const k = clamp01(t);
    const now = ctx.currentTime;
    this.droneFilter.frequency.setTargetAtTime(180 + 420 * k, now, 0.4);
    this.droneTension.gain.setTargetAtTime(0.05 * k, now, 0.4);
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

  playerStep(pace: 'sneak' | 'walk' | 'run'): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.stepFlip = !this.stepFlip;
    const [freq, gain] =
      pace === 'sneak' ? [500, 0.05] : pace === 'walk' ? [850, 0.11] : [1300, 0.2];
    const dest = this.out(this.stepFlip ? -0.08 : 0.08, 1, 0.1);
    this.burst(
      dest,
      'lowpass',
      freq * (this.stepFlip ? 1 : 0.88),
      0.8,
      t,
      0.05 + (pace === 'run' ? 0.03 : 0),
      gain,
    );
  }

  creatureStep(x: number, y: number, alerted: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const s = this.spatial(x, y);
    if (s.gain < 0.03) return;
    const t = ctx.currentTime;
    const dest = this.out(s.pan, s.gain * (alerted ? 1.5 : 1), 0.4);
    this.burst(dest, 'lowpass', 280, 1, t, 0.09, 0.32);
    this.tone(dest, 'sine', 95, 60, t, 0.12, 0.25);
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

  /** One heartbeat: "lub-dub", louder with intensity 0..1. */
  heartbeat(intensity: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const k = 0.35 + 0.65 * clamp01(intensity);
    const dest = this.out(0, k, 0);
    this.tone(dest, 'sine', 62, 42, t, 0.16, 0.7, 0.008);
    this.tone(dest, 'sine', 55, 38, t + 0.19, 0.13, 0.45, 0.008);
  }

  caught(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = this.out(0, 1, 0.5);
    this.burst(dest, 'bandpass', 3200, 0.8, t, 0.55, 0.55, 250);
    this.tone(dest, 'sawtooth', 240, 38, t, 0.7, 0.32, 0.005);
    this.tone(dest, 'square', 2300, 1500, t, 0.28, 0.07);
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

  /** The cooldown isn't over yet: a dull, muted tick. */
  denied(): void {
    const ctx = this.ready();
    if (!ctx) return;
    this.tone(this.out(0, 1), 'sine', 180, 150, ctx.currentTime, 0.06, 0.12);
  }
}

export const audio = new AudioEngine();
