# Scope: Sike-Kar Drift Multiplayer

Adds a 2–4 player hosted-server multiplayer race mode to the existing Sike-Kar Drift 3D arcade driving game where players share the town map with patrolling police, contest scaled fares and road items, sabotage rivals, respawn on wreck or bust, and race to be the first to hit the fare target.

- **Project Mode:** Prototype / MVP — Solid 2–4 player hosted core loop in 3 net-new phases, skipping heavy matchmaking and ops ceremony (Cap: 2–4 phases)
- **Build Approach:** Tracer Bullet (Connect hosted rooms and live synced driving across clients first, then layer shared fares/win rules and synced police + PvP sabotage)
- **Source Idea:** `docs/scope/idea.md`
- **Tech Stack:** Client uses TypeScript, Vite, Three.js, procedural Web Audio, `localStorage` Solo run history (established by existing repo); hosted multiplayer server uses Node.js HTTP + `ws` WebSockets (`tsx`/`esbuild`), Vite `/ws` dev proxy, pure-TS shared modules (`src/shared/protocol.ts`, `src/shared/townGeometry.ts`, `src/shared/version.ts`), and NDJSON + `GET /analytics` match telemetry in a single-port Render-ready bundle

## Non-Goals & Deferred
Out of scope for the current roadmap so phases stay focused:
- **Last-One-Standing Elimination Rule:** Explicitly dropped; wrecked or busted players respawn and only the first player to reach the fare target wins.
- **Dual-Slot Spell Loadouts (1 Active + 1 Passive):** Deferred/out of scope; each player picks either 1 Active Spell or 1 Passive Ability in a shared Spell slot to prevent overpowered stacking and keep mobile HUD clean.
- **Public Server Browser, Matchmaking & Accounts:** Deferred; MVP uses room codes or invite links with per-match display name/color and no persistent accounts or stats.
- **In-Match Chat & Full Anti-Cheat Hardening:** Out of scope for Prototype/MVP (beyond server-authoritative MP cooldown/charge enforcement in Phase 12).

## At a Glance

| # | Phase | Status | Plan |
|---|---|---|---|
| A | Core Sike-Kar Driving, Town Map & Pursuit Loop | Existing | — |
| 01 | Map-Wide Police Patrol & 10s Chase Persistence | Verified | [01-map-wide-police-patrol-and-10s-chase-persistence.md](plans/01-map-wide-police-patrol-and-10s-chase-persistence.md) |
| 02 | Hosted Room Lobby & Synced Driving | Verified | [02-hosted-room-lobby-and-synced-driving.md](plans/02-hosted-room-lobby-and-synced-driving.md) |
| 03 | Shared Fares, Respawn Loop & Match Win | Verified | [03-shared-fares-respawn-loop-and-match-win.md](plans/03-shared-fares-respawn-loop-and-match-win.md) |
| 04 | Synced Police & PvP Sabotage | Verified | [04-synced-police-and-pvp-sabotage.md](plans/04-synced-police-and-pvp-sabotage.md) |
| 05 | True Opponent Invisibility & Mobile Landscape Prompt | Verified | [05-true-opponent-invisibility-and-mobile-landscape-prompt.md](plans/05-true-opponent-invisibility-and-mobile-landscape-prompt.md) |
| 06 | Bottom-Center HUD, Full Map & Item Rework | Verified | [06-bottom-center-hud-full-map-and-item-rework.md](plans/06-bottom-center-hud-full-map-and-item-rework.md) |
| 07 | Road Blocker & Hold-to-Accelerate Spells | Verified | [07-road-blocker-and-hold-to-accelerate-spells.md](plans/07-road-blocker-and-hold-to-accelerate-spells.md) |
| 08 | Passive Abilities Roster & EMP Suppression | Verified | [08-passive-abilities-roster-and-emp-suppression.md](plans/08-passive-abilities-roster-and-emp-suppression.md) |
| 09 | Visual & Game Juice Improvements | Verified | [09-visual-and-game-juice-improvements.md](plans/09-visual-and-game-juice-improvements.md) |
| 10 | Map Zoom, Controls, Ability Tuning & Solo Difficulty | Verified | [10-map-zoom-controls-ability-tuning-and-solo-difficulty.md](plans/10-map-zoom-controls-ability-tuning-and-solo-difficulty.md) |
| 11 | Multi-Step Visual Tutorial | Verified | [11-multi-step-visual-tutorial.md](plans/11-multi-step-visual-tutorial.md) |
| 12 | Core Balance, Combat Fairness & MP Rules Overhaul | Verified | [12-core-balance-combat-fairness-and-mp-rules-overhaul.md](plans/12-core-balance-combat-fairness-and-mp-rules-overhaul.md) |
| 13 | Existing Ability Reworks & Tuning | Verified | [13-existing-ability-reworks-and-tuning.md](plans/13-existing-ability-reworks-and-tuning.md) |
| 14 | New Abilities & Road Items Expansion | Verified | [14-new-abilities-and-road-items-expansion.md](plans/14-new-abilities-and-road-items-expansion.md) |
| 15 | Match Analytics, Version Indicator & In-Game Patch Notes | Verified | [15-match-analytics-version-indicator-and-in-game-patch-notes.md](plans/15-match-analytics-version-indicator-and-in-game-patch-notes.md) |

---

## Existing Capabilities (Pre-Workflow)

