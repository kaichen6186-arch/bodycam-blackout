import { DEFAULT_KEYBINDS, DEFAULT_SETTINGS, GameSettings } from '../types/settings';
import { PlayerProfile } from '../types/game';
import { DEFAULT_LOADOUT_CONFIG } from '../data/attachmentsData';

const SETTINGS_KEY = 'bodycam_blackout_settings_v1';
const PROFILE_KEY = 'bodycam_blackout_profile_v1';

export function createDefaultProfile(): PlayerProfile {
  return {
    rank: 1,
    xp: 0,
    credits: 1200, // generous starter credits so player can immediately customize
    unlockedWeapons: ['mk18', 'g19'],
    unlockedAttachments: ['iron', 'standard_fh', 'none', 'std_mag', 'eotech_holo', 'peq15_laser'],
    unlockedSkins: ['matte_black'],
    unlockedPerks: ['sleight_of_hand', 'trauma_plates'],
    equippedPrimary: 'mk18',
    equippedSecondary: 'g19',
    activePerks: ['sleight_of_hand', 'trauma_plates'],
    weaponAttachments: {
      mk18: { ...DEFAULT_LOADOUT_CONFIG, optic: 'eotech_holo', underbarrel: 'peq15_laser' },
      g19: { ...DEFAULT_LOADOUT_CONFIG },
    },
    weaponSkins: {
      mk18: 'matte_black',
      g19: 'matte_black',
    },
    contractProgress: {},
    contractsClaimed: [],
    careerStats: {
      matchesPlayed: 0,
      matchesWon: 0,
      kills: 0,
      deaths: 0,
      headshots: 0,
      zombieKills: 0,
      bossKills: 0,
      highestWave: 0,
      shotsFired: 0,
      shotsHit: 0,
      suppressedKills: 0,
      cqbKills: 0,
      longshotKills: 0,
      damageDealt: 0,
      playTimeSeconds: 0,
    },
  };
}

function deepMerge<T extends Record<string, any>>(target: T, source: Partial<T>): T {
  const out = structuredClone(target);
  if (!source || typeof source !== 'object') return out;
  for (const key of Object.keys(source) as Array<keyof T>) {
    const val = source[key];
    if (val === undefined) continue;
    if (
      val &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      out[key] &&
      typeof out[key] === 'object' &&
      !Array.isArray(out[key])
    ) {
      out[key] = deepMerge(out[key] as any, val as any);
    } else {
      out[key] = structuredClone(val) as any;
    }
  }
  return out;
}

export class StorageManager {
  static hasSavedSettings(): boolean {
    try {
      return Boolean(localStorage.getItem(SETTINGS_KEY));
    } catch {
      return false;
    }
  }

  static loadSettings(): GameSettings {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return structuredClone(DEFAULT_SETTINGS);
      const parsed = JSON.parse(raw);
      const merged = deepMerge(DEFAULT_SETTINGS, parsed);
      merged.controls.keybinds = {
        ...DEFAULT_KEYBINDS,
        ...(parsed?.controls?.keybinds ?? {}),
      };
      return merged;
    } catch {
      return structuredClone(DEFAULT_SETTINGS);
    }
  }

  static saveSettings(settings: GameSettings): void {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore quota errors
    }
  }

  static loadProfile(): PlayerProfile {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (!raw) return createDefaultProfile();
      const parsed = JSON.parse(raw);
      const base = createDefaultProfile();
      const merged = deepMerge(base, parsed);
      if (!merged.unlockedWeapons.includes('mk18')) merged.unlockedWeapons.push('mk18');
      if (!merged.unlockedWeapons.includes('g19')) merged.unlockedWeapons.push('g19');
      return merged;
    } catch {
      return createDefaultProfile();
    }
  }

  static saveProfile(profile: PlayerProfile): void {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    } catch {
      // ignore quota errors
    }
  }

  static resetSettings(): GameSettings {
    const fresh = structuredClone(DEFAULT_SETTINGS);
    this.saveSettings(fresh);
    return fresh;
  }

  static resetProfile(): PlayerProfile {
    const fresh = createDefaultProfile();
    this.saveProfile(fresh);
    return fresh;
  }

  static exportSave(settings: GameSettings, profile: PlayerProfile): void {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      settings,
      profile,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bodycam-blackout-save-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  static async importSave(file: File): Promise<{ settings?: GameSettings; profile?: PlayerProfile }> {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const result: { settings?: GameSettings; profile?: PlayerProfile } = {};
    if (parsed.settings && typeof parsed.settings === 'object') {
      result.settings = deepMerge(DEFAULT_SETTINGS, parsed.settings);
      this.saveSettings(result.settings);
    }
    if (parsed.profile && typeof parsed.profile === 'object') {
      result.profile = deepMerge(createDefaultProfile(), parsed.profile);
      this.saveProfile(result.profile);
    }
    return result;
  }
}
