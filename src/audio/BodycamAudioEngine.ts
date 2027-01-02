import { AudioSettings } from '../types/settings';
import { clamp, damp } from '../core/MathUtils';
import { AssetManager } from '../assets/AssetManager';

function createClippingCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const drive = 1 + amount * 6.5;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    // Asymmetric cheap-MEMS bodycam microphone soft/hard clipping curve
    const biased = x > 0 ? x * 1.08 : x * 0.96;
    const sat = Math.tanh(biased * drive);
    curve[i] = clamp(sat * (1.0 + amount * 0.08), -0.96, 0.96);
  }
  return curve;
}

function createNoiseBuffer(ctx: AudioContext, seconds = 2.0): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buf;
}

function createImpulseResponse(
  ctx: AudioContext,
  duration: number,
  decay: number,
  bright: boolean
): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * duration);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, decay);
      let s = (Math.random() * 2 - 1) * env;
      // Early concrete reflections for slapback realism
      if (bright && i < ctx.sampleRate * 0.08) {
        if (i % 640 < 18 || i % 1020 < 14) s *= 1.85;
      }
      const alpha = bright ? 0.42 : 0.16;
      lp += alpha * (s - lp);
      d[i] = (bright ? s * 0.5 + lp * 0.5 : lp) * 0.8;
    }
  }
  return buf;
}

export class BodycamAudioEngine {
  public ctx: AudioContext | null = null;
  public noiseBuffer: AudioBuffer | null = null;

  public masterGain: GainNode | null = null;
  public sfxBus: GainNode | null = null;
  public reverbSendIndoor: GainNode | null = null;
  public reverbSendOutdoor: GainNode | null = null;
  public ambienceBus: GainNode | null = null;
  public voiceBus: GainNode | null = null;
  public uiBus: GainNode | null = null;

  private clipNode: WaveShaperNode | null = null;
  private agcNode: DynamicsCompressorNode | null = null;
  private indoorWet: GainNode | null = null;
  private outdoorWet: GainNode | null = null;
  private ambienceNodes: AudioNode[] = [];
  private ambienceStops: Array<() => void> = [];
  private ambienceSessionId = 0;
  private decodedBuffers = new Map<string, AudioBuffer>();
  private decodingKeys = new Set<string>();
  private currentIndoorBlend = 0.5;
  private settings: AudioSettings;
  private initialized = false;

  // Active tinnitus state
  private tinnitusGain: GainNode | null = null;
  private tinnitusLevel = 0;

  constructor(settings: AudioSettings) {
    this.settings = settings;
  }

  unlock(): void {
    if (!this.initialized) {
      this.init();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.ensureDecodedSamples();
  }

  ensureDecodedSamples(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const assets = AssetManager.get();
    for (const [key, raw] of assets.sfxRaw.entries()) {
      if (this.decodedBuffers.has(key) || this.decodingKeys.has(key)) continue;
      this.decodingKeys.add(key);
      const copy = raw.slice(0);
      ctx
        .decodeAudioData(copy)
        .then((buf) => {
          this.decodedBuffers.set(key, buf);
        })
        .catch(() => {
          // Allow retry only if context was interrupted; otherwise keep fallback
        });
    }
  }

  getSample(key: string): AudioBuffer | null {
    this.ensureDecodedSamples();
    return this.decodedBuffers.get(key) ?? null;
  }

  pickSample(keys: string[]): AudioBuffer | null {
    this.ensureDecodedSamples();
    const avail: AudioBuffer[] = [];
    for (const k of keys) {
      const b = this.decodedBuffers.get(k);
      if (b) avail.push(b);
    }
    if (avail.length === 0) return null;
    return avail[Math.floor(Math.random() * avail.length)];
  }

  getDecodedCount(): number {
    return this.decodedBuffers.size;
  }

  private init(): void {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;
      this.initialized = true;
      this.noiseBuffer = createNoiseBuffer(ctx, 2.5);

      this.masterGain = ctx.createGain();
      this.masterGain.connect(ctx.destination);

      this.sfxBus = ctx.createGain();
      this.ambienceBus = ctx.createGain();
      this.voiceBus = ctx.createGain();
      this.uiBus = ctx.createGain();

      // Bodycam MEMS microphone overdrive/clipping stage
      this.clipNode = ctx.createWaveShaper();
      this.clipNode.oversample = '2x';

      // Fast-attack Automatic Gain Control (AGC) ducking
      this.agcNode = ctx.createDynamicsCompressor();
      this.agcNode.threshold.value = -16;
      this.agcNode.knee.value = 12;
      this.agcNode.ratio.value = 8;
      this.agcNode.attack.value = 0.003;
      this.agcNode.release.value = 0.16;

      // Dual convolution reverb (indoor metallic slapback vs outdoor urban tail)
      const indoorConv = ctx.createConvolver();
      indoorConv.buffer = createImpulseResponse(ctx, 1.35, 2.6, true);
      const outdoorConv = ctx.createConvolver();
      outdoorConv.buffer = createImpulseResponse(ctx, 2.1, 3.2, false);

      this.reverbSendIndoor = ctx.createGain();
      this.reverbSendOutdoor = ctx.createGain();
      this.indoorWet = ctx.createGain();
      this.outdoorWet = ctx.createGain();

      this.reverbSendIndoor.connect(indoorConv);
      indoorConv.connect(this.indoorWet);
      this.indoorWet.connect(this.sfxBus);

      this.reverbSendOutdoor.connect(outdoorConv);
      outdoorConv.connect(this.outdoorWet);
      this.outdoorWet.connect(this.sfxBus);

      // Signal routing: sfxBus -> clipNode -> agcNode -> masterGain
      this.sfxBus.connect(this.clipNode);
      this.clipNode.connect(this.agcNode);
      this.agcNode.connect(this.masterGain);

      // Radio PTT bandpass filter for bot comms
      const radioHp = ctx.createBiquadFilter();
      radioHp.type = 'highpass';
      radioHp.frequency.value = 480;
      const radioLp = ctx.createBiquadFilter();
      radioLp.type = 'lowpass';
      radioLp.frequency.value = 2850;
      const radioDrive = ctx.createWaveShaper();
      radioDrive.curve = createClippingCurve(0.32);

      this.voiceBus.connect(radioHp);
      radioHp.connect(radioLp);
      radioLp.connect(radioDrive);
      radioDrive.connect(this.masterGain);

      this.ambienceBus.connect(this.masterGain);
      this.uiBus.connect(this.masterGain);

      // Tinnitus persistent dual oscillator (gain = 0 until flash/explosion)
      this.tinnitusGain = ctx.createGain();
      this.tinnitusGain.gain.value = 0;
      const oscA = ctx.createOscillator();
      oscA.type = 'sine';
      oscA.frequency.value = 3920;
      const oscB = ctx.createOscillator();
      oscB.type = 'sine';
      oscB.frequency.value = 4180;
      oscA.connect(this.tinnitusGain);
      oscB.connect(this.tinnitusGain);
      this.tinnitusGain.connect(this.masterGain);
      oscA.start();
      oscB.start();

      this.applySettings(this.settings);
    } catch {
      this.initialized = false;
    }
  }

