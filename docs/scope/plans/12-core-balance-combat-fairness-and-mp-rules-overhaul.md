# 12. Core Balance, Combat Fairness & MP Rules Overhaul

- **Date:** 2026-12-13
- **Phase:** 12 — Core Balance, Combat Fairness & MP Rules Overhaul
- **Project Mode:** Prototype / MVP
- **Build Approach:** Tracer Bullet
- **Status:** Verified
- **Stack & Libraries:** Client uses TypeScript, Vite, Three.js, procedural Web Audio; hosted multiplayer server uses Node.js HTTP + `ws` WebSockets (`tsx`/`esbuild`) and shared pure-TS modules (`src/shared/protocol.ts`, `src/shared/townGeometry.ts`)

## Summary
Overhauls core combat fairness, consumables, road items, passenger pickups, and multiplayer race rules across Solo and Multiplayer without adding new dependencies. Reworks Tea into a damage-cancellable 5s HoT with no cooldown reduction, caps road items to 1 charge with a mobile 1s telegraphed windup, no auto-overwrite, and a 5/6 world cap, converts pickups into a 2s channel (contested in MP), adds MP death passenger drops, 3-death fare penalties, and fare-scaled respawn timers, enforces server-authoritative MP skill cooldowns/charges and `0.75s` hit i-frames, aligns Solo chase persistence to 10s, fixes the Solo Boom multi-hit bug, and raises Repair Garage cooldown to 60s.

## Rationale & Trade-Offs
- **Chosen direction:** Keep all simulation rules in the existing shared TS modules + server `RoomManager` / `PoliceRoomSim` 20Hz loop so Solo and MP share exact constants and MP combat/cooldowns are server-authoritative.
- **Runner-up considered:** Client-side item windup + client-trusted pickup channels; skipped because rivals need a synchronized 1s telegraph and contested pickup circles require a single authoritative arbiter.
- **Trade-off accepted:** Dropped road passengers live as extra temporary pickups (`30s` despawn) rather than displacing the 2 normal landmark slots, keeping landmark pacing predictable while rewarding PvP takedowns.

## Requirements & Acceptance Criteria
- **AC-1 (Tea HoT & Repair Garage CD):** Collecting Laphet Yay (Tea) starts a `5.0s` HoT healing `10 HP/s` up to `50 HP` (`5 HP/s` up to `25 HP` for Brute), grants **no** skill cooldown reduction or Accelerate gas refill, and cancels immediately on taking combat/hazard/gate/heavy-wall (`maxImpactSpeed > 11.0`) damage or wrecking while ignoring minor wall scrapes (`maxImpactSpeed <= 11.0`). Repair Garage cooldown is `60.0s` (up from `15.0s`).
- **AC-2 (Road Items — 1 Charge, 1s Windup, No Overwrite, World Cap):** All 4 road items (`spikes`, `barrel`, `jammer`, `rocket`) have `maxAmmo = 1`. Driving over a road item coin while already holding an item does not pick it up or overwrite inventory. Active road item coins are capped at `5` in Solo and `6` in MP (drawn from `ITEM_CRATE_SPOTS`, respawning at a random inactive spot after `18s`). Activating any item starts a `1.0s` mobile telegraphed windup (overhead arming VFX + rising charge SFX; player keeps driving) and fires at the player's current position/yaw at `t = 1.0s`; wrecking/busting during windup cancels it without consuming the item.
- **AC-3 (2s Passenger Pickup Channel & MP Contested Rule):** Inside a `6.0m` pickup circle, pressing `F` (or Interact) begins a `2.0s` boarding channel while remaining inside the circle; leaving the circle or wrecking cancels it. In MP, if `2+` alive non-carrying players are inside the pickup circle simultaneously, any active channel on that pickup resets to `0` and displays `CONTESTED!` until only 1 player remains.
- **AC-4 (MP Dropped Passengers on Death):** When a player carrying a passenger is wrecked, busted, or goes out of bounds in MP, the server snaps their death position to the nearest drivable road (`snapWorldPointToRoad`) and spawns a temporary dropped passenger preserving the original `dropoffSpotIndex` with a `30s` despawn timer. Any alive non-carrying player can claim it via the same `2.0s` `F` channel (subject to contesting) to inherit that dropoff.
- **AC-5 (MP 3-Death Fare Penalty & Scaled Respawn Timer):** Every `3` cumulative deaths (`wrecked`, `out_of_bounds`, or `busted`) in MP resets the player's death counter to `0` and deducts `1` fare (floored at `0`, with HUD notification). MP respawn duration scales by `faresDone`: `min(15, 3 + faresDone * step)` seconds, where `step = 4` for `3–5` fare target matches and `step = 2` for `7–10` fare target matches.
- **AC-6 (Server-Authoritative MP Skill Cooldowns/Charges & Hit I-Frames):** `PoliceRoomSim` authoritatively tracks every MP player's skill charges, sequential cooldowns, tar active scaling, jump escape `+9s` penalty, `godlike_drifter` tiered cooldown queue, and `-25%` fare-delivery reduction (with `300ms` jitter grace), rejecting invalid/spam `use_skill` packets and syncing authoritative state back on desync. Both `PoliceRoomSim` (`invulnUntil = now + 750`) and client `SikeKarController.applyMpSabotageHit` (`ignoreInvuln = false`) enforce `0.75s` hit i-frames for damaging hits (non-damaging EMP `disableSkillSec` still applies).
- **AC-7 (Solo Boom Single-Hit Fix & 10s Chase Persistence):** Solo `Boom!` blasts nearby cops once on activation (not every frame during the 2s boost). Solo `PoliceManager.ts` `POLICE_CHASE_PERSIST_SEC` is `10.0` (matching MP `MP_POLICE_CHASE_PERSIST_SEC = 10.0`).

