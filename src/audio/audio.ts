import { EIGHTH, TUNE_EIGHTHS, tuneAt } from '../world/hub/tune';
/**
 * Sound of the sea, synthesized live with the Web Audio API: an adaptive folk score
 * (dulcimer, whistle, fiddle, pads, glass bells, frame drum and a quiet chip lead)
 * plus waves, wind, creaks, gulls and distant whales. No audio files to load.
 *
 * The score plays a cue, then rests for a minute or two so the sea can be heard.
 * Sunrise and sunset get their own cues.
 */

type Phase = 'dawn' | 'day' | 'dusk' | 'night';

interface Cue {
  name: string;
  bars: number;
  layers: Set<string>;
  tempo: number; // multiplier on the base tempo
  lead: 'whistle' | 'fiddle' | 'glass' | 'none';
  phrase: number;
}

const NOTE: Record<string, number> = {};
{
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  for (let o = 1; o <= 6; o++) for (let i = 0; i < 12; i++) NOTE[names[i] + o] = 440 * Math.pow(2, (o * 12 + i - 57) / 12);
}

// 8-bar theme in D mixolydian, 6/8. Each entry: [note, eighths]. "Raise the Sails".
const THEME: [string, number][][] = [
  [['D4', 3], ['A4', 3]],
  [['A4', 2], ['B4', 1], ['A4', 2], ['G4', 1]],
  [['F#4', 3], ['E4', 2], ['D4', 1]],
  [['E4', 6]],
  [['D4', 3], ['A4', 3]],
  [['C5', 2], ['B4', 1], ['A4', 2], ['G4', 1]],
  [['F#4', 2], ['G4', 1], ['E4', 3]],
  [['D4', 6]],
];
const THEME_B: [string, number][][] = [
  [['A4', 3], ['D5', 3]],
  [['C5', 2], ['B4', 1], ['A4', 3]],
  [['G4', 2], ['A4', 1], ['B4', 2], ['G4', 1]],
  [['A4', 6]],
  [['F#4', 2], ['G4', 1], ['A4', 2], ['D5', 1]],
  [['C5', 3], ['A4', 3]],
  [['G4', 2], ['F#4', 1], ['E4', 3]],
  [['D4', 6]],
];
// Chords per bar: root and arpeggio tones.
const CHORDS: { root: string; tones: string[] }[] = [
  { root: 'D2', tones: ['D3', 'A3', 'D4', 'F#4'] },
  { root: 'C2', tones: ['C3', 'G3', 'C4', 'E4'] },
  { root: 'G2', tones: ['G2', 'D3', 'G3', 'B3'] },
  { root: 'A2', tones: ['A2', 'E3', 'A3', 'C4'] },
  { root: 'D2', tones: ['D3', 'A3', 'D4', 'F#4'] },
  { root: 'C2', tones: ['C3', 'G3', 'C4', 'E4'] },
  { root: 'E2', tones: ['E3', 'B3', 'E4', 'G4'] },
  { root: 'D2', tones: ['D3', 'A3', 'D4', 'F#4'] },
];
const ARP = [0, 1, 2, 3, 2, 1];