### A. Core Sike-Kar Driving, Town Map & Pursuit Loop · Existing
Town map, road nodes, and Police HQ spawn (`src/world/TownWorld.ts`), asymmetric sidecar physics (`src/physics/SikeKarController.ts`), police heat/busted/chase loop (`src/entities/PoliceManager.ts`), skills/items/objectives (`src/skills/`, `src/gameplay/`), and HUD/minimap (`src/ui/UIManager.ts`).

## Phases

### 01. Map-Wide Police Patrol & 10s Chase Persistence · Verified
Unify all police cruisers (removing the dedicated Tea Shop Guard behavior) so units spawning at Police HQ immediately disperse across the entire map road network, trigger chase mode when the player enters their detection radius, and continue chasing until the player stays outside that radius for more than 10 continuous seconds.
**Done when:** Every spawned police car leaves Police HQ onto distinct whole-map patrol routes without clustering; entering a unit's detection radius triggers pursuit, leaving starts a 10-second chase timer (resetting if the player re-enters), and staying outside for >10 seconds returns the unit to patrol while existing sirens, minimap colors, heat escalation, and invisibility keep working.
- [x] Architect plan: `/architect Map-Wide Police Patrol & 10s Chase Persistence`
- [x] Build phase: `/develop Map-Wide Police Patrol & 10s Chase Persistence`
  - [x] Fix `TownWorld.getNextRoadWaypoint()` corridor progression so units never U-turn back to HQ
  - [x] Remove `isTeaGuard`, `PATROL_ANCHORS`, and leftover UI/debug references across `PoliceManager`, `UIManager`, and `main`
  - [x] Implement whole-map patrol node routing, HQ dispersal, and `42m` / `10.0s` chase persistence
- [x] Verify phase: `/check verify Map-Wide Police Patrol & 10s Chase Persistence`
Plan: [01-map-wide-police-patrol-and-10s-chase-persistence.md](plans/01-map-wide-police-patrol-and-10s-chase-persistence.md) · Code: `src/world/TownWorld.ts`, `src/entities/PoliceManager.ts`, `src/ui/UIManager.ts`, `src/main.ts`

### 02. Hosted Room Lobby & Synced Driving · Verified
Stand up the hosted multiplayer server and room-code/invite-link lobby for 2–4 players (with display name/color, ready state, and host-configurable fare target) while preserving Solo Mode on the start screen, and stream live player Sike-Kar driving state across clients on the shared town map and minimap.
**Done when:** Solo Mode still launches and plays as before; 2–4 players can host or join a room by code/link, configure a fare target, start a match together, drive simultaneously seeing rival Sike-Kars and minimap markers in real time, and leave/disconnect cleanly without breaking the room.
- [x] Architect plan: `/architect Hosted Room Lobby & Synced Driving`
- [x] Build phase: `/develop Hosted Room Lobby & Synced Driving`
  - [x] Set up `Node.js + ws` server scripts, Vite `/ws` proxy, and `src/shared/protocol.ts` contracts
  - [x] Implement `server/roomManager.ts` & `server/index.ts` (4-char rooms, 2–4 slots, host migration, 20Hz pose relay, static `dist/` + `/healthz`)
  - [x] Build `MultiplayerClient`, Landing `MULTIPLAYER` entry (`?room=XXXX`), and Room Lobby UI while keeping Solo Mode untouched
  - [x] Wire color-tinted `RemotePlayerManager`, 20Hz pose sync, rival minimap chevrons, nameplates, and clean disconnect handling in `main.ts`
- [x] Verify phase: `/check verify Hosted Room Lobby & Synced Driving`
Plan: [02-hosted-room-lobby-and-synced-driving.md](plans/02-hosted-room-lobby-and-synced-driving.md) · Code: `server/`, `src/shared/protocol.ts`, `src/net/MultiplayerClient.ts`, `src/entities/RemotePlayerManager.ts`, `src/entities/SikeKarMesh.ts`, `src/ui/UIManager.ts`, `src/main.ts`

### 03. Shared Fares, Respawn Loop & Match Win · Verified
Synchronize shared contested passenger pickups and road items across the map—scaled up slightly for multiplayer (such as 2 concurrent passengers)—along with a live fare-target scoreboard, timed respawn on wreck/bust so nobody waits idle, and an end-of-match winner/rematch flow when the first player reaches the fare target.
**Done when:** All 2–4 players see and contest the same scaled passenger spawns and road pickups, drop-offs update a live shared HUD scoreboard, wrecked/reset players respawn back onto town roads after a brief cooldown, and the match ends cleanly for everyone as soon as the first player reaches the target fare.
- [x] Architect plan: `/architect Shared Fares, Respawn Loop & Match Win`
- [x] Build phase: `/develop Shared Fares, Respawn Loop & Match Win`
  - [x] Export shared landmarks, 11 crate spots, respawn intersections & Phase 03 WS contracts in `src/shared/protocol.ts`
  - [x] Implement server-authoritative 2-pickup fares, consistent 4–7 block drop-offs, 11 crates, item FX relay, `3.0s` respawn, and win/rematch state in `server/roomManager.ts`
  - [x] Update `MultiplayerClient`, `ObjectiveManager`, `ItemManager`, `SikeKarController`, `SikeKarMesh`, and `RemotePlayerManager` for synced MP state & spawn protection
  - [x] Add live `#mp-scoreboard`, `#mp-respawn-banner`, multi-pin radar, and MP `Match Over` standings + `BACK TO LOBBY` rematch in `UIManager`, `style.css`, and `main.ts`
