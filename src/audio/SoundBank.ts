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

  constructor(audio: BodycamAudioEngine) {
    this.audio = audio;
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
        // Add tight mechanical bolt clack layer on top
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
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1600 + Math.random() * 1400, now);
      osc.frequency.exponentialRampToValueAtTime(580, now + 0.18);
      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.22);
    } else if (material === 'flesh') {
      const s = ctx.createBufferSource();
      s.buffer = noise;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 680;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.32, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      s.connect(lp);
      lp.connect(g);
      g.connect(out);
      s.start(now, Math.random(), 0.09);
    } else {
      const s = ctx.createBufferSource();
      s.buffer = noise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = material === 'wood' ? 920 : 1900;
      bp.Q.value = 1.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      s.connect(bp);
      bp.connect(g);
      g.connect(out);
      s.start(now, Math.random(), 0.09);
    }
  }

  playHitmarker(headshot: boolean, kill: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.audio.uiBus) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = headshot ? 'triangle' : 'sine';
    if (headshot) {
      osc.frequency.setValueAtTime(1450, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.085);
      g.gain.setValueAtTime(0.32, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    } else if (kill) {
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.07);
      g.gain.setValueAtTime(0.25, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    } else {
      osc.frequency.setValueAtTime(1180, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.035);
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    }
    osc.connect(g);
    g.connect(this.audio.uiBus);
    osc.start(now);
    osc.stop(now + 0.12);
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
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = surface === 'puddle' ? 'bandpass' : 'lowpass';
    f.frequency.value =
      surface === 'metal' ? 1100 : surface === 'puddle' ? 2200 : surface === 'gravel' ? 1600 : 380;
    const g = ctx.createGain();
    g.gain.setValueAtTime(sprint ? 0.22 : 0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (surface === 'puddle' ? 0.12 : 0.08));
    s.connect(f);
    f.connect(g);
    g.connect(this.audio.sfxBus);
    s.start(now, Math.random(), 0.14);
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

  playZombieSound(type: 'groan' | 'attack' | 'death' | 'boss', pos?: { x: number; y: number; z: number }): void {
    const ctx = this.ctx;
    if (!ctx || !this.audio.sfxBus) return;
    const now = ctx.currentTime;
    const out = this.audio.createSpatialPanner(pos, 4, 55);
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    lp.type = 'lowpass';

    if (type === 'boss') {
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.linearRampToValueAtTime(54, now + 0.85);
      lp.frequency.value = 340;
      g.gain.setValueAtTime(0.55, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
      osc.connect(lp); lp.connect(g); g.connect(out);
      osc.start(now); osc.stop(now + 0.95);
    } else if (type === 'attack') {
      osc.frequency.setValueAtTime(195 + Math.random() * 60, now);
      osc.frequency.exponentialRampToValueAtTime(80, now + 0.22);
      lp.frequency.value = 720;
      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.connect(lp); lp.connect(g); g.connect(out);
      osc.start(now); osc.stop(now + 0.27);
    } else {
      osc.frequency.setValueAtTime(type === 'death' ? 140 : 108 + Math.random() * 30, now);
      osc.frequency.linearRampToValueAtTime(62, now + 0.42);
      lp.frequency.value = 460;
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(lp); lp.connect(g); g.connect(out);
      osc.start(now); osc.stop(now + 0.48);
    }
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
