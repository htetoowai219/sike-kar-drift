# 13. Existing Ability Reworks & Tuning

- **Date:** 2026-12-13
- **Phase:** 13 — Existing Ability Reworks & Tuning
- **Project Mode:** Prototype / MVP
- **Build Approach:** Tracer Bullet
- **Status:** Verified
- **Stack & Libraries:** Existing TypeScript, Vite, Three.js, procedural Web Audio, Node.js HTTP + `ws` (`server/policeSim.ts`, `server/roomManager.ts`), and pure-TS shared modules (`src/shared/protocol.ts`, `src/shared/townGeometry.ts`). Zero new dependencies.

## Summary
Reworks and rebalances seven existing abilities across Solo and synced 2–4 player Multiplayer so every pick has a distinct, counterable identity: **Accelerate** becomes a pure no-drift grip speedrunner passive with tuned gas recovery and clean-run combo callouts; **The Brute** moves to the Active roster as a `6s` enlarging juggernaut burst (`18s` CD); **The Guardian** moves to the Active roster as an Active/Passive shield hybrid (`5s` delay, `+2/s` up to `25`, detonate above `10` shield for AoE damage & tiered knockback); **God-Like Drifter** removes immunity from Super-Slide and increases Monster/God-Like cooldowns (`5s/14s/20s`); **Tar Spill** gradually slows the caster down to `0.70×`; **Time Trace** drops to `15s` CD and preserves `Math.max(currentHp, pastHp)`; and **The Role Model** flags Wanted when hitting rivals with items or skills near police (excluding rams).

## Rationale & Trade-Offs
- **Chosen direction:** Keep all ability balance constants and state transitions tightly mirrored between client (`SikeKarController`, `SkillManager`) and authoritative MP server (`server/policeSim.ts`), extending the existing `MpSkillAction`, `HitSourceKind`, and `PlayerPoseSample` contracts rather than introducing a new message channel.
- **Runner-up considered:** Keeping Brute and Guardian in the Passive roster with special-case clickable overrides, or making Guardian detonate client-trusted in MP. Rejected because moving both to `kind: 'active'` cleanly reuses existing Active picker/HUD/touch affordances, and server-side Guardian shield tracking prevents forged detonate damage in MP.
- **Trade-off accepted:** Guardian's MP server-side shield timer tracks server-known hits (PvP, cops, hazards) rather than client-only minor wall scrapes; minor wall scrapes still reset the client HUD shield regen timer, keeping bandwidth minimal for Prototype/MVP.