  applySettings(settings: AudioSettings): void {
    this.settings = settings;
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(settings.masterVolume, t, 0.02);
    this.sfxBus?.gain.setTargetAtTime(settings.sfxVolume, t, 0.02);
    this.ambienceBus?.gain.setTargetAtTime(settings.ambienceVolume * 0.42, t, 0.04);
    this.voiceBus?.gain.setTargetAtTime(settings.voiceVolume * 0.75, t, 0.02);
    this.uiBus?.gain.setTargetAtTime(settings.uiVolume * 0.55, t, 0.02);

    if (this.clipNode) {
      const amount = settings.micClipping ? settings.micClippingIntensity : 0.02;
      this.clipNode.curve = createClippingCurve(amount);
    }
    if (this.agcNode) {
      this.agcNode.ratio.setTargetAtTime(settings.agc ? 9.0 : 1.2, t, 0.04);
      this.agcNode.threshold.setTargetAtTime(settings.agc ? -16 : -2, t, 0.04);
    }
    this.updateReverbWet();
  }

  private updateReverbWet(): void {
    if (!this.indoorWet || !this.outdoorWet || !this.ctx) return;
    const enabled = this.settings.reverb ? 1 : 0;
    const t = this.ctx.currentTime;
    this.indoorWet.gain.setTargetAtTime(this.currentIndoorBlend * 0.46 * enabled, t, 0.06);
    this.outdoorWet.gain.setTargetAtTime((1 - this.currentIndoorBlend) * 0.34 * enabled, t, 0.06);
  }