- [x] Verify phase: `/check verify Shared Fares, Respawn Loop & Match Win`
Plan: [03-shared-fares-respawn-loop-and-match-win.md](plans/03-shared-fares-respawn-loop-and-match-win.md) · Code: `src/shared/protocol.ts`, `server/roomManager.ts`, `src/net/MultiplayerClient.ts`, `src/gameplay/ObjectiveManager.ts`, `src/gameplay/ItemManager.ts`, `src/physics/SikeKarController.ts`, `src/entities/SikeKarMesh.ts`, `src/entities/RemotePlayerManager.ts`, `src/types.ts`, `src/ui/UIManager.ts`, `src/style.css`, `src/main.ts`

### 04. Synced Police & PvP Sabotage · Verified
Synchronize patrolling and chasing police cruisers across the room, enable player-vs-player vehicle collisions and existing road items/skills to disrupt rivals (and police), wire police busts into the respawn loop, and support luring chasing police into a rival's vicinity before escaping (such as with invisibility) so cops switch targets.
**Done when:** All clients see consistent police patrol and pursuit behavior, rivals can ram each other and trigger existing road items/skills against other players, getting busted respawns the player rather than eliminating them, and a player can lure police onto a rival and escape with invisibility to redirect pursuit during a full 2–4 player match.
- [x] Architect plan: `/architect Synced Police & PvP Sabotage`
- [x] Build phase: `/develop Synced Police & PvP Sabotage`
  - [x] Extract pure-math `src/shared/townGeometry.ts` shared by `TownWorld` and server police AI
  - [x] Implement `server/policeSim.ts` and wire `15s` dispatch, fare-scaled heat `1..5`, `42m` lure/invisibility target switching, hazards & `busted -> respawn` in `server/roomManager.ts`
  - [x] Sync cruiser rendering, rival collisions, EMP/puncture slows, items/skills FX, and dispatch/heat/busted HUD across client modules
- [x] Verify phase: `/check verify Synced Police & PvP Sabotage`
Plan: [04-synced-police-and-pvp-sabotage.md](plans/04-synced-police-and-pvp-sabotage.md) · Code: `src/shared/townGeometry.ts`, `src/shared/protocol.ts`, `server/policeSim.ts`, `server/roomManager.ts`, `src/world/TownWorld.ts`, `src/entities/PoliceManager.ts`, `src/entities/RemotePlayerManager.ts`, `src/physics/SikeKarController.ts`, `src/gameplay/ItemManager.ts`, `src/skills/SkillManager.ts`, `src/net/MultiplayerClient.ts`, `src/audio/SoundEngine.ts`, `src/main.ts`

### 05. True Opponent Invisibility & Mobile Landscape Prompt · Verified
Ensure players using the Invisibility skill are completely hidden from rival clients (3D vehicle, nameplate, and minimap/radar markers) while preserving local ghosted stealth feedback, and show a mobile entry overlay on page load that prompts for fullscreen and enforces landscape rotation.
**Done when:** Activating Invisibility in multiplayer hides that player's Sike-Kar, nameplate, and minimap/radar marker from all opponents until stealth ends (while the invisible player still sees their own ghosted car), and opening the site on mobile prompts for fullscreen (optional) and blocks gameplay/menus in portrait until the device is rotated to landscape.
- [x] Architect plan: `/architect True Opponent Invisibility & Mobile Landscape Prompt`
- [x] Build phase: `/develop True Opponent Invisibility & Mobile Landscape Prompt`
  - [x] Hide invisible opponent 3D meshes, nameplates, radar markers, and hit-leak VFX in `RemotePlayerManager` & `UIManager`
  - [x] Build `#mobile-landscape-gate` and `#mobile-fullscreen-prompt` overlays & responsive styling in `UIManager` & `style.css`
  - [x] Wire orientation/fullscreen listeners, one-tap lock helper, and Solo portrait auto-pause across `UIManager` & `main.ts`
- [x] Verify phase: `/check verify True Opponent Invisibility & Mobile Landscape Prompt`
Plan: [05-true-opponent-invisibility-and-mobile-landscape-prompt.md](plans/05-true-opponent-invisibility-and-mobile-landscape-prompt.md) · Code: `src/entities/RemotePlayerManager.ts`, `src/ui/UIManager.ts`, `src/style.css`, `src/main.ts`

### 06. Bottom-Center HUD, Full Map & Item Rework · Verified
Relocate the HP bar to bottom-center, polish mobile HUD spacing (extra edge padding for skill buttons and `"F to pickup"` / interact prompt positioned above skills), add a live full-map overlay (`M` on PC, tap minimap on mobile, click anywhere to close), and rework items across Solo and Multiplayer: remove Firecrackers completely, fix Barrel release/rolling physics with road bumps and hops, rebalance EMP (`jammer`) to stun police only while disabling rival active spells for 3s, and add the new Rocket booster item (`1.5×` speed for 5s without braking/stopping).
**Done when:** The HP bar sits bottom-center cleanly on PC and mobile; mobile skill buttons have extra screen-edge breathing room and the pickup/interact prompt appears above the skills; `M` or tapping the minimap opens the live whole-town map and clicking anywhere closes it; Firecrackers are completely removed; Barrels release horizontally and roll/hop down roads; EMP stuns police cars only and disables rival active spells for 3s in MP; and Rocket boosts speed by `1.5×` for 5s while preventing stopping.
- [x] Architect plan: `/architect Bottom-Center HUD, Full Map & Item Rework`
- [x] Build phase: `/develop Bottom-Center HUD, Full Map & Item Rework`
  - [x] Replace Firecrackers with Rocket and add EMP `disableSkillSec` in shared types & protocol
  - [x] Relocate HP bar to bottom-center, add mobile skill edge padding, and move interact prompt above skills
  - [x] Build live full-town map overlay (`M` / minimap tap / click to close) and rebind mute to `N`
  - [x] Delete Firecrackers and fix horizontal rolling/bouncing Barrel physics on client & server
  - [x] Wire EMP `3s` rival ability lockout and `5s` unstoppable `1.5×` Rocket across Solo & MP
