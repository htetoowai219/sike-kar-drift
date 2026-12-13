# 14. New Abilities & Road Items Expansion

- **Date:** 2026-12-13
- **Phase:** 14 — New Abilities & Road Items Expansion
- **Project Mode:** Prototype / MVP
- **Build Approach:** Tracer Bullet
- **Status:** Verified
- **Stack & Libraries:** Existing TypeScript + Vite + Three.js + procedural Web Audio client; Node.js HTTP + `ws` WebSockets (`tsx`/`esbuild`) server; pure-TS shared modules (`src/shared/protocol.ts`, `src/shared/townGeometry.ts`).

## Summary
Expands build variety across Solo and Multiplayer with 6 new abilities (**Thingyan Splash**, **Police Disguise** *[MP-only]*, **Tar-Bomb**, **Street Smart**, **Adrenaline**, **Scavenger**) and 2 new road items (**Oil Slick**, **Toll Pass**). Reuses existing Full Map Target Mode for Tar-Bomb, exports the police cruiser mesh for Police Disguise, piggybacks `policeDisguiseActive` and `tollPassActive` onto the existing 20Hz `PlayerPoseSample` for zero-jitter MP sync, and converts user-supplied PNG icons from `Assets/` into `.webp` under `public/assets/`.

## Rationale & Trade-Offs
- **Chosen direction:** Piggyback `policeDisguiseActive` and `tollPassActive` booleans on `PlayerPoseSample` so every client and `server/policeSim.ts` continuously evaluate Police Disguise masking and Toll Pass `24m` proximity gate lifts without extra per-gate WS RPCs. Reuse `UIManager`'s Full Map Target Mode (`fullMapMode: 'tar_bomb'`) and `TownWorld`'s existing breakable crates/toll gates.
- **Runner-up considered:** Dedicated server-side gate-override event stream for Toll Pass, or FIFO queued drop-offs for Solo Street Smart. Skipped because pose-driven proximity naturally lifts a gate when the holder approaches and smoothly closes it as soon as they leave (`~0.85s` tailing window), and independent dual drop-offs let players route-optimize freely.
- **Trade-off accepted:** Breakable wooden crate shatter state remains client-simulated visually in MP while Scavenger's item grant is server-validated via `scavenger_crate_break` (`skillId === 'scavenger'`, empty item slot, not EMP-suppressed, and `10s` server CD).

