# 15. Match Analytics, Version Indicator & In-Game Patch Notes

- **Date:** 2026-12-13
- **Phase:** 15 — Match Analytics, Version Indicator & In-Game Patch Notes
- **Project Mode:** Prototype / MVP
- **Build Approach:** Tracer Bullet
- **Status:** Verified
- **Stack & Libraries:** Existing TypeScript + Vite + Three.js + `localStorage` client; Node.js HTTP + `ws` WebSockets (`tsx`/`esbuild`) server; pure-TS shared modules (`src/shared/version.ts`, `src/shared/protocol.ts`). Zero new external dependencies.

## Summary
Adds lightweight balance telemetry across Multiplayer and Solo modes, an in-game version indicator starting at `v0.1.0`, and a player-facing **What's New / Patch Notes** modal. Server-side MP matches record structured JSON analytics (skill pick/win rates, fares, match duration, peak heat, and death counts by source) to stdout, an optional NDJSON log file, and a live `GET /analytics` JSON summary endpoint, while Solo runs record local summaries in `localStorage` surfaced via a lightweight **Run Stats** modal. Landing shows a clickable `v0.1.0` version pill and `WHAT'S NEW` button (with subtle `v0.1.0` footers in Pause and Settings), and auto-opens the Patch Notes modal once per version update (`localStorage`-gated, opening cleanly right after the first-time Tutorial closes and skipping `?room=` invite links).

## Rationale & Trade-Offs
- **Chosen direction:** Zero-dependency observability using structured stdout JSON + append-only NDJSON file (`ANALYTICS_LOG_PATH`) + in-memory `AnalyticsSummary` served at `GET /analytics`, paired with capped `localStorage` (`sike_kar_solo_analytics_v1`) for Solo runs and `src/shared/version.ts` as the single source of truth for `GAME_VERSION` and `PATCH_NOTES`.
- **Runner-up considered:** Adding SQLite (`better-sqlite3`) or an external analytics service / POSTing Solo runs to the server. Skipped to preserve zero-ops single-port deployment, offline Solo capability, and `Prototype / MVP` speed.
- **Trade-off accepted:** Render's ephemeral disk resets local NDJSON files across deploys unless backed by a persistent disk or external log drain, so stdout `[analytics]` logging acts as the durable stream while `GET /analytics` provides instant in-process inspection during live testing.

## Requirements & Acceptance Criteria
- **AC-1 (Single Source Version Indicator):** `GAME_VERSION` (`'v0.1.0'`) lives in `src/shared/version.ts`, appears on `GET /healthz`, renders as a clickable `v0.1.0` pill on Landing (opening Patch Notes), and renders as a subtle footer badge in Pause and Settings without cluttering the live driving HUD.
- **AC-2 (Server-Side MP Match Analytics):** Every completed MP match (`target_reached` or `opponents_left`) records a structured `MatchAnalyticsRecord` containing `version`, `roomCode`, `reason`, `fareTarget`, `durationSec`, `peakHeat`, `winnerId`, `winnerSkillId`, and per-player entries (including mid-match disconnects) with `skillId`, `won`, `faresDone`, `score`, `deathsTotal`, and `deathsBySource`.
- **AC-3 (MP Analytics Persistence & `GET /analytics`):** Finished MP records emit one `[analytics] <json>` line to stdout, append to `ANALYTICS_LOG_PATH` (default `logs/mp-match-analytics.ndjson`, non-fatal on FS errors), update an in-memory rolling summary hydrated from existing NDJSON on boot, and serve live aggregated stats (total matches, average duration, deaths by source, and per-skill picks/wins/winRate/fares/deaths) via `GET /analytics`.
- **AC-4 (Local Solo Run Summaries & Run Stats UI):** Every completed or ended Solo run (`survived`, `quota_missed`, `wrecked`, `busted`, `out_of_bounds`) records a `SoloRunRecord` (including mode, difficulty, skill, fares, duration, score, peak heat, total deaths including respawns, and death sources) into `localStorage` (`sike_kar_solo_analytics_v1`, capped at 50 runs), logs a `[solo-analytics]` console summary, and displays aggregate + recent run history in a Landing `STATS` modal (with empty state and `CLEAR` action).
- **AC-5 (In-Game Patch Notes Modal & Gating):** `#screen-patch-notes` renders the `v0.1.0` release highlights (Phases 12–14: new abilities & items, ability reworks, combat/MP overhaul, Solo difficulties) in the teak/ochre `ticket-shell` style. It is `localStorage`-gated by `sike_kar_patch_notes_seen_version_v1`, skipped on `?room=XXXX` invite links, waits for mobile landscape/fullscreen gates, defers behind the first-time Tutorial (auto-opening right after the Tutorial closes on a brand-new visit), and can be re-opened anytime from Landing (`WHAT'S NEW` button or clickable `v0.1.0` pill).