  setEnvironmentIndoor(indoorFactor: number, dt: number): void {
    this.currentIndoorBlend = damp(this.currentIndoorBlend, clamp(indoorFactor, 0, 1), 3.0, dt);
    this.updateReverbWet();

    if (this.tinnitusLevel > 0.001 && this.tinnitusGain && this.ctx) {
      this.tinnitusLevel = Math.max(0, this.tinnitusLevel - dt * 0.24);
      this.tinnitusGain.gain.setTargetAtTime(
        this.settings.tinnitus ? this.tinnitusLevel * 0.075 : 0,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  triggerTinnitus(intensity: number): void {
    if (!this.settings.tinnitus) return;
    this.tinnitusLevel = Math.min(1.0, Math.max(this.tinnitusLevel, intensity));
  }

  updateListener(pos: { x: number; y: number; z: number }, forward: { x: number; y: number; z: number }, up: { x: number; y: number; z: number }): void {
    if (!this.ctx) return;
    const listener = this.ctx.listener;
    if (listener.positionX) {
      const t = this.ctx.currentTime;
      listener.positionX.setTargetAtTime(pos.x, t, 0.015);
      listener.positionY.setTargetAtTime(pos.y, t, 0.015);
      listener.positionZ.setTargetAtTime(pos.z, t, 0.015);
      listener.forwardX.setTargetAtTime(forward.x, t, 0.015);
      listener.forwardY.setTargetAtTime(forward.y, t, 0.015);
      listener.forwardZ.setTargetAtTime(forward.z, t, 0.015);
      listener.upX.setTargetAtTime(up.x, t, 0.015);
      listener.upY.setTargetAtTime(up.y, t, 0.015);
      listener.upZ.setTargetAtTime(up.z, t, 0.015);
    }
  }

  startAmbience(mood: 'overcast' | 'duskRain' | 'underground' | 'menu'): void {
    this.unlock();
    this.stopAmbience();
    if (!this.ctx || !this.noiseBuffer || !this.ambienceBus) return;
    const ctx = this.ctx;
    const sessionId = ++this.ambienceSessionId;

    const sampleKey =
      mood === 'duskRain' ? 'amb_rain' :
      mood === 'underground' ? 'amb_underground' :
      'amb_overcast';

    const startRealLoop = (buf: AudioBuffer) => {
      if (sessionId !== this.ambienceSessionId || !this.ctx || !this.ambienceBus) return;
      this.stopAmbienceNodesOnly();
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = mood === 'menu' ? 0.85 : 1.0;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value =
        mood === 'duskRain' ? 5200 :
        mood === 'underground' ? 420 :
        mood === 'overcast' ? 950 :
        520;

      const gain = ctx.createGain();
      const targetGain =
        mood === 'duskRain' ? 0.48 :
        mood === 'underground' ? 0.45 :
        mood === 'overcast' ? 0.30 :
        0.18;
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(targetGain, ctx.currentTime + 0.6);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ambienceBus);
      src.start();

      this.ambienceNodes = [src, filter, gain];
      this.ambienceStops = [() => { try { src.stop(); } catch {} }];
    };

    const existing = this.getSample(sampleKey);
    if (existing) {
      startRealLoop(existing);
      return;
    }

    // If raw bytes exist, decode this ambience track immediately and start it
    const raw = AssetManager.get().sfxRaw.get(sampleKey);
    if (raw) {
      this.decodingKeys.add(sampleKey);
      ctx
        .decodeAudioData(raw.slice(0))
        .then((buf) => {
          this.decodedBuffers.set(sampleKey, buf);
          startRealLoop(buf);
        })
        .catch(() => {
          if (sessionId === this.ambienceSessionId) this.startProceduralAmbienceFallback(mood);
        });
      return;
    }

    this.startProceduralAmbienceFallback(mood);
  }

  private startProceduralAmbienceFallback(mood: 'overcast' | 'duskRain' | 'underground' | 'menu'): void {
    if (!this.ctx || !this.noiseBuffer || !this.ambienceBus) return;
    const ctx = this.ctx;
    const bedSrc = ctx.createBufferSource();
    bedSrc.buffer = this.noiseBuffer;
    bedSrc.loop = true;
    const bedFilter = ctx.createBiquadFilter();
    bedFilter.type = 'lowpass';
    bedFilter.frequency.value = mood === 'underground' ? 145 : mood === 'duskRain' ? 210 : 190;
    const bedGain = ctx.createGain();
    bedGain.gain.value = mood === 'menu' ? 0.12 : mood === 'underground' ? 0.36 : 0.20;
    bedSrc.connect(bedFilter);
    bedFilter.connect(bedGain);
    bedGain.connect(this.ambienceBus);
    bedSrc.start();

    this.ambienceNodes = [bedSrc, bedFilter, bedGain];
    this.ambienceStops = [() => { try { bedSrc.stop(); } catch {} }];
  }

  private stopAmbienceNodesOnly(): void {
    for (const stop of this.ambienceStops) stop();
    for (const node of this.ambienceNodes) {
      try { node.disconnect(); } catch {}
    }
    this.ambienceStops = [];
    this.ambienceNodes = [];
  }

  stopAmbience(): void {
    this.ambienceSessionId++;
    this.stopAmbienceNodesOnly();
  }

  createSpatialPanner(pos?: { x: number; y: number; z: number }, refDist = 4, maxDist = 75): AudioNode {
    if (!this.ctx) return this.sfxBus!;
    if (!pos) return this.sfxBus!;
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = refDist;
    p.maxDistance = maxDist;
    p.rolloffFactor = 1.25;
    p.positionX.value = pos.x;
    p.positionY.value = pos.y;
    p.positionZ.value = pos.z;
    p.connect(this.sfxBus!);
    if (this.settings.reverb && this.reverbSendIndoor && this.reverbSendOutdoor) {
      p.connect(this.reverbSendIndoor);
      p.connect(this.reverbSendOutdoor);
    }
    return p;
  }
}