## Requirements & Acceptance Criteria
- **AC-1 (Thingyan Splash · Active, Solo & MP):** `14s` CD, 1 charge. Fires a forward cone water blast (`14m` reach, `±38°` half-angle) that clears all tar puddles (including Tar-Bomb zones) inside the cone, deals `0` damage while knocking back (`14 m/s`) and slowing rivals (`0.55×` for `3.0s`) in MP, and blinds cops in the cone for `3.5s` (cops lose target lock and swerve/wander harmlessly). Triggers Role Model Wanted if hitting a rival within `42m` of police.
- **AC-2 (Police Disguise · Active, MP-Only):** Hidden in Solo Setup (fallback to `boom` if ever selected in Solo). `24s` CD, 1 charge, `5.0s` active duration. Transforms Sike-Kar into a police cruiser mesh with smoke puff VFX on enter & exit, hides nameplate from rivals, renders as a standard police dot on rival minimap/full map, causes all police to ignore the disguised player, and grants `1.5×` PvP ram damage (including vs. Role Models). Stays disguised for the full `5.0s` on rival hits; only EMP cancels it early and locks recast for `3s`.
- **AC-3 (Tar-Bomb · Active, Solo & MP):** `18s` CD, 1 charge. Pressing Skill opens the Full Map in `'tar_bomb'` Target Mode (auto-zoom near player, pan/zoom, `10m` AoE preview circle, double-click/double-tap or Confirm/`Space` to cast; canceling spends `0` CD). Spawns a `1.2s` pulsing ground warning ring visible to all players, then detonates into a `10m` radius tar zone (`10.0s` lifetime) that slows all vehicles entering it and can be cleared by Thingyan Splash.
- **AC-4 (Street Smart · Passive, Solo & MP):** In Solo, allows carrying up to **2 simultaneous passengers** with independent live jade drop-off zones (pickup beacon stays active while carrying `< 2`; overhead arrow tracks the nearest active drop-off). In MP, halves passenger pickup channel time to `1.0s` (from `2.0s`) and widens pickup interact/contest radius to `7.5m` (from `5.5m`), enforced server-side. EMP suppresses MP perks for `3s`.
- **AC-5 (Adrenaline · Passive, Solo & MP):** Grants tiered top-speed bonuses based on current HP percentage: `≤70% → +5%`, `≤50% → +10%`, `≤30% → +20%`, `≤10% → +50%`. Displays active speed tier on HUD passive status. Suppressed for `3s` by EMP.
- **AC-6 (Scavenger · Passive, Solo & MP):** Smashing a breakable wooden crate (`TownWorld.crates`) grants a random road item (`1` ammo) on a `10.0s` internal CD **only** when the player's item slot is empty (`equippedItem === null`); if holding an item or on CD, the crate shatters normally with zero grant. Grants `+20%` item damage dealt (`1.2×`), `−20%` item damage taken (`0.8×`), wider Oil Slick radius (`4.0m`), and longer Toll Pass duration (`15.0s`). EMP suppresses all perks for `3s`.
- **AC-7 (Oil Slick & Toll Pass · Road Items, Solo & MP):** Both use `maxAmmo: 1` and `1.0s` telegraphed windup, and drop from road item coins & Scavenger crates.
  - **Oil Slick:** Drops a `16.0s` iridescent oil puddle behind the player (`2.8m` radius / `4.0m` for Scavenger, `1.0s` owner grace) that triggers a `1.0s` spinout on rivals (`1.5s` spinout/stun on cops).
  - **Toll Pass:** Activates a `10.0s` (`15.0s` for Scavenger) buff. Approaching within `24m` of any toll gate lifts its barrier arm and turns its beacon green; once the holder leaves the `24m` radius, the gate smoothly closes back (`~0.85s`), letting tailing rivals slip through only if fast enough.
- **AC-8 (Icons, UI, Guide & Tutorial):** All 6 new skills and 2 new items have `.webp` icons converted from `Assets/*.png` into `public/assets/skills/*.webp` & `public/assets/items/*.webp` (with safe fallback if an asset is missing), appear cleanly in Solo Setup (9 Active / 7 Passive), MP Lobby (10 Active / 8 Passive), HUD, Street Manual Guide, and Tutorial slides.

## Technical Design