## Technical Design

### Files & Module Layout
- `src/shared/version.ts` *(new)* — Exports `GAME_VERSION = 'v0.1.0'`, `MpDeathSource`, `SoloDeathSource`, `PatchRelease` interfaces, and `PATCH_NOTES` release history.
- `server/analytics.ts` *(new)* — `MatchAnalyticsLogger` class: hydrates aggregate counters from `ANALYTICS_LOG_PATH` if present, logs `[analytics]` stdout JSON, appends NDJSON safely, and exposes `getSummary()` for `GET /analytics`.
- `server/roomManager.ts` *(modified)* — Track per-member `deathsTotal`, `deathsBySource`, `lastDamageSource`, `lastDamageAt`, `peakHeat`, and `departedAnalytics`; invoke `analyticsLogger.recordMatch(...)` in `endMatch(...)`.
- `server/index.ts` *(modified)* — Instantiate `MatchAnalyticsLogger`, include `version: GAME_VERSION` on `GET /healthz`, and expose `GET /analytics` JSON summary (CORS + `Cache-Control: no-store`).
- `src/analytics/soloAnalytics.ts` *(new)* — `SoloRunRecord` & `SoloAnalyticsSummary` types, `recordSoloRun(...)`, `loadSoloAnalyticsSummary()`, and `clearSoloAnalytics()` using `sike_kar_solo_analytics_v1`.
- `src/entities/PoliceManager.ts` & `src/physics/SikeKarController.ts` *(modified)* — Track last Solo damage cause (`'cop'` vs `'crash'`) so Solo respawn/fatal deaths attribute `'busted' | 'out_of_bounds' | 'cop' | 'crash'` accurately.
- `src/ui/UIManager.ts` & `src/style.css` *(modified)* — Add clickable Landing `v0.1.0` badge, `WHAT'S NEW` and `STATS` buttons, Pause/Settings `v0.1.0` footers, `#screen-patch-notes` modal, and `#screen-solo-stats` modal with responsive desktop & mobile-landscape styling.
- `src/main.ts` *(modified)* — Wire `sike_kar_patch_notes_seen_version_v1` auto-open deferral around `openTutorial()`/`closeTutorial()` and `?room=`, track Solo run death counts/sources across respawns, record Solo runs on `triggerGameOver()`, and bind Patch Notes / Run Stats UI callbacks.

### Data Model / State Shape
- **`MpDeathSource`** (`src/shared/version.ts`):
  `'busted' | 'out_of_bounds' | 'cop' | 'ram' | 'spikes' | 'barrel' | 'jammer' | 'boom' | 'guardian' | 'thingyan_splash' | 'oil_slick' | 'crash'`
- **`SoloDeathSource`** (`src/shared/version.ts`):
  `'busted' | 'out_of_bounds' | 'cop' | 'crash'`
- **`MatchAnalyticsRecord`** (`server/analytics.ts`):
  `{ matchId: string; endedAt: string; version: string; roomCode: string; reason: MatchEndReason; fareTarget: FareTarget; durationSec: number; peakHeat: number; winnerId: string; winnerSkillId: MpSkillId | null; players: MatchPlayerAnalytics[] }`
  where `MatchPlayerAnalytics` holds `{ playerId, skillId, won, connectedAtEnd, faresDone, score, deathsTotal, deathsBySource }`.
- **`AnalyticsSummary`** (`server/analytics.ts`, returned by `GET /analytics`):
  `{ version: string; startedAt: string; totalMatches: number; byReason: Record<MatchEndReason, number>; byFareTarget: Record<string, number>; avgDurationSec: number; deathsBySource: Record<MpDeathSource, number>; skills: Record<MpSkillId, { picks: number; wins: number; winRate: number; totalFares: number; totalDeaths: number }>; recentMatches: MatchAnalyticsRecord[] }` (`recentMatches` capped at 20).