- [x] Verify phase: `/check verify Bottom-Center HUD, Full Map & Item Rework`
Plan: [06-bottom-center-hud-full-map-and-item-rework.md](plans/06-bottom-center-hud-full-map-and-item-rework.md) · Code: `src/types.ts`, `src/shared/protocol.ts`, `src/ui/UIManager.ts`, `src/ui/TouchController.ts`, `src/style.css`, `src/gameplay/ItemManager.ts`, `src/physics/SikeKarController.ts`, `src/skills/SkillManager.ts`, `src/audio/SoundEngine.ts`, `src/main.ts`, `server/policeSim.ts`, `public/assets/`

### 07. Road Blocker & Hold-to-Accelerate Spells · Verified
Add two new Active Spells to the Solo and Multiplayer Spell roster: **Road Blocker** (long cooldown; casting opens the Full Map so clicking any road segment spawns a synced 5s barrier that cannot be jumped over) and **Accelerate** (press-and-hold button like Drift for `1.5×` speed, rendering a gas bar beneath the bottom-center HP bar only for Accelerate users—10s full drain, 5s idle delay before recovery, 20s full recharge).
**Done when:** Activating Road Blocker opens the full map in target mode and clicking a road segment places a visible 5s barrier neither players nor police can jump over (synced across clients in MP); holding Accelerate boosts speed `1.5×` while draining gas over 10s, recovers at half speed after 5s idle, and displays the gas bar beneath the HP bar only when Accelerate is equipped.
- [x] Architect plan: `/architect Road Blocker & Hold-to-Accelerate Spells`
- [x] Build phase: `/develop Road Blocker & Hold-to-Accelerate Spells`
  - [x] Add `road_blocker` & `accelerate` types/protocol and shared `snapWorldPointToRoadBlocker` geometry
  - [x] Implement jump-proof `5s` 3D Road Blockers in `TownWorld` and synced `server/policeSim.ts` / `roomManager.ts`
  - [x] Build Full Map select-and-confirm Target Mode (`25s` CD) and radar/full-map barrier overlays
  - [x] Wire Hold-to-Accelerate (`1.5×`, `2.25×` with Rocket + collision substepping), gas state machine (`10s`/`5s`/`20s`), and conditional `#hud-gas-meter`
  - [x] Polish 7-skill responsive grid layouts in Setup, MP Lobby, and Street Manual Guide
- [x] Verify phase: `/check verify Road Blocker & Hold-to-Accelerate Spells`
Plan: [07-road-blocker-and-hold-to-accelerate-spells.md](plans/07-road-blocker-and-hold-to-accelerate-spells.md) · Code: `src/types.ts`, `src/shared/townGeometry.ts`, `src/shared/protocol.ts`, `src/world/TownWorld.ts`, `server/policeSim.ts`, `server/roomManager.ts`, `src/net/MultiplayerClient.ts`, `src/skills/SkillManager.ts`, `src/physics/SikeKarController.ts`, `src/ui/TouchController.ts`, `src/ui/UIManager.ts`, `src/style.css`, `src/main.ts`

### 08. Passive Abilities Roster & EMP Suppression · Verified
Extend the shared Spell slot (1 Active OR 1 Passive per player in Solo Setup and MP Lobby) to support Passive Abilities—non-clickable condition-triggered spells whose effects are also suppressed for 3s when hit by EMP in Multiplayer—and implement all five passives: **The Guardian** (*Iron Ward*: 7s undamaged grants `+1` shield/s up to `20` absorbing damage before HP), **God-Like Drifter** (*Apex Drifter*: exiting `GODLIKE SIKE-KAR!!` drift grants a speed burst, `3s` damage immunity, and bonus PvP crash damage), **The Role Model** *(MP Exclusive)* (ignored by police unless hitting/damaging a police car or wrecking a rival within police radius, resetting after 10s out of police sight), **The Brute** (*Heavy Rig*: `0.75×` speed, `2×` PvP crash damage multiplied after speed calculation, `150` HP, `50%` Lat Phat Yay effect), and **The Flash** (*Blitz Pedal*: `1.25×` speed, `1.5×` damage taken from all sources, spike-trap immunity, `50%` reduced tar slow).
**Done when:** Players can choose any of the 5 Passives instead of an Active Spell (with Role Model restricted to Multiplayer), each passive triggers its exact mechanics in Solo and synced MP matches, and EMP disables both active and passive rival spells for 3s.
- [x] Architect plan: `/architect Passive Abilities Roster & EMP Suppression`
- [x] Build phase: `/develop Passive Abilities Roster & EMP Suppression`
  - [x] Extend shared `SkillId` / `MpSkillId` types, `'apex_drifter'` action, and `roleModelWantedSec` protocol contracts
  - [x] Implement Guardian shield, Apex Drifter buff, Brute & Flash stat modifiers, non-clickable passive slot, and EMP suppression in `SikeKarController` & `SkillManager`
  - [x] Implement authoritative server Role Model police-ignore/Wanted, Brute `2×` ram, Apex Drifter immunity, Flash spike immunity, and EMP suppression in `server/policeSim.ts` & `roomManager.ts`
  - [x] Wire Solo `role_model` fallback, drift-exit triggers, and MP `raceState` passive sync in `src/main.ts`
  - [x] Build two-section Active/Passive pickers, `.is-passive` HUD/touch slots, and Guardian inline `.hp-meter` shield bar in `UIManager`, `TouchController`, and `style.css`