### Files & Module Layout
- `src/types.ts` — Add 6 `SkillId`s (`thingyan_splash`, `police_disguise`, `tar_bomb`, `street_smart`, `adrenaline`, `scavenger`), 2 `ItemId`s (`oil_slick`, `toll_pass`), `SKILLS_CATALOG` / `ITEMS_CATALOG` metadata, and HUD state fields (`tollPassRemaining`, `tollPassMax`, `passengersAboard`, `maxPassengers`).
- `src/shared/protocol.ts` — Extend `MpSkillId`, `MpItemId`, `MP_ITEMS_MAX_AMMO`, `rollMpItemId`, `MpSkillAction`, `HitSourceKind`, `PlayerPoseSample` (`policeDisguiseActive`, `tollPassActive`), `ClientMessage` (`scavenger_crate_break`), and `ServerMessage` (`tar_bomb_spawned`, `tar_cleared`, `oil_slick_spawned`, `player_hit.spinoutSec`).
- `src/world/TownWorld.ts` — Add proximity Toll Pass gate lift/smooth-close (`update(..., tollPassHolders)`), `spawnTarBombTelegraph()` + `spawnTarZone()`, `clearTarInCone()`, and `spawnOilSlick()` / `checkOilSlickOverlap()`.
- `src/entities/PoliceManager.ts` — Export `createPoliceCarMesh()`; add `blindTimer` (`3.5s` wander/no-bust/no-ram) for Thingyan Splash; add oil-slick spinout (`1.5s`) and Scavenger `1.2×` item damage scaling vs cops.
- `src/entities/SikeKarMesh.ts` & `src/entities/RemotePlayerManager.ts` — Attach toggleable police cruiser disguise sub-group with flashing beacons & smoke puff VFX on enter/exit; hide disguised rival nameplates; report disguised rivals as police markers on radar/full map.
- `src/physics/SikeKarController.ts` — Add Adrenaline tiered speed multiplier, `spinoutTimer` (`1.0s` yaw spin + locked steering + speed damping), Scavenger `−20%` item damage reduction, and Police Disguise / Toll Pass active flags.
- `src/skills/SkillManager.ts` — Implement `thingyan_splash`, `police_disguise`, `tar_bomb` (map target hooks), `street_smart`, `adrenaline` (live tier HUD status), and `scavenger` (`10s` internal crate CD + HUD status), plus EMP suppression/cancel rules.
- `src/gameplay/ObjectiveManager.ts` — Support up to 2 simultaneous independent Solo passengers & drop-off meshes when `street_smart` is equipped (nearest-target overhead arrow); support `7.5m` MP pickup interact range for `street_smart`.
- `src/gameplay/ItemManager.ts` — Add `oil_slick` & `toll_pass` coin materials, weighted drops, `1s` windup execution, `tollPassRemaining` buff timer, Scavenger `1.2×` item damage & synergy scaling, and `grantScavengerItem()`.
- `src/fx/EffectsManager.ts` & `src/audio/SoundEngine.ts` — Add water-cone splash VFX, disguise smoke puff, tar-bomb warning ring & splat, oil slick spinout sparks, toll pass green aura, and matching procedural Web Audio SFX.
- `server/policeSim.ts` & `server/roomManager.ts` — Authoritative MP cooldowns/charges for `thingyan_splash` (`14s`), `police_disguise` (`24s`), `tar_bomb` (`18s`); cone tar-clear + rival knockback/slow + cop blind; Police Disguise cop-ignore + `1.5×` ram (bypasses Role Model) + EMP cancel; Tar-Bomb `1.2s` telegraph → `10s` zone; Street Smart `1.0s` channel & `7.5m` radius; Scavenger `scavenger_crate_break` (`10s` server CD, empty-slot check) + `±20%` item damage; Oil Slick (`spinoutSec: 1.0`, `2.8m`/`4.0m`); Toll Pass proximity gate pass-through for server police.
- `src/net/MultiplayerClient.ts` & `src/main.ts` — Wire new WS messages, pose flags, Solo `police_disguise` fallback, Tar-Bomb target hooks, Scavenger crate-break callback, and Toll Pass holder array into `TownWorld.update()`.
- `src/ui/UIManager.ts`, `src/ui/TouchController.ts`, `src/style.css` — Extend `fullMapMode` to `'view' | 'road_blocker' | 'tar_bomb'`; render disguised rivals as police dots; update responsive Setup/Lobby grids (10 Active / 8 Passive), Toll Pass & dual-fare HUD badges, Street Manual Guide, and Tutorial Slides 3 & 4.

### Data Model / State Shape
- **New `SkillId` values:** `'thingyan_splash' | 'police_disguise' | 'tar_bomb' | 'street_smart' | 'adrenaline' | 'scavenger'`
- **New `ItemId` values:** `'oil_slick' | 'toll_pass'`
- **`PlayerPoseSample` additions:** `policeDisguiseActive?: boolean; tollPassActive?: boolean;`
- **Weighted Item Drop Table (`rollMpItemId` & `ItemManager.rollRandomItemId`):**
  - `spikes`: `18%`, `barrel`: `18%`, `jammer`: `18%`, `oil_slick`: `18%`, `toll_pass`: `15%`, `rocket`: `13%` (sums to `100%`).