## Technical Design

### Files & Module Layout
- `src/shared/townGeometry.ts` — Add `snapWorldPointToRoad(x, z)` returning a valid drivable road centerline coordinate (avoiding Golden Pagoda `(0,0)` and buildings).
- `src/shared/protocol.ts` — Update `MP_ITEMS_MAX_AMMO` to `1` for all items; add `MP_ACTIVE_CRATE_COUNT = 6`, `MP_ITEM_WINDUP_MS = 1000`, `MP_PICKUP_CHANNEL_MS = 2000`, `MP_DROPPED_PASSENGER_TTL_MS = 30000`, `MP_HIT_IFRAME_MS = 750`, `MP_DEATHS_PER_FARE_PENALTY = 3`, `MP_RESPAWN_MAX_SEC = 15`; add `DroppedPickupSlot`, `PickupChannelState`, `deathsTowardPenalty`, `start_pickup_channel`, `item_arming`, `item_arm_cancelled`, `skill_state_sync`, and `fare_penalty` message types.
- `src/types.ts` — Update `ITEMS_CATALOG.*.maxAmmo` to `1` and descriptions; extend `FareHudState` (`channelProgress`, `channelContested`) and `ItemHudState` (`armingRemaining`, `armingMax`) and `EventBus` (`teaHotChanged`).
- `src/physics/SikeKarController.ts` — Implement Tea `5.0s` HoT (`teaHotTimer`, `teaHotRate`), wall-scrape threshold (`maxImpactSpeed > 11.0` cancels HoT, `<= 11.0` preserves it), `repairCooldown = 60.0`, and `applyMpSabotageHit` i-frames (`ignoreInvuln = false`).
- `src/skills/SkillManager.ts` — Remove per-frame `blastNearbyCops()` in `update()` so Solo Boom hits once; add `applyAuthoritativeSync(...)` to reconcile server rejections/drift in MP.
- `src/entities/PoliceManager.ts` — Change `POLICE_CHASE_PERSIST_SEC` from `5.0` to `10.0`.
- `src/gameplay/ItemManager.ts` — Cap `SOLO_ACTIVE_CRATE_COUNT = 5` with random free-spot respawn; enforce no-overwrite when `equippedItem !== null && ammo > 0`; add Solo `1.0s` mobile windup state + MP `item_arming` / `item_arm_cancelled` tracking and cancel-on-wreck.
- `src/gameplay/ObjectiveManager.ts` — Add Solo `2.0s` pickup channel state (`pickupChannelTimer`); render MP dropped road passengers (3D NPC/ring + minimap/full-map pins) and MP channel/contested progress synced from `race_state`.
- `src/fx/EffectsManager.ts` & `src/audio/SoundEngine.ts` — Add overhead item-arming telegraph glow/ring (followed on local and remote Sike-Kars) and rising `1.0s` charge SFX.
- `server/roomManager.ts` — Enforce `6`-crate active cap with random free-spot respawn, no-overwrite on `claim_crate`, server-timed `1.0s` item windup (`item_arming` → `item_used` / `item_arm_cancelled`), authoritative `2.0s` pickup channels with `2+` player contest reset, death-dropped road passengers (`30s` TTL), `3`-death `-1` fare penalty, fare-scaled respawn timer (`+4s` on 3–5, `+2s` on 7–10, `15s` cap), and fare-delivery `-25%` server skill CD hook.
- `server/policeSim.ts` — Replace anti-spam floor with full authoritative skill charge/cooldown tracking per player (`boom`, `jump` + escape penalty, `time_trace`, `tar` scaled CD, `invisible`, `road_blocker`, `godlike_drifter` queue) + `300ms` latency grace + `applyFareCooldownReduction(playerId)`; enforce `750ms` per-player damaging-hit i-frames (`invulnUntil`).
- `src/net/MultiplayerClient.ts`, `src/main.ts`, `src/ui/UIManager.ts`, `src/style.css` — Wire new WS messages, remove Tea CD reduction in `onLaphetYayCollected`, display Tea HoT indicator, item arming countdown, 2s boarding / `CONTESTED!` bar, MP death-penalty pips (`0–2/3`), and update Street Manual / copy.