- [x] Verify phase: `/check verify Passive Abilities Roster & EMP Suppression`
Plan: [08-passive-abilities-roster-and-emp-suppression.md](plans/08-passive-abilities-roster-and-emp-suppression.md) · Code: `src/types.ts`, `src/shared/protocol.ts`, `src/physics/SikeKarController.ts`, `src/skills/SkillManager.ts`, `server/policeSim.ts`, `server/roomManager.ts`, `src/main.ts`, `src/ui/UIManager.ts`, `src/ui/TouchController.ts`, `src/style.css`

### 09. Visual & Game Juice Improvements · Verified
Upgrade road-item readability, spell feedback, network/performance telemetry, and Accelerate ergonomics across Solo and Multiplayer: replace collectable crystals with double-sided spinning icon coins, add a sequential spell-charge system (`Road Blocker` max 3, `Jump` max 2, `Boom` max 2) with corner charge counts and Active/Passive corner badges, rework **Accelerate** from an Active spell into a Passive ability that turns the Drift button into **"Accelerate or Drift"** (holding while moving straight forward boosts speed and drains gas; steering left/right while holding drifts without draining gas), ping `/healthz` in the background on game entry with live Ping + toggleable FPS readouts, and add skill-activation VFX with an overhead skill icon above the casting player.
**Done when:** Road item pickups render as slowly spinning coins showing the item's icon on both faces instead of octahedron crystals; `Road Blocker` (3), `Jump` (2), and `Boom` (2) hold sequential charges with a corner charge count and an Active/Passive corner badge on spell icons; Accelerate lives in the Passive roster (non-clickable slot with Passive badge) and turns the Drift control into "Accelerate or Drift" so holding it straight forward accelerates while consuming gas and steering left/right drifts without consuming gas; entering the game pings `/healthz` in the background with a live ping indicator on both the Multiplayer screen (before creating/joining) and in-match plus a Settings-toggleable FPS readout; and activating skills plays distinct VFX and pops the skill's icon above the casting Sike-Kar (synced in Multiplayer without leaking stealthed opponents).
- [x] Architect plan: `/architect Visual & Game Juice Improvements`
- [x] Build phase: `/develop Visual & Game Juice Improvements`
  - [x] Update shared types and server `/healthz` headers, charge anti-spam floors, and stealth guards
  - [x] Implement sequential spell charges (`1` start, sequential recharge) and Passive Accelerate ("Accelerate or Drift")
  - [x] Replace road item crystals with cached double-sided spinning icon coins
  - [x] Build per-skill 3D VFX and depth-tested overhead skill icon sprites with MP stealth filtering
  - [x] Add boot-time `PingMonitor`, live Ping + toggleable FPS telemetry, corner `A`/`P` & charge badges, and Mobile Touch Accelerate controls
- [x] Verify phase: `/check verify Visual & Game Juice Improvements`
Plan: [09-visual-and-game-juice-improvements.md](plans/09-visual-and-game-juice-improvements.md) · Code: `src/types.ts`, `src/net/PingMonitor.ts`, `server/index.ts`, `server/policeSim.ts`, `server/roomManager.ts`, `src/gameplay/ItemManager.ts`, `src/skills/SkillManager.ts`, `src/fx/EffectsManager.ts`, `src/entities/RemotePlayerManager.ts`, `src/ui/TouchController.ts`, `src/ui/UIManager.ts`, `src/style.css`, `src/main.ts`

### 10. Map Zoom, Controls, Ability Tuning & Solo Difficulty · Verified
Upgrade map navigation, PC/mobile controls, spell balance, and Solo replayability: make the full map zoomable and pannable (removing the `"Yangon Street Grid"` header), add PC right-click drift, polish Road Blocker (auto-zoom near player on open, mobile instant-close fix, double-click/double-tap quick-place, PC `Space` confirm), replace corner `A`/`P` badges with distinct Active vs. Passive border colors, buff Apex Drifter to trigger across all three drift tiers (`3s / 5s / 8s` boost, `5s / 10s / 15s` cooldown, 2 charges), change Accelerate to **"Accelerate and Drift"** (active during drifts), suppress mobile long-press browser image menus on all hold buttons, relocate mobile Bell & Rear View buttons between the left controls and HP bar, and add three Solo difficulties (**Easy** 3 lives, **Normal** 2 lives, **Hard** 1 life no respawn) across Survival and Infinite modes with multiplayer-style respawn while lives remain.
**Done when:** Opening the full map hides `"Yangon Street Grid"` and supports pinch/scroll-wheel zoom plus drag panning; PC players can drift with Right-Click as well as `Space`; Road Blocker opens zoomed near the player, stays open reliably on mobile, supports double-click/double-tap quick placement, and confirms with `Space` on PC without conflicting with drift; Active and Passive abilities are differentiated by border color instead of corner `A`/`P` badges; Apex Drifter holds 2 charges and activates on `Super Slide`, `Monster Drift`, and `God-Like Sike-Kar` with `3s / 5s / 8s` boosts and `5s / 10s / 15s` cooldowns; Accelerate stays active while drifting; holding any mobile touch button never opens browser image context menus and mobile Bell & Rear View buttons sit between the left controls and HP bar; and Solo Survival and Infinite modes support Easy (3 lives), Normal (2 lives), and Hard (1 life, no respawn) with multiplayer-style respawn on wreck/bust when lives remain.
- [x] Architect plan: `/architect Map Zoom, Controls, Ability Tuning & Solo Difficulty`
- [x] Build phase: `/develop Map Zoom, Controls, Ability Tuning & Solo Difficulty`
  - [x] Extend shared types, protocol contracts & server `apex_drifter` tiered duration sync
  - [x] Implement 2-charge tiered Apex Drifter (`3s/5s/8s`, `5s/10s/15s`) and "Accelerate and Drift"
  - [x] Build zoomable/pannable Full Map (no header) & Road Blocker UX/mobile fixes + `Space` confirm
  - [x] Add PC Right-Click drift, Active/Passive border colors, mobile menu suppression & Bell/Rear dock
  - [x] Add Solo Easy/Normal/Hard lives HUD and multiplayer-style `3.0s` respawn loop
