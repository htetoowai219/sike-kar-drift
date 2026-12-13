import { SKILLS_CATALOG, type GameMode, type GameOverReason, type SkillId, type SoloDifficulty } from '../types';
import { GAME_VERSION, SOLO_DEATH_SOURCES, type SoloDeathSource } from '../shared/version';

export const SOLO_ANALYTICS_STORAGE_KEY = 'sike_kar_solo_analytics_v1';
const MAX_SOLO_RUNS = 50;

export interface SoloRunRecord {
  id: string;
  playedAt: string;
  version: string;
  mode: GameMode;
  survivalDurationSec: number;
  difficulty: SoloDifficulty;
  skillId: SkillId;
  outcome: 'win' | 'loss';
  reason: GameOverReason;
  score: number;
  survivalTimeSec: number;
  faresDone: number;
  faresRequired: number;
  bestDrift: number;
  copsJuked: number;
  peakHeat: number;
  deaths: number;
  deathSources: Partial<Record<SoloDeathSource, number>>;
}

export interface SoloSkillStats {
  runs: number;
  wins: number;
  bestScore: number;
  totalFares: number;
}

export interface SoloAnalyticsSummary {
  totalRuns: number;
  wins: number;
  losses: number;
  winRate: number;
  bestScore: number;
  totalFares: number;
  totalDeaths: number;
  favoriteSkillId: SkillId | null;
  deathSources: Record<SoloDeathSource, number>;
  bySkill: Partial<Record<SkillId, SoloSkillStats>>;
  recentRuns: SoloRunRecord[];
}

export interface RecordSoloRunInput {
  mode: GameMode;
  survivalDurationSec: number;
  difficulty: SoloDifficulty;
  skillId: SkillId;
  reason: GameOverReason;
  score: number;
  survivalTimeSec: number;
  faresDone: number;
  faresRequired: number;
  bestDrift: number;
  copsJuked: number;
  peakHeat: number;
  deaths: number;
  deathSources: Partial<Record<SoloDeathSource, number>>;
}

const VALID_MODES = new Set<string>(['infinite', 'survival']);
const VALID_DIFFICULTIES = new Set<string>(['easy', 'normal', 'hard']);
const VALID_REASONS = new Set<string>([
  'busted',
  'wrecked',
  'survived',
  'out_of_bounds',
  'quota_missed',
  'mp_match_over',
]);
const VALID_DEATH_SOURCES = new Set<string>(SOLO_DEATH_SOURCES);

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function createEmptyDeathSources(): Record<SoloDeathSource, number> {
  const out = {} as Record<SoloDeathSource, number>;
  for (const src of SOLO_DEATH_SOURCES) {
    out[src] = 0;
  }
  return out;
}