- **Solo Dual-Passenger State (`ObjectiveManager`):** Array of active `SoloPassengerEntry` (`{ dropoffSpot: FareLandmark; dropoffGroup: THREE.Group }`, length `0..2` when `street_smart`, `0..1` otherwise).
- **Toll Gate Override (`TownWorld.TollGate`):** Add `passOverrideOpen: boolean` and `overrideCloseLerp: number` so approaching within `24m` smoothly lifts `armAngle → 1.38` (`isClosed = false`), and exiting `24m` smoothly interpolates `armAngle` back toward the gate's normal cycle angle over `0.85s` (`isClosed = armAngle < 0.55`).

### Interface Surface (WS Protocol & UI)
| Direction | Message / Surface | Payload / Behavior |
|---|---|---|
| C → S | `scavenger_crate_break` | `{ type: 'scavenger_crate_break', crateIndex: number }` — server checks `skillId === 'scavenger'`, `!itemId`, not EMP-suppressed, `now >= scavengerReadyAt` (`10000ms`), then emits `crate_granted` |
| C → S | `use_skill` | Adds actions `'thingyan_splash'`, `'police_disguise'`, `'tar_bomb'` (`x, z` target coords for `tar_bomb`) |
| S → C | `tar_bomb_spawned` | `{ ownerId, x, z, delaySec: 1.2, radius: 10, durationSec: 10 }` |
| S → C | `tar_cleared` | `{ x, z, yaw, reach: 14, halfAngleRad: 0.663 }` |
| S → C | `oil_slick_spawned` | `{ ownerId, x, z, radius, durationSec: 16 }` |
| S → C | `player_hit` | Adds optional `spinoutSec?: number` (`1.0` for Oil Slick) |
| UI | Full Map Target Mode | `'tar_bomb'` mode renders a `10m` amber-purple AoE preview circle on road/map click; Confirm / `Space` / double-tap casts; Cancel spends `0` CD |
| UI | Setup & MP Lobby Pickers | Active section: 9 (Solo) / 10 (MP) cards; Passive section: 7 (Solo) / 8 (MP) cards; responsive grid with zero clipping on desktop & mobile landscape |

### Value Sourcing & Key Invariants
- **Adrenaline speed tier:** Derived live from `player.health / player.maxHealth` (disabled if EMP-suppressed): `≤0.10 → 1.50×`, `≤0.30 → 1.20×`, `≤0.50 → 1.10×`, `≤0.70 → 1.05×`, else `1.00×`.
- **Police Disguise ram & Role Model:** Sourced from server `player.policeDisguiseUntil > now`; applies `1.5×` PvP ram damage multiplier and bypasses `target.skillId === 'role_model'` protection without ending the disguise early.
- **Scavenger item damage:** Sourced from attacker/target `skillId === 'scavenger'` (when not EMP-suppressed) on item hit sources (`spikes`, `barrel`, `jammer`): `attacker ? ×1.2 : ×1.0`, `target ? ×0.8 : ×1.0`.
- **Toll Pass proximity:** Sourced from `[localPlayerPos (if tollPassActive), ...remoteRivals.filter(r => r.tollPassActive && !r.respawning)]`; radius `24m`; smooth close duration `0.85s` after last holder leaves `24m`.
- **Street Smart MP pickup:** Sourced from server `player.skillId === 'street_smart'` (not EMP-suppressed): channel duration `1000ms` (vs `2000ms`), interact/contest radius `7.5m` (vs `5.5m`).
- **EMP Suppression Invariant:** EMP (`3.0s`) suppresses all 3 new passives (`street_smart`, `adrenaline`, `scavenger`), immediately cancels active `police_disguise`, and blocks casting `thingyan_splash`, `police_disguise`, and `tar_bomb`.