- [x] Verify phase: `/check verify Map Zoom, Controls, Ability Tuning & Solo Difficulty`
Plan: [10-map-zoom-controls-ability-tuning-and-solo-difficulty.md](plans/10-map-zoom-controls-ability-tuning-and-solo-difficulty.md) · Code: `src/types.ts`, `src/shared/protocol.ts`, `src/net/MultiplayerClient.ts`, `server/policeSim.ts`, `server/roomManager.ts`, `src/physics/SikeKarController.ts`, `src/skills/SkillManager.ts`, `src/entities/PoliceManager.ts`, `src/gameplay/ObjectiveManager.ts`, `src/ui/TouchController.ts`, `src/ui/UIManager.ts`, `src/style.css`, `src/main.ts`

### 11. Multi-Step Visual Tutorial · Verified
Add a responsive 6-slide visual tutorial modal (Controls, Game Objective, Abilities, On The Map, Singleplayer, Multiplayer) styled in the game's teak/ochre `ticket-shell` theme while keeping the existing Street Manual as the detailed reference. Auto-open once for first-time players (skippable, persisted in `localStorage`) and make it re-openable from a dedicated `TUTORIAL` button on Landing (between the Play/Multiplayer row and Guide/Settings row) as well as an in-game `?` button, using generated PC control icons, existing skill/item/tea icons, and cropped in-game screenshots for gameplay scenes.
**Done when:** First-time visitors automatically see the skippable 6-slide tutorial once (`localStorage`-gated) and never again unless re-opened; players can re-open it from the Landing `TUTORIAL` button and the in-game `?` button; all 6 slides navigate smoothly on PC and Mobile Landscape (Next/Back, progress dots, Skip, keyboard/swipe) with crisp control icons, existing ability/item icons, and in-game screenshots without clipping or overflow; and the existing Street Manual remains intact.
- [x] Architect plan: `/architect Multi-Step Visual Tutorial`
- [x] Build phase: `/develop Multi-Step Visual Tutorial`
  - [x] Convert 5 `Assets/*.png` control icons and capture/crop 5 live 3D gameplay screenshots via browser playtest into `public/assets/tutorial/*.webp`
  - [x] Wire `#screen-tutorial` modal shell, `sike_kar_tutorial_seen_v1` persistence, `?room=` skip, and mobile-prompt deferral
  - [x] Add Landing `TUTORIAL` & HUD `?` entry points, Solo auto-pause/direct-resume, MP live-underneath, keyboard & swipe nav
  - [x] Populate all 6 wireframe slide layouts (with Slide 6 CSS room cards & `onerror` fallbacks) and Desktop + Mobile Landscape responsive CSS
- [x] Verify phase: `/check verify Multi-Step Visual Tutorial`
Plan: [11-multi-step-visual-tutorial.md](plans/11-multi-step-visual-tutorial.md) · Code: `public/assets/tutorial/`, `src/ui/UIManager.ts`, `src/main.ts`, `src/style.css`

### 12. Core Balance, Combat Fairness & MP Rules Overhaul · Verified
Overhaul core combat fairness, consumables, items, and multiplayer race rules across Solo and Multiplayer: rework Tea into a 5s HoT (up to 50 HP, cancels on taking damage while ignoring minor wall scrapes, no cooldown reduction); rework all road items to 1 charge each with a telegraphed 1s windup, no auto-overwrite while holding an item, and a world item cap; rework passenger pickups to a 2s channel after pressing `F` (blocked/reset when 2+ players contest the circle in MP); make MP deaths drop the carried passenger on the road (snapped, keeping its dropoff), deduct 1 fare every 3 cumulative deaths (counter resets on trigger), and scale respawn timers by fares (`+4s`/fare on 3–5 fare matches, `+2s`/fare on 7–10 fare matches, 15s cap); enforce server-authoritative MP skill cooldowns/charges and MP hit i-frames; align chase persistence to 10s in Solo & MP; fix the Solo Boom multi-hit bug; and set Repair Garage cooldown to 60s.
**Done when:** Tea HoT, 1-charge/1s-windup items with no overwrite and map cap, 2s contested passenger pickups, MP passenger death drops, 3-death fare penalty, fare-scaled respawn timers (15s cap), server-authoritative MP cooldowns/charges, MP i-frames, 10s chase persistence, single-hit Solo Boom, and 60s Repair Garage cooldown all work reliably in Solo and synced 2–4 player MP matches.
- [x] Architect plan: `/architect Core Balance, Combat Fairness & MP Rules Overhaul`
- [x] Build phase: `/develop Core Balance, Combat Fairness & MP Rules Overhaul`
  - [x] Add shared `1`-charge item caps, `snapWorldPointToRoad`, and Phase 12 WS protocol contracts
  - [x] Implement Tea `5s/50 HP` HoT (wall-scrape safe, no CD reduction), `60s` Repair Garage CD, single-hit Solo Boom, `10s` Solo chase, and `0.75s` MP hit i-frames
  - [x] Rework road items with `5/6` world cap, no-overwrite guard, and `1.0s` mobile telegraphed windup (Solo + MP)
  - [x] Implement `2.0s` contested passenger pickup channels and MP death-dropped road passengers (`30s` TTL)
  - [x] Enforce MP 3-death fare penalty, fare-scaled respawn (`15s` cap), server-authoritative skill charges/CDs, and HUD/Guide updates
