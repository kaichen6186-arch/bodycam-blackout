import {
  AttachmentDefinition,
  ComputedWeaponStats,
  WeaponDefinition,
  WeaponLoadoutConfig,
  WeaponSkinDefinition,
} from '../types/weapons';
import { ContractDefinition, PerkDefinition } from '../types/game';

export const ATTACHMENTS: AttachmentDefinition[] = [
  // Optics
  {
    id: 'iron',
    name: 'Standard Iron Sights',
    slot: 'optic',
    description: 'Factory steel iron sights. Fast ADS acquisition.',
    price: 0,
    unlockRank: 1,
    zoom: 1.18,
    adsTimeMult: 0.95,
    statPreview: { mobility: 3 },
  },
  {
    id: 'eotech_holo',
    name: 'EOTech EXPS3 Holo',
    slot: 'optic',
    description: 'Holographic 68-MOA ring-dot optic. Crisp wide field of view.',
    price: 450,
    unlockRank: 1,
    zoom: 1.28,
    adsSpreadMult: 0.88,
    statPreview: { accuracy: 8 },
  },
  {
    id: 'aimpoint_t2',
    name: 'Aimpoint Micro T-2',
    slot: 'optic',
    description: 'Ultra-light enclosed red dot tube. Zero parallax target tracking.',
    price: 600,
    unlockRank: 3,
    zoom: 1.32,
    adsTimeMult: 0.94,
    adsSpreadMult: 0.85,
    statPreview: { accuracy: 10, mobility: 4 },
  },
  {
    id: 'acog_4x',
    name: 'Trijicon ACOG 4x32',
    slot: 'optic',
    description: 'Rugged mid-range magnified prism optic with chevron reticle.',
    price: 950,
    unlockRank: 5,
    zoom: 2.6,
    adsTimeMult: 1.06,
    adsSpreadMult: 0.72,
    statPreview: { accuracy: 18, range: 20, mobility: -6 },
  },
  {
    id: 'sniper_8x',
    name: 'Schmidt & Bender 8x',
    slot: 'optic',
    description: 'High-magnification mil-dot precision scope for extreme range.',
    price: 1300,
    unlockRank: 8,
    zoom: 5.0,
    adsTimeMult: 1.12,
    adsSpreadMult: 0.55,
    statPreview: { accuracy: 25, range: 35, mobility: -12 },
  },

  // Muzzles
  {
    id: 'standard_fh',
    name: 'A2 Flash Hider',
    slot: 'muzzle',
    description: 'Standard slotted muzzle birdcage.',
    price: 0,
    unlockRank: 1,
    statPreview: {},
  },
  {
    id: 'suppressor',
    name: 'SureFire SOCOM RC2',
    slot: 'muzzle',
    description: 'Suppresses acoustic signature, hides from bot audio aggro, cuts flash 75%.',
    price: 750,
    unlockRank: 2,
    suppressed: true,
    soundMult: 0.35,
    muzzleFlashMult: 0.25,
    recoilMult: 0.92,
    adsTimeMult: 1.04,
    statPreview: { recoil: 6, range: 4, mobility: -3 },
  },
  {
    id: 'compensator',
    name: 'Lantac Dragon Brake',
    slot: 'muzzle',
    description: 'Ported muzzle brake drastically reducing muzzle climb.',
    price: 600,
    unlockRank: 4,
    recoilMult: 0.78,
    soundMult: 1.12,
    statPreview: { recoil: 18 },
  },

  // Underbarrel
  {
    id: 'none',
    name: 'Bare Rail',
    slot: 'underbarrel',
    description: 'No underbarrel attachment fitted.',
    price: 0,
    unlockRank: 1,
    statPreview: {},
  },
  {
    id: 'peq15_laser',
    name: 'PEQ-15 Tactical Laser',
    slot: 'underbarrel',
    description: 'Projects a visible green laser dot onto targets and tightens hip-fire.',
    price: 550,
    unlockRank: 1,
    hasLaser: true,
    hipSpreadMult: 0.65,
    statPreview: { accuracy: 12 },
  },
  {
    id: 'angled_grip',
    name: 'Magpul AFG-2 Angled',
    slot: 'underbarrel',
    description: 'Ergonomic forward grip speeding ADS transition by 20%.',
    price: 500,
    unlockRank: 3,
    adsTimeMult: 0.8,
    recoilMult: 0.94,
    statPreview: { mobility: 12, recoil: 5 },
  },
  {
    id: 'vertical_grip',
    name: 'BCM Gunfighter VFG',
    slot: 'underbarrel',
    description: 'Vertical stubby grip cutting recoil kick and horizontal drift.',
    price: 650,
    unlockRank: 5,
    recoilMult: 0.82,
    hipSpreadMult: 0.88,
    statPreview: { recoil: 15, accuracy: 6 },
  },

  // Magazines
  {
    id: 'std_mag',
    name: 'Standard Magazine',
    slot: 'magazine',
    description: 'Factory capacity magazine.',
    price: 0,
    unlockRank: 1,
    statPreview: {},
  },
  {
    id: 'ext_mag',
    name: 'Extended Magazine (+40%)',
    slot: 'magazine',
    description: 'Increases magazine capacity by 40% at slight reload penalty.',
    price: 680,
    unlockRank: 2,
    magSizeMult: 1.4,
    reloadTimeMult: 1.09,
    statPreview: { damage: 0, mobility: -5 },
  },
  {
    id: 'fast_mag',
    name: 'Magpul Ranger Fast-Mag',
    slot: 'magazine',
    description: 'Rubberized quick-pull baseplate cuts reload duration by 25%.',
    price: 720,
    unlockRank: 4,
    reloadTimeMult: 0.75,
    statPreview: { mobility: 8 },
  },
];

