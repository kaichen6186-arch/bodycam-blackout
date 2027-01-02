export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra' | 'max' | 'custom';
export type ShadowQuality = 'low' | 'medium' | 'high' | 'ultra' | 'max';
export type AOQuality = 'off' | 'low' | 'high' | 'ultra' | 'max';
export type TelemetryMode = 'off' | 'fps' | 'full';
export type OSDStyle = 'full' | 'minimal' | 'off';
export type CameraMount = 'chest' | 'helmet' | 'eye';
export type NvgPhosphor = 'white' | 'green' | 'thermal';
export type HudMode = 'hardcore' | 'tactical' | 'assist';
export type CrosshairMode = 'off' | 'dot' | 'dynamic';
export type HitmarkerStyle = 'off' | 'minimal' | 'tactical';
export type GoreLevel = 'off' | 'low' | 'high';

export type KeybindAction =
  | 'moveForward'
  | 'moveBackward'
  | 'moveLeft'
  | 'moveRight'
  | 'jump'
  | 'sprint'
  | 'crouch'
  | 'leanLeft'
  | 'leanRight'
  | 'fire'
  | 'ads'
  | 'reload'
  | 'fireMode'
  | 'weaponPrimary'
  | 'weaponSecondary'
  | 'melee'
  | 'flashlight'
  | 'laser'
  | 'nvg'
  | 'fragGrenade'
  | 'flashbang'
  | 'medkit'
  | 'armorPlate'
  | 'fieldShop'
  | 'squadCommand'
  | 'scoreboard'
  | 'inspect'
  | 'pause';

export const KEYBIND_LABELS: Record<KeybindAction, string> = {
  moveForward: 'Move Forward',
  moveBackward: 'Move Backward',
  moveLeft: 'Move Left',
  moveRight: 'Move Right',
  jump: 'Jump / Vault',
  sprint: 'Tactical Sprint',
  crouch: 'Crouch',
  leanLeft: 'Lean Left',
  leanRight: 'Lean Right',
  fire: 'Fire Weapon',
  ads: 'Aim Down Sights (ADS)',
  reload: 'Reload',
  fireMode: 'Switch Fire Mode',
  weaponPrimary: 'Primary Weapon',
  weaponSecondary: 'Secondary Weapon',
  melee: 'Melee Strike',
  flashlight: 'Toggle Flashlight',
  laser: 'Toggle Laser',
  nvg: 'Toggle Night Vision',
  fragGrenade: 'Frag Grenade',
  flashbang: 'Flashbang',
  medkit: 'Use Medkit',
  armorPlate: 'Insert Armor Plate',
  fieldShop: 'Field Supply Shop',
  squadCommand: 'Squad Orders',
  scoreboard: 'Tactical Scoreboard',
  inspect: 'Inspect Weapon',
  pause: 'Pause / Menu',
};

export interface GraphicsSettings {
  preset: QualityPreset;
  resolutionScale: number; // 0.5 - 2.0
  shadowQuality: ShadowQuality;
  aoQuality: AOQuality;
  smaa: boolean;
  bloom: boolean;
  bloomIntensity: number; // 0 - 1.5
  volumetrics: boolean;
  godrays: boolean;
  planarReflections: boolean;
  decalLimit: number; // 20 - 250
  fov: number; // 70 - 120
  telemetry: TelemetryMode;
  fullscreen: boolean;
}

export interface BodycamSettings {
  distortion: number; // 0 - 0.45
  chromaticAberration: number; // 0 - 0.015
  grain: number; // 0 - 0.14
  sharpness: number; // 0 - 1.2
  lensHalation: number; // 0 - 1.0
  autoExposure: boolean;
  exposureBias: number; // -1.5 to 1.5 EV
  osdStyle: OSDStyle;
  callsign: string;
  unitId: string;
  cameraMount: CameraMount;
  freeAimDeadzone: number; // 0 - 1.0
  headbob: number; // 0 - 1.5
  weaponSway: number; // 0 - 1.5
  lensDroplets: boolean;
  nvgPhosphor: NvgPhosphor;
}