### Data Model / State Shape
- **`DroppedPickupSlot` (shared protocol):** `{ droppedId: number; x: number; z: number; dropoffSpotIndex: number; expiresInMs: number }`.
- **`PickupChannelState` (shared protocol):** `{ targetKind: 'slot' | 'dropped'; targetId: number; playerId: string | null; progress: number; contested: boolean }`.
- **`MemberRaceData` (server):** adds `deathsTowardPenalty: number`, `armingItem: { itemId: MpItemId; fireAt: number } | null`.
- **`ServerSkillTrack` (in `PoliceRoomSim`):** `{ skillId: MpSkillId; charges: number; maxCharges: number; cooldownEndAt: number; maxCooldownMs: number; activeEndAt: number; tarStartAt: number; apexCooldownQueueMs: number[] }`, plus `invulnUntil: number` on `PlayerCombatTrack`.

### Interface Surface (WS Messages & HUD)
- **Client → Server:** `start_pickup_channel { kind: 'slot'; slotId: 0 | 1 } | { kind: 'dropped'; droppedId: number }` (replaces instant `claim_pickup` during normal play; keep `claim_pickup` ignored or routed safely).
- **Server → Client:**
  - `item_arming { playerId, itemId, durationMs: 1000 }`
  - `item_arm_cancelled { playerId }`
  - `skill_state_sync { charges, maxCharges, cooldownMsLeft, maxCooldownMs }`
  - `fare_penalty { playerId, faresDone, deathsReset: true }`
  - `race_state` adds `droppedPickups: DroppedPickupSlot[]`, `pickupChannels: PickupChannelState[]`, and `deathsTowardPenalty: number` per player.
- **HUD:**
  - Tea HoT green pulsing badge/bar tick on HP bar while active (`+10/s`).
  - Item slot displays `ARMING 0.Xs` during `1.0s` windup.
  - Interact banner displays `BOARDING...` progress bar during `2.0s` channel and red `CONTESTED!` state when `2+` players occupy the pickup circle.
  - Scoreboard/HUD shows subtle death counter (`0/3..2/3`) and scaled respawn countdown (`respawnMsLeft`).

### Value Sourcing & Key Invariants
- **Tea HoT rate:** `passiveSkill === 'brute' ? 5 : 10` HP/sec for `5.0s` (max `25` / `50` HP); wall scrapes with `maxImpactSpeed <= 11.0` pass `cancelTea = false` to `applyDamage`; all other damage sources cancel `teaHotTimer = 0`.
- **World item cap:** Solo maintains `5` active crates; MP maintains `6` active crates. Respawning picks uniformly from currently inactive indices in `ITEM_CRATE_SPOTS` (`11` total).
- **Item windup firing pose:** At `t = 1.0s`, fires from the player's **live** position & yaw (not start-of-windup pose); for `spikes`, if airborne at fire time, snaps to road surface `getTownSurfaceHeight(x, z, y)`.
- **Respawn formula (MP):** `step = room.fareTarget <= 5 ? 4 : 2`; `respawnSec = Math.min(15, 3 + member.race.faresDone * step)` computed immediately after applying any 3-death fare penalty.
- **3-death penalty (MP):** `deathsTowardPenalty += 1`; if `>= 3`, `deathsTowardPenalty = 0` and `faresDone = Math.max(0, faresDone - 1)`.
- **I-frames (`0.75s`):** Any damaging hit (`damage > 0`) rejected if `now < invulnUntil` (server) or `invulnTimer > 0` (client); non-damaging EMP (`damage === 0, disableSkillSec > 0`) is never blocked by damage i-frames.

### Security, Validation & Edge Cases
- **Server-authoritative cooldowns & items:** Reject `use_item` while `armingItem !== null` or `respawning`; cancel `armingItem` on wreck/bust/disconnect without consuming inventory. Reject `use_skill` when `charges <= 0` beyond `300ms` jitter grace and emit `skill_state_sync` to snap client HUD back to truth.
- **Contested pickup edge cases:** Invisible players inside a pickup circle still count toward contesting; players who already carry a passenger or are respawning do **not** contest a pickup circle.
- **Dropped passenger cleanup:** Despawn after `30s` if unclaimed; if a player disconnects while carrying a passenger, drop it on the road as well or clear cleanly without leaking slots.