- **`SoloRunRecord`** (`src/analytics/soloAnalytics.ts`, stored in `localStorage` under `sike_kar_solo_analytics_v1`, max 50 entries):
  `{ id: string; playedAt: string; version: string; mode: GameMode; survivalDurationSec: number; difficulty: SoloDifficulty; skillId: SkillId; outcome: 'win' | 'loss'; reason: GameOverReason; score: number; survivalTimeSec: number; faresDone: number; faresRequired: number; bestDrift: number; copsJuked: number; peakHeat: number; deaths: number; deathSources: Partial<Record<SoloDeathSource, number>> }`

### Interface Surface (HTTP & UI)
| Surface | Route / Element | Contract / Behavior |
|---|---|---|
| Server HTTP | `GET /healthz` | Adds `version: GAME_VERSION` (`'v0.1.0'`) to existing `{ ok, rooms, uptimeSec, version }` JSON response |
| Server HTTP | `GET /analytics` | Returns `AnalyticsSummary` JSON (`200 OK`, `Cache-Control: no-store`, same CORS headers as `/healthz`, `HEAD`/`OPTIONS` supported) |
| Landing UI | `#btn-landing-version`, `#btn-landing-patch-notes`, `#btn-landing-stats` | Clickable `v0.1.0` pill + `WHAT'S NEW` button open `#screen-patch-notes`; `STATS` opens `#screen-solo-stats` (`GUIDE · STATS · SETTINGS`) |
| Pause & Settings | `#pause-version`, `#settings-version` | Subtle `v0.1.0` footer tag inside `.compact-shell` and `.settings-shell` |
| Patch Notes Modal | `#screen-patch-notes` | `role="dialog"`, `aria-modal="true"`, version badge, grouped release notes from `PATCH_NOTES`, `GOT IT!` / `×` / `Esc` / backdrop dismiss |
| Solo Stats Modal | `#screen-solo-stats` | Summary KPIs (Runs, Win Rate, Best Score, Fares, Top Skill), per-skill mini breakdown, last 10 runs list, empty state, and `CLEAR STATS` |

### Value Sourcing & Key Invariants
- **Game Version:** Sourced exclusively from `GAME_VERSION` in `src/shared/version.ts` (`'v0.1.0'`) across server and client; no duplicated version literals in UI HTML or server routes.
- **MP Death Attribution:** Sourced from server `RoomMemberRace`: `onPlayerBusted` increments `'busted'`; `handlePlayerWrecked` with `'out_of_bounds'` increments `'out_of_bounds'`; `handlePlayerWrecked` with `'wrecked'` resolves to `lastDamageSource` if `now - lastDamageAt <= 6000`, otherwise `'crash'`. `lastDamageSource` clears on respawn.
- **Solo Death Attribution:** Sourced in `main.ts` during `beginSoloRespawn` and `triggerGameOver`: `'busted'` if `policeBusted`, `'out_of_bounds'` if `outOfBounds`, else `player.lastDamageSource` (`'cop'` when `PoliceManager` damages player, `'crash'` on wall/traffic collision or fallback); `quota_missed` & `survived` add `0` fatal death.
- **Patch Notes Auto-Open Deferral:** Sourced from `sike_kar_tutorial_seen_v1` and `sike_kar_patch_notes_seen_version_v1` in `localStorage`. On boot with `?room=XXXX`, neither modal auto-opens. On normal boot, `evaluateMobilePrompts()` gates until mobile landscape/fullscreen prompts are clear, opens Tutorial first if unseen, and `closeTutorial()` triggers `maybeOpenPatchNotes()` right after closing if `seenVersion !== GAME_VERSION`. Dismissing Patch Notes writes `GAME_VERSION` to `sike_kar_patch_notes_seen_version_v1`.
- **Environment / Config:** `ANALYTICS_LOG_PATH` (optional server env var overriding default `logs/mp-match-analytics.ndjson`).

