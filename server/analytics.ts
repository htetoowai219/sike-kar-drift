import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_FARE_TARGET,
  FARE_TARGET_OPTIONS,
  FareTarget,
  MP_SKILL_IDS,
  MatchEndReason,
  MpSkillId,
} from '../src/shared/protocol.ts';
import { GAME_VERSION, MP_DEATH_SOURCES, MpDeathSource } from '../src/shared/version.ts';

export interface MatchPlayerAnalytics {
  playerId: string;
  skillId: MpSkillId;
  won: boolean;
  connectedAtEnd: boolean;
  faresDone: number;
  score: number;
  deathsTotal: number;
  deathsBySource: Partial<Record<MpDeathSource, number>>;
}

export interface MatchAnalyticsRecord {
  matchId: string;
  endedAt: string;
  version: string;
  roomCode: string;
  reason: MatchEndReason;
  fareTarget: FareTarget;
  durationSec: number;
  peakHeat: number;
  winnerId: string;
  winnerSkillId: MpSkillId | null;
  players: MatchPlayerAnalytics[];
}

export interface SkillAnalyticsSummary {
  picks: number;
  wins: number;
  winRate: number;
  totalFares: number;
  totalDeaths: number;
}

export interface AnalyticsSummary {
  version: string;
  startedAt: string;
  totalMatches: number;
  byReason: Record<MatchEndReason, number>;
  byFareTarget: Record<string, number>;
  avgDurationSec: number;
  deathsBySource: Record<MpDeathSource, number>;
  skills: Record<MpSkillId, SkillAnalyticsSummary>;
  recentMatches: MatchAnalyticsRecord[];
}

const MAX_RECENT_MATCHES = 20;
const MP_SKILL_SET = new Set<string>(MP_SKILL_IDS);
const MP_DEATH_SOURCE_SET = new Set<string>(MP_DEATH_SOURCES);

function createEmptyDeathsBySource(): Record<MpDeathSource, number> {
  const out = {} as Record<MpDeathSource, number>;
  for (const src of MP_DEATH_SOURCES) {
    out[src] = 0;
  }
  return out;
}

function createEmptySkillSummaries(): Record<MpSkillId, SkillAnalyticsSummary> {
  const out = {} as Record<MpSkillId, SkillAnalyticsSummary>;
  for (const skillId of MP_SKILL_IDS) {
    out[skillId] = {
      picks: 0,
      wins: 0,
      winRate: 0,
      totalFares: 0,
      totalDeaths: 0,
    };
  }
  return out;
}

function createInitialByFareTarget(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const target of FARE_TARGET_OPTIONS) {
    out[String(target)] = 0;
  }
  return out;
}