export interface ControlsSettings {
  sensitivity: number; // 0.2 - 3.5
  adsSensitivity: number; // 0.2 - 1.5
  invertY: boolean;
  toggleAds: boolean;
  toggleCrouch: boolean;
  toggleSprint: boolean;
  toggleLean: boolean;
  keybinds: Record<KeybindAction, string>;
}

export interface AudioSettings {
  masterVolume: number; // 0 - 1
  sfxVolume: number; // 0 - 1
  ambienceVolume: number; // 0 - 1
  voiceVolume: number; // 0 - 1
  uiVolume: number; // 0 - 1
  micClipping: boolean;
  micClippingIntensity: number; // 0 - 1
  reverb: boolean;
  tinnitus: boolean;
  agc: boolean;
}

export interface GameplaySettings {
  hudMode: HudMode;
  crosshair: CrosshairMode;
  hitmarkerStyle: HitmarkerStyle;
  damageVignette: boolean;
  defaultDifficulty: 'recruit' | 'veteran' | 'tactical' | 'nightmare';
  goreLevel: GoreLevel;
  iffIndicators: 'both' | 'allies' | 'off';
  iffIndicatorSize: 'small' | 'medium' | 'large';
  iffShowNames: boolean;
  iffShowHealth: boolean;
}

export interface GameSettings {
  graphics: GraphicsSettings;
  bodycam: BodycamSettings;
  controls: ControlsSettings;
  audio: AudioSettings;
  gameplay: GameplaySettings;
}

export const DEFAULT_KEYBINDS: Record<KeybindAction, string> = {
  moveForward: 'KeyW',
  moveBackward: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  jump: 'Space',
  sprint: 'ShiftLeft',
  crouch: 'KeyC',
  leanLeft: 'KeyQ',
  leanRight: 'KeyE',
  fire: 'Mouse0',
  ads: 'Mouse2',
  reload: 'KeyR',
  fireMode: 'KeyX',
  weaponPrimary: 'Digit1',
  weaponSecondary: 'Digit2',
  melee: 'KeyV',
  flashlight: 'KeyF',
  laser: 'KeyT',
  nvg: 'KeyN',
  fragGrenade: 'KeyG',
  flashbang: 'KeyH',
  medkit: 'Digit4',
  armorPlate: 'Digit5',
  fieldShop: 'KeyB',
  squadCommand: 'KeyZ',
  scoreboard: 'Tab',
  inspect: 'KeyI',
  pause: 'Escape',
};

export const DEFAULT_SETTINGS: GameSettings = {
  graphics: {
    preset: 'max',
    resolutionScale: 1.5,
    shadowQuality: 'max',
    aoQuality: 'max',
    smaa: true,
    bloom: true,
    bloomIntensity: 0.42,
    volumetrics: true,
    godrays: true,
    planarReflections: true,
    decalLimit: 250,
    fov: 104,
    telemetry: 'off',
    fullscreen: true,
  },
  bodycam: {
    distortion: 0.28,
    chromaticAberration: 0.0044,
    grain: 0.020,
    sharpness: 0.42,
    lensHalation: 0.56,
    autoExposure: true,
    exposureBias: -0.06,
    osdStyle: 'full',
    callsign: 'SPECTRE-1',
    unitId: 'X60A417B',
    cameraMount: 'chest',
    freeAimDeadzone: 0.15,
    headbob: 0.75,
    weaponSway: 1.12,
    lensDroplets: true,
    nvgPhosphor: 'white',
  },
  controls: {
    sensitivity: 1.0,
    adsSensitivity: 0.62,
    invertY: false,
    toggleAds: false,
    toggleCrouch: true,
    toggleSprint: false,
    toggleLean: false,
    keybinds: { ...DEFAULT_KEYBINDS },
  },
  audio: {
    masterVolume: 0.85,
    sfxVolume: 0.9,
    ambienceVolume: 0.5,
    voiceVolume: 0.85,
    uiVolume: 0.6,
    micClipping: true,
    micClippingIntensity: 0.6,
    reverb: true,
    tinnitus: true,
    agc: true,
  },
  gameplay: {
    hudMode: 'tactical',
    crosshair: 'off',
    hitmarkerStyle: 'minimal',
    damageVignette: true,
    defaultDifficulty: 'veteran',
    goreLevel: 'high',
    iffIndicators: 'both',
    iffIndicatorSize: 'medium',
    iffShowNames: true,
    iffShowHealth: true,
  },
};