function sanitizeStoredRun(raw: unknown): SoloRunRecord | null {
  if (!isRecordObject(raw)) return null;
  if (typeof raw.id !== 'string' || typeof raw.playedAt !== 'string') return null;
  if (typeof raw.mode !== 'string' || !VALID_MODES.has(raw.mode)) return null;
  if (typeof raw.difficulty !== 'string' || !VALID_DIFFICULTIES.has(raw.difficulty)) return null;
  if (typeof raw.skillId !== 'string' || !Object.prototype.hasOwnProperty.call(SKILLS_CATALOG, raw.skillId)) {
    return null;
  }
  if (typeof raw.reason !== 'string' || !VALID_REASONS.has(raw.reason)) return null;

  const cleanDeathSources: Partial<Record<SoloDeathSource, number>> = {};
  if (isRecordObject(raw.deathSources)) {
    for (const [k, v] of Object.entries(raw.deathSources)) {
      if (VALID_DEATH_SOURCES.has(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
        cleanDeathSources[k as SoloDeathSource] = Math.round(v);
      }
    }
  }

  return {
    id: raw.id,
    playedAt: raw.playedAt,
    version: typeof raw.version === 'string' ? raw.version : GAME_VERSION,
    mode: raw.mode as GameMode,
    survivalDurationSec:
      typeof raw.survivalDurationSec === 'number' && Number.isFinite(raw.survivalDurationSec)
        ? Math.max(0, Math.round(raw.survivalDurationSec))
        : 60,
    difficulty: raw.difficulty as SoloDifficulty,
    skillId: raw.skillId as SkillId,
    outcome: raw.outcome === 'win' ? 'win' : 'loss',
    reason: raw.reason as GameOverReason,
    score: typeof raw.score === 'number' && Number.isFinite(raw.score) ? Math.max(0, Math.round(raw.score)) : 0,
    survivalTimeSec:
      typeof raw.survivalTimeSec === 'number' && Number.isFinite(raw.survivalTimeSec)
        ? Math.max(0, Math.round(raw.survivalTimeSec * 10) / 10)
        : 0,
    faresDone:
      typeof raw.faresDone === 'number' && Number.isFinite(raw.faresDone) ? Math.max(0, Math.round(raw.faresDone)) : 0,
    faresRequired:
      typeof raw.faresRequired === 'number' && Number.isFinite(raw.faresRequired)
        ? Math.max(0, Math.round(raw.faresRequired))
        : 0,
    bestDrift:
      typeof raw.bestDrift === 'number' && Number.isFinite(raw.bestDrift) ? Math.max(0, Math.round(raw.bestDrift)) : 0,
    copsJuked:
      typeof raw.copsJuked === 'number' && Number.isFinite(raw.copsJuked) ? Math.max(0, Math.round(raw.copsJuked)) : 0,
    peakHeat:
      typeof raw.peakHeat === 'number' && Number.isFinite(raw.peakHeat)
        ? Math.max(1, Math.min(5, Math.round(raw.peakHeat)))
        : 1,
    deaths: typeof raw.deaths === 'number' && Number.isFinite(raw.deaths) ? Math.max(0, Math.round(raw.deaths)) : 0,
    deathSources: cleanDeathSources,
  };
}

function loadRawRuns(): SoloRunRecord[] {
  try {
    const raw = window.localStorage.getItem(SOLO_ANALYTICS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: SoloRunRecord[] = [];
    for (const item of parsed) {
      const cleaned = sanitizeStoredRun(item);
      if (cleaned) valid.push(cleaned);
      if (valid.length >= MAX_SOLO_RUNS) break;
    }
    return valid;
  } catch {
    return [];
  }
}

function saveRawRuns(runs: SoloRunRecord[]): void {
  try {
    window.localStorage.setItem(SOLO_ANALYTICS_STORAGE_KEY, JSON.stringify(runs.slice(0, MAX_SOLO_RUNS)));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function recordSoloRun(input: RecordSoloRunInput): SoloRunRecord {
  const outcome: 'win' | 'loss' = input.reason === 'survived' ? 'win' : 'loss';
  const deathSources: Partial<Record<SoloDeathSource, number>> = {};
  for (const [k, v] of Object.entries(input.deathSources)) {
    if (VALID_DEATH_SOURCES.has(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
      deathSources[k as SoloDeathSource] = Math.round(v);
    }
  }

  const record: SoloRunRecord = {
    id: `sr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    playedAt: new Date().toISOString(),
    version: GAME_VERSION,
    mode: input.mode,
    survivalDurationSec: Math.max(0, Math.round(input.survivalDurationSec)),
    difficulty: input.difficulty,
    skillId: input.skillId,
    outcome,
    reason: input.reason,
    score: Math.max(0, Math.round(input.score)),
    survivalTimeSec: Math.max(0, Math.round(input.survivalTimeSec * 10) / 10),
    faresDone: Math.max(0, Math.round(input.faresDone)),
    faresRequired: Math.max(0, Math.round(input.faresRequired)),
    bestDrift: Math.max(0, Math.round(input.bestDrift)),
    copsJuked: Math.max(0, Math.round(input.copsJuked)),
    peakHeat: Math.max(1, Math.min(5, Math.round(input.peakHeat))),
    deaths: Math.max(0, Math.round(input.deaths)),
    deathSources,
  };

  const runs = loadRawRuns();
  runs.unshift(record);
  if (runs.length > MAX_SOLO_RUNS) {
    runs.length = MAX_SOLO_RUNS;
  }
  saveRawRuns(runs);

  console.log(`[solo-analytics] ${JSON.stringify(record)}`);
  return record;
}

export function loadSoloAnalyticsSummary(): SoloAnalyticsSummary {
  const runs = loadRawRuns();
  let wins = 0;
  let losses = 0;
  let survivalRuns = 0;
  let bestScore = 0;
  let totalFares = 0;
  let totalDeaths = 0;
  const deathSources = createEmptyDeathSources();
  const bySkill: Partial<Record<SkillId, SoloSkillStats>> = {};

  for (const run of runs) {
    if (run.mode === 'survival') {
      survivalRuns += 1;
    }
    if (run.outcome === 'win') {
      wins += 1;
    } else {
      losses += 1;
    }
    if (run.score > bestScore) {
      bestScore = run.score;
    }
    totalFares += run.faresDone;
    totalDeaths += run.deaths;

    for (const src of SOLO_DEATH_SOURCES) {
      const count = run.deathSources[src] ?? 0;
      if (count > 0) {
        deathSources[src] += count;
      }
    }

    const existing = Object.prototype.hasOwnProperty.call(bySkill, run.skillId)
      ? bySkill[run.skillId]!
      : {
          runs: 0,
          wins: 0,
          bestScore: 0,
          totalFares: 0,
        };
    existing.runs += 1;
    if (run.outcome === 'win') {
      existing.wins += 1;
    }
    if (run.score > existing.bestScore) {
      existing.bestScore = run.score;
    }
    existing.totalFares += run.faresDone;
    bySkill[run.skillId] = existing;
  }

  let favoriteSkillId: SkillId | null = null;
  let topRuns = -1;
  let topScore = -1;
  for (const [skillId, stats] of Object.entries(bySkill) as [SkillId, SoloSkillStats][]) {
    if (stats.runs > topRuns || (stats.runs === topRuns && stats.bestScore > topScore)) {
      favoriteSkillId = skillId;
      topRuns = stats.runs;
      topScore = stats.bestScore;
    }
  }

  const totalRuns = runs.length;
  return {
    totalRuns,
    wins,
    losses,
    winRate: survivalRuns > 0 ? Math.round((wins / survivalRuns) * 1000) / 1000 : 0,
    bestScore,
    totalFares,
    totalDeaths,
    favoriteSkillId,
    deathSources,
    bySkill,
    recentRuns: runs,
  };
}

export function clearSoloAnalytics(): void {
  try {
    window.localStorage.removeItem(SOLO_ANALYTICS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