- [x] Verify phase: `/check verify Core Balance, Combat Fairness & MP Rules Overhaul`
Plan: [12-core-balance-combat-fairness-and-mp-rules-overhaul.md](plans/12-core-balance-combat-fairness-and-mp-rules-overhaul.md) · Code: `src/shared/townGeometry.ts`, `src/shared/protocol.ts`, `src/types.ts`, `src/physics/SikeKarController.ts`, `src/skills/SkillManager.ts`, `src/entities/PoliceManager.ts`, `src/gameplay/ItemManager.ts`, `src/gameplay/ObjectiveManager.ts`, `src/fx/EffectsManager.ts`, `src/audio/SoundEngine.ts`, `src/net/MultiplayerClient.ts`, `server/roomManager.ts`, `server/policeSim.ts`, `src/ui/UIManager.ts`, `src/ui/TouchController.ts`, `src/style.css`, `src/main.ts`

### 13. Existing Ability Reworks & Tuning · Verified
Rework and tune the existing spell roster so every pick has a distinct, healthy role: **Accelerate** becomes a pure no-drift grip/speedrunner passive (disables Drift; holding Drift/Accel grants 1.5× speed with improved cornering, tuned gas recovery so it is not a burden post-Tea rework, and clean-run score/combo rank callouts); **The Brute** moves to an Active juggernaut spell (enlarges Sike-Kar, 0.75× speed, bigger hitbox, heavy PvP ram damage, 70% damage reduction, knockback/cop-shove resistance); **The Guardian** becomes an Active/Passive hybrid (5s delay, +2/s regen, max 25 shield; cast above 10 shield to detonate for AoE damage equal to shield spent + light knockback, with stronger knockback at full 25); **God-Like Drifter** removes immunity from Super-Slide and adjusts Monster/God-Like cooldowns; **Tar Spill** gradually slows the caster down to 0.70× while active; **Time Trace** moves to 15s CD (1 charge) and preserves `max(currentHp, pastHp)`; and **The Role Model** flags Wanted on rival item or skill hits (ramming excluded).
**Done when:** All seven reworked/tuned abilities match spec across Solo and synced Multiplayer (including EMP suppression, VFX/SFX, and updated Setup/Lobby/Guide text), Accelerate weaves cleanly without accidental drifting and awards clean-run combo callouts, and Brute and Guardian appear in the Active roster with their new mechanics.
- [x] Architect plan: `/architect Existing Ability Reworks & Tuning`
- [x] Build phase: `/develop Existing Ability Reworks & Tuning`
  - [x] Update shared types & protocol contracts (`brute`/`guardian` Active roster, new actions, `bruteActive` pose)
  - [x] Rework Accelerate (no-drift grip, `10s/2.5s/10s` gas, clean-run callouts), Tar self-slow, Time Trace (`15s`, `max` HP), and Apex Drifter (`5/14/20s`, no Tier-2 immunity)
  - [x] Implement Active Brute (`1.45×` scale/hitbox, `6s/18s`, `70%` DR, `80%` knockback resist) and Hybrid Guardian (`5s/+2s/25` shield + `>10` AoE detonate)
  - [x] Wire authoritative server MP logic (`policeSim.ts`, `roomManager.ts`) including Role Model rival item/skill Wanted flag (`42m`)
  - [x] Update Setup/Lobby pickers, Guardian `25` shield HUD, Mobile Touch `'ACCEL'` label, and Street Manual Guide
- [x] Verify phase: `/check verify Existing Ability Reworks & Tuning`
Plan: [13-existing-ability-reworks-and-tuning.md](plans/13-existing-ability-reworks-and-tuning.md) · Code: `src/types.ts`, `src/shared/protocol.ts`, `src/physics/SikeKarController.ts`, `src/skills/SkillManager.ts`, `src/entities/SikeKarMesh.ts`, `src/entities/RemotePlayerManager.ts`, `src/entities/PoliceManager.ts`, `src/fx/EffectsManager.ts`, `src/main.ts`, `server/policeSim.ts`, `server/roomManager.ts`, `src/ui/UIManager.ts`, `src/ui/TouchController.ts`, `src/style.css`