export function applyQualityPreset(
  settings: GameSettings,
  preset: Exclude<QualityPreset, 'custom'>
): GameSettings {
  const next = structuredClone(settings);
  next.graphics.preset = preset;
  switch (preset) {
    case 'low':
      next.graphics.resolutionScale = 0.75;
      next.graphics.shadowQuality = 'low';
      next.graphics.aoQuality = 'off';
      next.graphics.smaa = false;
      next.graphics.bloom = false;
      next.graphics.bloomIntensity = 0;
      next.graphics.volumetrics = false;
      next.graphics.godrays = false;
      next.graphics.planarReflections = false;
      next.graphics.decalLimit = 40;
      break;
    case 'medium':
      next.graphics.resolutionScale = 0.95;
      next.graphics.shadowQuality = 'medium';
      next.graphics.aoQuality = 'low';
      next.graphics.smaa = true;
      next.graphics.bloom = true;
      next.graphics.bloomIntensity = 0.28;
      next.graphics.volumetrics = true;
      next.graphics.godrays = false;
      next.graphics.planarReflections = false;
      next.graphics.decalLimit = 90;
      break;
    case 'high':
      next.graphics.resolutionScale = 1.05;
      next.graphics.shadowQuality = 'high';
      next.graphics.aoQuality = 'high';
      next.graphics.smaa = true;
      next.graphics.bloom = true;
      next.graphics.bloomIntensity = 0.36;
      next.graphics.volumetrics = true;
      next.graphics.godrays = false;
      next.graphics.planarReflections = false;
      next.graphics.decalLimit = 140;
      break;
    case 'ultra':
      next.graphics.resolutionScale = 1.25;
      next.graphics.shadowQuality = 'ultra';
      next.graphics.aoQuality = 'ultra';
      next.graphics.smaa = true;
      next.graphics.bloom = true;
      next.graphics.bloomIntensity = 0.40;
      next.graphics.volumetrics = true;
      next.graphics.godrays = true;
      next.graphics.planarReflections = true;
      next.graphics.decalLimit = 200;
      break;
    case 'max':
      next.graphics.resolutionScale = 1.5;
      next.graphics.shadowQuality = 'max';
      next.graphics.aoQuality = 'max';
      next.graphics.smaa = true;
      next.graphics.bloom = true;
      next.graphics.bloomIntensity = 0.42;
      next.graphics.volumetrics = true;
      next.graphics.godrays = true;
      next.graphics.planarReflections = true;
      next.graphics.decalLimit = 250;
      break;
  }
  return next;
}

export function formatKeybind(code: string): string {
  if (!code) return 'NONE';
  if (code === 'Mouse0') return 'LMB';
  if (code === 'Mouse1') return 'MMB';
  if (code === 'Mouse2') return 'RMB';
  if (code === 'Mouse3') return 'M4';
  if (code === 'Mouse4') return 'M5';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'SHIFT';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'CTRL';
  if (code === 'AltLeft' || code === 'AltRight') return 'ALT';
  if (code === 'Space') return 'SPACE';
  if (code === 'Escape') return 'ESC';
  if (code === 'Tab') return 'TAB';
  return code.toUpperCase();
}
