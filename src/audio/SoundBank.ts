import { BodycamAudioEngine } from './BodycamAudioEngine';
import { Caliber } from '../types/weapons';
import { SurfaceMaterial } from '../types/game';
import { AssetManager } from '../assets/AssetManager';

interface CaliberAcoustic {
  punchFreq: number;
  punchEnd: number;
  punchGain: number;
  crackFreq: number;
  crackQ: number;
  crackDur: number;
  tailFreq: number;
  tailDur: number;
  boltDelay: number;
  gain: number;
}

const CALIBER_PROFILE: Record<Caliber, CaliberAcoustic> = {
  '9mm':   { punchFreq: 165, punchEnd: 46, punchGain: 0.72, crackFreq: 2100, crackQ: 1.0, crackDur: 0.065, tailFreq: 720,  tailDur: 0.22, boltDelay: 0.045, gain: 0.78 },
  '45acp': { punchFreq: 140, punchEnd: 38, punchGain: 0.88, crackFreq: 1650, crackQ: 0.9, crackDur: 0.08,  tailFreq: 620,  tailDur: 0.26, boltDelay: 0.055, gain: 0.88 },
  '50ae':  { punchFreq: 120, punchEnd: 28, punchGain: 1.15, crackFreq: 1500, crackQ: 0.7, crackDur: 0.13,  tailFreq: 560,  tailDur: 0.42, boltDelay: 0.075, gain: 1.18 },
  '46mm':  { punchFreq: 195, punchEnd: 58, punchGain: 0.62, crackFreq: 2600, crackQ: 1.2, crackDur: 0.05,  tailFreq: 950,  tailDur: 0.17, boltDelay: 0.032, gain: 0.7 },
  '556':   { punchFreq: 155, punchEnd: 36, punchGain: 0.92, crackFreq: 2400, crackQ: 0.85, crackDur: 0.09, tailFreq: 860,  tailDur: 0.34, boltDelay: 0.048, gain: 0.98 },
  '545':   { punchFreq: 145, punchEnd: 34, punchGain: 0.98, crackFreq: 2150, crackQ: 0.85, crackDur: 0.095,tailFreq: 760,  tailDur: 0.36, boltDelay: 0.052, gain: 1.02 },
  '762':   { punchFreq: 122, punchEnd: 28, punchGain: 1.18, crackFreq: 1850, crackQ: 0.75, crackDur: 0.115,tailFreq: 640,  tailDur: 0.44, boltDelay: 0.06,  gain: 1.14 },
  '9x39':  { punchFreq: 132, punchEnd: 32, punchGain: 0.82, crackFreq: 1180, crackQ: 1.35, crackDur: 0.062,tailFreq: 420,  tailDur: 0.19, boltDelay: 0.044, gain: 0.68 },
  '12ga':  { punchFreq: 108, punchEnd: 22, punchGain: 1.38, crackFreq: 1250, crackQ: 0.55, crackDur: 0.16, tailFreq: 480,  tailDur: 0.52, boltDelay: 0.09,  gain: 1.28 },
  '338':   { punchFreq: 105, punchEnd: 20, punchGain: 1.48, crackFreq: 2000, crackQ: 0.6,  crackDur: 0.19, tailFreq: 520,  tailDur: 0.72, boltDelay: 0.08,  gain: 1.38 },
};

export class SoundBank {
  private audio: BodycamAudioEngine;
  private decodedBuffers = new Map<string, AudioBuffer>();
  private decodingStarted = false;
  private vocalDriveCurve: Float32Array<ArrayBuffer>;

