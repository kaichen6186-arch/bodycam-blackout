import { BodycamAudioEngine } from './BodycamAudioEngine';
import { Caliber } from '../types/weapons';
import { SurfaceMaterial } from '../types/game';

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
  '45acp':  { punchFreq: 140, punchEnd: 38, punchGain: 0.88, crackFreq: 1650, crackQ: 0.9, crackDur: 0.08,  tailFreq: 620,  tailDur: 0.26, boltDelay: 0.055, gain: 0.88 },
  '357mag': { punchFreq: 128, punchEnd: 32, punchGain: 1.06, crackFreq: 1850, crackQ: 0.78, crackDur: 0.11, tailFreq: 610,  tailDur: 0.36, boltDelay: 0.068, gain: 1.08 },
  '50ae':   { punchFreq: 120, punchEnd: 28, punchGain: 1.15, crackFreq: 1500, crackQ: 0.7, crackDur: 0.13,  tailFreq: 560,  tailDur: 0.42, boltDelay: 0.075, gain: 1.18 },
  '46mm':  { punchFreq: 195, punchEnd: 58, punchGain: 0.62, crackFreq: 2600, crackQ: 1.2, crackDur: 0.05,  tailFreq: 950,  tailDur: 0.17, boltDelay: 0.032, gain: 0.7 },
  '556':   { punchFreq: 155, punchEnd: 36, punchGain: 0.92, crackFreq: 2400, crackQ: 0.85, crackDur: 0.09, tailFreq: 860,  tailDur: 0.34, boltDelay: 0.048, gain: 0.98 },
  '545':   { punchFreq: 145, punchEnd: 34, punchGain: 0.98, crackFreq: 2150, crackQ: 0.85, crackDur: 0.095,tailFreq: 760,  tailDur: 0.36, boltDelay: 0.052, gain: 1.02 },
  '762':   { punchFreq: 122, punchEnd: 28, punchGain: 1.18, crackFreq: 1850, crackQ: 0.75, crackDur: 0.115,tailFreq: 640,  tailDur: 0.44, boltDelay: 0.06,  gain: 1.14 },
  '9x39':  { punchFreq: 132, punchEnd: 32, punchGain: 0.82, crackFreq: 1180, crackQ: 1.35, crackDur: 0.062,tailFreq: 420,  tailDur: 0.19, boltDelay: 0.044, gain: 0.68 },
  '12ga':  { punchFreq: 108, punchEnd: 22, punchGain: 1.38, crackFreq: 1250, crackQ: 0.55, crackDur: 0.16, tailFreq: 480,  tailDur: 0.52, boltDelay: 0.09,  gain: 1.28 },
  '338':   { punchFreq: 105, punchEnd: 20, punchGain: 1.48, crackFreq: 2000, crackQ: 0.6,  crackDur: 0.19, tailFreq: 520,  tailDur: 0.72, boltDelay: 0.08,  gain: 1.38 },
};

interface SamplePlayOpts {
  gain?: number;
  rateMin?: number;
  rateMax?: number;
  lowpass?: number;
  highpass?: number;
  bandpass?: number;
  q?: number;
  reverb?: boolean;
  delay?: number;
  duration?: number;
}

export class SoundBank {
  private audio: BodycamAudioEngine;

  constructor(audio: BodycamAudioEngine) {
    this.audio = audio;
  }

  private get ctx(): AudioContext | null {
    return this.audio.ctx;
  }