export const ATTACHMENTS_BY_ID: Record<string, AttachmentDefinition> = Object.fromEntries(
  ATTACHMENTS.map((a) => [a.id, a])
);

export const DEFAULT_LOADOUT_CONFIG: WeaponLoadoutConfig = {
  optic: 'iron',
  muzzle: 'standard_fh',
  underbarrel: 'none',
  magazine: 'std_mag',
};

export const WEAPON_SKINS: WeaponSkinDefinition[] = [
  {
    id: 'matte_black',
    name: 'Anodized Matte Black',
    description: 'Factory parkerized steel & dark tactical polymer.',
    price: 0,
    unlockRank: 1,
    primaryColor: '#1f2328',
    secondaryColor: '#2d3238',
    accentColor: '#474e56',
    metalness: 0.78,
    roughness: 0.36,
    pattern: 'solid',
  },
  {
    id: 'fde_tan',
    name: 'Flat Dark Earth',
    description: 'SOCOM desert tan Cerakote finish.',
    price: 400,
    unlockRank: 1,
    primaryColor: '#8d7558',
    secondaryColor: '#3a332b',
    accentColor: '#695641',
    metalness: 0.48,
    roughness: 0.5,
    pattern: 'solid',
  },
  {
    id: 'olive_drab',
    name: 'Ranger Olive Drab',
    description: 'Matte tactical OD green coating.',
    price: 450,
    unlockRank: 2,
    primaryColor: '#4a5240',
    secondaryColor: '#262923',
    accentColor: '#616b55',
    metalness: 0.42,
    roughness: 0.55,
    pattern: 'solid',
  },
  {
    id: 'urban_digital',
    name: 'Urban Digital Camo',
    description: 'Low-vis slate & ash pixelated CQB camouflage.',
    price: 850,
    unlockRank: 4,
    primaryColor: '#4d555e',
    secondaryColor: '#23282e',
    accentColor: '#7b8590',
    metalness: 0.38,
    roughness: 0.58,
    pattern: 'digital',
  },
  {
    id: 'battle_worn',
    name: 'Battle-Worn Steel',
    description: 'Bare brushed steel edges scarred from field operations.',
    price: 1100,
    unlockRank: 7,
    primaryColor: '#4b5057',
    secondaryColor: '#24272b',
    accentColor: '#98a0a8',
    metalness: 0.9,
    roughness: 0.28,
    pattern: 'worn',
  },
  {
    id: 'carbon_ops',
    name: 'Carbon Black Ops',
    description: 'Woven carbon receiver panels with muted crimson accents.',
    price: 1450,
    unlockRank: 10,
    primaryColor: '#1a1d22',
    secondaryColor: '#111317',
    accentColor: '#992c2c',
    metalness: 0.65,
    roughness: 0.26,
    pattern: 'carbon',
  },
  {
    id: 'gold_tier1',
    name: 'Tier-1 TiN Gold',
    description: 'Titanium-nitride brushed gold over obsidian black.',
    price: 2800,
    unlockRank: 15,
    primaryColor: '#c9a24b',
    secondaryColor: '#181a1d',
    accentColor: '#e6c56f',
    metalness: 0.94,
    roughness: 0.22,
    pattern: 'gold',
  },
];

