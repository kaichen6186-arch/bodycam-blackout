export interface RankInfo {
  rank: number;
  title: string;
  abbr: string;
  xpRequired: number;
}

const RANK_LADDER: Array<[string, string]> = [
  ['PRIVATE', 'PVT'],
  ['PRIVATE FIRST CLASS', 'PFC'],
  ['SPECIALIST', 'SPC'],
  ['CORPORAL', 'CPL'],
  ['SERGEANT', 'SGT'],
  ['STAFF SERGEANT', 'SSG'],
  ['SERGEANT FIRST CLASS', 'SFC'],
  ['MASTER SERGEANT', 'MSG'],
  ['FIRST SERGEANT', '1SG'],
  ['SERGEANT MAJOR', 'SGM'],
  ['COMMAND SGT MAJOR', 'CSM'],
  ['WARRANT OFFICER 1', 'WO1'],
  ['CHIEF WARRANT 2', 'CW2'],
  ['CHIEF WARRANT 3', 'CW3'],
  ['SECOND LIEUTENANT', '2LT'],
  ['FIRST LIEUTENANT', '1LT'],
  ['CAPTAIN', 'CPT'],
  ['MAJOR', 'MAJ'],
  ['LT COLONEL', 'LTC'],
  ['COLONEL', 'COL'],
  ['BRIGADIER GENERAL', 'BG'],
  ['MAJOR GENERAL', 'MG'],
  ['SHADOW OPERATOR', 'SHD'],
  ['TASK FORCE LEAD', 'TFL'],
  ['TIER-1 GHOST', 'T1G'],
];

export function xpForRank(rank: number): number {
  if (rank <= 1) return 0;
  return Math.floor(450 * Math.pow(rank - 1, 1.48));
}

export function getRankFromXp(xp: number): { rank: number; currentXp: number; nextXp: number; progress: number; info: RankInfo } {
  let rank = 1;
  while (rank < 50 && xp >= xpForRank(rank + 1)) {
    rank++;
  }
  const base = xpForRank(rank);
  const next = rank < 50 ? xpForRank(rank + 1) : base + 1000;
  const idx = Math.min(RANK_LADDER.length - 1, Math.floor((rank - 1) / 2));
  const [title, abbr] = RANK_LADDER[idx];
  return {
    rank,
    currentXp: xp - base,
    nextXp: next - base,
    progress: rank >= 50 ? 1 : Math.max(0, Math.min(1, (xp - base) / Math.max(1, next - base))),
    info: { rank, title, abbr, xpRequired: base },
  };
}

export function getRankInfo(rank: number): RankInfo {
  const clamped = Math.max(1, Math.min(50, rank));
  const idx = Math.min(RANK_LADDER.length - 1, Math.floor((clamped - 1) / 2));
  const [title, abbr] = RANK_LADDER[idx];
  return { rank: clamped, title, abbr, xpRequired: xpForRank(clamped) };
}

export const ALPHA_BOT_NAMES = [
  'ALPHA-2 "VIKING"',
  'ALPHA-3 "GHOST"',
  'ALPHA-4 "ROOK"',
  'ALPHA-5 "NOMAD"',
  'ALPHA-6 "ATLAS"',
  'ALPHA-7 "WARDEN"',
];

export const SYNDICATE_BOT_NAMES = [
  'SYN-1 "VIPER"',
  'SYN-2 "JACKAL"',
  'SYN-3 "WRAITH"',
  'SYN-4 "KESTREL"',
  'SYN-5 "REAPER"',
  'SYN-6 "HYDRA"',
  'SYN-7 "MANTIS"',
  'SYN-8 "CROW"',
];