## Build Plan
- [x] 1. Update shared types, protocol contracts, `1`-charge item caps, and add `snapWorldPointToRoad` in `src/shared/townGeometry.ts`, `src/shared/protocol.ts`, and `src/types.ts` *(satisfies AC-2, AC-3, AC-4, AC-5, AC-6)*
- [x] 2. Implement client core balance fixes: Tea `5s/50 HP` HoT (ignoring minor wall scrapes `<= 11`, removing CD reduction), `60s` Repair Garage CD, single-hit Solo Boom, `10s` Solo chase persistence, and `0.75s` MP hit i-frames in `SikeKarController.ts`, `SkillManager.ts`, `PoliceManager.ts`, and `main.ts` *(satisfies AC-1, AC-6, AC-7)*
- [x] 3. Implement road item overhaul: `5` (Solo) / `6` (MP) active world cap with random free-spot respawn, no-overwrite guard, and `1.0s` mobile telegraphed windup (Solo + MP server timer, overhead VFX & charge SFX) across `ItemManager.ts`, `EffectsManager.ts`, `SoundEngine.ts`, and `server/roomManager.ts` *(satisfies AC-2)*
- [x] 4. Implement `2.0s` passenger pickup channel (Solo + MP server-authoritative contested blocking) and MP death-dropped road passengers (`30s` TTL, preserved dropoff, 3D + minimap/full-map pins) across `ObjectiveManager.ts`, `server/roomManager.ts`, `MultiplayerClient.ts`, and `main.ts` *(satisfies AC-3, AC-4)*
- [x] 5. Implement MP 3-death `-1` fare penalty, fare-scaled respawn timers (`3s` base, `+4s`/`+2s` per fare, `15s` cap), server-authoritative skill charges/cooldowns + `skill_state_sync`, and server `750ms` damaging-hit i-frames in `server/roomManager.ts`, `server/policeSim.ts`, and `SkillManager.ts` *(satisfies AC-5, AC-6)*
- [x] 6. Wire HUD feedback (Tea HoT indicator, item `ARMING` timer, `2.0s` boarding / `CONTESTED!` bar, MP death-penalty pips & popup) and update Street Manual / Guide text in `UIManager.ts`, `style.css`, and `main.ts` *(satisfies AC-1, AC-2, AC-3, AC-5)*

## Implementation Notes
- Widened `fare_assigned.slotId` to `0 | 1 | -1` so claimed death-dropped road passengers reuse the existing `fare_assigned` message cleanly.
- Also wired the `1.0s` item arming countdown badge onto mobile `TouchController.ts` item buttons and updated Tutorial Slide 4 Tea copy to match the 5s HoT rework.

## Verification Checklist
### Build & Static Checks
- [x] `npx tsc --noEmit` passes with zero errors
- [x] `npm run build` and `npm run build:server` succeed cleanly

### System Integration & Wiring
- [x] All new WS messages (`start_pickup_channel`, `item_arming`, `item_arm_cancelled`, `skill_state_sync`, `fare_penalty`) are serialized, validated on server, and handled in `MultiplayerClient.ts` & `main.ts` with zero dead handlers
- [x] `snapWorldPointToRoad` is shared between server dropped-passenger placement and `townGeometry.ts` without duplicating road coordinates

### Functional & Acceptance Checks
- [x] **AC-1:** In Solo, collecting Tea heals up to `50 HP` over `5s` (`25 HP` as Brute) with zero skill CD reduction; light wall scrape (`<= 11`) keeps HoT ticking, cop hit cancels HoT; Repair Garage enforces `60s` cooldown after full repair
- [x] **AC-2:** All 4 items grant `1` charge; driving over another item coin while holding an item leaves both inventory and coin untouched; active coins cap at `5` (Solo) and `6` (MP); activating an item plays a `1.0s` overhead telegraph + charge SFX before firing at live pose (and cancels without consuming if wrecked)
- [x] **AC-3:** Pressing `F` in a pickup circle starts a `2.0s` boarding channel (cancels on exit); in a 2-client MP match, a second player entering the circle resets progress and shows `CONTESTED!` until one leaves
- [x] **AC-4:** In MP, wrecking/busting while carrying a passenger spawns a road-snapped dropped passenger that keeps its original dropoff, appears on minimap/full map, can be claimed via 2s channel by any player, and despawns after `30s` if unclaimed
- [x] **AC-5:** In MP, dying 3 cumulative times deducts `1` fare (floor `0`) and resets the counter; respawn duration scales `+4s`/fare on 3–5 fare matches and `+2s`/fare on 7–10 fare matches, capped at `15s`
- [x] **AC-6:** Forging rapid `use_skill` packets in MP is rejected by server and reconciled via `skill_state_sync`; simultaneous damaging hits in MP respect `0.75s` i-frames while EMP still applies `3s` ability lockout
- [x] **AC-7:** Solo `Boom!` damages nearby cops once per cast (not repeatedly over 2s); Solo police chase persists for `10.0s` after leaving detection radius