  /** Plays a decoded open-source CC0 AudioBuffer with subtle organic pitch/EQ variation. */
  private playSample(
    keys: string | string[],
    dest: AudioNode,
    opts: SamplePlayOpts = {}
  ): boolean {
    const ctx = this.ctx;
    if (!ctx) return false;
    const buf = Array.isArray(keys) ? this.audio.pickSample(keys) : this.audio.getSample(keys);
    if (!buf) return false;

    const now = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const rMin = opts.rateMin ?? 0.95;
    const rMax = opts.rateMax ?? 1.05;
    src.playbackRate.value = rMin + Math.random() * Math.max(0, rMax - rMin);

    let chain: AudioNode = src;
    if (opts.highpass) {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = opts.highpass;
      chain.connect(hp);
      chain = hp;
    }
    if (opts.lowpass) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = opts.lowpass;
      chain.connect(lp);
      chain = lp;
    }
    if (opts.bandpass) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = opts.bandpass;
      bp.Q.value = opts.q ?? 1.2;
      chain.connect(bp);
      chain = bp;
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(opts.gain ?? 0.7, now);
    chain.connect(g);
    g.connect(dest);

    if (opts.reverb && this.audio.reverbSendIndoor && this.audio.reverbSendOutdoor) {
      g.connect(this.audio.reverbSendIndoor);
      g.connect(this.audio.reverbSendOutdoor);
    }