function resolveDefaultLogPath(): string {
  const raw = process.env.ANALYTICS_LOG_PATH;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return path.resolve(process.cwd(), raw.trim());
  }
  return path.resolve(process.cwd(), 'logs/mp-match-analytics.ndjson');
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export class MatchAnalyticsLogger {
  private readonly logFilePath: string;
  private readonly startedAt: string;
  private totalMatches = 0;
  private totalDurationSec = 0;
  private readonly byReason: Record<MatchEndReason, number> = {
    target_reached: 0,
    opponents_left: 0,
  };
  private readonly byFareTarget: Record<string, number> = createInitialByFareTarget();
  private readonly deathsBySource: Record<MpDeathSource, number> = createEmptyDeathsBySource();
  private readonly skills: Record<MpSkillId, SkillAnalyticsSummary> = createEmptySkillSummaries();
  private readonly recentMatches: MatchAnalyticsRecord[] = [];
  private warnedFsError = false;

  constructor(logFilePath?: string) {
    this.logFilePath = logFilePath?.trim() ? path.resolve(logFilePath.trim()) : resolveDefaultLogPath();
    this.startedAt = new Date().toISOString();
    this.hydrateFromDisk();
  }

  recordMatch(input: {
    roomCode: string;
    reason: MatchEndReason;
    fareTarget: FareTarget;
    durationSec: number;
    peakHeat: number;
    winnerId: string;
    winnerSkillId: MpSkillId | null;
    players: MatchPlayerAnalytics[];
    endedAt?: string;
  }): MatchAnalyticsRecord {
    const record: MatchAnalyticsRecord = {
      matchId: `m_${crypto.randomBytes(6).toString('hex')}`,
      endedAt: input.endedAt ?? new Date().toISOString(),
      version: GAME_VERSION,
      roomCode: input.roomCode,
      reason: input.reason,
      fareTarget: input.fareTarget,
      durationSec: Number.isFinite(input.durationSec) ? Math.max(1, Math.round(input.durationSec)) : 1,
      peakHeat: Number.isFinite(input.peakHeat) ? Math.max(1, Math.min(5, Math.round(input.peakHeat))) : 1,
      winnerId: input.winnerId,
      winnerSkillId: input.winnerSkillId,
      players: input.players.map((p) => ({
        playerId: p.playerId,
        skillId: p.skillId,
        won: p.won,
        connectedAtEnd: p.connectedAtEnd,
        faresDone: Math.max(0, Math.round(p.faresDone)),
        score: Math.max(0, Math.round(p.score)),
        deathsTotal: Math.max(0, Math.round(p.deathsTotal)),
        deathsBySource: { ...p.deathsBySource },
      })),
    };

    this.ingestRecord(record);

    console.log(`[analytics] ${JSON.stringify(record)}`);
    this.appendToDisk(record);

    return record;
  }

  getSummary(): AnalyticsSummary {
    const skillsCopy = {} as Record<MpSkillId, SkillAnalyticsSummary>;
    for (const skillId of MP_SKILL_IDS) {
      skillsCopy[skillId] = { ...this.skills[skillId] };
    }

    return {
      version: GAME_VERSION,
      startedAt: this.startedAt,
      totalMatches: this.totalMatches,
      byReason: { ...this.byReason },
      byFareTarget: { ...this.byFareTarget },
      avgDurationSec:
        this.totalMatches > 0 ? Math.round((this.totalDurationSec / this.totalMatches) * 10) / 10 : 0,
      deathsBySource: { ...this.deathsBySource },
      skills: skillsCopy,
      recentMatches: this.recentMatches.map((m) => ({
        ...m,
        players: m.players.map((p) => ({
          ...p,
          deathsBySource: { ...p.deathsBySource },
        })),
      })),
    };
  }

  private ingestRecord(record: MatchAnalyticsRecord): void {
    this.totalMatches += 1;
    this.totalDurationSec += record.durationSec;
    this.byReason[record.reason] = (this.byReason[record.reason] ?? 0) + 1;
    const targetKey = String(record.fareTarget);
    this.byFareTarget[targetKey] = (this.byFareTarget[targetKey] ?? 0) + 1;

    for (const player of record.players) {
      const skillBucket = this.skills[player.skillId];
      if (skillBucket) {
        skillBucket.picks += 1;
        if (player.won) {
          skillBucket.wins += 1;
        }
        skillBucket.totalFares += player.faresDone;
        skillBucket.totalDeaths += player.deathsTotal;
        skillBucket.winRate =
          skillBucket.picks > 0 ? Math.round((skillBucket.wins / skillBucket.picks) * 1000) / 1000 : 0;
      }

      for (const [src, count] of Object.entries(player.deathsBySource)) {
        if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) continue;
        if (MP_DEATH_SOURCE_SET.has(src)) {
          const typedSrc = src as MpDeathSource;
          this.deathsBySource[typedSrc] += count;
        }
      }
    }

    this.recentMatches.unshift(record);
    if (this.recentMatches.length > MAX_RECENT_MATCHES) {
      this.recentMatches.length = MAX_RECENT_MATCHES;
    }
  }

  private hydrateFromDisk(): void {
    try {
      if (!fs.existsSync(this.logFilePath)) return;
      const raw = fs.readFileSync(this.logFilePath, 'utf8');
      const lines = raw.split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed: unknown = JSON.parse(trimmed);
          const validated = this.validateStoredRecord(parsed);
          if (validated) {
            this.ingestRecord(validated);
          }
        } catch {
          // Skip malformed lines without failing startup
        }
      }
    } catch (err) {
      this.warnFsOnce('Failed to read existing analytics log', err);
    }
  }

  private validateStoredRecord(parsed: unknown): MatchAnalyticsRecord | null {
    if (!isRecordObject(parsed)) return null;
    if (typeof parsed.matchId !== 'string' || typeof parsed.roomCode !== 'string') return null;
    if (parsed.reason !== 'target_reached' && parsed.reason !== 'opponents_left') return null;
    if (!Array.isArray(parsed.players)) return null;

    const rawTarget = Number(parsed.fareTarget);
    const fareTarget: FareTarget = FARE_TARGET_OPTIONS.includes(rawTarget as FareTarget)
      ? (rawTarget as FareTarget)
      : DEFAULT_FARE_TARGET;

    const players: MatchPlayerAnalytics[] = [];
    for (const p of parsed.players) {
      if (!isRecordObject(p)) continue;
      if (typeof p.playerId !== 'string' || typeof p.skillId !== 'string') continue;
      if (!MP_SKILL_SET.has(p.skillId)) continue;
      const deathsBySource: Partial<Record<MpDeathSource, number>> = {};
      if (isRecordObject(p.deathsBySource)) {
        for (const [k, v] of Object.entries(p.deathsBySource)) {
          if (MP_DEATH_SOURCE_SET.has(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
            deathsBySource[k as MpDeathSource] = Math.round(v);
          }
        }
      }
      players.push({
        playerId: p.playerId,
        skillId: p.skillId as MpSkillId,
        won: Boolean(p.won),
        connectedAtEnd: p.connectedAtEnd !== false,
        faresDone: typeof p.faresDone === 'number' && Number.isFinite(p.faresDone) ? Math.max(0, Math.round(p.faresDone)) : 0,
        score: typeof p.score === 'number' && Number.isFinite(p.score) ? Math.max(0, Math.round(p.score)) : 0,
        deathsTotal:
          typeof p.deathsTotal === 'number' && Number.isFinite(p.deathsTotal) ? Math.max(0, Math.round(p.deathsTotal)) : 0,
        deathsBySource,
      });
    }

    const winnerSkillId =
      typeof parsed.winnerSkillId === 'string' && MP_SKILL_SET.has(parsed.winnerSkillId)
        ? (parsed.winnerSkillId as MpSkillId)
        : null;

    return {
      matchId: parsed.matchId,
      endedAt: typeof parsed.endedAt === 'string' ? parsed.endedAt : new Date().toISOString(),
      version: typeof parsed.version === 'string' ? parsed.version : GAME_VERSION,
      roomCode: parsed.roomCode,
      reason: parsed.reason,
      fareTarget,
      durationSec:
        typeof parsed.durationSec === 'number' && Number.isFinite(parsed.durationSec)
          ? Math.max(1, Math.round(parsed.durationSec))
          : 1,
      peakHeat:
        typeof parsed.peakHeat === 'number' && Number.isFinite(parsed.peakHeat)
          ? Math.max(1, Math.min(5, Math.round(parsed.peakHeat)))
          : 1,
      winnerId: typeof parsed.winnerId === 'string' ? parsed.winnerId : '',
      winnerSkillId,
      players,
    };
  }

  private appendToDisk(record: MatchAnalyticsRecord): void {
    try {
      fs.mkdirSync(path.dirname(this.logFilePath), { recursive: true });
      fs.appendFileSync(this.logFilePath, `${JSON.stringify(record)}\n`, 'utf8');
    } catch (err) {
      this.warnFsOnce('Failed to write analytics NDJSON log', err);
    }
  }

  private warnFsOnce(context: string, err: unknown): void {
    if (this.warnedFsError) return;
    this.warnedFsError = true;
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[analytics] ${context} (${this.logFilePath}): ${message}`);
  }
}