  constructor(audio: BodycamAudioEngine) {
    this.audio = audio;
    // Asymmetric throat-grit waveshaper curve for organic zombie vocal distortion
    const n = 512;
    const buf = new ArrayBuffer(n * 4);
    const curve = new Float32Array(buf);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh((x + 0.08 * x * x) * 3.4);
    }
    this.vocalDriveCurve = curve;
  }

  private get ctx(): AudioContext | null {
    return this.audio.ctx;
  }

  private ensureDecodedSamples(): void {
    const ctx = this.ctx;
    if (!ctx || this.decodingStarted) return;
    this.decodingStarted = true;
    const assets = AssetManager.get();
    for (const [key, raw] of assets.sfxRaw.entries()) {
      const copy = raw.slice(0);
      ctx.decodeAudioData(copy).then((buf) => {
        this.decodedBuffers.set(key, buf);
      }).catch(() => {});
    }
  }

  private getSampleKeyForCaliber(caliber: Caliber): string {
    switch (caliber) {
      case '9mm': return 'pistol_9mm';
      case '45acp':
      case '50ae': return 'pistol_1911';
      case '46mm': return 'smg_m45';
      case '545':
      case '762': return 'rifle_ak47';
      case '12ga': return 'shotgun_m12';
      case '338': return 'sniper_arisaka';
      default: return 'rifle_ar15';
    }
  }

  playGunshot(
    caliber: Caliber,
    suppressed: boolean,
    pos?: { x: number; y: number; z: number },
    isPlayer = true,
    soundMult = 1
  ): void {
    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise || !this.audio.sfxBus) return;
    this.ensureDecodedSamples();

    const now = ctx.currentTime;
    const p = CALIBER_PROFILE[caliber] ?? CALIBER_PROFILE['556'];
    const out = this.audio.createSpatialPanner(isPlayer ? undefined : pos, isPlayer ? 1 : 5.5, 95);
    const vol = (isPlayer ? 1.0 : 0.72) * p.gain * soundMult * (suppressed ? 0.58 : 1.0);

    // 0. Real studio-recorded CC0 firearm WAV sample (if decoded!)
    const realBuf = this.decodedBuffers.get(this.getSampleKeyForCaliber(caliber));
    if (realBuf) {
      const src = ctx.createBufferSource();
      src.buffer = realBuf;
      // Subtle organic pitch variation per shot so full-auto sounds alive!
      const baseRate = caliber === '50ae' ? 0.82 : caliber === '46mm' ? 1.15 : caliber === '762' ? 0.88 : 1.0;
      src.playbackRate.value = baseRate * (0.96 + Math.random() * 0.08);
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = suppressed ? 1650 : 12000;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol * (suppressed ? 0.42 : 0.92), now);
      src.connect(filt);
      filt.connect(g);
      g.connect(out);
      if (isPlayer && !suppressed && this.audio.reverbSendIndoor && this.audio.reverbSendOutdoor) {
        g.connect(this.audio.reverbSendIndoor);
        g.connect(this.audio.reverbSendOutdoor);
      }
      src.start(now);
      if (!suppressed) {
        // Sub-bass chest punch layer for visceral bodycam mic impact
        if (isPlayer) {
          const sub = ctx.createOscillator();
          const subG = ctx.createGain();
          sub.type = 'sine';
          sub.frequency.setValueAtTime(p.punchFreq * 0.85, now);
          sub.frequency.exponentialRampToValueAtTime(p.punchEnd, now + 0.085);
          subG.gain.setValueAtTime(Math.min(0.75, p.punchGain * vol * 0.42), now);
          subG.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
          sub.connect(subG);
          subG.connect(out);
          sub.start(now);
          sub.stop(now + 0.12);
        }
        // Tight mechanical bolt clack layer on top
        const boltT = now + p.boltDelay;
        const bolt = ctx.createBufferSource();
        bolt.buffer = noise;
        const boltBp = ctx.createBiquadFilter();
        boltBp.type = 'bandpass';
        boltBp.frequency.value = 3400 + Math.random() * 500;
        boltBp.Q.value = 4.2;
        const boltG = ctx.createGain();
        boltG.gain.setValueAtTime(isPlayer ? 0.22 : 0.05, boltT);
        boltG.gain.exponentialRampToValueAtTime(0.001, boltT + 0.03);
        bolt.connect(boltBp);
        boltBp.connect(boltG);
        boltG.connect(out);
        bolt.start(boltT, Math.random(), 0.04);
        return;
      }
    }

    // 1. Sub-bass chest punch
    const osc = ctx.createOscillator();
    const oscG = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(suppressed ? p.punchFreq * 0.72 : p.punchFreq, now);
    osc.frequency.exponentialRampToValueAtTime(p.punchEnd, now + (suppressed ? 0.045 : 0.09));
    oscG.gain.setValueAtTime(p.punchGain * vol * (suppressed ? 0.5 : 1.0), now);
    oscG.gain.exponentialRampToValueAtTime(0.001, now + (suppressed ? 0.065 : 0.13));
    osc.connect(oscG);
    oscG.connect(out);
    osc.start(now);
    osc.stop(now + 0.15);

    // 2. Supersonic transient crack (or suppressed pneumatic spit)
    const crack = ctx.createBufferSource();
    crack.buffer = noise;
    const crackBp = ctx.createBiquadFilter();
    crackBp.type = suppressed ? 'bandpass' : 'highpass';
    crackBp.frequency.setValueAtTime(suppressed ? 1600 : p.crackFreq * 0.45, now);
    crackBp.Q.value = suppressed ? 1.8 : p.crackQ;
    const crackG = ctx.createGain();
    const cDur = suppressed ? 0.045 : p.crackDur;
    crackG.gain.setValueAtTime(vol * (suppressed ? 0.55 : 1.15), now);
    crackG.gain.exponentialRampToValueAtTime(0.001, now + cDur);
    crack.connect(crackBp);
    crackBp.connect(crackG);
    crackG.connect(out);
    crack.start(now, Math.random() * 1.2, cDur + 0.02);

    // 3. Powder bloom tail
    if (!suppressed) {
      const tail = ctx.createBufferSource();
      tail.buffer = noise;
      const tailLp = ctx.createBiquadFilter();
      tailLp.type = 'lowpass';
      tailLp.frequency.setValueAtTime(p.tailFreq * 2.2, now);
      tailLp.frequency.exponentialRampToValueAtTime(220, now + p.tailDur);
      const tailG = ctx.createGain();
      tailG.gain.setValueAtTime(vol * 0.62, now);
      tailG.gain.exponentialRampToValueAtTime(0.001, now + p.tailDur);
      tail.connect(tailLp);
      tailLp.connect(tailG);
      tailG.connect(out);
      tail.start(now, Math.random() * 0.8, p.tailDur + 0.04);

      if (isPlayer && this.audio.reverbSendIndoor && this.audio.reverbSendOutdoor) {
        tailG.connect(this.audio.reverbSendIndoor);
        tailG.connect(this.audio.reverbSendOutdoor);
      }
    }

    // 4. Mechanical bolt/slide clack (very crisp on suppressed guns!)
    const boltT = now + p.boltDelay;
    const bolt = ctx.createBufferSource();
    bolt.buffer = noise;
    const boltBp = ctx.createBiquadFilter();
    boltBp.type = 'bandpass';
    boltBp.frequency.value = 3400 + Math.random() * 600;
    boltBp.Q.value = 4.2;
    const boltG = ctx.createGain();
    boltG.gain.setValueAtTime(isPlayer ? (suppressed ? 0.36 : 0.24) : 0.05, boltT);
    boltG.gain.exponentialRampToValueAtTime(0.001, boltT + 0.03);
    bolt.connect(boltBp);
    boltBp.connect(boltG);
    boltG.connect(out);
    bolt.start(boltT, Math.random(), 0.04);
  }

  playShellBounce(metal = false): void {
    const ctx = this.ctx;
    if (!ctx || !this.audio.sfxBus) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    const base = metal ? 5400 : 4100;
    osc.frequency.setValueAtTime(base + Math.random() * 900, now);
    osc.frequency.exponentialRampToValueAtTime(base * 0.72, now + 0.04);
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g);
    g.connect(this.audio.sfxBus);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  playReloadStage(stage: 'magOut' | 'magIn' | 'bolt' | 'pump' | 'boltAction'): void {
    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise || !this.audio.sfxBus) return;
    const now = ctx.currentTime;

    const click = (t: number, freq: number, dur: number, gain: number, q = 3.5) => {
      const s = ctx.createBufferSource();
      s.buffer = noise;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      s.connect(f);
      f.connect(g);
      g.connect(this.audio.sfxBus!);
      s.start(t, Math.random(), dur + 0.02);
    };

    if (stage === 'magOut') {
      click(now, 1450, 0.06, 0.25);
      click(now + 0.05, 820, 0.09, 0.18, 2.0);
    } else if (stage === 'magIn') {
      click(now, 1100, 0.05, 0.28);
      click(now + 0.065, 2200, 0.04, 0.34, 4.5);
    } else if (stage === 'bolt') {
      click(now, 2600, 0.05, 0.32, 3.0);
      click(now + 0.075, 1850, 0.07, 0.4, 2.5);
    } else if (stage === 'pump') {
      click(now, 1400, 0.07, 0.35, 2.2);
      click(now + 0.16, 1750, 0.08, 0.42, 2.6);
    } else if (stage === 'boltAction') {
      click(now, 2900, 0.04, 0.26, 4.0);
      click(now + 0.14, 1700, 0.08, 0.28, 2.4);
      click(now + 0.34, 2400, 0.05, 0.34, 3.8);
    }
  }

  playDryFire(): void {
    const ctx = this.ctx;
    if (!ctx || !this.audio.sfxBus) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1900, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.025);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(g);
    g.connect(this.audio.sfxBus);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  playImpact(material: SurfaceMaterial, pos?: { x: number; y: number; z: number }): void {
    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise || !this.audio.sfxBus) return;
    const now = ctx.currentTime;
    const out = this.audio.createSpatialPanner(pos, 2.5, 45);

    if (material === 'metal') {
      // Metallic ricochet ping + steel body ring
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1900 + Math.random() * 1400, now);
      osc.frequency.exponentialRampToValueAtTime(520 + Math.random() * 180, now + 0.19);
      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.23);

      const spark = ctx.createBufferSource();
      spark.buffer = noise;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3200;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.18, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      spark.connect(hp);
      hp.connect(sg);
      sg.connect(out);
      spark.start(now, Math.random(), 0.06);
    } else if (material === 'flesh') {
      // Visceral low-end meat thump + wet slap
      const thump = ctx.createOscillator();
      const tg = ctx.createGain();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(175 + Math.random() * 35, now);
      thump.frequency.exponentialRampToValueAtTime(48, now + 0.075);
      tg.gain.setValueAtTime(0.36, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      thump.connect(tg);
      tg.connect(out);
      thump.start(now);
      thump.stop(now + 0.095);

      const s = ctx.createBufferSource();
      s.buffer = noise;
      const lp = ctx.createBiquadFilter();
      lp.type = 'bandpass';
      lp.frequency.value = 740 + Math.random() * 180;
      lp.Q.value = 0.9;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.34, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      s.connect(lp);
      lp.connect(g);
      g.connect(out);
      s.start(now, Math.random(), 0.09);
    } else {
      // Concrete crack + falling debris grit / wood snap
      const crack = ctx.createBufferSource();
      crack.buffer = noise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = material === 'wood' ? 880 + Math.random() * 220 : 2100 + Math.random() * 450;
      bp.Q.value = material === 'wood' ? 1.8 : 1.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.26, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      crack.connect(bp);
      bp.connect(g);
      g.connect(out);
      crack.start(now, Math.random(), 0.08);

      const grit = ctx.createBufferSource();
      grit.buffer = noise;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 3400;
      hp.Q.value = 0.8;
      const gg = ctx.createGain();
      gg.gain.setValueAtTime(0.001, now + 0.03);
      gg.gain.linearRampToValueAtTime(0.09, now + 0.055);
      gg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      grit.connect(hp);
      hp.connect(gg);
      gg.connect(out);
      grit.start(now + 0.03, Math.random(), 0.15);
    }
  }

  playHitmarker(headshot: boolean, kill: boolean): void {
    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !this.audio.uiBus) return;
    const now = ctx.currentTime;

    if (headshot) {
      // Crisp helmet/skull crunch + resonant metallic snap
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1750, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.08);
      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      osc.connect(g);
      g.connect(this.audio.uiBus);
      osc.start(now);
      osc.stop(now + 0.11);

      if (noise) {
        const snap = ctx.createBufferSource();
        snap.buffer = noise;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 3100;
        bp.Q.value = 2.2;
        const sg = ctx.createGain();
        sg.gain.setValueAtTime(0.28, now);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
        snap.connect(bp);
        bp.connect(sg);
        sg.connect(this.audio.uiBus);
        snap.start(now, Math.random(), 0.07);
      }
    } else if (kill) {
      // Clean double-tick + low confirmation thud
      for (const [delay, f0, f1] of [[0, 1120, 540], [0.042, 820, 340]] as const) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f0, now + delay);
        osc.frequency.exponentialRampToValueAtTime(f1, now + delay + 0.045);
        g.gain.setValueAtTime(0.21, now + delay);
        g.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.055);
        osc.connect(g);
        g.connect(this.audio.uiBus);
        osc.start(now + delay);
        osc.stop(now + delay + 0.065);
      }
    } else {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1240, now);
      osc.frequency.exponentialRampToValueAtTime(680, now + 0.032);
      g.gain.setValueAtTime(0.15, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
      osc.connect(g);
      g.connect(this.audio.uiBus);
      osc.start(now);
      osc.stop(now + 0.045);
    }
  }

  playMeleeSwing(): void {
    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise || !this.audio.sfxBus) return;
    const now = ctx.currentTime;
    // Layered weapon-bash air whoosh + tactical cloth flick
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(340, now);
    bp.frequency.exponentialRampToValueAtTime(1180, now + 0.08);
    bp.frequency.exponentialRampToValueAtTime(280, now + 0.22);
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.065);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
    s.connect(bp);
    bp.connect(g);
    g.connect(this.audio.sfxBus);
    s.start(now, Math.random(), 0.26);
  }

  playMeleeHit(flesh: boolean): void {
    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise || !this.audio.sfxBus) return;
    const now = ctx.currentTime;
    // Heavy blunt stock/buttstroke sub-thud
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(flesh ? 145 : 220, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.13);
    og.gain.setValueAtTime(flesh ? 0.65 : 0.45, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(og);
    og.connect(this.audio.sfxBus);
    osc.start(now);
    osc.stop(now + 0.16);

    // Wet crunch (flesh) or hard scrape/knock (world)
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = flesh ? 920 : 1850;
    bp.Q.value = flesh ? 1.1 : 2.2;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(flesh ? 0.48 : 0.34, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    s.connect(bp);
    bp.connect(sg);
    sg.connect(this.audio.sfxBus);
    s.start(now, Math.random(), 0.13);
  }

  playSteelTargetDing(pos?: { x: number; y: number; z: number }): void {
    const ctx = this.ctx;
    if (!ctx || !this.audio.sfxBus) return;
    const now = ctx.currentTime;
    const out = this.audio.createSpatialPanner(pos, 4, 120);
    for (const freq of [1180, 2365, 3140]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(freq === 1180 ? 0.34 : 0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.55);
    }
  }

  playFootstep(surface: SurfaceMaterial, sprint: boolean): void {
    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise || !this.audio.sfxBus) return;
    const now = ctx.currentTime;
    const vol = sprint ? 1.0 : 0.52;

    // 1. Low heel-strike boot thump
    const heel = ctx.createOscillator();
    const hg = ctx.createGain();
    heel.type = 'sine';
    heel.frequency.setValueAtTime((surface === 'metal' ? 165 : 115) + Math.random() * 24, now);
    heel.frequency.exponentialRampToValueAtTime(38, now + 0.055);
    hg.gain.setValueAtTime(0.16 * vol, now);
    hg.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    heel.connect(hg);
    hg.connect(this.audio.sfxBus);
    heel.start(now);
    heel.stop(now + 0.07);

    // 2. Surface texture scuff / grit / splash (heel + slight toe roll)
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = surface === 'puddle' || surface === 'gravel' || surface === 'metal' ? 'bandpass' : 'lowpass';
    f.frequency.value =
      surface === 'metal' ? 1350 + Math.random() * 250 :
      surface === 'puddle' ? 2450 + Math.random() * 400 :
      surface === 'gravel' ? 1950 + Math.random() * 350 :
      surface === 'wood' ? 560 + Math.random() * 120 :
      780 + Math.random() * 180;
    f.Q.value = surface === 'metal' ? 3.2 : surface === 'gravel' ? 1.3 : 0.9;
    const dur = surface === 'puddle' ? 0.14 : surface === 'gravel' ? 0.105 : 0.075;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.21 * vol, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.012 + dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.audio.sfxBus);
    s.start(now + 0.012, Math.random(), dur + 0.02);

    // 3. Subtle tactical rig / gear rustle when sprinting
    if (sprint) {
      const gear = ctx.createBufferSource();
      gear.buffer = noise;
      const gbp = ctx.createBiquadFilter();
      gbp.type = 'bandpass';
      gbp.frequency.value = 2800 + Math.random() * 500;
      gbp.Q.value = 1.6;
      const gg = ctx.createGain();
      gg.gain.setValueAtTime(0.045, now + 0.02);
      gg.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      gear.connect(gbp);
      gbp.connect(gg);
      gg.connect(this.audio.sfxBus);
      gear.start(now + 0.02, Math.random(), 0.12);
    }
  }

  playExplosion(pos?: { x: number; y: number; z: number }, distToPlayer = 0): void {
    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise || !this.audio.sfxBus) return;
    const now = ctx.currentTime;
    const out = this.audio.createSpatialPanner(pos, 7, 130);

    // Massive sub-boom
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(22, now + 0.55);
    og.gain.setValueAtTime(1.6, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    osc.connect(og);
    og.connect(out);
    osc.start(now);
    osc.stop(now + 0.7);

    // Debris roar
    const roar = ctx.createBufferSource();
    roar.buffer = noise;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800, now);
    lp.frequency.exponentialRampToValueAtTime(140, now + 1.45);
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(1.35, now);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
    roar.connect(lp);
    lp.connect(rg);
    rg.connect(out);
    roar.start(now, 0, 1.6);

    if (distToPlayer < 16) {
      this.audio.triggerTinnitus(1.0 - distToPlayer / 16);
    }
  }

  playFlashbang(intensity: number): void {
    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise || !this.audio.sfxBus) return;
    const now = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const g = ctx.createGain();
    g.gain.setValueAtTime(1.25 * Math.max(0.3, intensity), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    s.connect(g);
    g.connect(this.audio.sfxBus);
    s.start(now, 0, 0.3);
    if (intensity > 0.25) {
      this.audio.triggerTinnitus(Math.min(1, intensity * 1.1));
    }
  }

  playToggleSwitch(on: boolean, isNvg = false): void {
    const ctx = this.ctx;
    if (!ctx || !this.audio.sfxBus) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    if (isNvg && on) {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1100, now);
      osc.frequency.exponentialRampToValueAtTime(4200, now + 0.38);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      osc.connect(g);
      g.connect(this.audio.sfxBus);
      osc.start(now);
      osc.stop(now + 0.5);
    } else {
      osc.type = 'square';
      osc.frequency.setValueAtTime(on ? 2100 : 1400, now);
      g.gain.setValueAtTime(0.12, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
      osc.connect(g);
      g.connect(this.audio.sfxBus);
      osc.start(now);
      osc.stop(now + 0.03);
    }
  }

  /**
   * Multi-formant vocal-tract + phlegm-rattle zombie vocalization synthesizer.
   * Combines dual detuned glottal oscillators, pitch-wobble vibrato, sub-harmonic guttural chest rumble,
   * AM-modulated wet throat rasp noise, and 3 sweeping vocal-tract formant resonators.
   */
  playZombieSound(
    type: 'groan' | 'attack' | 'death' | 'boss' | 'hit',
    pos?: { x: number; y: number; z: number }
  ): void {
    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise || !this.audio.sfxBus) return;
    const now = ctx.currentTime;
    const out = this.audio.createSpatialPanner(pos, type === 'boss' ? 7 : 4.2, type === 'boss' ? 85 : 58);

    const dur =
      type === 'boss' ? 1.25 :
      type === 'attack' ? 0.38 + Math.random() * 0.1 :
      type === 'death' ? 0.78 + Math.random() * 0.18 :
      type === 'hit' ? 0.20 + Math.random() * 0.06 :
      0.72 + Math.random() * 0.35;

    const basePitch =
      type === 'boss' ? 54 + Math.random() * 10 :
      type === 'attack' ? 138 + Math.random() * 44 :
      type === 'death' ? 102 + Math.random() * 26 :
      type === 'hit' ? 120 + Math.random() * 35 :
      74 + Math.random() * 28;

    const endPitch =
      type === 'boss' ? basePitch * 0.62 :
      type === 'attack' ? basePitch * 0.56 :
      type === 'death' ? Math.max(36, basePitch * 0.42) :
      type === 'hit' ? basePitch * 0.65 :
      basePitch * (0.68 + Math.random() * 0.14);

    // Master vocal envelope -> soft distortion -> spatial panner
    const env = ctx.createGain();
    const peakGain =
      type === 'boss' ? 0.68 :
      type === 'attack' ? 0.44 :
      type === 'death' ? 0.38 :
      type === 'hit' ? 0.32 :
      0.28;
    const attackT = type === 'attack' || type === 'hit' ? 0.025 : 0.09;
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + attackT);
    if (type === 'groan' || type === 'boss') {
      // Natural breath dip & swell mid-vocal
      env.gain.linearRampToValueAtTime(peakGain * 0.78, now + dur * 0.48);
      env.gain.linearRampToValueAtTime(peakGain * 0.92, now + dur * 0.68);
    }
    env.gain.exponentialRampToValueAtTime(0.001, now + dur);

    const drive = ctx.createWaveShaper();
    drive.curve = this.vocalDriveCurve;
    env.connect(drive);
    drive.connect(out);

    // Source bus feeding the 3 parallel vocal-tract formants
    const sourceBus = ctx.createGain();
    sourceBus.gain.value = 1.0;

    // Glottal pitch wobble LFO (irregular guttural vocal cords)
    const vib = ctx.createOscillator();
    vib.type = 'sine';
    vib.frequency.value = type === 'attack' ? 14 + Math.random() * 6 : 6.5 + Math.random() * 4.5;
    const vibG = ctx.createGain();
    vibG.gain.value = type === 'boss' ? 9 : type === 'attack' ? 18 : 11;
    vib.connect(vibG);
    vib.start(now);
    vib.stop(now + dur + 0.05);

    // Dual detuned glottal cords + sub-octave chest growl
    for (const [wave, ratio, level] of [
      ['sawtooth', 1.0, 0.55],
      ['sawtooth', 1.028, 0.38],
      ['triangle', 0.5, type === 'boss' ? 0.85 : 0.48],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = wave;
      osc.frequency.setValueAtTime(basePitch * ratio, now);
      if (type === 'attack') {
        osc.frequency.linearRampToValueAtTime(basePitch * ratio * 1.24, now + 0.06);
        osc.frequency.exponentialRampToValueAtTime(endPitch * ratio, now + dur);
      } else {
        osc.frequency.exponentialRampToValueAtTime(endPitch * ratio, now + dur);
      }
      vibG.connect(osc.frequency);
      const og = ctx.createGain();
      og.gain.value = level;
      osc.connect(og);
      og.connect(sourceBus);
      osc.start(now);
      osc.stop(now + dur + 0.05);
    }

    // Wet phlegm/throat rattle (AM-modulated filtered breath noise)
    const rasp = ctx.createBufferSource();
    rasp.buffer = noise;
    const raspBp = ctx.createBiquadFilter();
    raspBp.type = 'bandpass';
    raspBp.frequency.value = type === 'attack' ? 1850 : type === 'boss' ? 750 : 1180;
    raspBp.Q.value = 1.2;
    const raspAmp = ctx.createGain();
    raspAmp.gain.value = type === 'attack' ? 0.85 : 0.65;
    const rattleLfo = ctx.createOscillator();
    rattleLfo.type = 'sine';
    rattleLfo.frequency.value = type === 'boss' ? 21 : 29 + Math.random() * 14;
    const rattleDepth = ctx.createGain();
    rattleDepth.gain.value = 0.42;
    rattleLfo.connect(rattleDepth);
    rattleDepth.connect(raspAmp.gain);
    rasp.connect(raspBp);
    raspBp.connect(raspAmp);
    raspAmp.connect(sourceBus);
    rasp.start(now, Math.random(), dur + 0.05);
    rattleLfo.start(now);
    rattleLfo.stop(now + dur + 0.05);

    // 3 Parallel Vocal-Tract Formants (F1 throat, F2 mouth cavity, F3 snarl bite)
    const formants: Array<[number, number, number, number]> =
      type === 'boss'
        ? [[290, 210, 4.5, 0.9], [680, 480, 5.0, 0.65], [1650, 1200, 4.0, 0.35]]
        : type === 'attack'
        ? [[680, 420, 4.2, 0.85], [1380, 960, 4.8, 0.75], [2650, 1850, 3.8, 0.48]]
        : type === 'death'
        ? [[480, 260, 4.5, 0.85], [1050, 620, 4.2, 0.6], [2100, 1250, 3.5, 0.3]]
        : [[440 + Math.random() * 90, 310, 5.0, 0.85], [980 + Math.random() * 180, 740, 4.5, 0.6], [2150, 1650, 3.8, 0.28]];

    for (const [fStart, fEnd, q, gain] of formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(fStart, now);
      bp.frequency.exponentialRampToValueAtTime(fEnd, now + dur);
      bp.Q.value = q;
      const fg = ctx.createGain();
      fg.gain.value = gain;
      sourceBus.connect(bp);
      bp.connect(fg);
      fg.connect(env);
    }

    // Death corpse floor thump synced with skeletal collapse
    if (type === 'death') {
      const thumpT = now + 0.42;
      const thump = ctx.createOscillator();
      const tg = ctx.createGain();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(92, thumpT);
      thump.frequency.exponentialRampToValueAtTime(28, thumpT + 0.16);
      tg.gain.setValueAtTime(0.32, thumpT);
      tg.gain.exponentialRampToValueAtTime(0.001, thumpT + 0.19);
      thump.connect(tg);
      tg.connect(out);
      thump.start(thumpT);
      thump.stop(thumpT + 0.21);
    }
  }

  playZombieFootstep(pos: { x: number; y: number; z: number }, heavy = false): void {
    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise || !this.audio.sfxBus) return;
    const now = ctx.currentTime;
    const out = this.audio.createSpatialPanner(pos, heavy ? 5.5 : 3.2, heavy ? 42 : 24);

    // Heavy boot/heel thud
    const thud = ctx.createOscillator();
    const tg = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(heavy ? 88 : 112 + Math.random() * 18, now);
    thud.frequency.exponentialRampToValueAtTime(heavy ? 28 : 42, now + (heavy ? 0.11 : 0.065));
    tg.gain.setValueAtTime(heavy ? 0.34 : 0.13, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.13 : 0.075));
    thud.connect(tg);
    tg.connect(out);
    thud.start(now);
    thud.stop(now + 0.14);

    // Dragging/shuffling sole scrape
    const sc = ctx.createBufferSource();
    sc.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = heavy ? 540 : 950 + Math.random() * 260;
    bp.Q.value = 1.2;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(heavy ? 0.18 : 0.09, now + 0.01);
    sg.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.14 : 0.11));
    sc.connect(bp);
    bp.connect(sg);
    sg.connect(out);
    sc.start(now + 0.01, Math.random(), 0.16);
  }

  playRadioChirp(): void {
    const ctx = this.ctx;
    if (!ctx || !this.audio.voiceBus) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1680, now);
    osc.frequency.setValueAtTime(1920, now + 0.035);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g);
    g.connect(this.audio.voiceBus);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playHealOrPlate(isPlate: boolean): void {
    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise || !this.audio.sfxBus) return;
    const now = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = isPlate ? 1200 : 2800;
    bp.Q.value = isPlate ? 2.5 : 1.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isPlate ? 0.25 : 0.48));
    s.connect(bp);
    bp.connect(g);
    g.connect(this.audio.sfxBus);
    s.start(now, Math.random(), 0.55);
  }

  playUI(kind: 'click' | 'hover' | 'buy' | 'rankup'): void {
    const ctx = this.ctx;
    if (!ctx || !this.audio.uiBus) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    if (kind === 'hover') {
      osc.type = 'sine';
      osc.frequency.value = 1400;
      g.gain.setValueAtTime(0.035, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.02);
      osc.connect(g); g.connect(this.audio.uiBus);
      osc.start(now); osc.stop(now + 0.025);
    } else if (kind === 'click') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(980, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.04);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(g); g.connect(this.audio.uiBus);
      osc.start(now); osc.stop(now + 0.055);
    } else if (kind === 'buy') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(990, now + 0.06);
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(g); g.connect(this.audio.uiBus);
      osc.start(now); osc.stop(now + 0.22);
    } else {
      for (const [delay, freq] of [[0, 523], [0.09, 659], [0.18, 784], [0.27, 1046]] as const) {
        const o = ctx.createOscillator();
        const gg = ctx.createGain();
        o.type = 'triangle';
        o.frequency.value = freq;
        gg.gain.setValueAtTime(0.14, now + delay);
        gg.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.35);
        o.connect(gg); gg.connect(this.audio.uiBus);
        o.start(now + delay); o.stop(now + delay + 0.38);
      }
    }
  }
}