### Security, Validation & Edge Cases
- **Server Authority:** `thingyan_splash`, `police_disguise`, `tar_bomb`, `scavenger_crate_break`, and `street_smart` pickup speed/radius are all validated server-side in `server/roomManager.ts` and `server/policeSim.ts`.
- **Solo Guard:** `police_disguise` is `mpOnly: true`; Solo Setup hides it and `main.ts` falls back to `'boom'` if a saved/stale setting holds `'police_disguise'`.
- **Scavenger Anti-Flood:** Both client and server strictly reject Scavenger crate grants if the player already holds an item (`equippedItem !== null`) or if `< 10.0s` has elapsed since the last grant.
- **Icon Asset Conversion:** `/develop` converts the 8 PNGs from `Assets/` to `.webp` (`public/assets/skills/` and `public/assets/items/`). If any PNG is missing at build time, log a clear note and ensure `onerror` / fallback texture handling prevents runtime crashes.

## Icon Generation Prompts Reference (Saved in `Assets/*.png` → Converted to `.webp`)

All 8 prompts follow the Road Blocker cel-shaded style reference:

1. **Thingyan Splash** (`Assets/thingyan-splash.png` → `public/assets/skills/thingyan-splash.webp`)
   > Stylized 2D arcade game skill icon for a Thingyan water festival splash blast, a dynamic forward-surging cone wave of bright turquoise and sparkling cyan water bursting from a gleaming brass Burmese water bowl with glossy white foam crests and flying droplets, bold dark navy-mahogany outline, glossy cel-shaded vector-painterly style, high contrast silhouette readable at 48x48 pixels, centered with generous padding, isolated on a clean transparent background, no frame, no text, no letters, no watermark.
2. **Police Disguise** (`Assets/police-disguise.png` → `public/assets/skills/police-disguise.webp`)
   > Stylized 2D arcade game skill icon for a police cruiser disguise, a sleek navy-and-white police patrol cap resting over a glowing red-and-blue flashing siren lightbar with a swirling puff of silver-blue transformation smoke curling underneath, bold dark navy-mahogany outline, glossy cel-shaded vector-painterly style, high contrast silhouette readable at 48x48 pixels, centered with generous padding, isolated on a clean transparent background, no frame, no text, no letters, no watermark.
3. **Tar-Bomb** (`Assets/tar-bomb.png` → `public/assets/skills/tar-bomb.webp`)
   > Stylized 2D arcade game skill icon for an aerial tar bomb, a chunky round glossy obsidian-black tar canister bomb with a glowing amber-orange hazard stripe and sizzling fuse dropping onto a bubbling purple-black splash ring, bold dark navy-mahogany outline, glossy cel-shaded vector-painterly style, high contrast silhouette readable at 48x48 pixels, centered with generous padding, isolated on a clean transparent background, no frame, no text, no letters, no watermark.
4. **Street Smart** (`Assets/street-smart.png` → `public/assets/skills/street-smart.webp`)
   > Stylized 2D arcade game skill icon for street-smart urban navigation, a crisp folded golden-ochre city street map topped with two bright emerald-green and amber location pins connected by a glowing curved shortcut arrow, bold dark navy-mahogany outline, glossy cel-shaded vector-painterly style, high contrast silhouette readable at 48x48 pixels, centered with generous padding, isolated on a clean transparent background, no frame, no text, no letters, no watermark.
5. **Adrenaline** (`Assets/adrenaline.png` → `public/assets/skills/adrenaline.webp`)
   > Stylized 2D arcade game skill icon for low-health adrenaline surge, a fiery crimson-and-gold turbocharged heart emblem crackling with bright electric-yellow lightning bolts and forward speed streaks, bold dark navy-mahogany outline, glossy cel-shaded vector-painterly style, high contrast silhouette readable at 48x48 pixels, centered with generous padding, isolated on a clean transparent background, no frame, no text, no letters, no watermark.
