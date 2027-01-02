export type WeaponCategory = 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'heavy';
export type FireMode = 'semi' | 'burst' | 'auto';
export type AttachmentSlot = 'optic' | 'muzzle' | 'underbarrel' | 'magazine';
export type WeaponSlot = 'primary' | 'secondary';
export type Caliber = '9mm' | '45acp' | '357mag' | '50ae' | '46mm' | '556' | '545' | '762' | '9x39' | '12ga' | '338';

export type WeaponArchetype =
  | 'pistol_compact'
  | 'pistol_classic'
  | 'pistol_heavy'
  | 'pdw_mp7'
  | 'smg_mp5'
  | 'smg_vector'
  | 'rifle_ar'
  | 'rifle_ak'
  | 'rifle_scar'
  | 'shotgun_pump'
  | 'shotgun_semi'
  | 'lmg_saw'
  | 'sniper_bolt';

export interface WeaponDefinition {
  id: string;
  name: string;
  shortName: string;
  category: WeaponCategory;
  slot: WeaponSlot;
  archetype: WeaponArchetype;
  caliber: Caliber;
  description: string;
  damage: number;
  headshotMult: number;
  rpm: number;
  magSize: number;
  reserveAmmo: number;
  reloadTime: number;
  emptyReloadTime: number;
  adsTime: number;
  hipSpread: number; // radians
  adsSpread: number; // radians
  recoilKickBack: number;
  recoilPitch: number; // radians per shot
  recoilYaw: number; // max radians random yaw
  pelletCount: number;
  fireModes: FireMode[];
  bulletSpeed: number; // m/s for tracer feel
  penetration: number; // 0-1
  range: number; // effective falloff start (m)
  mobility: number; // 0.7 - 1.05 speed multiplier
  unlockRank: number;
  price: number;
  barrelLength: number;
  opticRailY: number;
  opticRailZ: number;
  muzzleOffset: [number, number, number];
  underbarrelOffset: [number, number, number];
  ejectOffset: [number, number, number];
  hipPosition: [number, number, number];
  adsOffsetY: number;
  pumpAction?: boolean;
  boltAction?: boolean;
}

export interface AttachmentDefinition {
  id: string;
  name: string;
  slot: AttachmentSlot;
  description: string;
  price: number;
  unlockRank: number;
  zoom?: number; // ADS FOV multiplier (e.g. 1.25, 2.6, 5.0)
  recoilMult?: number;
  hipSpreadMult?: number;
  adsSpreadMult?: number;
  adsTimeMult?: number;
  reloadTimeMult?: number;
  magSizeMult?: number;
  soundMult?: number;
  suppressed?: boolean;
  hasLaser?: boolean;
  muzzleFlashMult?: number;
  statPreview: {
    damage?: number;
    fireRate?: number;
    accuracy?: number;
    recoil?: number;
    range?: number;
    mobility?: number;
  };
}

export interface WeaponSkinDefinition {
  id: string;
  name: string;
  description: string;
  price: number;
  unlockRank: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  metalness: number;
  roughness: number;
  pattern: 'solid' | 'digital' | 'worn' | 'carbon' | 'gold';
}

export interface WeaponLoadoutConfig {
  optic: string;
  muzzle: string;
  underbarrel: string;
  magazine: string;
}

export interface ComputedWeaponStats {
  damage: number;
  headshotMult: number;
  rpm: number;
  magSize: number;
  reserveAmmo: number;
  reloadTime: number;
  emptyReloadTime: number;
  adsTime: number;
  hipSpread: number;
  adsSpread: number;
  recoilKickBack: number;
  recoilPitch: number;
  recoilYaw: number;
  pelletCount: number;
  zoom: number;
  suppressed: boolean;
  hasLaser: boolean;
  soundMult: number;
  muzzleFlashMult: number;
  range: number;
  mobility: number;
  bars: {
    damage: number;
    fireRate: number;
    accuracy: number;
    recoil: number;
    range: number;
    mobility: number;
  };
}

export interface WeaponRuntimeState {
  weaponId: string;
  ammoInMag: number;
  reserveAmmo: number;
  fireModeIndex: number;
  reloading: boolean;
  reloadTimer: number;
  reloadDuration: number;
  reloadEmpty: boolean;
  cycleTimer: number; // for bolt/pump action
  overclockTier: number; // 0..3 zombie field shop damage upgrade
}