export const SKINS_BY_ID: Record<string, WeaponSkinDefinition> = Object.fromEntries(
  WEAPON_SKINS.map((s) => [s.id, s])
);

export const PERKS: PerkDefinition[] = [
  {
    id: 'sleight_of_hand',
    name: 'Sleight of Hand',
    category: 'combat',
    description: 'Reload all weapons 25% faster under fire.',
    effectShort: '-25% Reload',
    price: 0,
    unlockRank: 1,
  },
  {
    id: 'trauma_plates',
    name: 'Level IV Trauma Plates',
    category: 'survival',
    description: 'Spawn with +50 Ceramic Armor and hold 1 extra spare plate.',
    effectShort: '+50 Armor',
    price: 0,
    unlockRank: 1,
  },
  {
    id: 'quick_draw',
    name: 'Quick-Draw Sling',
    category: 'combat',
    description: 'Raise sights 20% faster and swap weapons instantly.',
    effectShort: '+20% ADS',
    price: 900,
    unlockRank: 3,
  },
  {
    id: 'scavenger',
    name: 'Field Scavenger',
    category: 'survival',
    description: 'Eliminations automatically restore reserve ammo and +15% zombie points.',
    effectShort: 'Ammo on Kill',
    price: 1100,
    unlockRank: 5,
  },
  {
    id: 'hollow_point',
    name: 'Hollow-Point Load',
    category: 'combat',
    description: '+15% headshot multiplier and stronger armor stagger.',
    effectShort: '+15% HS Dmg',
    price: 1350,
    unlockRank: 7,
  },
  {
    id: 'marathon_cardio',
    name: 'Operator Cardio',
    category: 'mobility',
    description: '+35% stamina capacity, faster regen, and +10% sprint speed.',
    effectShort: '+35% Stamina',
    price: 1000,
    unlockRank: 4,
  },
];

export const CONTRACTS: ContractDefinition[] = [
  {
    id: 'headhunter',
    name: 'HEADHUNTER',
    description: 'Score 25 headshot eliminations across any mode.',
    metric: 'headshots',
    target: 25,
    rewardCredits: 1200,
    rewardXp: 1500,
  },
  {
    id: 'wave_survivor',
    name: 'BIOHAZARD SURVIVOR',
    description: 'Reach Wave 5 in Zombie Outbreak.',
    metric: 'zombieWave',
    target: 5,
    rewardCredits: 1500,
    rewardXp: 2000,
  },
  {
    id: 'squad_victory',
    name: 'ALPHA VICTOR',
    description: 'Win 3 Team Deathmatch or FFA operations.',
    metric: 'tdmWins',
    target: 3,
    rewardCredits: 1800,
    rewardXp: 2200,
  },
  {
    id: 'silent_op',
    name: 'SILENT OPERATOR',
    description: 'Get 15 eliminations with a suppressed weapon.',
    metric: 'suppressedKills',
    target: 15,
    rewardCredits: 1100,
    rewardXp: 1400,
  },
  {
    id: 'cqb_breacher',
    name: 'CQB BREACHER',
    description: 'Eliminate 20 targets within 12 meters.',
    metric: 'cqbKills',
    target: 20,
    rewardCredits: 1000,
    rewardXp: 1200,
  },
  {
    id: 'marksman',
    name: 'OVERWATCH MARKSMAN',
    description: 'Land 10 eliminations beyond 30 meters.',
    metric: 'longshotKills',
    target: 10,
    rewardCredits: 1400,
    rewardXp: 1600,
  },
  {
    id: 'juggernaut_slayer',
    name: 'APEX SLAYER',
    description: 'Neutralize 2 Abomination Boss zombies.',
    metric: 'bossKills',
    target: 2,
    rewardCredits: 2400,
    rewardXp: 3000,
  },
  {
    id: 'armory_collector',
    name: 'ARMORY COLLECTOR',
    description: 'Own 6 firearms in your armory.',
    metric: 'weaponsOwned',
    target: 6,
    rewardCredits: 2000,
    rewardXp: 2500,
  },
];