6. **Scavenger** (`Assets/scavenger.png` → `public/assets/skills/scavenger.webp`)
   > Stylized 2D arcade game skill icon for a crate-smashing scavenger, a splintering warm-teak wooden street crate bursting open with a bright golden-amber loot glow and a gleaming steel wrench and gear popping out of the top, bold dark navy-mahogany outline, glossy cel-shaded vector-painterly style, high contrast silhouette readable at 48x48 pixels, centered with generous padding, isolated on a clean transparent background, no frame, no text, no letters, no watermark.
7. **Oil Slick** (`Assets/oil-slick.png` → `public/assets/items/oil-slick.webp`)
   > Stylized 2D arcade game item icon for a slippery oil slick puddle, a tilted crimson-and-steel motor oil can pouring a glossy pitch-black puddle shimmering with iridescent rainbow-violet and teal sheen and curved spinout skid swirls, bold dark navy-mahogany outline, glossy cel-shaded vector-painterly style, high contrast silhouette readable at 48x48 pixels, centered with generous padding, isolated on a clean transparent background, no frame, no text, no letters, no watermark.
8. **Toll Pass** (`Assets/toll-pass.png` → `public/assets/items/toll-pass.webp`)
   > Stylized 2D arcade game item icon for an automatic toll gate pass, a gleaming emerald-and-gold VIP street pass tag emitting bright green wireless signal waves next to a lifted red-and-white striped toll barrier arm, bold dark navy-mahogany outline, glossy cel-shaded vector-painterly style, high contrast silhouette readable at 48x48 pixels, centered with generous padding, isolated on a clean transparent background, no frame, no text, no letters, no watermark.

## Build Plan
- [x] 1. Extend shared types & protocol (`src/types.ts`, `src/shared/protocol.ts`) with the 6 new abilities, 2 new items, weighted drop table, pose flags, and WS contracts; convert `Assets/*.png` icons into `public/assets/skills/*.webp` & `public/assets/items/*.webp` *(satisfies AC-1..AC-8)*
- [x] 2. Implement world, vehicle & police primitives (`TownWorld.ts`, `PoliceManager.ts`, `SikeKarMesh.ts`, `SikeKarController.ts`): exported police disguise mesh, proximity Toll Pass gate lift/smooth close, Tar-Bomb telegraph + AoE zone, cone tar-clearing, Oil Slick puddles, cop blind timer, player spinout, Adrenaline speed curve, and Scavenger damage modifiers *(satisfies AC-1, AC-2, AC-3, AC-5, AC-6, AC-7)*
- [x] 3. Implement abilities, items, dual-passenger Solo & FX/SFX (`SkillManager.ts`, `ObjectiveManager.ts`, `ItemManager.ts`, `EffectsManager.ts`, `SoundEngine.ts`): Thingyan Splash, Police Disguise, Tar-Bomb, Street Smart (2 independent Solo passengers + nearest arrow), Adrenaline, Scavenger (`10s` empty-slot crate grant), Oil Slick, and Toll Pass *(satisfies AC-1..AC-7)*
- [x] 4. Wire authoritative MP server & client sync (`server/policeSim.ts`, `server/roomManager.ts`, `MultiplayerClient.ts`, `RemotePlayerManager.ts`, `main.ts`): server CDs/charges, Thingyan Splash cone effects, Police Disguise cop-ignore/1.5× ram/EMP cancel/rival masking, Tar-Bomb telegraph/zone, Street Smart `1.0s`/`7.5m`, Scavenger `scavenger_crate_break` & `±20%` item dmg, Oil Slick spinout, and Toll Pass gate sync *(satisfies AC-1..AC-7)*
- [x] 5. Update UI, Full Map Tar-Bomb Target Mode, HUD, Guide & Tutorial (`UIManager.ts`, `TouchController.ts`, `style.css`): `'tar_bomb'` map target mode, disguised rival radar masking, responsive 10-Active / 8-Passive Setup & Lobby grids, HUD badges (Adrenaline, Scavenger CD, Toll Pass timer, Solo dual fares), Street Manual Guide, and Tutorial updates *(satisfies AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8)*

