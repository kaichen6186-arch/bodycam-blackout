import { WeaponLoadoutConfig } from './weapons';

export type GameModeId = 'tdm' | 'zombies' | 'ffa' | 'range';
export type MapId = 'millworks' | 'pripyat' | 'quarantine' | 'range';
export type DifficultyId = 'recruit' | 'veteran' | 'tactical' | 'nightmare';
export type TimeOfDay = 'default' | 'blackout';
export type SquadOrder = 'follow' | 'hold' | 'push' | 'regroup';
export type TeamId = 'alpha' | 'syndicate' | 'zombie' | 'ffa';
export type HitZone = 'head' | 'torso' | 'limb' | 'armor';
export type SurfaceMaterial = 'concrete' | 'metal' | 'wood' | 'asphalt' | 'puddle' | 'glass' | 'flesh' | 'gravel';
export type ZombieArchetype = 'walker' | 'sprinter' | 'brute' | 'spitter' | 'boss';

export interface PerkDefinition {
  id: string;
  name: string;
  category: 'combat' | 'mobility' | 'survival';
  description: string;
  effectShort: string;
  price: number;
  unlockRank: number;
}

export interface ContractDefinition {
  id: string;
  name: string;
  description: string;
  metric:
    | 'headshots'
    | 'kills'
    | 'zombieWave'
    | 'tdmWins'
    | 'suppressedKills'
    | 'cqbKills'
    | 'longshotKills'
    | 'bossKills'
    | 'weaponsOwned';
  target: number;
  rewardCredits: number;
  rewardXp: number;
}

export interface CareerStats {
  matchesPlayed: number;
  matchesWon: number;
  kills: number;
  deaths: number;
  headshots: number;
  zombieKills: number;
  bossKills: number;
  highestWave: number;
  shotsFired: number;
  shotsHit: number;
  suppressedKills: number;
  cqbKills: number;
  longshotKills: number;
  damageDealt: number;
  playTimeSeconds: number;
}

export interface PlayerProfile {
  rank: number;
  xp: number;
  credits: number;
  unlockedWeapons: string[];
  unlockedAttachments: string[];
  unlockedSkins: string[];
  unlockedPerks: string[];
  equippedPrimary: string;
  equippedSecondary: string;
  activePerks: string[];
  weaponAttachments: Record<string, WeaponLoadoutConfig>;
  weaponSkins: Record<string, string>;
  contractProgress: Record<string, number>;
  contractsClaimed: string[];
  careerStats: CareerStats;
}

export interface MatchConfig {
  mode: GameModeId;
  map: MapId;
  difficulty: DifficultyId;
  teamSize: number; // 4, 5, 6 for TDM
  scoreLimit: number; // 30, 50, 75 for TDM; 20, 30 for FFA
  timeLimitSeconds: number; // 480, 600
  allyBotsZombies: number; // 0..3
  timeOfDay: TimeOfDay;
}

export interface KillFeedEntry {
  id: number;
  killerName: string;
  killerTeam: TeamId;
  victimName: string;
  victimTeam: TeamId;
  weaponName: string;
  headshot: boolean;
  timestamp: number;
}

export interface ScoreboardRow {
  id: string;
  name: string;
  team: TeamId;
  isPlayer: boolean;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  score: number;
  alive: boolean;
  ping: number;
}

export interface MatchSummary {
  mode: GameModeId;
  map: MapId;
  victory: boolean;
  headline: string;
  subline: string;
  kills: number;
  deaths: number;
  headshots: number;
  accuracy: number;
  wavesSurvived: number;
  bossesKilled: number;
  scoreAlpha: number;
  scoreSyndicate: number;
  xpEarned: number;
  creditsEarned: number;
  oldRank: number;
  newRank: number;
  contractsCompleted: string[];
  durationSeconds: number;
}

export interface RadioMessage {
  sender: string;
  text: string;
  team: TeamId;
  priority: 'info' | 'alert' | 'critical';
  timestamp: number;
}