### 14. New Abilities & Road Items Expansion · Verified
Expand build variety with 6 new abilities and 2 new road items across Solo and Multiplayer: **Active** — **Thingyan Splash** (cone water blast that clears tar, knocks back & slows rivals for 3s with no damage, and blinds cops), **Police Disguise** *(MP-only)* (5s cop-car disguise with transform puff, hides nameplate, shows as cop on minimap, ignored by cops, boosted ram damage including vs. Role Models, long CD), and **Tar-Bomb** (map-targeted AoE tar drop with brief ground warning); **Passive** — **Street Smart** (2 simultaneous passengers in Solo; 1.0s pickup + wider pickup radius in MP), **Adrenaline** (tiered low-HP speed: ≤70% +5%, ≤50% +10%, ≤30% +20%, ≤10% +50%), and **Scavenger** (smashing breakable wooden crates grants a random item on 10s internal CD only when item slot is empty—otherwise crate behaves normally; +20% item damage dealt / −20% taken); **Items** — **Oil Slick** (1s spinout puddle, wider radius for Scavenger) and **Toll Pass** (auto-opens toll gates for 10s / 15s for Scavenger). *(Architect note: after architecting, output matching 2D icon generation prompts for all 6 new skills and 2 new items using the Road Blocker cel-shaded style reference: "Stylized 2D arcade game skill icon for ..., bold dark navy-mahogany outline, glossy cel-shaded vector-painterly style, high contrast silhouette readable at 48x48 pixels, centered with generous padding, isolated on a clean transparent background, no frame, no text, no letters, no watermark.")*
**Done when:** All 6 new abilities and 2 new items work end to end in Solo and synced MP with icons, VFX/SFX, and updated Setup/Lobby/Guide/Tutorial screens, Police Disguise is MP-only, Scavenger respects the empty-slot and 10s CD rules without flooding items, and consistent icon-generation prompts are produced during `/architect`.
- [x] Architect plan: `/architect New Abilities & Road Items Expansion`
- [x] Build phase: `/develop New Abilities & Road Items Expansion`
  - [x] Extend shared types/protocol contracts & convert 8 `Assets/*.png` icons into `public/assets/` `.webp`
  - [x] Implement world, mesh & physics primitives (disguise cruiser, proximity Toll Pass gates, Tar-Bomb zones, Oil Slick, blind/spinout, Adrenaline, Scavenger modifiers)
  - [x] Build all 6 abilities, 2 items, Solo dual-passenger Street Smart, and VFX/SFX
  - [x] Wire authoritative MP server & client sync (`policeSim.ts`, `roomManager.ts`, `RemotePlayerManager.ts`, `main.ts`)
  - [x] Add Full Map Tar-Bomb Target Mode, disguised radar masking, Setup/Lobby grids, HUD badges, Guide & Tutorial updates
- [x] Verify phase: `/check verify New Abilities & Road Items Expansion`
Plan: [14-new-abilities-and-road-items-expansion.md](plans/14-new-abilities-and-road-items-expansion.md) · Code: `public/assets/skills/`, `public/assets/items/`, `src/types.ts`, `src/shared/protocol.ts`, `src/shared/townGeometry.ts`, `src/entities/PoliceCarMesh.ts`, `src/entities/PoliceManager.ts`, `src/entities/SikeKarMesh.ts`, `src/entities/RemotePlayerManager.ts`, `src/world/TownWorld.ts`, `src/physics/SikeKarController.ts`, `src/skills/SkillManager.ts`, `src/gameplay/ObjectiveManager.ts`, `src/gameplay/ItemManager.ts`, `src/fx/EffectsManager.ts`, `src/audio/SoundEngine.ts`, `src/net/MultiplayerClient.ts`, `server/policeSim.ts`, `server/roomManager.ts`, `src/ui/UIManager.ts`, `src/style.css`, `src/main.ts`

### 15. Match Analytics, Version Indicator & In-Game Patch Notes · Verified
Add lightweight balance telemetry, an in-game version indicator (starting at `v0.1.0`), and a player-facing **What's New / Patch Notes** modal: log server-side MP match analytics (skill pick rates, win rates, fares, death counts/sources) and local Solo run summaries; display the current game version (`v0.1.0`) cleanly in-game; and show a dismissible Patch Notes popup listing balance changes and new features once per version update (`localStorage`-gated, deferred around the first-time tutorial) that can also be re-opened from Landing.
**Done when:** Completed MP and Solo runs record structured balance metrics, the in-game version indicator shows `v0.1.0`, and players automatically see the Patch Notes popup once on new versions and can re-open it anytime from Landing.
- [x] Architect plan: `/architect Match Analytics, Version Indicator & In-Game Patch Notes`
- [x] Build phase: `/develop Match Analytics, Version Indicator & In-Game Patch Notes`
  - [x] Create `src/shared/version.ts` (`v0.1.0`, analytics death-source types & Patch Notes data)
  - [x] Implement `server/analytics.ts` and wire MP death-source logging, `/healthz` version & `GET /analytics`
  - [x] Implement `src/analytics/soloAnalytics.ts` & Solo death-source attribution in `PoliceManager`, `SikeKarController` & `main.ts`
  - [x] Add `v0.1.0` indicators, Tutorial-deferred `#screen-patch-notes`, and `#screen-solo-stats` in `UIManager`, `style.css` & `main.ts`
- [x] Verify phase: `/check verify Match Analytics, Version Indicator & In-Game Patch Notes`
Plan: [15-match-analytics-version-indicator-and-in-game-patch-notes.md](plans/15-match-analytics-version-indicator-and-in-game-patch-notes.md) · Code: `src/shared/version.ts`, `server/analytics.ts`, `server/roomManager.ts`, `server/index.ts`, `src/analytics/soloAnalytics.ts`, `src/entities/PoliceManager.ts`, `src/physics/SikeKarController.ts`, `src/ui/UIManager.ts`, `src/style.css`, `src/main.ts`, `vite.config.ts`