## Implementation Notes
- Extracted `createPoliceCarMesh()` into `src/entities/PoliceCarMesh.ts` and re-exported it from `src/entities/PoliceManager.ts` to avoid a circular runtime import between `SikeKarMesh.ts` and `PoliceManager.ts`.
- Extracted `TOLL_GATE_SPECS` and `TOLL_PASS_RADIUS` into `src/shared/townGeometry.ts`; MP Toll Pass proximity gate lifts are synced across clients via server-validated `PlayerPoseSample.tollPassActive` without per-gate RPCs.
- Server-side `PoliceRoomSim.emitTrackedPlayerHit()` applies both Scavenger `+20%` attacker and `−20%` target scaling on item damage (`spikes`, `barrel`, `jammer`) while `main.ts` passes `isItemDamage = false` on MP `player_hit` so the `0.8×` reduction is not applied twice.

## Verification Checklist
### Build & Static Checks
- [x] `pnpm run build` passes with zero TypeScript or Vite bundle errors
- [x] `pnpm run build:server` passes with zero TypeScript or esbuild errors

### System Integration & Wiring
- [x] All 8 `.webp` icons exist under `public/assets/skills/` and `public/assets/items/` and load in Setup, MP Lobby, HUD, 3D road coins, Guide, and Tutorial with zero broken images
- [x] `Police Disguise` is hidden in Solo Setup, falls back safely if ever passed in Solo, and is selectable in MP Lobby
- [x] EMP (`3s`) suppresses `street_smart`, `adrenaline`, and `scavenger`, cancels active `police_disguise`, and blocks casting `thingyan_splash`, `police_disguise`, and `tar_bomb`

### Functional & Acceptance Checks
- [x] **AC-1:** Thingyan Splash clears tar puddles in its forward cone, knocks back & slows MP rivals for `3.0s` (`0` damage), and blinds cops for `3.5s`
- [x] **AC-2:** Police Disguise transforms Sike-Kar into a cruiser with smoke puff for `5.0s` (`24s` CD), hides nameplate, shows as a police dot on rival radar/full map, is ignored by cops, and deals `1.5×` ram damage (including to Role Models) without breaking early
- [x] **AC-3:** Tar-Bomb opens Full Map Target Mode (cancel spends `0` CD), drops a `1.2s` warning ring, detonates into a `10m` / `10s` slowing tar zone, and can be cleared by Thingyan Splash
- [x] **AC-4:** Street Smart carries 2 simultaneous Solo passengers with independent drop-offs & nearest-target arrow, and channels MP pickups in `1.0s` within `7.5m`
- [x] **AC-5:** Adrenaline applies `+5% / +10% / +20% / +50%` speed at `≤70% / ≤50% / ≤30% / ≤10%` HP and updates HUD status
- [x] **AC-6:** Scavenger grants a random item from breakable wooden crates on `10s` CD only when the item slot is empty, applies `+20%` item dmg dealt / `−20%` taken, and boosts Oil Slick (`4.0m`) & Toll Pass (`15s`)
- [x] **AC-7:** Oil Slick triggers `1.0s` rival spinout (`1.5s` cop spinout); Toll Pass lifts toll gates within `24m` of the holder and smoothly closes them (`~0.85s`) after the holder leaves, letting fast tailing rivals slip through
- [x] **AC-8:** Setup, MP Lobby, HUD, Street Manual Guide, and Visual Tutorial display all 6 new abilities and 2 new items cleanly on desktop and mobile landscape