    if (opts.duration) {
      src.start(now, 0, opts.duration);
    } else {
      src.start(now);
    }
    return true;
  }

  private getSampleKeyForCaliber(caliber: Caliber): string {
    switch (caliber) {
      case '9mm': return 'pistol_9mm';
      case '45acp':
      case '357mag':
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
    this.audio.ensureDecodedSamples();

    const now = ctx.currentTime;
    const p = CALIBER_PROFILE[caliber] ?? CALIBER_PROFILE['556'];
    const out = this.audio.createSpatialPanner(isPlayer ? undefined : pos, isPlayer ? 1 : 5.5, 95);
    const vol = (isPlayer ? 1.0 : 0.72) * p.gain * soundMult * (suppressed ? 0.58 : 1.0);

    // Real studio-recorded CC0 firearm WAV sample
    const baseRate = caliber === '50ae' ? 0.80 : caliber === '357mag' ? 0.88 : caliber === '46mm' ? 1.15 : caliber === '762' ? 0.88 : 1.0;
    const played = this.playSample(this.getSampleKeyForCaliber(caliber), out, {
      gain: vol * (suppressed ? 0.44 : 0.94),
      rateMin: baseRate * 0.96,
      rateMax: baseRate * 1.04,
      lowpass: suppressed ? 1750 : 12500,
      reverb: isPlayer && !suppressed,
    });

    if (played) {
      // Crisp real CC0 mechanical bolt-cycle click on player shots
      if (isPlayer) {
        this.playSample('reload_bolt', out, {
          gain: suppressed ? 0.28 : 0.14,
          rateMin: 1.35,
          rateMax: 1.55,
          highpass: 1400,
          delay: p.boltDelay,
          duration: 0.08,
        });
      }
      return;
    }

    // Minimal procedural fallback only if audio sample hasn't decoded yet
    const osc = ctx.createOscillator();
    const oscG = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(p.punchFreq, now);
    osc.frequency.exponentialRampToValueAtTime(p.punchEnd, now + 0.08);
    oscG.gain.setValueAtTime(p.punchGain * vol * 0.7, now);
    oscG.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(oscG);
    oscG.connect(out);
    osc.start(now);
    osc.stop(now + 0.12);

    const crack = ctx.createBufferSource();
    crack.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = suppressed ? 'bandpass' : 'highpass';
    bp.frequency.value = suppressed ? 1600 : p.crackFreq * 0.45;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(vol * 0.85, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + p.crackDur);
    crack.connect(bp);
    bp.connect(cg);
    cg.connect(out);
    crack.start(now, Math.random(), p.crackDur + 0.02);
  }

  playShellBounce(metal = false): void {
    if (!this.audio.sfxBus) return;
    if (
      this.playSample(['shell_bounce_1', 'shell_bounce_2'], this.audio.sfxBus, {
        gain: metal ? 0.18 : 0.12,
        rateMin: metal ? 1.25 : 1.0,
        rateMax: metal ? 1.55 : 1.28,
        highpass: 1800,
      })
    ) {
      return;
    }
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(metal ? 5200 : 4100, now);
    g.gain.setValueAtTime(0.05, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(g);
    g.connect(this.audio.sfxBus);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  playReloadStage(stage: 'magOut' | 'magIn' | 'bolt' | 'pump' | 'boltAction'): void {
    if (!this.audio.sfxBus) return;
    const map: Record<typeof stage, { key: string; gain: number; rateMin: number; rateMax: number }> = {
      magOut:     { key: 'reload_mag_out',     gain: 0.52, rateMin: 0.94, rateMax: 1.06 },
      magIn:      { key: 'reload_mag_in',      gain: 0.58, rateMin: 0.95, rateMax: 1.05 },
      bolt:       { key: 'reload_bolt',        gain: 0.56, rateMin: 0.96, rateMax: 1.06 },
      pump:       { key: 'reload_pump',        gain: 0.65, rateMin: 0.95, rateMax: 1.05 },
      boltAction: { key: 'reload_bolt_action', gain: 0.56, rateMin: 1.05, rateMax: 1.15 },
    };
    const cfg = map[stage];
    if (this.playSample(cfg.key, this.audio.sfxBus, cfg)) return;

    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise) return;
    const now = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    s.connect(bp);
    bp.connect(g);
    g.connect(this.audio.sfxBus);
    s.start(now, Math.random(), 0.08);
  }

  playDryFire(): void {
    if (!this.audio.sfxBus) return;
    if (
      this.playSample('dry_fire', this.audio.sfxBus, {
        gain: 0.45,
        rateMin: 1.08,
        rateMax: 1.22,
        highpass: 600,
      })
    ) {
      return;
    }
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1800, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.025);
    g.gain.setValueAtTime(0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(g);
    g.connect(this.audio.sfxBus);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  playImpact(material: SurfaceMaterial, pos?: { x: number; y: number; z: number }): void {
    if (!this.ctx || !this.audio.sfxBus) return;
    const out = this.audio.createSpatialPanner(pos, 2.8, 48);

    if (material === 'metal') {
      if (this.playSample(['impact_metal_1', 'impact_metal_2'], out, { gain: 0.48, rateMin: 0.9, rateMax: 1.25 })) {
        return;
      }
    } else if (material === 'flesh') {
      if (
        this.playSample(['impact_flesh_1', 'impact_flesh_2'], out, {
          gain: 0.52,
          rateMin: 0.78,
          rateMax: 0.96,
          lowpass: 1350,
        })
      ) {
        return;
      }
    } else if (material === 'wood') {
      if (this.playSample(['impact_wood_1', 'impact_wood_2'], out, { gain: 0.46, rateMin: 0.92, rateMax: 1.15 })) {
        return;
      }
    } else {
      if (
        this.playSample(['impact_concrete_1', 'impact_concrete_2'], out, {
          gain: 0.44,
          rateMin: 0.9,
          rateMax: 1.2,
        })
      ) {
        return;
      }
    }

    // Fallback noise burst
    const noise = this.audio.noiseBuffer;
    if (!noise) return;
    const now = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = noise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1400;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    s.connect(bp);
    bp.connect(g);
    g.connect(out);
    s.start(now, Math.random(), 0.08);
  }

  playHitmarker(headshot: boolean, kill: boolean): void {
    if (!this.audio.uiBus) return;
    if (headshot) {
      // Crisp low-mid helmet/bone crunch (no high-pitched metallic screech)
      const ok = this.playSample('impact_concrete_1', this.audio.uiBus, {
        gain: 0.34,
        rateMin: 0.92,
        rateMax: 1.04,
        lowpass: 1950,
      });
      this.playSample('impact_flesh_1', this.audio.uiBus, {
        gain: 0.28,
        rateMin: 0.85,
        rateMax: 0.98,
        lowpass: 1350,
      });
      if (ok) return;
    } else if (kill) {
      // Deep grounded kill-confirm thud
      const ok = this.playSample('melee_hit_flesh_1', this.audio.uiBus, {
        gain: 0.28,
        rateMin: 0.82,
        rateMax: 0.94,
        lowpass: 1250,
      });
      if (ok) return;
    } else {
      // Subtle muted low-mid tactical hit tick (warm, never high-pitched!)
      if (
        this.playSample('impact_wood_1', this.audio.uiBus, {
          gain: 0.22,
          rateMin: 0.86,
          rateMax: 0.96,
          lowpass: 1500,
        })
      ) {
        return;
      }
    }

    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(headshot ? 680 : 480, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.045);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(g);
    g.connect(this.audio.uiBus);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  playMeleeSwing(): void {
    if (!this.audio.sfxBus) return;
    if (
      this.playSample(['melee_swing_1', 'melee_swing_2'], this.audio.sfxBus, {
        gain: 0.55,
        rateMin: 0.88,
        rateMax: 1.08,
      })
    ) {
      return;
    }
    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise) return;
    const now = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(1000, now + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.25, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    s.connect(bp);
    bp.connect(g);
    g.connect(this.audio.sfxBus);
    s.start(now, Math.random(), 0.2);
  }

  playMeleeHit(flesh: boolean): void {
    if (!this.audio.sfxBus) return;
    if (flesh) {
      const ok = this.playSample(['melee_hit_flesh_1', 'melee_hit_flesh_2'], this.audio.sfxBus, {
        gain: 0.72,
        rateMin: 0.86,
        rateMax: 1.04,
      });
      this.playSample(['impact_flesh_1', 'impact_flesh_2'], this.audio.sfxBus, {
        gain: 0.45,
        rateMin: 0.8,
        rateMax: 1.0,
      });
      if (ok) return;
    } else if (
      this.playSample('melee_hit_world', this.audio.sfxBus, {
        gain: 0.62,
        rateMin: 0.92,
        rateMax: 1.12,
      })
    ) {
      return;
    }
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.12);
    g.gain.setValueAtTime(0.5, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g);
    g.connect(this.audio.sfxBus);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playSteelTargetDing(pos?: { x: number; y: number; z: number }): void {
    if (!this.ctx || !this.audio.sfxBus) return;
    const out = this.audio.createSpatialPanner(pos, 4, 120);
    if (
      this.playSample('impact_steel_ding', out, {
        gain: 0.62,
        rateMin: 1.15,
        rateMax: 1.32,
        reverb: true,
      })
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1180;
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  playFootstep(surface: SurfaceMaterial, sprint: boolean): void {
    if (!this.audio.sfxBus) return;
    const keys =
      surface === 'metal' ? ['step_metal_1', 'step_metal_2'] :
      surface === 'puddle' ? ['step_puddle_1', 'step_puddle_2'] :
      surface === 'gravel' ? ['step_gravel_1', 'step_gravel_2'] :
      surface === 'wood' ? ['step_wood_1'] :
      ['step_concrete_1', 'step_concrete_2'];

    const ok = this.playSample(keys, this.audio.sfxBus, {
      gain: sprint ? 0.34 : 0.18,
      rateMin: sprint ? 1.02 : 0.88,
      rateMax: sprint ? 1.16 : 1.02,
    });
    if (ok) {
      if (sprint) {
        // Subtle real cloth/gear rustle when sprinting
        this.playSample('heal_medkit', this.audio.sfxBus, {
          gain: 0.08,
          rateMin: 1.1,
          rateMax: 1.3,
          highpass: 900,
          delay: 0.02,
        });
      }
      return;
    }

    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise) return;
    const now = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(sprint ? 0.18 : 0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    s.connect(lp);
    lp.connect(g);
    g.connect(this.audio.sfxBus);
    s.start(now, Math.random(), 0.1);
  }

  playExplosion(pos?: { x: number; y: number; z: number }, distToPlayer = 0): void {
    if (!this.ctx || !this.audio.sfxBus) return;
    const out = this.audio.createSpatialPanner(pos, 7, 130);

    const played = this.playSample(['explosion_1', 'explosion_2'], out, {
      gain: 1.35,
      rateMin: 0.78,
      rateMax: 0.94,
      reverb: true,
    });
    if (played) {
      // Debris clatter tail using real concrete/metal impact recordings
      this.playSample(['impact_concrete_1', 'impact_concrete_2'], out, {
        gain: 0.55,
        rateMin: 0.75,
        rateMax: 1.0,
        delay: 0.16,
      });
    } else {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(24, now + 0.5);
      og.gain.setValueAtTime(1.2, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
      osc.connect(og);
      og.connect(out);
      osc.start(now);
      osc.stop(now + 0.65);
    }

    if (distToPlayer < 16) {
      this.audio.triggerTinnitus(1.0 - distToPlayer / 16);
    }
  }

  playFlashbang(intensity: number): void {
    if (!this.ctx || !this.audio.sfxBus) return;
    const vol = Math.max(0.35, intensity);
    const played = this.playSample('flashbang_1', this.audio.sfxBus, {
      gain: 1.15 * vol,
      rateMin: 1.05,
      rateMax: 1.18,
      reverb: true,
    });
    if (!played && this.audio.noiseBuffer) {
      const now = this.ctx.currentTime;
      const s = this.ctx.createBufferSource();
      s.buffer = this.audio.noiseBuffer;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(1.1 * vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      s.connect(g);
      g.connect(this.audio.sfxBus);
      s.start(now, 0, 0.3);
    }
    if (intensity > 0.25) {
      this.audio.triggerTinnitus(Math.min(1, intensity * 1.1));
    }
  }

  playToggleSwitch(on: boolean, isNvg = false): void {
    if (!this.ctx || !this.audio.sfxBus) return;
    if (isNvg && on) {
      // Tactical switch click + subtle real NVG capacitor charge whine
      this.playSample('switch_click', this.audio.sfxBus, { gain: 0.38, rateMin: 1.1, rateMax: 1.2 });
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = ctxGainSafe(this.ctx);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1100, now);
      osc.frequency.exponentialRampToValueAtTime(4200, now + 0.36);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(g);
      g.connect(this.audio.sfxBus);
      osc.start(now);
      osc.stop(now + 0.48);
      return;
    }
    if (
      this.playSample('switch_click', this.audio.sfxBus, {
        gain: 0.36,
        rateMin: on ? 1.12 : 0.86,
        rateMax: on ? 1.22 : 0.94,
      })
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = on ? 2000 : 1400;
    g.gain.setValueAtTime(0.1, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    osc.connect(g);
    g.connect(this.audio.sfxBus);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  /** Plays real voice-acted CC0 zombie vocals (artisticdude, rubberduck, starninjas). */
  playZombieSound(
    type: 'groan' | 'attack' | 'death' | 'boss' | 'hit',
    pos?: { x: number; y: number; z: number }
  ): void {
    if (!this.ctx || !this.audio.sfxBus) return;
    const out = this.audio.createSpatialPanner(pos, type === 'boss' ? 7 : 4.2, type === 'boss' ? 85 : 58);

    const cfg: Record<typeof type, { keys: string[]; gain: number; rateMin: number; rateMax: number; lowpass?: number }> = {
      groan:  { keys: ['zombie_groan_1', 'zombie_groan_2', 'zombie_groan_3', 'zombie_groan_4'], gain: 0.56, rateMin: 0.86, rateMax: 1.04, lowpass: 2400 },
      attack: { keys: ['zombie_attack_1', 'zombie_attack_2', 'zombie_attack_3'],                 gain: 0.72, rateMin: 0.90, rateMax: 1.08, lowpass: 2800 },
      death:  { keys: ['zombie_death_1', 'zombie_death_2', 'zombie_death_3'],                    gain: 0.68, rateMin: 0.84, rateMax: 1.02, lowpass: 2300 },
      hit:    { keys: ['zombie_hit_1', 'zombie_hit_2', 'zombie_hit_3'],                          gain: 0.50, rateMin: 0.80, rateMax: 0.96, lowpass: 1900 },
      boss:   { keys: ['zombie_boss_1', 'zombie_boss_2', 'zombie_boss_3'],                       gain: 0.95, rateMin: 0.72, rateMax: 0.86, lowpass: 1800 },
    };

    const c = cfg[type];
    const played = this.playSample(c.keys, out, {
      gain: c.gain,
      rateMin: c.rateMin,
      rateMax: c.rateMax,
      lowpass: c.lowpass,
      reverb: type === 'boss' || type === 'attack',
    });

    // Real CC0 corpse floor thump synced with skeletal collapse on zombie death
    if (type === 'death') {
      this.playSample('melee_hit_world', out, {
        gain: 0.36,
        rateMin: 0.62,
        rateMax: 0.75,
        lowpass: 420,
        delay: 0.44,
      });
    }

    if (played) return;

    // Minimal fallback only if CC0 vocal hasn't decoded yet
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(type === 'boss' ? 75 : 115, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.4);
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(lp);
    lp.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.45);
  }

  playZombieFootstep(pos: { x: number; y: number; z: number }, heavy = false): void {
    if (!this.ctx || !this.audio.sfxBus) return;
    const out = this.audio.createSpatialPanner(pos, heavy ? 5.5 : 3.2, heavy ? 42 : 24);
    if (
      this.playSample(['zombie_step_1', 'zombie_step_2'], out, {
        gain: heavy ? 0.48 : 0.24,
        rateMin: heavy ? 0.65 : 0.85,
        rateMax: heavy ? 0.78 : 1.02,
        lowpass: heavy ? 680 : 1800,
      })
    ) {
      return;
    }
  }

  playRadioChirp(): void {
    if (!this.audio.voiceBus) return;
    if (
      this.playSample('radio_chirp', this.audio.voiceBus, {
        gain: 0.34,
        rateMin: 0.95,
        rateMax: 1.08,
      })
    ) {
      return;
    }
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1680, now);
    osc.frequency.setValueAtTime(1920, now + 0.035);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g);
    g.connect(this.audio.voiceBus);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playHealOrPlate(isPlate: boolean): void {
    if (!this.audio.sfxBus) return;
    if (isPlate) {
      if (this.playSample('armor_plate', this.audio.sfxBus, { gain: 0.56, rateMin: 0.92, rateMax: 1.06 })) {
        return;
      }
    } else {
      const ok = this.playSample('heal_medkit', this.audio.sfxBus, { gain: 0.48, rateMin: 0.88, rateMax: 1.02 });
      this.playSample('heal_medkit', this.audio.sfxBus, { gain: 0.42, rateMin: 0.98, rateMax: 1.12, delay: 0.2 });
      if (ok) return;
    }
    const ctx = this.ctx;
    const noise = this.audio.noiseBuffer;
    if (!ctx || !noise) return;
    const now = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = isPlate ? 1200 : 2400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.2, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    s.connect(bp);
    bp.connect(g);
    g.connect(this.audio.sfxBus);
    s.start(now, Math.random(), 0.3);
  }

  playUI(kind: 'click' | 'hover' | 'buy' | 'rankup'): void {
    if (!this.audio.uiBus) return;
    const map: Record<typeof kind, { key: string; gain: number; rateMin: number; rateMax: number }> = {
      hover:  { key: 'ui_hover',  gain: 0.14, rateMin: 1.05, rateMax: 1.15 },
      click:  { key: 'ui_click',  gain: 0.34, rateMin: 0.98, rateMax: 1.04 },
      buy:    { key: 'ui_buy',    gain: 0.42, rateMin: 0.98, rateMax: 1.04 },
      rankup: { key: 'ui_rankup', gain: 0.46, rateMin: 0.98, rateMax: 1.02 },
    };
    const cfg = map[kind];
    if (this.playSample(cfg.key, this.audio.uiBus, cfg)) return;

    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = kind === 'hover' ? 1400 : 880;
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(g);
    g.connect(this.audio.uiBus);
    osc.start(now);
    osc.stop(now + 0.06);
  }
}

function ctxGainSafe(ctx: AudioContext): GainNode {
  return ctx.createGain();
}