### Security, Validation & Edge Cases
- **Non-Fatal Disk I/O & Quota Safety:** `MatchAnalyticsLogger` wraps `fs.mkdirSync` / `fs.appendFileSync` in `try/catch` (logging a single warning on failure) so read-only filesystems never crash a live room; `soloAnalytics.ts` wraps `localStorage` read/write in `try/catch` and validates parsed JSON shape before rendering.
- **Zero PII in Server Analytics:** `MatchPlayerAnalytics` omits client IP addresses and raw socket metadata, recording only `playerId`, `skillId`, `won`, `faresDone`, `score`, `deathsTotal`, and `deathsBySource`.
- **Modal Stacking Guard:** Patch Notes (`z-index: 42`) and Run Stats never overlap Tutorial, mobile landscape gate, or fullscreen prompt, and handle `Esc`/Tab focus cleanly without pausing/breaking an empty Landing backdrop.

## Build Plan
- [x] 1. Create `src/shared/version.ts` with `GAME_VERSION = 'v0.1.0'`, `MpDeathSource` / `SoloDeathSource`, and `PATCH_NOTES` release data *(satisfies AC-1, AC-5)*
- [x] 2. Implement `server/analytics.ts` and wire MP death-source tracking, departed-player retention, `/healthz` version, and `GET /analytics` across `server/roomManager.ts` and `server/index.ts` *(satisfies AC-1, AC-2, AC-3)*
- [x] 3. Implement `src/analytics/soloAnalytics.ts` and wire Solo damage/death-source attribution + `triggerGameOver` run recording in `PoliceManager.ts`, `SikeKarController.ts`, and `main.ts` *(satisfies AC-4)*
- [x] 4. Build Landing `v0.1.0` pill + `WHAT'S NEW` / `STATS` buttons, Pause/Settings version footers, `#screen-patch-notes` modal (with Tutorial-deferred `localStorage` auto-open), and `#screen-solo-stats` modal across `UIManager.ts`, `style.css`, and `main.ts` *(satisfies AC-1, AC-4, AC-5)*

## Implementation Notes
- Added `/analytics` proxy rule in `vite.config.ts` alongside `/healthz` so `GET /analytics` resolves in Vite dev mode as well as production.
- Added `logs/` to `.gitignore` so local `logs/mp-match-analytics.ndjson` output stays untracked.

## Verification Checklist
### Build & Static Checks
- [x] `npm run build` (`tsc --noEmit && vite build`) passes cleanly with zero errors
- [x] `npm run build:server` (`tsc -p tsconfig.server.json && esbuild ...`) passes cleanly with zero errors

### System Integration & Wiring
- [x] `GAME_VERSION` (`'v0.1.0'`) is imported from `src/shared/version.ts` in both server (`server/index.ts`, `server/analytics.ts`) and client (`UIManager.ts`, `soloAnalytics.ts`) with no hardcoded duplicates
- [x] `GET /healthz` returns `version: "v0.1.0"` and `GET /analytics` returns valid JSON summary with CORS headers
- [x] `#screen-patch-notes` and `#screen-solo-stats` wire clean open/close/`Esc`/backdrop handlers in `UIManager.ts` and `main.ts`

### Functional & Acceptance Checks
- [x] **AC-1 (Version Indicator):** Landing displays clickable `v0.1.0` pill (opens Patch Notes); Pause and Settings display `v0.1.0` footers; driving HUD remains uncluttered
- [x] **AC-2 & AC-3 (MP Match Analytics):** Running a 2-player MP match to completion (with at least 1 bust or wreck) emits `[analytics]` JSON to stdout, appends a valid JSON line to `ANALYTICS_LOG_PATH`, and updates `GET /analytics` (`totalMatches`, `skills[skillId].picks/wins/winRate/totalFares/totalDeaths`, `deathsBySource`)
- [x] **AC-4 (Solo Run Summaries):** Completing or wrecking in a Solo run appends a structured entry to `sike_kar_solo_analytics_v1` in `localStorage` (including death count & source), logs `[solo-analytics]`, and renders accurately in `#screen-solo-stats` (including `CLEAR STATS` reset)
- [x] **AC-5 (Patch Notes Modal & Tutorial Deferral):** On a fresh storage state, Tutorial opens first and closing it immediately opens `v0.1.0` Patch Notes once; dismissing persists `sike_kar_patch_notes_seen_version_v1 = "v0.1.0"` so refreshing does not auto-open; `?room=XXXX` skips both auto-popups; Landing `WHAT'S NEW` and `v0.1.0` pill re-open Patch Notes anytime