## Requirements & Acceptance Criteria
- **AC-1 (Accelerate — No-Drift Grip & Clean-Run Callouts):** Equipping Accelerate completely disables drift initiation (`Space`/Right-Click/mobile Drift never enters `isDrifting`). Holding Drift/Accel grants `1.5×` speed with improved cornering (`+22%` steer rate, faster grip alignment, `50%` reduced sidecar pull) and tuned gas (`10s` drain, `2.5s` idle delay, `10s` full recharge, fare drop-off refills). High-speed clean driving while accelerating builds score & combo rank callouts (`CLEAN LINE!`, `TURBO WEAVE!`, `APEX RUNNER!`, `LIGHTNING STREAK!!`) in the existing callout banner and resets on wall collision (`maxImpactSpeed > 6.5`) or damage.
- **AC-2 (The Brute — Active Juggernaut):** Brute appears in the Active roster with standard `100` max HP and standard `100%` Tea HoT (`+10 HP/s` for `5s`). Casting activates Juggernaut for `6.0s` (`18.0s` CD, 1 charge): Sike-Kar smoothly scales to `1.45×` visually (locally and on remote MP clients) with a `1.45×` hitbox radius, `0.75×` speed, `70%` damage reduction (`×0.30` damage taken), `80%` knockback/cop-shove resistance, heavy `2.25×` PvP ram damage (low `4.5 m/s` counter-ram threshold), and Solo cop-ram bonus damage. EMP cancels active Juggernaut immediately and locks recast for `3s`.
- **AC-3 (The Guardian — Active/Passive Hybrid):** Guardian appears in the Active roster. Passively regenerates `+2.0` shield/s after `5.0s` undamaged up to `25` max shield (absorbing damage before HP). Pressing Skill when `shield > 10` (and not EMP'd) consumes all current shield (`spent = Math.floor(shield)`, `11..25`) to detonate in an `8.5m` AoE dealing `spent` damage to nearby cops (Solo & MP) and rivals (MP), with light knockback below `25` and stronger knockback + longer cop stun at full `25`. EMP pauses regen, bypasses shield, and blocks detonate for `3s`.
- **AC-4 (God-Like Drifter — Tiered Immunity & CDs):** Holds `2` sequential charges. Super-Slide (`3.0s` / `5.0s` CD) grants `1.35×` speed and `1.5×` PvP ram damage **without** damage immunity. Monster Drift (`5.0s` / `14.0s` CD) and God-Like Sike-Kar (`8.0s` / `20.0s` CD) retain full damage immunity, `1.35×` speed, and `1.5×` PvP ram damage in both Solo and MP.
- **AC-5 (Tar Spill — Gradual Caster Self-Slow):** While actively spilling tar (`0..10s`), the caster's speed multiplier smoothly ramps from `1.00×` down to `0.70×`. Stopping tar early or finishing the spill immediately restores `1.00×`.
- **AC-6 (Time Trace — 15s CD & Safe HP):** Time Trace cooldown is `15.0s` (1 charge) in Solo and MP, and rewinding restores `Math.max(player.health, target.health)` so rewinding never reduces HP.
- **AC-7 (The Role Model — Rival Item/Skill Crime Flag):** In MP, hitting a rival with any item or skill (`spikes`, `barrel`, `jammer`/EMP, `boom`, `guardian`) within `42m` of an active police car flags the Role Model as Wanted for `10s`, while PvP vehicle ramming (`source === 'ram'`) does not flag Wanted (unless it wrecks the rival near police, preserving existing wreck behavior).
- **AC-8 (UI, Controls & Guide Parity):** Setup, MP Lobby, Street Manual Guide, Desktop HUD, and Mobile Touch controls reflect Brute & Guardian in the Active roster, Accelerate's no-drift `'ACCEL'` / `'NITRO GRIP'` labels, Guardian's `25` max shield bar + detonate readiness state, and updated descriptions/cooldowns for all 7 abilities.

## Technical Design

### Files & Module Layout
- `src/types.ts` — Move `brute` and `guardian` to `kind: 'active'`; update `SKILLS_CATALOG` cooldown labels, `shortDesc`, and `detailDesc` for all 7 abilities; add `guardianDetonateReady?: boolean` (or reuse `highlight`) on `SkillHudState`.
- `src/shared/protocol.ts` — Add `'brute'` and `'guardian_detonate'` to `MpSkillAction` / `MP_SKILL_ACTIONS`; add `'guardian'` to `HitSourceKind`; add optional `bruteActive?: boolean` to `PlayerPoseSample`.
- `src/physics/SikeKarController.ts` — Add `bruteActive` state (`1.45×` dynamic collision radius helper `getCollisionRadius()`, `0.75×` active speed, `0.30×` damage taken, `0.20×` knockback scale, revert max HP to `100` and Tea rate to `10`); update Guardian shield (`5.0s` delay, `+2.0/s`, `25` max, `consumeGuardianShield()`); split `apexDrifterActive` vs `apexDrifterImmune`; add `tarCastSlowFactor` (`1.0 → 0.70`); rework Accelerate (disable drift, `+22%` steer, `16.0` grip align, `50%` reduced sidecar pull, clean-run score/combo tracker emitting `driftCallout`).
- `src/skills/SkillManager.ts` — Update Accelerate gas constants (`10.0s / 2.5s / 10.0s`); implement Active `brute` (`6.0s` active, `18.0s` CD, EMP cancel); implement Active `guardian` detonate (`shield > 10` check, Solo cop AoE + MP hook, HUD readiness); update `godlike_drifter` (`3s/5s`, `5s/14s`, `8s/20s`, tier-2 non-immune); compute & feed `tarCastSlowFactor` while spilling tar; update `time_trace` to `15.0s` CD and `Math.max(player.health, target.health)`.
- `src/entities/SikeKarMesh.ts` — Add smooth scale interpolation (`setScaleTarget(scale: number)`) updated in `updateVisuals(dt, ...)` so local and remote Brutes enlarge/shrink smoothly to `1.45×` / `1.0×`.
- `src/entities/RemotePlayerManager.ts` — Sync `pose.bruteActive` to `rival.mesh.setScaleTarget(bruteActive ? 1.45 : 1.0)` and expose `radius` (`SIKE_KAR_RADIUS * (bruteActive ? 1.45 : 1.0)`) on `RivalColliderInfo`.
- `src/entities/PoliceManager.ts` — Use `player.getCollisionRadius()` in Solo cop collisions; when `player.bruteActive`, reduce cop shove on player by `80%` and deal `35` ram damage + shove back to the cop on high-speed impact; expose helper for Guardian AoE knockback/stun on Solo cops.
- `src/fx/EffectsManager.ts` — Enhance `spawnSkillVfx('brute', pos)` (juggernaut shock ring) and `spawnSkillVfx('guardian', pos)` (expanding teal/gold shield detonation wave).
- `server/policeSim.ts` — Add `bruteUntil`, `apexImmuneUntil`, `guardianShield`, and `guardianUndamagedSec` to `ServerPlayerTrack`; update `baseSkillConfig` (`time_trace: 15000`, `brute: 18000`, `guardian: 0`); handle `'brute'` and `'guardian_detonate'` in `handleSkillUse`; enforce `bruteActive` in `handlePvpRam` (`2.25×` ram, `4.5 m/s` counter threshold, `1.45×` hitbox tolerance, `0.20×` knockback, `0.30×` damage taken) and cop collision shove resistance; split `isApexImmune` (`apexImmuneUntil`) from `getRamDamageMultiplier` (`apexDrifterUntil`); update `apex_drifter` CDs to `5s/14s/20s`; advance Guardian shield in `step()` and reset on damage/EMP; in `emitTrackedPlayerHit`, flag Role Model Wanted (`flagRoleModelWantedIfCopNearby`) on rival item/skill hits (`spikes`, `barrel`, `jammer`, `boom`, `guardian` — including `damage === 0` EMP hits, excluding `ram`/`cop`).
- `server/roomManager.ts` — Relay `brute` and `guardian_detonate` skill actions and `bruteActive` pose flag; trigger `policeSim` skill sync when needed.
- `src/ui/UIManager.ts`, `src/ui/TouchController.ts`, `src/style.css` — Update Active/Passive roster sections (Brute & Guardian automatically move via `SKILLS_CATALOG`, verify grid balance & Street Manual Guide entries); update Guardian shield bar max (`25`) and active button label (`SHD X/25` vs `DETONATE [E]` / `FULL BLAST [E]`); update Accelerate HUD/Touch labels (`NITRO GRIP READY`, mobile `'ACCEL'`).
- `src/main.ts` — Include `bruteActive` in outgoing `pose` samples; wire remote `brute` and `guardian_detonate` VFX/SFX/overhead icons; wire Solo `guardian` AoE and `brute` cop-ram handling.

### Data Model / State Shape
- **`PlayerPoseSample`** (extended in `src/shared/protocol.ts`):
  - `bruteActive?: boolean` — true while player's Active Brute juggernaut buff is running (`false`/omitted otherwise).
- **`MpSkillAction`** (extended in `src/shared/protocol.ts`):
  - Adds `'brute'` and `'guardian_detonate'`.
- **`HitSourceKind`** (extended in `src/shared/protocol.ts`):
  - Adds `'guardian'`.
- **`ServerPlayerTrack`** (extended in `server/policeSim.ts`):
  - `bruteUntil: number` (timestamp ms; cleared on EMP or respawn)
  - `apexImmuneUntil: number` (timestamp ms; set only on `durationMs >= 5000`, cleared on EMP or respawn)
  - `guardianShield: number` (`0..25`; `+2/s` after `5.0s` undamaged; paused on EMP; reset to `0` on detonate/respawn)
  - `guardianUndamagedSec: number` (`0..5+`; reset to `0` on any server-tracked hit or detonate)
- **`RivalColliderInfo`** (extended in `src/entities/RemotePlayerManager.ts`):
  - `radius: number` (`SIKE_KAR_RADIUS * 1.45` when `bruteActive`, else `SIKE_KAR_RADIUS`).

### Interface Surface (UI & Controls)
- **Setup & MP Lobby Skill Pickers:**
  - Active Roster (8 skills): `Boom!`, `Jump!`, `Time Trace`, `Tar Spill`, `Invisible`, `Road Blocker`, `The Brute`, `The Guardian`.
  - Passive Roster (4 skills): `Accelerate`, `God-Like Drifter`, `The Flash`, `The Role Model` *(MP Only)*.
- **In-Match HUD:**
  - **Guardian:** Bottom-center `.hp-meter` inline shield segment scales to `25` max. Skill slot is clickable (`Active` border): dimmed with `SHD X/25` when `<= 10`, highlighted with `DETONATE [E]` when `11..24`, and `FULL BLAST [E]` at `25`.
  - **Brute:** Active slot shows `READY [E]` → `6.0s` countdown while enlarged → `18s` cooldown sweep.
  - **Accelerate:** Drift meter shows `'NITRO GRIP READY'` / `'NITRO ACTIVE'` (no drift charge). Mobile touch drift pad reads `'ACCEL'`. Clean-run callouts reuse `#drift-callout` with speedrunner rank names.
- **Street Manual Guide:** Updated ability cards matching all 7 reworked descriptions, cooldowns, and Active/Passive placement.

### Value Sourcing & Key Invariants
- **Accelerate gas timings:** `ACCELERATE_DRAIN_SEC = 10.0`, `ACCELERATE_IDLE_DELAY_SEC = 2.5`, `ACCELERATE_RECHARGE_SEC = 10.0` in `SkillManager.ts`; fare drop-off refills via `reduceCooldownByFraction(0.4)`.
- **Accelerate clean-run score:** Derived from `dt * (55 + Math.max(0, speed - 20) * 2.2)` while `accelerateActive && speed > 20 && !isAirborne && !wreckedLocked`; rank thresholds mirror drift tiers (`80 / 180 / 320 / 520`); combo window `3.0s`, max `10×` (`+25%` per step); cleared immediately on `maxImpactSpeed > 6.5` or `applyDamage()`.
- **Brute active stats:** Duration `6.0s`, CD `18.0s`, 1 charge, visual & collider scale `1.45×` (`SIKE_KAR_RADIUS * 1.45 ≈ 1.624m`), speed `0.75×`, damage taken `0.30×` (`70%` DR), knockback taken `0.20×` (`80%` resist), PvP ram multiplier `2.25×`, counter-ram speed threshold `4.5 m/s`, Solo cop-ram bonus `35` DMG. Invariant: `maxHealth === 100` and Tea HoT `10 HP/s` for Brute.
- **Guardian shield & detonate:** Delay `5.0s`, regen `+2.0/s`, max `25`. Detonate requires `guardianShield > 10` (`spent = Math.floor(guardianShield)`, `11..25`). AoE radius `8.5m`. Damage = `spent`. Knockback: if `spent >= 25` → rival impulse `20`, cop push `28`, cop stun `2.5s`; if `11 <= spent < 25` → rival impulse `10`, cop push `14`, cop stun `1.2s`. Invariant: detonate sets `guardianShield = 0` and `guardianUndamagedTimer = 0` immediately on both client and server.
- **God-Like Drifter tiers:** Tier 2 (`Super Slide`) → `3.0s` duration, `5.0s` CD, `apexImmune = false`; Tier 3 (`Monster Drift`) → `5.0s` duration, `14.0s` CD, `apexImmune = true`; Tier 4 (`God-Like`) → `8.0s` duration, `20.0s` CD, `apexImmune = true`.
- **Tar Spill caster slow:** `tarCastSlowFactor = 1.0 - 0.30 * clamp((maxActive - activeRemaining) / maxActive, 0, 1)` while `skillId === 'tar' && activeRemaining > 0`, else `1.0`.
- **Time Trace:** `baseCooldown = 15.0s` (client & server), `charges = 1`; rewind HP = `Math.max(player.health, target.health)`.
- **Role Model Wanted:** Triggered in `server/policeSim.ts` (`emitTrackedPlayerHit`) whenever `attackerId !== targetId` and `source ∈ {'spikes', 'barrel', 'jammer', 'boom', 'guardian'}` and `isAnyActiveCopWithin(attackerPos, 42)`. Explicitly excludes `source === 'ram'` and `source === 'cop'`.

### Security, Validation & Edge Cases
- **EMP Suppression Consistency:** EMP (`3s`) immediately cancels active Brute (`bruteUntil = 0`, shrinks mesh to `1.0×`), pauses Guardian shield regen & blocks detonate (shield bypassed by hits), suppresses Accelerate boost & cornering bonus, and cancels Apex Drifter speed/ram/immunity.
- **Server Authority:** Server rejects `guardian_detonate` if server-tracked `guardianShield <= 10` or EMP'd, and computes AoE damage from server `guardianShield` (never trusting client damage). Server enforces `18s` CD for `brute`, `15s` CD for `time_trace`, and `5s/14s/20s` CDs for `apex_drifter`.
- **Wall / Collision Safety on Brute Scale:** When enlarging to `1.45×`, `TownWorld.resolveCircleCollision` runs with the updated radius on the next physics substep so the enlarged Sike-Kar pushes smoothly away from nearby walls rather than clipping inside.

## Build Plan
- [x] 1. Update shared types & protocol contracts in `src/types.ts` and `src/shared/protocol.ts` (move `brute`/`guardian` to Active, add `brute`/`guardian_detonate` actions, `guardian` hit source, `bruteActive` pose flag, updated catalog copy) *(satisfies AC-2, AC-3, AC-8)*
- [x] 2. Rework **Accelerate** (no-drift, sharper cornering, `10s/2.5s/10s` gas, clean-run score/combo callouts), **Tar Spill** (`1.00× → 0.70×` caster self-slow), **Time Trace** (`15s` CD, `max(cur, past)` HP), and **God-Like Drifter** (tier-2 non-immune, `5/14/20s` CDs) in `src/physics/SikeKarController.ts` and `src/skills/SkillManager.ts` *(satisfies AC-1, AC-4, AC-5, AC-6)*
- [x] 3. Implement **Active Brute** (`1.45×` mesh scale & hitbox, `6s/18s`, `70%` DR, `80%` knockback/cop-shove resist, Solo cop-ram) and **Hybrid Guardian** (`5s/+2/s/25` shield, `>10` AoE detonate with full-25 strong knockback) across `src/entities/SikeKarMesh.ts`, `src/physics/SikeKarController.ts`, `src/skills/SkillManager.ts`, `src/entities/PoliceManager.ts`, `src/entities/RemotePlayerManager.ts`, `src/fx/EffectsManager.ts`, and `src/main.ts` *(satisfies AC-2, AC-3)*
- [x] 4. Implement server-authoritative MP mechanics in `server/policeSim.ts` and `server/roomManager.ts` (Brute active/EMP/hitbox/DR/ram/shove, Guardian server shield & detonate AoE, Apex tier-2 non-immune + `5/14/20s` CDs, Time Trace `15s`, Role Model Wanted on rival item/skill hits within `42m`) *(satisfies AC-2, AC-3, AC-4, AC-6, AC-7)*
- [x] 5. Update UI, Mobile Touch controls, Setup/Lobby Active/Passive pickers, Guardian `25` shield HUD & detonate states, and Street Manual Guide in `src/ui/UIManager.ts`, `src/ui/TouchController.ts`, and `src/style.css` *(satisfies AC-1, AC-2, AC-3, AC-8)*

## Implementation Notes
- Balanced Setup & MP Lobby skill grids for the new 8 Active / 3 Solo Passive / 4 MP Passive split (`4`-col Active, `3`-col Solo Passive, `4`-col MP Passive), and updated Tutorial Slide 3's Passive showcase chip from Guardian to Role Model.
- Applied Brute's `0.30×` damage taken and `0.20×` knockback scaling once in `SikeKarController` (matching existing `flash` `1.5×` damage handling) so MP hits are not double-scaled between server and client.

## Verification Checklist
### Build & Static Checks
- [x] `npx tsc --noEmit` completes with 0 errors
- [x] `npm run build` completes cleanly (client + server bundle if configured)

### System Integration & Wiring
- [x] `brute` and `guardian` render in the Active roster in both Solo Setup and MP Lobby, and `accelerate`, `godlike_drifter`, `flash`, `role_model` render in the Passive roster (`role_model` MP-only)
- [x] `MpSkillAction` (`brute`, `guardian_detonate`), `HitSourceKind` (`guardian`), and `PlayerPoseSample.bruteActive` are validated and wired end-to-end across `protocol.ts`, `roomManager.ts`, `policeSim.ts`, `MultiplayerClient.ts`, `RemotePlayerManager.ts`, and `main.ts`

### Functional & Acceptance Checks
- [x] **AC-1:** Equipping Accelerate disables drifting on PC (`Space`/Right-Click) and Mobile; holding Accel gives `1.5×` speed with crisp cornering, `10s/2.5s/10s` gas cycle, and clean-run combo callouts that cash in on release and reset on wall hit/damage
- [x] **AC-2:** Activating Brute enlarges the Sike-Kar (`1.45×`) locally and on rival screens for `6s` (`18s` CD), applies `0.75×` speed, `70%` damage reduction, `80%` knockback/cop-shove resist, heavy `2.25×` PvP ram, standard `100` HP / `100%` Tea heal, and cancels immediately on EMP
- [x] **AC-3:** Guardian builds `+2/s` shield up to `25` after `5s` undamaged; casting above `10` shield consumes all shield for `8.5m` AoE damage equal to shield spent (`11..25`) with light knockback `<25` and strong knockback + longer cop stun at `25`; EMP pauses regen, bypasses shield, and blocks detonate
- [x] **AC-4:** God-Like Drifter Super-Slide grants `3s` speed + `1.5×` ram (`5s` CD) while still taking damage; Monster (`5s` / `14s` CD) and God-Like (`8s` / `20s` CD) retain damage immunity in Solo & MP
- [x] **AC-5:** Spilling Tar gradually slows the caster from `1.00×` down to `0.70×` over `10s` and immediately restores speed when stopped
- [x] **AC-6:** Time Trace has a `15s` CD (1 charge) in Solo & MP and never lowers HP when rewinding to a lower-HP past state
- [x] **AC-7:** In MP, a Role Model hitting a rival with Spikes, Barrel, EMP (`jammer`), Boom, or Guardian within `42m` of an active cop is flagged Wanted (`10s`), whereas PvP ramming (`ram`) does not flag Wanted
- [x] **AC-8:** Street Manual Guide, Setup/Lobby cards, HUD badges, Guardian `25` shield bar, and Mobile Touch `'ACCEL'` button all match the reworked specs cleanly on desktop and mobile landscape