export function computeWeaponStats(
  def: WeaponDefinition,
  config: Partial<WeaponLoadoutConfig> = {},
  overclockTier = 0
): ComputedWeaponStats {
  const optic = ATTACHMENTS_BY_ID[config.optic ?? 'iron'] ?? ATTACHMENTS_BY_ID.iron;
  const muzzle = ATTACHMENTS_BY_ID[config.muzzle ?? 'standard_fh'] ?? ATTACHMENTS_BY_ID.standard_fh;
  const underbarrel = ATTACHMENTS_BY_ID[config.underbarrel ?? 'none'] ?? ATTACHMENTS_BY_ID.none;
  const magazine = ATTACHMENTS_BY_ID[config.magazine ?? 'std_mag'] ?? ATTACHMENTS_BY_ID.std_mag;

  const recoilMult =
    (muzzle.recoilMult ?? 1) * (underbarrel.recoilMult ?? 1) * (optic.recoilMult ?? 1);
  const adsTimeMult =
    (optic.adsTimeMult ?? 1) * (muzzle.adsTimeMult ?? 1) * (underbarrel.adsTimeMult ?? 1);
  const reloadTimeMult = magazine.reloadTimeMult ?? 1;
  const magSizeMult = magazine.magSizeMult ?? 1;
  const hipSpreadMult = underbarrel.hipSpreadMult ?? 1;
  const adsSpreadMult = optic.adsSpreadMult ?? 1;
  const overclockMult = 1 + overclockTier * 0.28;

  const magSize = Math.round(def.magSize * magSizeMult);
  const damage = def.damage * overclockMult;
  const adsSpread = def.adsSpread * adsSpreadMult;
  const hipSpread = def.hipSpread * hipSpreadMult;
  const recoilPitch = def.recoilPitch * recoilMult;
  const recoilYaw = def.recoilYaw * recoilMult;
  const recoilKickBack = def.recoilKickBack * recoilMult;
  const reloadTime = def.reloadTime * reloadTimeMult;
  const emptyReloadTime = def.emptyReloadTime * reloadTimeMult;
  const adsTime = def.adsTime * adsTimeMult;
  const integratedZoom =
    def.id === 'awm338' ? 6.8 :
    def.id === 'm24' ? 5.5 :
    def.id === 'vss' ? 3.8 : 1.0;
  const zoom = Math.max(integratedZoom, optic.zoom ?? 1.2);

  const clampBar = (v: number) => Math.max(8, Math.min(100, Math.round(v)));

  return {
    damage,
    headshotMult: def.headshotMult,
    rpm: def.rpm,
    magSize,
    reserveAmmo: def.reserveAmmo,
    reloadTime,
    emptyReloadTime,
    adsTime,
    hipSpread,
    adsSpread,
    recoilKickBack,
    recoilPitch,
    recoilYaw,
    pelletCount: def.pelletCount,
    zoom,
    suppressed: Boolean(muzzle.suppressed),
    hasLaser: Boolean(underbarrel.hasLaser),
    soundMult: muzzle.soundMult ?? 1,
    muzzleFlashMult: muzzle.muzzleFlashMult ?? 1,
    range: def.range * (zoom > 2 ? 1.15 : 1),
    mobility: def.mobility,
    bars: {
      damage: clampBar((damage * Math.min(def.pelletCount, 5)) / 1.4),
      fireRate: clampBar((def.rpm / 1200) * 100),
      accuracy: clampBar(100 - adsSpread * 1600),
      recoil: clampBar(100 - recoilPitch * 920),
      range: clampBar((def.range / 110) * 100),
      mobility: clampBar(((def.mobility - 0.65) / 0.45) * 100),
    },
  };
}