export class SeaAudio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  /** Where instruments play into while the tavern bard is being scheduled. */
  private dest: AudioNode | null = null;
  private tavernBus: GainNode | null = null;
  private tavernLp: BiquadFilterNode | null = null;
  private tavernNext = -1;
  /** How much the sea's own music gives way to the bard (0..1). */
  private duck = 0;
  private ambBus!: GainNode;
  private reverb!: ConvolverNode;
  private reverbSend!: GainNode;
  private lowpass!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private waveGain!: GainNode;
  private waveFilter!: BiquadFilterNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private surfGain!: GainNode;
  private timer = 0;
  private cue: Cue | null = null;
  private bar = 0;
  private nextBar = 0;
  private restUntil = 0;
  private phase: Phase = 'dawn';
  private crew = 1;
  private lastSunY = 0;
  private pendingSpecial: 'sunrise' | 'sunset' | null = null;
  private muted = false;
  private nextCreak = 0;
  private nextGull = 0;
  private nextWhale = 0;
  private onShip = true;
  volume = 0.8;

  /** Must be called from a user gesture. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.frequency.value = 14000;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3;
    this.master.connect(this.lowpass).connect(comp).connect(ctx.destination);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.55;
    this.musicBus.connect(this.master);
    this.ambBus = ctx.createGain();
    this.ambBus.gain.value = 0.7;
    this.ambBus.connect(this.master);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(4.2, 2.6);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.55;
    this.reverbSend.connect(this.reverb).connect(this.master);

    this.noise = this.makeNoise(4);
    this.startAmbience();
    this.nextBar = ctx.currentTime + 1.5;
    this.restUntil = 0;
    this.timer = window.setInterval(() => this.schedule(), 60);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.2);
    return this.muted;
  }

  private impulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  private makeNoise(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    // Pink-ish noise (Paul Kellet's filter).
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
    return buf;
  }

  private noiseSource(): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.loopStart = Math.random();
    return src;
  }

  private startAmbience() {
    const ctx = this.ctx!;
    // Waves: band-passed noise breathing with the swell.
    const w = this.noiseSource();
    this.waveFilter = ctx.createBiquadFilter();
    this.waveFilter.type = 'lowpass';
    this.waveFilter.frequency.value = 700;
    this.waveGain = ctx.createGain();
    this.waveGain.gain.value = 0.5;
    w.connect(this.waveFilter).connect(this.waveGain).connect(this.ambBus);
    w.start();
    // Surf hiss near land.
    const s = this.noiseSource();
    const sf = ctx.createBiquadFilter();
    sf.type = 'highpass';
    sf.frequency.value = 1800;
    this.surfGain = ctx.createGain();
    this.surfGain.gain.value = 0;
    s.connect(sf).connect(this.surfGain).connect(this.ambBus);
    s.start();
    // Wind.
    const wi = this.noiseSource();
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 900;
    this.windFilter.Q.value = 0.9;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.12;
    wi.connect(this.windFilter).connect(this.windGain).connect(this.ambBus);
    wi.start();
  }

  /** Called every frame with the state of the world. */
  update(o: { sunY: number; phaseName: string; swell: number; wind: number; speed: number; crew: number; underwater: boolean; onShip: boolean; nearLand: number; time: number }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    this.crew = o.crew;
    this.onShip = o.onShip;
    // Phase from the sky.
    const n = o.phaseName;
    this.phase = n === 'Sunrise' || n === 'Blue hour' || n === 'Golden morning' ? 'dawn'
      : n === 'Noon' ? 'day'
      : n === 'Golden hour' || n === 'Sunset' || n === 'Dusk' ? 'dusk' : 'night';
    // Special moments.
    if (this.lastSunY < 0.01 && o.sunY >= 0.01) this.pendingSpecial = 'sunrise';
    if (this.lastSunY > 0.05 && o.sunY <= 0.05) this.pendingSpecial = 'sunset';
    this.lastSunY = o.sunY;

    const swell = 0.5 + 0.5 * Math.sin(o.time * 0.55) * Math.sin(o.time * 0.21 + 1);
    this.waveGain.gain.setTargetAtTime((0.22 + 0.3 * swell) * (0.6 + 0.4 * o.swell) + Math.min(0.25, o.speed * 0.02), t, 0.3);
    this.waveFilter.frequency.setTargetAtTime(380 + swell * 600 + o.speed * 30, t, 0.3);
    this.windGain.gain.setTargetAtTime(0.05 + o.wind * 0.12 + Math.min(0.08, o.speed * 0.006), t, 0.5);
    this.windFilter.frequency.setTargetAtTime(600 + o.wind * 500 + Math.sin(o.time * 0.3) * 200, t, 0.5);
    this.surfGain.gain.setTargetAtTime(o.nearLand * 0.18 * (0.4 + 0.6 * swell), t, 0.4);
    this.lowpass.frequency.setTargetAtTime(o.underwater ? 550 : 14000, t, 0.08);
    this.musicBus.gain.setTargetAtTime((o.underwater ? 0.35 : 0.55) * (1 - this.duck * 0.85), t, 0.2);

    // One-shots.
    if (t > this.nextCreak && this.onShip) {
      this.creak(t);
      this.nextCreak = t + 2.5 + Math.random() * 6;
    }
    if (t > this.nextGull && (this.phase === 'day' || this.phase === 'dawn') && o.nearLand > 0.15) {
      this.gull(t);
      this.nextGull = t + 4 + Math.random() * 12;
    }
    if (t > this.nextWhale && this.phase === 'night') {
      if (this.nextWhale > 0) this.whale(t);
      this.nextWhale = t + 50 + Math.random() * 80;
    }
  }

  // ───────────────────────── music ─────────────────────────

  private chooseCue(): Cue {
    const special = this.pendingSpecial;
    this.pendingSpecial = null;
    if (special === 'sunrise') return { name: 'sunrise', bars: 16, layers: new Set(['arp', 'pad', 'bass', 'swell']), tempo: 0.92, lead: 'whistle', phrase: 0 };
    if (special === 'sunset') return { name: 'sunset', bars: 8, layers: new Set(['pad']), tempo: 0.7, lead: 'fiddle', phrase: 0 };
    const extra = this.crew > 1;
    switch (this.phase) {
      case 'dawn': return { name: 'dawn', bars: 16, layers: new Set(['arp', 'pad', ...(extra ? ['bass'] : [])]), tempo: 0.95, lead: 'whistle', phrase: Math.random() < 0.5 ? 0 : 1 };
      case 'day': return { name: 'day', bars: 16, layers: new Set(['arp', 'bass', 'drum', 'chip', ...(extra ? ['pad'] : [])]), tempo: 1, lead: Math.random() < 0.5 ? 'fiddle' : 'whistle', phrase: Math.random() < 0.5 ? 0 : 1 };
      case 'dusk': return { name: 'dusk', bars: 16, layers: new Set(['pad', 'bass', ...(extra ? ['arp'] : [])]), tempo: 0.82, lead: 'fiddle', phrase: 0 };
      default: return { name: 'night', bars: 16, layers: new Set(['pad', 'glassArp', ...(extra ? ['bass'] : [])]), tempo: 0.75, lead: Math.random() < 0.4 ? 'whistle' : 'glass', phrase: 1 };
    }
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx) return;
    const ahead = ctx.currentTime + 0.5;
    // A sunrise or sunset interrupts a rest.
    if (!this.cue && this.pendingSpecial && this.nextBar > ahead) this.nextBar = ctx.currentTime + 0.2;
    while (this.nextBar < ahead) {
      if (!this.cue) {
        this.cue = this.chooseCue();
        this.bar = 0;
        this.nextBar = Math.max(this.nextBar, ctx.currentTime + 0.1);
      }
      const eighth = 0.29 / this.cue.tempo;
      this.playBar(this.cue, this.bar, this.nextBar, eighth);
      this.nextBar += eighth * 6;
      this.bar++;
      if (this.bar >= this.cue.bars) {
        this.cue = null;
        this.restUntil = this.nextBar + 50 + Math.random() * 60;
        this.nextBar = this.restUntil;
      }
    }
  }

  private playBar(cue: Cue, bar: number, t0: number, e: number) {
    const i = bar % 8;
    const chord = CHORDS[i];
    const theme = (cue.phrase === 0 ? (bar < 8 ? THEME : THEME_B) : (bar < 8 ? THEME_B : THEME))[i];
    const L = cue.layers;
    const intro = cue.name === 'sunrise' && bar < 4;

    if (L.has('arp') && !intro) {
      for (let k = 0; k < 6; k++) {
        if (cue.name === 'dawn' && k % 2) continue;
        this.pluck(NOTE[chord.tones[ARP[k]]], t0 + k * e, k === 0 ? 0.16 : 0.1);
      }
    }
    if (L.has('glassArp')) {
      for (const k of [0, 2, 4]) if (Math.random() < 0.7) this.glass(NOTE[chord.tones[ARP[k]]] * 2, t0 + k * e, 0.05);
    }
    if (L.has('bass') && !intro) this.bass(NOTE[chord.root], t0, e * 5.5, 0.22);
    if (L.has('pad') || (cue.name === 'sunrise' && bar >= 4)) {
      const swell = cue.name === 'sunrise' && bar >= 4 && bar < 8;
      this.pad(chord.tones.slice(0, 3).map((n) => NOTE[n]), t0, e * 6, swell ? 0.07 + (bar - 4) * 0.015 : 0.05);
    }
    if (L.has('drum') && !intro) {
      this.drum(t0, 0.5);
      this.drum(t0 + 3 * e, 0.3);
      if (bar % 2) this.drum(t0 + 5 * e, 0.15);
    }

    // Lead melody.
    let t = t0;
    for (const [note, len] of theme) {
      const f = NOTE[note];
      const dur = len * e;
      const v = cue.name === 'sunset' ? 0.09 : 0.08;
      if (cue.lead === 'whistle') this.whistle(f * 2, t, dur * 0.95, v);
      else if (cue.lead === 'fiddle') this.fiddle(f, t, dur * 0.98, v);
      else if (cue.lead === 'glass') { if (len >= 2 || Math.random() < 0.5) this.glass(f * 2, t, 0.06); }
      if (L.has('chip')) this.chip(f * 2, t, dur * 0.8, 0.012);
      if (cue.name === 'sunrise' && bar >= 4) this.fiddle(f, t, dur, 0.05);
      t += dur;
    }
  }

  /**
   * The bard's fiddle in the tavern. The tune comes from the shared sea clock (see
   * world/hub/tune.ts), so everyone hears the same notes together; only how loud it is
   * depends on where you stand. level 0..1 by distance, muffle 0..1 when walls are between.
   */
  tavern(clock: number, playing: boolean, level: number, muffle: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.tavernBus) {
      this.tavernBus = ctx.createGain();
      this.tavernBus.gain.value = 0;
      this.tavernLp = ctx.createBiquadFilter();
      this.tavernLp.type = 'lowpass';
      this.tavernLp.frequency.value = 9000;
      this.tavernBus.connect(this.tavernLp).connect(this.master);
    }
    const now = ctx.currentTime;
    const on = playing && level > 0.01;
    this.tavernBus.gain.setTargetAtTime(on ? level * 0.9 : 0, now, 0.25);
    this.tavernLp!.frequency.setTargetAtTime(9000 - muffle * 8300, now, 0.2);
    this.duck = on ? Math.min(1, level * 1.4) : 0;
    if (!on) { this.tavernNext = -1; return; }
    // Schedule every eighth that falls in the next 0.35 s, by the clock.
    const first = Math.ceil(clock / EIGHTH);
    if (this.tavernNext < first || this.tavernNext > first + 8) this.tavernNext = first;
    const last = Math.floor((clock + 350) / EIGHTH);
    this.dest = this.tavernBus;
    for (let n = this.tavernNext; n <= last; n++) {
      const when = now + (n * EIGHTH - clock) / 1000;
      if (when < now - 0.01) continue;
      const tune = tuneAt(Math.floor(n / TUNE_EIGHTHS));
      const pos = ((n % TUNE_EIGHTHS) + TUNE_EIGHTHS) % TUNE_EIGHTHS;
      const note = tune.mel[pos];
      if (note > 0) {
        let len = 1;
        while (pos + len < TUNE_EIGHTHS && tune.mel[pos + len] === 0) len++;
        const dur = (len * EIGHTH) / 1000 * 0.92;
        const f = 440 * Math.pow(2, (note - 69) / 12);
        this.fiddle(f, when, dur, pos % 3 === 0 ? 0.3 : 0.22);
        // A sailor's tin whistle joins in for the B part.
        if (pos >= TUNE_EIGHTHS / 2) this.whistle(f, when, dur, 0.07);
      }
      // Stamping feet on the big beats, a bass string on the bar.
      if (pos % 3 === 0) this.drum(when, pos % 6 === 0 ? 0.32 : 0.16);
      if (pos % 6 === 0) this.bass(440 * Math.pow(2, (tune.bass[Math.floor(pos / 6)] - 69) / 12), when, 0.9, 0.22);
    }
    this.dest = null;
    this.tavernNext = last + 1;
  }

  private out(node: AudioNode, pan: number, send: number) {
    const ctx = this.ctx!;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    node.connect(p);
    p.connect(this.dest ?? this.musicBus);
    const s = ctx.createGain();
    s.gain.value = send;
    p.connect(s).connect(this.reverbSend);
  }

  private env(g: GainNode, t: number, a: number, peak: number, dur: number, rel: number) {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + Math.max(a, dur - rel));
    g.gain.linearRampToValueAtTime(0, t + dur + rel);
  }

  private pluck(f: number, t: number, v: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 1.6);
    for (const [mul, type, amp] of [[1, 'triangle', 1], [2.003, 'sine', 0.35], [3.01, 'sine', 0.12]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f * mul;
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + 1.7);
    }
    this.out(g, (Math.random() - 0.5) * 0.5, 0.35);
  }

  private whistle(f: number, t: number, dur: number, v: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.3;
    const vg = ctx.createGain();
    vg.gain.setValueAtTime(0, t);
    vg.gain.linearRampToValueAtTime(f * 0.008, t + Math.min(0.4, dur));
    vib.connect(vg).connect(o.frequency);
    const g = ctx.createGain();
    this.env(g, t, 0.06, v, dur, 0.12);
    o.connect(g);
    // Breath.
    const b = this.noiseSource();
    const bf = ctx.createBiquadFilter();
    bf.type = 'bandpass';
    bf.frequency.value = f;
    bf.Q.value = 6;
    const bg = ctx.createGain();
    this.env(bg, t, 0.03, v * 0.6, dur, 0.1);
    b.connect(bf).connect(bg);
    this.out(g, -0.15, 0.6);
    this.out(bg, -0.15, 0.6);
    o.start(t); vib.start(t); b.start(t);
    const end = t + dur + 0.3;
    o.stop(end); vib.stop(end); b.stop(end);
  }

  private fiddle(f: number, t: number, dur: number, v: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.8;
    const vg = ctx.createGain();
    vg.gain.setValueAtTime(0, t);
    vg.gain.linearRampToValueAtTime(f * 0.006, t + Math.min(0.5, dur));
    vib.connect(vg).connect(o.frequency);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.min(3200, f * 5);
    lp.Q.value = 1.2;
    const body = ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = 900;
    body.gain.value = 5;
    const g = ctx.createGain();
    this.env(g, t, 0.14, v * 0.55, dur, 0.18);
    o.connect(lp).connect(body).connect(g);
    this.out(g, 0.2, 0.7);
    o.start(t); vib.start(t);
    o.stop(t + dur + 0.4); vib.stop(t + dur + 0.4);
  }

  private pad(freqs: number[], t: number, dur: number, v: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    this.env(g, t, Math.min(1.4, dur * 0.4), v, dur, 1.6);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    lp.connect(g);
    for (const f of freqs) {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = det;
        const og = ctx.createGain();
        og.gain.value = 0.18;
        o.connect(og).connect(lp);
        o.start(t);
        o.stop(t + dur + 1.8);
      }
    }
    this.out(g, 0, 0.9);
  }

  private bass(f: number, t: number, dur: number, v: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const g = ctx.createGain();
    this.env(g, t, 0.08, v, dur, 0.3);
    o.connect(lp).connect(g);
    this.out(g, 0, 0.2);
    o.start(t);
    o.stop(t + dur + 0.4);
  }

  private glass(f: number, t: number, v: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 3.5);
    for (const [mul, amp] of [[1, 1], [2.76, 0.3], [5.4, 0.12]]) {
      const o = ctx.createOscillator();
      o.frequency.value = f * mul;
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + 3.6);
    }
    this.out(g, (Math.random() - 0.5) * 0.8, 1.2);
  }

  private drum(t: number, v: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(52, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    o.connect(g);
    const n = this.noiseSource();
    const nf = ctx.createBiquadFilter();
    nf.type = 'lowpass';
    nf.frequency.value = 900;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(v * 0.5, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    n.connect(nf).connect(ng);
    this.out(g, 0.05, 0.15);
    this.out(ng, 0.05, 0.15);
    o.start(t); n.start(t);
    o.stop(t + 0.5); n.stop(t + 0.1);
  }

  private chip(f: number, t: number, dur: number, v: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    const g = ctx.createGain();
    this.env(g, t, 0.01, v, dur, 0.05);
    o.connect(lp).connect(g);
    this.out(g, 0.3, 0.3);
    o.start(t);
    o.stop(t + dur + 0.1);
  }

  // ───────────────────────── ambience one-shots ─────────────────────────

  private creak(t: number) {
    const ctx = this.ctx!;
    const n = this.noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 14;
    const base = 180 + Math.random() * 260;
    f.frequency.setValueAtTime(base, t);
    f.frequency.linearRampToValueAtTime(base * (0.7 + Math.random() * 0.6), t + 0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.15);
    g.gain.linearRampToValueAtTime(0, t + 0.7);
    n.connect(f).connect(g).connect(this.ambBus);
    n.start(t);
    n.stop(t + 0.8);
  }

  private gull(t: number) {
    const ctx = this.ctx!;
    const calls = 1 + Math.floor(Math.random() * 3);
    const pan = ctx.createStereoPanner();
    pan.pan.value = (Math.random() - 0.5) * 1.6;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2500 + Math.random() * 2000;
    pan.connect(lp).connect(this.ambBus);
    const send = ctx.createGain();
    send.gain.value = 0.4;
    lp.connect(send).connect(this.reverbSend);
    for (let c = 0; c < calls; c++) {
      const s = t + c * 0.32;
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(1500, s);
      o.frequency.linearRampToValueAtTime(2300, s + 0.05);
      o.frequency.exponentialRampToValueAtTime(1100, s + 0.25);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(0.035, s + 0.03);
      g.gain.linearRampToValueAtTime(0, s + 0.26);
      o.connect(g).connect(pan);
      o.start(s);
      o.stop(s + 0.3);
    }
  }

  private whale(t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(210, t);
    o.frequency.linearRampToValueAtTime(320, t + 1.4);
    o.frequency.linearRampToValueAtTime(150, t + 3.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.8);
    g.gain.linearRampToValueAtTime(0, t + 3.8);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    o.connect(lp).connect(g);
    g.connect(this.reverbSend);
    const dry = ctx.createGain();
    dry.gain.value = 0.3;
    g.connect(dry).connect(this.ambBus);
    o.start(t);
    o.stop(t + 4);
  }

  stop() {
    window.clearInterval(this.timer);
    void this.ctx?.close();
    this.ctx = null;
  }

  // ───────────── sound effects ─────────────

  private burst(t: number, dur: number, type: BiquadFilterType, f0: number, f1: number, q: number, v: number, send = 0.2) {
    const ctx = this.ctx!;
    const src = this.noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    src.connect(f).connect(g).connect(this.ambBus);
    const sg = ctx.createGain();
    sg.gain.value = send;
    g.connect(sg).connect(this.reverbSend);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  private tone(t: number, f0: number, f1: number, dur: number, type: OscillatorType, v: number, send = 0.3) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(this.ambBus);
    const sg = ctx.createGain();
    sg.gain.value = send;
    g.connect(sg).connect(this.reverbSend);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** One-shot sounds for play. */
  /**
   * A murmured phrase in no language at all. A soft buzzing voice (with a little breath
   * in it) runs through three formant filters that glide from vowel to vowel; the pitch
   * glides too, with vibrato and a slow wobble, drifting down through the phrase and
   * lifting at the end of a question. Consonants are pops, hisses and hums. `pan` is -1
   * (left) to 1 (right), `level` 0..1, `muffle` 0..1 (distance or walls). Returns how long
   * the phrase lasts, in seconds.
   */
  murmur(voice: { pitch: number; formant: number; pace: number }, pan: number, level: number, muffle: number): number {
    const ctx = this.ctx;
    if (!ctx || this.muted || level < 0.01) return 1;
    // F1, F2, F3 for a handful of vowels (a, e, i, o, u, schwa, ae).
    const VOWELS: [number, number, number][] = [[750, 1200, 2500], [450, 1900, 2600], [320, 2250, 2900], [520, 880, 2450], [360, 800, 2300], [520, 1400, 2500], [650, 1700, 2500]];
    const fs = voice.formant;
    const t0 = ctx.currentTime + 0.03;
    const n = 3 + Math.floor(Math.random() * 7);
    const question = Math.random() < 0.3;
    const p0 = voice.pitch;

    // The voice: a buzz softened by a lowpass (as real vocal folds roll off), plus breath.
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const tilt = ctx.createBiquadFilter();
    tilt.type = 'lowpass';
    tilt.frequency.value = 1400 * fs;
    tilt.Q.value = 0.5;
    const breath = this.noiseSource();
    const breathG = ctx.createGain();
    breathG.gain.value = 0.18;
    const src = ctx.createGain();
    osc.connect(tilt).connect(src);
    breath.connect(breathG).connect(src);
    // Vibrato and a slower, wandering wobble.
    const vib = ctx.createOscillator(), vibG = ctx.createGain();
    vib.frequency.value = 4.5 + Math.random() * 1.5;
    vibG.gain.value = p0 * 0.012;
    vib.connect(vibG).connect(osc.frequency);
    const wob = ctx.createOscillator(), wobG = ctx.createGain();
    wob.frequency.value = 0.6 + Math.random() * 0.8;
    wobG.gain.value = p0 * 0.025;
    wob.connect(wobG).connect(osc.frequency);

    const amp = ctx.createGain();
    amp.gain.value = 0;
    src.connect(amp);
    const mix = ctx.createGain();
    const formants = [0, 1, 2].map((i) => {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = [5, 7, 9][i];
      const g = ctx.createGain();
      g.gain.value = [1, 0.6, 0.25][i];
      amp.connect(f).connect(g).connect(mix);
      return f;
    });
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 4200 - muffle * 3500;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    const out = ctx.createGain();
    out.gain.value = level * 0.6;
    mix.connect(lp).connect(panner).connect(out).connect(this.ambBus);
    const send = ctx.createGain();
    send.gain.value = 0.1;
    out.connect(send).connect(this.reverbSend);

    const consonant = (t: number) => {
      const kind = Math.random();
      if (kind < 0.25) return 0; // straight into the vowel
      if (kind < 0.55) { // a pop: a tiny silence, then a short burst (p, t, k)
        const ns = this.noiseSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
        bp.type = 'bandpass'; bp.frequency.value = (1200 + Math.random() * 2800) * fs; bp.Q.value = 1.2;
        g.gain.setValueAtTime(0, t + 0.03);
        g.gain.linearRampToValueAtTime(0.35, t + 0.033);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
        ns.connect(bp).connect(g).connect(lp);
        ns.start(t, Math.random() * 3); ns.stop(t + 0.08);
        amp.gain.setTargetAtTime(0, t, 0.008);
        return 0.04;
      }
      if (kind < 0.8) { // a hiss (s, sh, f)
        const ns = this.noiseSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
        hp.type = 'bandpass'; hp.frequency.value = (Math.random() < 0.5 ? 5500 : 3200) * fs; hp.Q.value = 2;
        const d = 0.05 + Math.random() * 0.04;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.16, t + d * 0.4);
        g.gain.linearRampToValueAtTime(0, t + d);
        ns.connect(hp).connect(g).connect(lp);
        ns.start(t, Math.random() * 3); ns.stop(t + d + 0.02);
        amp.gain.setTargetAtTime(0.05, t, 0.01);
        return d * 0.8;
      }
      // a hum (m, n, l): voice on, but dark and quiet
      formants[0].frequency.setTargetAtTime(260 * fs, t, 0.01);
      formants[1].frequency.setTargetAtTime(1100 * fs, t, 0.01);
      amp.gain.setTargetAtTime(0.35, t, 0.01);
      return 0.045;
    };

    osc.frequency.setValueAtTime(p0, t0);
    for (const [i, f] of formants.entries()) f.frequency.value = VOWELS[5][i] * fs;
    let t = t0;
    for (let k = 0; k < n; k++) {
      const end = k === n - 1;
      const stressed = k === 0 || Math.random() < 0.3;
      t += consonant(t);
      const dur = (0.07 + Math.random() * 0.08 + (stressed ? 0.04 : 0) + (end ? 0.08 : 0)) / voice.pace;
      const v = VOWELS[Math.floor(Math.random() * VOWELS.length)];
      for (const [i, f] of formants.entries()) f.frequency.setTargetAtTime(v[i] * fs, t, 0.035);
      // Intonation: drift down, stress lifts a syllable, the last one falls or rises.
      const along = k / Math.max(1, n - 1);
      let pitch = p0 * (1.06 - 0.16 * along) * (stressed ? 1.08 : 1) * (1 + 0.05 * (Math.random() - 0.5));
      if (end) pitch *= question ? 1.3 : 0.88;
      osc.frequency.setTargetAtTime(pitch, t, end ? 0.09 : 0.05);
      amp.gain.setTargetAtTime(stressed ? 1 : 0.7, t, 0.02);
      amp.gain.setTargetAtTime(stressed ? 0.8 : 0.55, t + dur * 0.5, 0.05);
      t += dur;
      if (!end && Math.random() < 0.22) { amp.gain.setTargetAtTime(0, t, 0.03); t += 0.08 + Math.random() * 0.1; } // a pause between words
    }
    amp.gain.setTargetAtTime(0, t, 0.05);
    const stop = t + 0.4;
    for (const o of [osc, vib, wob]) { o.start(t0); o.stop(stop); }
    breath.start(t0, Math.random() * 3);
    breath.stop(stop);
    osc.onended = () => { out.disconnect(); send.disconnect(); };
    return t - t0;
  }

  sfx(name: 'splash' | 'dive' | 'surface' | 'throw' | 'strike' | 'kill' | 'catch' | 'bite' | 'tell' | 'coin' | 'chest' | 'pearl' | 'hurt' | 'gasp' | 'buy' | 'bubble') {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + 0.01;
    const r = 0.9 + Math.random() * 0.2;
    switch (name) {
      case 'splash': this.burst(t, 0.7, 'bandpass', 1800 * r, 300, 0.8, 0.5); this.burst(t + 0.05, 0.4, 'highpass', 3000, 6000, 0.5, 0.15); break;
      case 'dive': this.burst(t, 0.5, 'lowpass', 2400, 200, 1, 0.4); this.tone(t, 300, 120, 0.4, 'sine', 0.08); break;
      case 'surface': this.burst(t, 0.45, 'bandpass', 900, 2600, 1, 0.35); this.tone(t + 0.1, 220 * r, 330 * r, 0.35, 'triangle', 0.08); break;
      case 'throw': this.burst(t, 0.25, 'bandpass', 900 * r, 2400, 2, 0.25, 0.05); break;
      case 'strike': this.tone(t, 160 * r, 60, 0.18, 'square', 0.12, 0.1); this.burst(t, 0.12, 'bandpass', 1200, 500, 3, 0.25, 0.05); break;
      case 'kill': this.tone(t, 523, 523, 0.25, 'triangle', 0.12); this.tone(t + 0.09, 784, 784, 0.35, 'triangle', 0.1); break;
      case 'catch': this.glass(1046 * r, t, 0.05); this.tone(t, 660, 990, 0.18, 'sine', 0.08); break;
      case 'pearl': this.glass(1318, t, 0.06); this.glass(1760, t + 0.12, 0.05); break;
      case 'chest':
        this.burst(t, 0.6, 'lowpass', 600, 150, 2, 0.3);
        [523, 659, 784, 1046].forEach((f, k) => this.glass(f, t + 0.25 + k * 0.09, 0.05));
        break;
      case 'coin': [1318, 1568].forEach((f, k) => this.tone(t + k * 0.06, f, f, 0.22, 'square', 0.035, 0.1)); break;
      case 'buy': [392, 523, 659, 784].forEach((f, k) => this.tone(t + k * 0.07, f, f, 0.3, 'triangle', 0.08)); break;
      case 'bite': this.burst(t, 0.25, 'lowpass', 1400, 120, 4, 0.6, 0.05); this.tone(t, 110, 50, 0.3, 'sawtooth', 0.15, 0.05); break;
      case 'tell': this.tone(t, 70, 55, 0.9, 'sawtooth', 0.12, 0.4); this.burst(t, 0.8, 'bandpass', 300, 900, 6, 0.12, 0.4); break;
      case 'hurt': this.tone(t, 220, 90, 0.25, 'square', 0.08, 0.05); break;
      case 'gasp': this.burst(t, 0.5, 'bandpass', 1400, 600, 1.5, 0.25, 0.1); break;
      case 'bubble': this.tone(t, 400 * r * 1.5, 900 * r * 1.5, 0.09, 'sine', 0.05, 0.4); break;
    }
  }
}
