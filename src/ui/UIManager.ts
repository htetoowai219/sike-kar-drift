import {
  EventBus,
  FareHudState,
  GameMode,
  GameOverReason,
  GameSettings,
  GameState,
  ITEMS_CATALOG,
  ItemHudState,
  ItemId,
  MobileControlScheme,
  PlatformMode,
  RadarObjectiveMarker,
  RemoteNameplateData,
  RivalRadarMarker,
  SKILLS_CATALOG,
  SessionMode,
  SkillHudState,
  SkillId,
  SoloDifficulty,
  SurvivalDurationSec,
  WORLD_HALF_SIZE,
  isMpOnlySkill,
  isPassiveSkill,
} from '../types';
import type { PingSnapshot } from '../net/PingMonitor';
import {
  FARE_TARGET_OPTIONS,
  FareTarget,
  MatchEndReason,
  MatchStanding,
  PlayerRaceState,
  RoomSnapshot,
  SIKE_KAR_COLORS,
  getColorOption,
} from '../shared/protocol';
import { AVENUE_COORDS, TownWorld } from '../world/TownWorld';
import { PoliceUnit } from '../entities/PoliceManager';
import { TouchController, TouchInputSnapshot } from './TouchController';
import {
  ROAD_BLOCKER_HALF_SPAN,
  RoadBlockerPlacement,
  RoadBlockerSpanAxis,
  snapWorldPointToRoadBlocker,
} from '../shared/townGeometry';
import {
  GAME_VERSION,
  PATCH_NOTES,
  SOLO_DEATH_SOURCES,
  type SoloDeathSource,
} from '../shared/version';
import type { SoloAnalyticsSummary } from '../analytics/soloAnalytics';

export interface CrateRadarMarker {
  x: number;
  z: number;
  itemId: ItemId;
}

export interface GameSummaryStats {
  score: number;
  survivalTime: number;
  bestDrift: number;
  copsJuked: number;
  peakHeat: number;
  faresDone: number;
  faresRequired: number;
  mode: GameMode;
  reason: GameOverReason;
  isMultiplayer?: boolean;
  mpReason?: MatchEndReason;
  mpWinnerId?: string;
  mpLocalPlayerId?: string | null;
  mpStandings?: MatchStanding[];
  mpTargetFares?: number;
}

export interface CopHpBarData {
  id: number;
  x: number;
  y: number;
  pct: number;
  stunned: boolean;
}

export interface UIActions {
  onOpenSetup: () => void;
  onOpenMultiplayer: () => void;
  onOpenTutorial: () => void;
  onCloseTutorial: () => void;
  onOpenPatchNotes: () => void;
  onClosePatchNotes: () => void;
  onOpenSoloStats: () => void;
  onCloseSoloStats: () => void;
  onClearSoloStats: () => void;
  onOpenGuide: () => void;
  onCloseGuide: () => void;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  onOpenPauseSettings: () => void;
  onBackToLanding: () => void;
  onStartGame: () => void;
  onResumeGame: () => void;
  onRestartGame: () => void;
  onPauseGame: () => void;
  onToggleMute: () => void;
  onToggleReduceShake: () => void;
  onToggleShowFps: () => void;
  onSetPlatformMode: (mode: PlatformMode) => void;
  onSetMobileControlScheme: (scheme: MobileControlScheme) => void;
  onSetGameMode: (mode: GameMode) => void;
  onSetSurvivalDuration: (sec: SurvivalDurationSec) => void;
  onSetSoloDifficulty: (difficulty: SoloDifficulty) => void;
  onSetSkill: (skill: SkillId) => void;
  onActivateSkill: () => void;
  onConfirmRoadBlocker: (x: number, z: number, spanAxis: RoadBlockerSpanAxis) => void;
  onConfirmTarBomb: (x: number, z: number) => void;
  onCancelRoadBlocker: () => void;
  onUseItem: () => void;
  onInteract: () => void;
  onRingBell: () => void;
  onHostRoom: (name: string) => void;
  onJoinRoom: (code: string, name: string) => void;
  onLeaveMpRoom: () => void;
  onUpdateMpName: (name: string) => void;
  onSelectMpColor: (colorId: string) => void;
  onSelectMpSkill: (skillId: SkillId) => void;
  onToggleMpReady: () => void;
  onSetFareTarget: (fareTarget: FareTarget) => void;
  onStartMpMatch: () => void;
  onBackToMpLobby: () => void;
}

const SVG_VOLUME_ON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 0-2.5-4.03v8.05A4.49 4.49 0 0 0 16.5 12z"/></svg>`;
const SVG_VOLUME_OFF = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4zm14.3 3l2.1-2.1-1.4-1.4L16.9 10.6 14.8 8.5l-1.4 1.4 2.1 2.1-2.1 2.1 1.4 1.4 2.1-2.1 2.1 2.1 1.4-1.4-2.1-2.1z"/></svg>`;
const SVG_PAUSE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>`;
const SVG_FULLSCREEN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5v2H6v3H4zm14-3h-3V4h5v5h-2V6zM6 15v3h3v2H4v-5h2zm12 3v-3h2v5h-5v-2h3z"/></svg>`;
const SVG_EXIT_FULLSCREEN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4V7h3V4h2zm6 0h2v3h3v2h-5V4zM4 15h5v5H7v-3H4v-2zm11 0h5v2h-3v3h-2v-5z"/></svg>`;
const SVG_TUTORIAL = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 18h2v-2h-2v2zm1-16C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm0-14c-2.21 0-4 1.79-4 4h2c0-1.1.9-2 2-2s2 .9 2 2c0 2-3 1.75-3 5h2c0-2.25 3-2.5 3-5 0-2.21-1.79-4-4-4z"/></svg>`;

const TUTORIAL_SLIDE_TITLES = [
  'CONTROLS',
  'GAME OBJECTIVE',
  'ABILITIES',
  'ON THE MAP',
  'SINGLEPLAYER',
  'MULTIPLAYER!',
] as const;

const SOLO_DEATH_LABELS: Record<SoloDeathSource, string> = {
  crash: 'CRASH',
  cop: 'COP HIT',
  busted: 'BUSTED',
  out_of_bounds: 'CURFEW',
};

const SOLO_REASON_LABELS: Record<GameOverReason, string> = {
  survived: 'EXTRACTED',
  quota_missed: 'QUOTA MISSED',
  wrecked: 'WRECKED',
  busted: 'BUSTED',
  out_of_bounds: 'CURFEW',
  mp_match_over: 'MATCH OVER',
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class UIManager {
  private readonly root: HTMLElement;
  private readonly hudEl: HTMLElement;
  private readonly landingEl: HTMLElement;
  private readonly setupEl: HTMLElement;
  private readonly mpEntryEl: HTMLElement;
  private readonly mpLobbyEl: HTMLElement;
  private readonly guideEl: HTMLElement;
  private readonly settingsEl: HTMLElement;
  private readonly pauseEl: HTMLElement;
  private readonly gameOverEl: HTMLElement;
  private readonly touchController: TouchController;

  private readonly scoreValEl: HTMLElement;
  private readonly scoreDeltaEl: HTMLElement;
  private readonly timeValEl: HTMLElement;
  private readonly modeBadgeEl: HTMLElement;
  private readonly heatStarsEl: HTMLElement;
  private readonly hpMeterEl: HTMLElement;
  private readonly healthBarEl: HTMLElement;
  private readonly shieldBarEl: HTMLElement;
  private readonly healthPctEl: HTMLElement;
  private readonly shieldNumEl: HTMLElement;
  private readonly teaHotBadgeEl: HTMLElement;
  private readonly gasMeterEl: HTMLElement;
  private readonly gasBarEl: HTMLElement;
  private readonly gasPctEl: HTMLElement;
  private readonly tollPassMeterEl: HTMLElement;
  private readonly tollPassBarEl: HTMLElement;
  private readonly tollPassTimeEl: HTMLElement;
  private readonly farePillEl: HTMLElement;
  private readonly fareTextEl: HTMLElement;
  private readonly fareDwellEl: HTMLElement;

  private readonly graceBannerEl: HTMLElement;
  private readonly extractionBannerEl: HTMLElement;
  private readonly perimeterBannerEl: HTMLElement;
  private readonly repairBannerEl: HTMLElement;
  private readonly repairBarEl: HTMLElement;
  private readonly bustedBannerEl: HTMLElement;
  private readonly bustedBarEl: HTMLElement;
  private readonly popupStackEl: HTMLElement;
  private readonly driftCalloutEl: HTMLElement;
  private readonly dcComboEl: HTMLElement;
  private readonly dcRankEl: HTMLElement;
  private readonly dcPtsEl: HTMLElement;

  private readonly speedNumEl: HTMLElement;
  private readonly driftBarEl: HTMLElement;
  private readonly driftStatusEl: HTMLElement;
  private readonly balanceSubEl: HTMLElement;

  // Desktop item & skill slots
  private readonly hudItemSlot: HTMLButtonElement;
  private readonly hudItemImg: HTMLImageElement;
  private readonly hudItemCount: HTMLElement;
  private readonly hudItemEmpty: HTMLElement;
  private readonly hudSkillSlot: HTMLButtonElement;
  private readonly hudSkillCdFill: HTMLElement;
  private readonly hudSkillImg: HTMLImageElement;
  private readonly hudSkillChargesBadge: HTMLElement;
  private readonly hudSkillRechargeBar: HTMLElement;
  private readonly hudSkillBadge: HTMLElement;
  private readonly hudInteractBtn: HTMLButtonElement;
  private readonly hudInteractLabel: HTMLElement;
  private readonly hudInteractProgressEl: HTMLElement;
  private readonly soloLivesEl: HTMLElement;

  // Telemetry & Ping pills
  private readonly hudTelemetryEl: HTMLElement;
  private readonly hudTelPingEl: HTMLElement;
  private readonly hudTelFpsEl: HTMLElement;
  private readonly mpEntryPingEl: HTMLElement;
  private readonly mpLobbyPingEl: HTMLElement;

  // Overlay projection layers
  private readonly copHpLayerEl: HTMLElement;
  private readonly mpNameplateLayerEl: HTMLElement;
  private readonly floatingLayerEl: HTMLElement;
  private readonly copBarPool = new Map<number, HTMLElement>();
  private readonly nameplatePool = new Map<string, HTMLElement>();

  private readonly bellBtn: HTMLButtonElement;
  private readonly rearViewBtn: HTMLButtonElement;
  private readonly hudTutorialBtn: HTMLButtonElement;
  private readonly hudMuteBtn: HTMLButtonElement;
  private readonly hudPauseBtn: HTMLButtonElement;
  private readonly hudFullscreenBtn: HTMLButtonElement;

  private readonly tutorialOverlayEl: HTMLElement;
  private readonly tutorialShellEl: HTMLElement;
  private readonly tutorialStepEl: HTMLElement;
  private readonly tutorialTitleEl: HTMLElement;
  private readonly tutorialStageEl: HTMLElement;
  private readonly tutorialSlides: HTMLElement[];
  private readonly tutorialDots: HTMLButtonElement[];
  private readonly tutorialBackBtn: HTMLButtonElement;
  private readonly tutorialNextBtn: HTMLButtonElement;
  private readonly tutorialSkipBtn: HTMLButtonElement;
  private tutorialReturnFocus: HTMLElement | null = null;
  private tutorialOpen = false;
  private tutorialSlideIndex = 0;
  private pendingFirstVisitTutorial = false;
  private tutorialSwipeStartX = 0;
  private tutorialSwipeStartY = 0;
  private tutorialSwipeActive = false;

  private readonly patchNotesOverlayEl: HTMLElement;
  private readonly patchNotesShellEl: HTMLElement;
  private patchNotesReturnFocus: HTMLElement | null = null;
  private patchNotesOpen = false;
  private pendingAutoPatchNotes = false;

  private readonly soloStatsOverlayEl: HTMLElement;
  private readonly soloStatsShellEl: HTMLElement;
  private readonly soloStatsBodyEl: HTMLElement;
  private readonly soloStatsClearBtn: HTMLButtonElement;
  private soloStatsReturnFocus: HTMLElement | null = null;
  private soloStatsOpen = false;

  private readonly radarFrameEl: HTMLElement;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapCtx: CanvasRenderingContext2D;

  private readonly fullMapOverlayEl: HTMLElement;
  private readonly fullMapCardEl: HTMLElement;
  private readonly fullMapCanvas: HTMLCanvasElement;
  private readonly fullMapCtx: CanvasRenderingContext2D;
  private readonly fullMapHintEl: HTMLElement;
  private readonly fullMapCloseBtn: HTMLButtonElement;
  private readonly fullMapWarnEl: HTMLElement;
  private readonly fullMapConfirmBarEl: HTMLElement;
  private readonly fullMapConfirmBtn: HTMLButtonElement;
  private readonly fullMapCancelBtn: HTMLButtonElement;
  private fullMapOpen = false;
  private fullMapMode: 'view' | 'road_blocker' | 'tar_bomb' = 'view';
  private pendingBlocker: RoadBlockerPlacement | null = null;
  private hoverBlocker: RoadBlockerPlacement | null = null;
  private pendingTarBomb: { x: number; z: number } | null = null;
  private hoverTarBomb: { x: number; z: number } | null = null;
  private fullMapWarnTimeout: number | undefined;
  private mapZoom = 1;
  private mapCenterX = 0;
  private mapCenterZ = 0;
  private lastPlayerX = 0;
  private lastPlayerZ = 38;
  private fullMapOpenedAt = 0;
  private overlayBackdropPointerDown = false;
  private readonly activeMapPointers = new Map<number, { x: number; y: number }>();
  private mapDragStartX = 0;
  private mapDragStartY = 0;
  private mapDragLastX = 0;
  private mapDragLastY = 0;
  private didMapDrag = false;
  private wasPinching = false;
  private pinchPrevDist = 0;
  private pinchPrevMidX = 0;
  private pinchPrevMidY = 0;
  private lastTapAt = 0;
  private lastTapX = 0;
  private lastTapY = 0;
  private static readonly FULL_MAP_PAD = 22;

  // Dynamic screen buttons/elements
  private readonly platformBtns = new Map<PlatformMode, HTMLButtonElement[]>();
  private readonly schemeBtns = new Map<MobileControlScheme, HTMLButtonElement[]>();
  private readonly modeBtns = new Map<GameMode, HTMLButtonElement>();
  private readonly durationBtns = new Map<SurvivalDurationSec, HTMLButtonElement>();
  private readonly difficultyBtns = new Map<SoloDifficulty, HTMLButtonElement>();
  private readonly durationRowEl: HTMLElement;
  private readonly skillSelectBtns = new Map<SkillId, HTMLButtonElement>();
  private readonly setupSkillCaptionEl: HTMLElement;
  private readonly landingSchemeWrap: HTMLElement;
  private readonly settingsSchemeBlock: HTMLElement;
  private readonly muteToggleBtn: HTMLButtonElement;
  private readonly shakeToggleBtn: HTMLButtonElement;
  private readonly fpsToggleBtn: HTMLButtonElement;

  // Multiplayer DOM refs
  private readonly mpNameInput: HTMLInputElement;
  private readonly mpCodeInput: HTMLInputElement;
  private readonly mpHostBtn: HTMLButtonElement;
  private readonly mpJoinBtn: HTMLButtonElement;
  private readonly mpEntryErrorEl: HTMLElement;
  private readonly mpEntryStatusEl: HTMLElement;
  private readonly mpLobbyCodeEl: HTMLElement;
  private readonly mpCopyLinkBtn: HTMLButtonElement;
  private readonly mpLobbyCountEl: HTMLElement;
  private readonly mpLobbyRosterEl: HTMLElement;
  private readonly mpLobbyNoticeEl: HTMLElement;
  private readonly mpColorBtns = new Map<string, HTMLButtonElement>();
  private readonly mpSkillBtns = new Map<SkillId, HTMLButtonElement>();
  private readonly mpSkillCaptionEl: HTMLElement;
  private readonly mpFareBtns = new Map<FareTarget, HTMLButtonElement>();
  private readonly mpFareHostWrapEl: HTMLElement;
  private readonly mpFareReadonlyEl: HTMLElement;
  private readonly mpReadyBtn: HTMLButtonElement;
  private readonly mpStartBtn: HTMLButtonElement;
  private readonly mpLobbyHintEl: HTMLElement;
  private readonly mpLobbyNameInput: HTMLInputElement;

  // Pause mode toggle refs
  private readonly pauseKickerEl: HTMLElement;
  private readonly pauseTitleEl: HTMLElement;
  private readonly pauseRestartBtn: HTMLButtonElement;
  private readonly pauseGuideBtn: HTMLButtonElement;
  private readonly pauseSettingsBtn: HTMLButtonElement;
  private readonly pauseHomeBtn: HTMLButtonElement;
  private readonly mpScoreboardEl: HTMLElement;
  private readonly mpRespawnBannerEl: HTMLElement;
  private readonly goMpStandingsEl: HTMLElement;
  private readonly goRetryBtn: HTMLButtonElement;
  private readonly goHomeBtn: HTMLButtonElement;

  // Mobile landscape gate & fullscreen prompt refs
  private readonly mobileFullscreenPromptEl: HTMLElement;
  private readonly mobileFsEnterBtn: HTMLButtonElement;
  private readonly mobileFsDismissBtn: HTMLButtonElement;
  private readonly mobileLandscapeGateEl: HTMLElement;
  private readonly mobileGateFsBtn: HTMLButtonElement;
  private readonly mobileGateFallbackNoteEl: HTMLElement;

  private currentSettings: GameSettings | null = null;
  private currentState: GameState = 'landing';
  private sessionMode: SessionMode = 'solo';
  private currentSkillId: SkillId = 'boom';
  private currentSkillIsPassive = false;
  private showFps = false;
  private mpFareTarget: FareTarget = 5;
  private mobileGateOpen = false;
  private fullscreenPromptDismissed = false;
  private mobileGateFallbackTimer: number | undefined;
  private orientationPromptTimer: number | undefined;
  private copyResetTimer: number | undefined;
  private displayedScore = 0;
  private targetScore = 0;
  private scoreDeltaTimeout: number | undefined;
  private driftCashTimeout: number | undefined;
  private driftCashLockUntil = 0;
  private activeGuideTab: 'modes' | 'skills' | 'items' = 'modes';

  constructor(
    root: HTMLElement,
    private readonly bus: EventBus,
    private readonly actions: UIActions,
  ) {
    this.root = root;
    this.root.innerHTML = this.buildMarkup();

    this.hudEl = this.q('#hud');
    this.landingEl = this.q('#screen-landing');
    this.setupEl = this.q('#screen-setup');
    this.mpEntryEl = this.q('#screen-mp-entry');
    this.mpLobbyEl = this.q('#screen-mp-lobby');
    this.guideEl = this.q('#screen-guide');
    this.settingsEl = this.q('#screen-settings');
    this.pauseEl = this.q('#screen-pause');
    this.gameOverEl = this.q('#screen-gameover');

    this.touchController = new TouchController(
      this.root,
      () => this.actions.onActivateSkill(),
      () => this.actions.onUseItem(),
    );

    this.scoreValEl = this.q('#hud-score');
    this.scoreDeltaEl = this.q('#hud-score-delta');
    this.timeValEl = this.q('#hud-time');
    this.modeBadgeEl = this.q('#hud-mode-badge');
    this.heatStarsEl = this.q('#hud-heat-stars');
    this.hpMeterEl = this.q('#hud-hp-meter');
    this.healthBarEl = this.q('#hud-health-bar');
    this.shieldBarEl = this.q('#hud-shield-bar');
    this.healthPctEl = this.q('#hud-health-pct');
    this.shieldNumEl = this.q('#hud-shield-num');
    this.teaHotBadgeEl = this.q('#hud-tea-hot');
    this.gasMeterEl = this.q('#hud-gas-meter');
    this.gasBarEl = this.q('#hud-gas-bar');
    this.gasPctEl = this.q('#hud-gas-pct');
    this.tollPassMeterEl = this.q('#hud-toll-pass');
    this.tollPassBarEl = this.q('#hud-toll-pass-bar');
    this.tollPassTimeEl = this.q('#hud-toll-pass-time');
    this.farePillEl = this.q('#hud-fare-pill');
    this.fareTextEl = this.q('#hud-fare-text');
    this.fareDwellEl = this.q('#hud-fare-dwell');

    this.graceBannerEl = this.q('#grace-banner');
    this.extractionBannerEl = this.q('#extraction-banner');
    this.perimeterBannerEl = this.q('#perimeter-banner');
    this.repairBannerEl = this.q('#repair-banner');
    this.repairBarEl = this.q('#repair-bar');
    this.bustedBannerEl = this.q('#busted-banner');
    this.bustedBarEl = this.q('#busted-bar');
    this.popupStackEl = this.q('#popup-stack');
    this.driftCalloutEl = this.q('#drift-callout');
    this.dcComboEl = this.q('#dc-combo');
    this.dcRankEl = this.q('#dc-rank');
    this.dcPtsEl = this.q('#dc-pts');

    this.speedNumEl = this.q('#hud-speed');
    this.driftBarEl = this.q('#hud-drift-bar');
    this.driftStatusEl = this.q('#hud-drift-status');
    this.balanceSubEl = this.q('#hud-balance-sub');

    this.hudItemSlot = this.q('#hud-item-slot') as HTMLButtonElement;
    this.hudItemImg = this.q('#hud-item-img') as HTMLImageElement;
    this.hudItemCount = this.q('#hud-item-count');
    this.hudItemEmpty = this.q('#hud-item-empty');

    this.hudSkillSlot = this.q('#hud-skill-slot') as HTMLButtonElement;
    this.hudSkillCdFill = this.q('#hud-skill-cd-fill');
    this.hudSkillImg = this.q('#hud-skill-img') as HTMLImageElement;
    this.hudSkillChargesBadge = this.q('#hud-skill-charges');
    this.hudSkillRechargeBar = this.q('#hud-skill-recharge');
    this.hudSkillBadge = this.q('#hud-skill-badge');
    this.hudInteractBtn = this.q('#hud-interact-btn') as HTMLButtonElement;
    this.hudInteractLabel = this.q('#hud-interact-label');
    this.hudInteractProgressEl = this.q('#hud-interact-progress');
    this.soloLivesEl = this.q('#hud-solo-lives');

    this.hudTelemetryEl = this.q('#hud-telemetry');
    this.hudTelPingEl = this.q('#hud-tel-ping');
    this.hudTelFpsEl = this.q('#hud-tel-fps');
    this.mpEntryPingEl = this.q('#mp-entry-ping');
    this.mpLobbyPingEl = this.q('#mp-lobby-ping');

    this.copHpLayerEl = this.q('#cop-hp-layer');
    this.mpNameplateLayerEl = this.q('#mp-nameplate-layer');
    this.floatingLayerEl = this.q('#floating-numbers');

    this.bellBtn = this.q('#btn-bell') as HTMLButtonElement;
    this.rearViewBtn = this.q('#btn-rearview') as HTMLButtonElement;
    this.hudTutorialBtn = this.q('#btn-hud-tutorial') as HTMLButtonElement;
    this.hudMuteBtn = this.q('#btn-hud-mute') as HTMLButtonElement;
    this.hudPauseBtn = this.q('#btn-hud-pause') as HTMLButtonElement;
    this.hudFullscreenBtn = this.q('#btn-hud-fullscreen') as HTMLButtonElement;

    this.tutorialOverlayEl = this.q('#screen-tutorial');
    this.tutorialShellEl = this.q('.tutorial-shell');
    this.tutorialStepEl = this.q('#tut-step-badge');
    this.tutorialTitleEl = this.q('#tut-slide-title');
    this.tutorialStageEl = this.q('#tut-stage');
    this.tutorialSlides = Array.from(
      this.tutorialStageEl.querySelectorAll<HTMLElement>('.tut-slide'),
    );
    this.tutorialDots = Array.from(
      this.tutorialOverlayEl.querySelectorAll<HTMLButtonElement>('.tut-dot'),
    );
    this.tutorialBackBtn = this.q('#btn-tut-back') as HTMLButtonElement;
    this.tutorialNextBtn = this.q('#btn-tut-next') as HTMLButtonElement;
    this.tutorialSkipBtn = this.q('#btn-tut-skip') as HTMLButtonElement;

    this.patchNotesOverlayEl = this.q('#screen-patch-notes');
    this.patchNotesShellEl = this.q('.patch-notes-shell');
    this.soloStatsOverlayEl = this.q('#screen-solo-stats');
    this.soloStatsShellEl = this.q('.solo-stats-shell');
    this.soloStatsBodyEl = this.q('#solo-stats-body');
    this.soloStatsClearBtn = this.q('#btn-solo-stats-clear') as HTMLButtonElement;

    this.radarFrameEl = this.q('.radar-frame');
    this.minimapCanvas = this.q('#minimap') as HTMLCanvasElement;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;

    this.fullMapOverlayEl = this.q('#full-map-overlay');
    this.fullMapCardEl = this.q('#full-map-card');
    this.fullMapCanvas = this.q('#full-map-canvas') as HTMLCanvasElement;
    this.fullMapCtx = this.fullMapCanvas.getContext('2d')!;
    this.fullMapHintEl = this.q('#full-map-hint');
    this.fullMapCloseBtn = this.q('#btn-map-close') as HTMLButtonElement;
    this.fullMapWarnEl = this.q('#full-map-warn');
    this.fullMapConfirmBarEl = this.q('#full-map-confirm-bar');
    this.fullMapConfirmBtn = this.q('#btn-map-confirm') as HTMLButtonElement;
    this.fullMapCancelBtn = this.q('#btn-map-cancel') as HTMLButtonElement;

    this.durationRowEl = this.q('#setup-duration-row');
    this.setupSkillCaptionEl = this.q('#setup-skill-caption');
    this.landingSchemeWrap = this.q('#landing-scheme-wrap');
    this.settingsSchemeBlock = this.q('#settings-scheme-block');
    this.muteToggleBtn = this.q('#btn-setting-mute') as HTMLButtonElement;
    this.shakeToggleBtn = this.q('#btn-setting-shake') as HTMLButtonElement;
    this.fpsToggleBtn = this.q('#btn-setting-fps') as HTMLButtonElement;

    this.mpNameInput = this.q('#mp-name-input') as HTMLInputElement;
    this.mpCodeInput = this.q('#mp-code-input') as HTMLInputElement;
    this.mpHostBtn = this.q('#btn-mp-host') as HTMLButtonElement;
    this.mpJoinBtn = this.q('#btn-mp-join') as HTMLButtonElement;
    this.mpEntryErrorEl = this.q('#mp-entry-error');
    this.mpEntryStatusEl = this.q('#mp-entry-status');
    this.mpLobbyCodeEl = this.q('#mp-lobby-code');
    this.mpCopyLinkBtn = this.q('#btn-mp-copy-link') as HTMLButtonElement;
    this.mpLobbyCountEl = this.q('#mp-lobby-count');
    this.mpLobbyRosterEl = this.q('#mp-lobby-roster');
    this.mpLobbyNoticeEl = this.q('#mp-lobby-notice');
    this.mpSkillCaptionEl = this.q('#mp-skill-caption');
    this.mpFareHostWrapEl = this.q('#mp-fare-host-wrap');
    this.mpFareReadonlyEl = this.q('#mp-fare-readonly');
    this.mpReadyBtn = this.q('#btn-mp-ready') as HTMLButtonElement;
    this.mpStartBtn = this.q('#btn-mp-start') as HTMLButtonElement;
    this.mpLobbyHintEl = this.q('#mp-lobby-hint');
    this.mpLobbyNameInput = this.q('#mp-lobby-name-input') as HTMLInputElement;

    this.pauseKickerEl = this.q('#pause-kicker');
    this.pauseTitleEl = this.q('#pause-title');
    this.pauseRestartBtn = this.q('#btn-pause-restart') as HTMLButtonElement;
    this.pauseGuideBtn = this.q('#btn-pause-guide') as HTMLButtonElement;
    this.pauseSettingsBtn = this.q('#btn-pause-settings') as HTMLButtonElement;
    this.pauseHomeBtn = this.q('#btn-pause-home') as HTMLButtonElement;
    this.mpScoreboardEl = this.q('#mp-scoreboard');
    this.mpRespawnBannerEl = this.q('#mp-respawn-banner');
    this.goMpStandingsEl = this.q('#go-mp-standings');
    this.goRetryBtn = this.q('#btn-go-retry') as HTMLButtonElement;
    this.goHomeBtn = this.q('#btn-go-home') as HTMLButtonElement;

    this.mobileFullscreenPromptEl = this.q('#mobile-fullscreen-prompt');
    this.mobileFsEnterBtn = this.q('#btn-mobile-fs-enter') as HTMLButtonElement;
    this.mobileFsDismissBtn = this.q('#btn-mobile-fs-dismiss') as HTMLButtonElement;
    this.mobileLandscapeGateEl = this.q('#mobile-landscape-gate');
    this.mobileGateFsBtn = this.q('#btn-mobile-gate-fs') as HTMLButtonElement;
    this.mobileGateFallbackNoteEl = this.q('#mlg-fallback-note');

    this.collectChoiceButtons();
    this.bindUIEvents();
    this.subscribeBus();
    this.syncFullscreenButton();
  }

  private q(sel: string): HTMLElement {
    const el = this.root.querySelector<HTMLElement>(sel);
    if (!el) throw new Error(`Missing UI element: ${sel}`);
    return el;
  }

  private buildMarkup(): string {
    const heatIconsHtml = Array.from({ length: 5 }, () => {
      return `<img class="heat-pip" src="/assets/ui/heat-badge.webp" alt="" />`;
    }).join('');

    const allSkillIds = Object.keys(SKILLS_CATALOG) as SkillId[];
    const activeSkillIds = allSkillIds.filter((id) => !isPassiveSkill(id));
    const soloActiveSkillIds = activeSkillIds.filter((id) => !isMpOnlySkill(id));
    const passiveSkillIds = allSkillIds.filter((id) => isPassiveSkill(id));
    const soloPassiveSkillIds = passiveSkillIds.filter((id) => !isMpOnlySkill(id));

    const renderChargeChip = (maxCharges?: number): string =>
      maxCharges && maxCharges > 1
        ? `<span class="skill-charge-chip">×${maxCharges}</span>`
        : '';

    const renderSetupSkillButtons = (ids: SkillId[]): string =>
      ids
        .map((id) => {
          const s = SKILLS_CATALOG[id];
          return `
            <button type="button" class="skill-pick-btn" data-skill="${s.id}" data-kind="${s.kind}" aria-label="${s.name}">
              <div class="medallion-frame" data-skill="${s.id}" data-kind="${s.kind}">
                <img class="skill-pick-img" src="${s.icon}" alt="${s.name}" onerror="this.style.opacity='0.35'" />
                ${renderChargeChip(s.maxCharges)}
              </div>
              <span class="skill-pick-title">${s.name}</span>
            </button>
          `;
        })
        .join('');

    const activeSkillButtonsHtml = renderSetupSkillButtons(soloActiveSkillIds);
    const soloPassiveButtonsHtml = renderSetupSkillButtons(soloPassiveSkillIds);

    const renderGuideSkillRows = (ids: SkillId[]): string =>
      ids
        .map((id) => {
          const s = SKILLS_CATALOG[id];
          const mpBadge = s.mpOnly ? '<span class="guide-tag guide-tag-mp">MP ONLY</span>' : '';
          return `
            <div class="guide-row-item">
              <div class="guide-thumb-wrap" data-skill="${s.id}" data-kind="${s.kind}">
                <img class="guide-thumb" src="${s.icon}" alt="${s.name}" />
                ${renderChargeChip(s.maxCharges)}
              </div>
              <div class="guide-row-copy">
                <div class="guide-row-head">
                  <strong>${s.name}</strong>
                  <span class="guide-tag">${s.cooldownLabel}</span>
                  ${mpBadge}
                </div>
                <p>${s.detailDesc}</p>
              </div>
            </div>
          `;
        })
        .join('');

    const guideActiveSkillsHtml = renderGuideSkillRows(activeSkillIds);
    const guidePassiveSkillsHtml = renderGuideSkillRows(passiveSkillIds);

    const guideItemsHtml = (Object.keys(ITEMS_CATALOG) as ItemId[])
      .map((id) => {
        const it = ITEMS_CATALOG[id];
        return `
          <div class="guide-row-item">
            <div class="guide-thumb-wrap" data-item="${it.id}">
              <img class="guide-thumb" src="${it.icon}" alt="${it.name}" />
            </div>
            <div class="guide-row-copy">
              <div class="guide-row-head">
                <strong>${it.name}</strong>
                <span class="guide-tag">×${it.maxAmmo}</span>
              </div>
              <p>${it.shortDesc}</p>
            </div>
          </div>
        `;
      })
      .join('');

    const mpColorButtonsHtml = SIKE_KAR_COLORS.map(
      (c) => `
        <button type="button" class="mp-swatch-btn" data-mp-color="${c.id}" aria-label="${c.label}" title="${c.label}">
          <span class="mp-swatch-chip" style="background-color: ${c.cssHex}"></span>
          <span class="mp-swatch-name">${c.label}</span>
        </button>
      `,
    ).join('');

    const renderMpSkillPills = (ids: SkillId[]): string =>
      ids
        .map((id) => {
          const s = SKILLS_CATALOG[id];
          const mpTag = s.mpOnly ? '<span class="mp-only-chip">MP</span>' : '';
          return `
            <button type="button" class="mp-skill-pill" data-mp-skill="${s.id}" data-kind="${s.kind}" title="${s.shortDesc}">
              <img src="${s.icon}" alt="${s.name}" />
              <span>${s.name}</span>
              ${renderChargeChip(s.maxCharges)}
              ${mpTag}
            </button>
          `;
        })
        .join('');

    const mpActiveSkillButtonsHtml = renderMpSkillPills(activeSkillIds);
    const mpPassiveSkillButtonsHtml = renderMpSkillPills(passiveSkillIds);

    const mpFareButtonsHtml = FARE_TARGET_OPTIONS.map(
      (n) => `<button type="button" class="dur-btn mp-fare-btn" data-mp-fare="${n}">${n} FARES</button>`,
    ).join('');

    const patchNotesHtml = PATCH_NOTES.map(
      (release) => `
        <article class="patch-release-card">
          <div class="patch-release-head">
            <strong class="patch-release-headline">${escapeHtml(release.version)} · ${escapeHtml(release.headline)}</strong>
            <span class="patch-release-date">${escapeHtml(release.date)}</span>
          </div>
          ${release.sections
            .map(
              (sec) => `
                <section class="patch-section">
                  <h3 class="patch-section-title">${escapeHtml(sec.title)}</h3>
                  <ul class="patch-list">
                    ${sec.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
                  </ul>
                </section>
              `,
            )
            .join('')}
        </article>
      `,
    ).join('');

    return `
      <!-- Projected 3D->2D layers behind HUD chrome -->
      <div class="cop-hp-layer hidden" id="cop-hp-layer"></div>
      <div class="mp-nameplate-layer hidden" id="mp-nameplate-layer"></div>
      <div class="floating-numbers hidden" id="floating-numbers"></div>

      <!-- In-Game HUD -->
      <div class="hud hidden" id="hud">
        <!-- Top Left: Score, Heat & HP -->
        <div class="hud-top-left">
          <div class="score-block">
            <span class="score-label">SCORE</span>
            <div class="score-line">
              <span class="score-num" id="hud-score">0</span>
              <span class="score-delta" id="hud-score-delta"></span>
            </div>
          </div>

          <div class="heat-row" id="hud-heat-stars" title="Heat Level">${heatIconsHtml}</div>

          <div class="solo-lives-pill hidden" id="hud-solo-lives" aria-label="Lives Remaining"></div>

          <div class="mp-scoreboard hidden" id="mp-scoreboard"></div>
        </div>

        <!-- Top Center: Big Clock, Fare Objective & Dynamic Banners -->
        <div class="hud-top-center">
          <div class="center-clock-strip">
            <span class="hud-mode-tag" id="hud-mode-badge">SURVIVAL</span>
            <span class="center-clock-val" id="hud-time">01:00</span>
          </div>

          <div class="fare-strip" id="hud-fare-pill">
            <img class="fare-icon" src="/assets/ui/passenger.webp" alt="" />
            <span class="fare-text" id="hud-fare-text">PICKUP PASSENGER</span>
            <div class="fare-dwell-track">
              <div class="fare-dwell-fill" id="hud-fare-dwell"></div>
            </div>
          </div>

          <div class="center-banner grace hidden" id="grace-banner">PRESS ANY DRIVE KEY TO START</div>
          <div class="center-banner extraction hidden" id="extraction-banner">EXTRACT AT PAGODA</div>
          <div class="center-banner perimeter hidden" id="perimeter-banner">RETURN TO TOWN! 5.0s</div>

          <div class="center-banner repair hidden" id="repair-banner">
            <img class="repair-icon" src="/assets/ui/repair-wrench.webp" alt="" />
            <span>REPAIRING</span>
            <div class="repair-track"><div class="repair-fill" id="repair-bar"></div></div>
          </div>

          <div class="busted-banner hidden" id="busted-banner">
            <span class="busted-title">BEING BUSTED!</span>
            <div class="busted-track"><div class="busted-fill" id="busted-bar"></div></div>
          </div>

          <div class="center-banner mp-respawn hidden" id="mp-respawn-banner">
            WRECKED — RESPAWNING IN 3.0s
          </div>
        </div>

        <!-- Left-Side Event Feed (clear of forward center road) -->
        <div class="popup-stack" id="popup-stack"></div>

        <!-- Left-Side Fighting-Game Drift Callout & Combo Counter -->
        <div class="drift-callout hidden" id="drift-callout" data-tier="0">
          <div class="dc-combo hidden" id="dc-combo">2× COMBO</div>
          <div class="dc-rank hidden" id="dc-rank">NICE DRIFT!</div>
          <div class="dc-pts" id="dc-pts">+0</div>
        </div>

        <!-- Top Right: Compact Utility Buttons + Centered Rotating Radar -->
        <div class="hud-top-right">
          <div class="hud-util-row">
            <div class="hud-drive-utils" id="hud-drive-utils">
              <button type="button" class="util-btn" id="btn-bell" title="Ring Bell (B)">
                <img src="/assets/ui/bell.webp" alt="Bell" draggable="false" />
              </button>
              <button type="button" class="util-btn" id="btn-rearview" title="Look Back (C)">
                <img src="/assets/ui/rearview.webp" alt="Rear" draggable="false" />
              </button>
            </div>
            <button type="button" class="util-btn mobile-only-inline" id="btn-hud-fullscreen" title="Fullscreen">
              ${SVG_FULLSCREEN}
            </button>
            <button
              type="button"
              class="util-btn"
              id="btn-hud-tutorial"
              title="How to Play"
              aria-label="How to Play"
            >
              ${SVG_TUTORIAL}
            </button>
            <button type="button" class="util-btn" id="btn-hud-mute" title="Mute Sound (N)">
              ${SVG_VOLUME_ON}
            </button>
            <button type="button" class="util-btn" id="btn-hud-pause" title="Pause (Esc)">
              ${SVG_PAUSE}
            </button>
          </div>

          <div class="radar-frame" title="Open Full Town Map (M)">
            <canvas id="minimap" width="156" height="156"></canvas>
          </div>
          <div class="hud-telemetry hidden" id="hud-telemetry">
            <span class="ping-pill tel-pill hidden" id="hud-tel-ping" data-tone="warn">WAKING...</span>
            <span class="tel-pill tel-fps hidden" id="hud-tel-fps">FPS --</span>
          </div>
        </div>

        <!-- Bottom Center: Situational Interact/Boarding Prompt (PC) + HP / Gas / Toll Meters -->
        <div class="hud-bottom-center" id="hud-bottom-center">
          <button type="button" class="hud-interact-btn" id="hud-interact-btn" title="Pickup / Dropoff Passenger (F)">
            <span class="interact-row">
              <span class="interact-prefix">PRESS</span>
              <span class="interact-key">F</span>
              <span class="interact-label" id="hud-interact-label">TO BOARD PASSENGER</span>
            </span>
            <span class="interact-progress-track" aria-hidden="true">
              <span class="interact-progress" id="hud-interact-progress"></span>
            </span>
          </button>
          <div class="hp-meter" id="hud-hp-meter">
            <span class="hp-tag">HP</span>
            <div class="hp-track">
              <div class="hp-fill" id="hud-health-bar"></div>
              <div class="hp-shield-fill hidden" id="hud-shield-bar"></div>
            </div>
            <span class="hp-num" id="hud-health-pct">100</span>
            <span class="hp-shield-num hidden" id="hud-shield-num">+0</span>
            <span class="hp-tea-hot hidden" id="hud-tea-hot">+10/s</span>
          </div>
          <div class="gas-meter hidden" id="hud-gas-meter" data-state="ready">
            <span class="gas-tag">GAS</span>
            <div class="gas-track"><div class="gas-fill" id="hud-gas-bar"></div></div>
            <span class="gas-num" id="hud-gas-pct">100%</span>
          </div>
          <div class="toll-pass-meter hidden" id="hud-toll-pass">
            <span class="toll-pass-tag">TOLL PASS</span>
            <div class="toll-pass-track"><div class="toll-pass-fill" id="hud-toll-pass-bar"></div></div>
            <span class="toll-pass-num" id="hud-toll-pass-time">10.0s</span>
          </div>
        </div>

        <!-- Bottom Right (Desktop): Item + Skill Slots + Speed/Drift Readout -->
        <div class="hud-bottom-right desktop-only">
          <div class="desktop-abilities">
            <button type="button" class="ability-slot item-slot disabled" id="hud-item-slot" title="Use Road Item (Q)">
              <img class="slot-img hidden" id="hud-item-img" src="" alt="" draggable="false" />
              <span class="slot-empty" id="hud-item-empty">NO ITEM</span>
              <span class="slot-badge hidden" id="hud-item-count">×0</span>
              <span class="slot-key">Q</span>
            </button>

            <button type="button" class="ability-slot skill-slot" id="hud-skill-slot" data-skill="boom" data-kind="active" title="Activate Skill (E)">
              <div class="slot-cd-fill" id="hud-skill-cd-fill"></div>
              <img class="slot-img" id="hud-skill-img" src="/assets/skills/boom.webp" alt="" draggable="false" />
              <span class="slot-charge-badge hidden" id="hud-skill-charges"></span>
              <div class="slot-recharge-bar" id="hud-skill-recharge"></div>
              <span class="slot-timer hidden" id="hud-skill-badge"></span>
              <span class="slot-key">E</span>
            </button>
          </div>

          <div class="speed-cluster">
            <div class="speed-line">
              <span class="speed-num" id="hud-speed">0</span>
              <span class="speed-unit">KM/H</span>
            </div>
            <div class="drift-track">
              <div class="drift-fill" id="hud-drift-bar"></div>
            </div>
            <div class="drift-meta">
              <span id="hud-drift-status">DRIFT READY</span>
              <span id="hud-balance-sub">EMPTY SIDECAR</span>
            </div>
          </div>
        </div>
      </div>

      ${TouchController.template()}

      <!-- Live Full-Town Map Overlay (M on PC / Tap Radar on Mobile / Target Mode for Road Blocker) -->
      <div class="full-map-overlay hidden" id="full-map-overlay" role="dialog" aria-label="Full Town Map">
        <div class="full-map-card" id="full-map-card">
          <div class="full-map-head">
            <span class="full-map-hint" id="full-map-hint">SCROLL / PINCH ZOOM · DRAG TO PAN · M / ESC TO CLOSE</span>
            <button type="button" class="full-map-close-btn" id="btn-map-close" aria-label="Close Map">×</button>
          </div>
          <canvas id="full-map-canvas" width="560" height="560"></canvas>
          <div class="full-map-warn hidden" id="full-map-warn"></div>
          <div class="full-map-confirm-bar hidden" id="full-map-confirm-bar">
            <button type="button" class="t-btn t-btn-primary t-btn-sm" id="btn-map-confirm" disabled>
              PLACE BARRIER [SPACE]
            </button>
            <button type="button" class="t-btn t-btn-sm" id="btn-map-cancel">CANCEL [ESC]</button>
          </div>
          <div class="full-map-legend">
            <span class="fml-item"><i class="fml-dot player"></i>YOU</span>
            <span class="fml-item"><i class="fml-dot pickup"></i>PICKUP</span>
            <span class="fml-item"><i class="fml-dot dropoff"></i>DROPOFF</span>
            <span class="fml-item"><i class="fml-dot cop"></i>POLICE</span>
            <span class="fml-item"><i class="fml-dot crate"></i>ITEM CRATE</span>
            <span class="fml-item"><i class="fml-dot barrier"></i>BARRIER</span>
          </div>
        </div>
      </div>

      <!-- Screen 1: Landing Page -->
      <section class="overlay-screen" id="screen-landing">
        <div class="ticket-shell landing-shell">
          <div class="ticket-header">
            <img class="landing-crest" src="/assets/ui/crest.webp" alt="Sike-Kar Crest" />
            <div class="landing-title-block">
              <div class="landing-kicker-row">
                <span class="ticket-kicker">THREE-WHEEL ARCADE PURSUIT</span>
                <button type="button" class="version-pill" id="btn-landing-version" title="View Patch Notes">${GAME_VERSION}</button>
              </div>
              <h1 class="ticket-h1">SIKE-KAR DRIFT</h1>
            </div>
          </div>

          <div class="ticket-actions">
            <div class="landing-play-row">
              <button type="button" class="t-btn t-btn-primary t-btn-lg" id="btn-landing-play">PLAY</button>
              <button type="button" class="t-btn t-btn-jade t-btn-lg" id="btn-landing-mp">MULTIPLAYER</button>
            </div>
            <div class="landing-utility-row">
              <button type="button" class="t-btn t-btn-tutorial" id="btn-landing-tutorial">TUTORIAL</button>
              <button type="button" class="t-btn t-btn-patch" id="btn-landing-patch-notes">WHAT'S NEW</button>
            </div>
            <div class="ticket-sub-btns ticket-sub-btns-3">
              <button type="button" class="t-btn" id="btn-landing-guide">GUIDE</button>
              <button type="button" class="t-btn" id="btn-landing-stats">STATS</button>
              <button type="button" class="t-btn" id="btn-landing-settings">SETTINGS</button>
            </div>
          </div>

          <div class="device-strip">
            <div class="seg-group">
              <span class="seg-label">DEVICE</span>
              <div class="seg-pills">
                <button type="button" class="seg-btn" data-platform="pc">PC</button>
                <button type="button" class="seg-btn" data-platform="mobile">MOBILE</button>
              </div>
            </div>
            <div class="seg-group hidden" id="landing-scheme-wrap">
              <span class="seg-label">TOUCH</span>
              <div class="seg-pills">
                <button type="button" class="seg-btn" data-scheme="joystick">JOYSTICK</button>
                <button type="button" class="seg-btn" data-scheme="buttons">BUTTONS</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Screen 2: Setup (Mode + Survival Duration + Skill) -->
      <section class="overlay-screen hidden" id="screen-setup">
        <div class="ticket-shell setup-shell">
          <div class="shell-topbar">
            <button type="button" class="t-btn t-btn-sm" id="btn-setup-back">BACK</button>
            <h2 class="shell-title">RACE TICKET</h2>
            <span class="shell-spacer"></span>
          </div>

          <div class="mode-row">
            <button type="button" class="mode-tile" id="mode-btn-infinite" data-mode="infinite">
              <img class="mode-tile-img" src="/assets/ui/mode-infinite.webp" alt="Infinite Mode" />
              <div class="mode-tile-text">
                <strong>INFINITE</strong>
                <span>Endless chase &amp; fares</span>
              </div>
            </button>
            <button type="button" class="mode-tile" id="mode-btn-survival" data-mode="survival">
              <img class="mode-tile-img" src="/assets/ui/mode-survival.webp" alt="Survival Mode" />
              <div class="mode-tile-text">
                <strong>SURVIVAL</strong>
                <span>Clock + Fares + Pagoda Exit</span>
              </div>
            </button>
          </div>

          <div class="duration-strip" id="setup-duration-row">
            <span class="strip-label">TIMER &amp; QUOTA</span>
            <div class="duration-pills">
              <button type="button" class="dur-btn" data-dur="60">1 MIN (1 FARE)</button>
              <button type="button" class="dur-btn" data-dur="180">3 MIN (3 FARES)</button>
              <button type="button" class="dur-btn" data-dur="300">5 MIN (5 FARES)</button>
            </div>
          </div>

          <div class="duration-strip" id="setup-difficulty-row">
            <span class="strip-label">DIFFICULTY &amp; LIVES</span>
            <div class="duration-pills">
              <button type="button" class="dur-btn" data-diff="easy">EASY (3 LIVES)</button>
              <button type="button" class="dur-btn" data-diff="normal">NORMAL (2 LIVES)</button>
              <button type="button" class="dur-btn" data-diff="hard">HARD (1 LIFE)</button>
            </div>
          </div>

          <div class="skill-picker-block">
            <span class="strip-label">SELECT SPELL (1 ACTIVE OR 1 PASSIVE)</span>
            <div class="skill-section-label">ACTIVE SPELLS</div>
            <div class="skill-pick-grid" id="setup-skill-grid">${activeSkillButtonsHtml}</div>
            <div class="skill-section-label">PASSIVE ABILITIES</div>
            <div class="skill-pick-grid skill-pick-grid-passive" id="setup-passive-grid">${soloPassiveButtonsHtml}</div>
            <div class="skill-caption-strip" id="setup-skill-caption"></div>
          </div>

          <button type="button" class="t-btn t-btn-primary t-btn-lg" id="btn-setup-start">START CHASE</button>
        </div>
      </section>

      <!-- Screen 2B: Multiplayer Host / Join Entry -->
      <section class="overlay-screen hidden" id="screen-mp-entry">
        <div class="ticket-shell mp-shell">
          <div class="shell-topbar">
            <button type="button" class="t-btn t-btn-sm" id="btn-mp-entry-back">BACK</button>
            <h2 class="shell-title">MULTIPLAYER ROOMS</h2>
            <span class="ping-pill" id="mp-entry-ping" data-tone="warn">WAKING...</span>
          </div>

          <div class="mp-field-block">
            <label class="strip-label" for="mp-name-input">RIDER DISPLAY NAME (MAX 16)</label>
            <input class="mp-text-input" id="mp-name-input" type="text" maxlength="16" placeholder="Rider" autocomplete="nickname" />
          </div>

          <div class="mp-banner-status hidden" id="mp-entry-status">Connecting to room server...</div>
          <div class="mp-banner-error hidden" id="mp-entry-error" role="alert"></div>

          <div class="mp-entry-grid">
            <div class="mp-entry-card">
              <span class="strip-label">HOST PRIVATE ROOM</span>
              <p class="mp-card-copy">Creates a 4-letter code and shareable link for 2–4 riders.</p>
              <button type="button" class="t-btn t-btn-primary" id="btn-mp-host">HOST ROOM</button>
            </div>

            <div class="mp-entry-card">
              <label class="strip-label" for="mp-code-input">JOIN WITH 4-LETTER CODE</label>
              <input class="mp-code-input" id="mp-code-input" type="text" maxlength="4" placeholder="ABCD" autocomplete="off" spellcheck="false" />
              <button type="button" class="t-btn t-btn-jade" id="btn-mp-join">JOIN ROOM</button>
            </div>
          </div>
        </div>
      </section>

      <!-- Screen 2C: Multiplayer Room Lobby -->
      <section class="overlay-screen hidden" id="screen-mp-lobby">
        <div class="ticket-shell mp-lobby-shell">
          <div class="shell-topbar mp-lobby-topbar">
            <button type="button" class="t-btn t-btn-sm t-btn-danger" id="btn-mp-lobby-leave">LEAVE</button>
            <div class="mp-room-badge">
              <span class="strip-label">ROOM CODE</span>
              <strong id="mp-lobby-code">----</strong>
            </div>
            <button type="button" class="t-btn t-btn-sm" id="btn-mp-copy-link">COPY INVITE LINK</button>
          </div>

          <div class="mp-banner-error hidden" id="mp-lobby-notice" role="status"></div>

          <div class="mp-lobby-section">
            <div class="mp-section-head">
              <span class="strip-label">RIDERS</span>
              <div class="mp-section-pills">
                <span class="ping-pill" id="mp-lobby-ping" data-tone="warn">WAKING...</span>
                <span class="mp-count-pill" id="mp-lobby-count">1 / 4</span>
              </div>
            </div>
            <div class="mp-roster-list" id="mp-lobby-roster"></div>
          </div>

          <div class="mp-lobby-section">
            <label class="strip-label" for="mp-lobby-name-input">YOUR NAME</label>
            <input class="mp-text-input mp-text-input-sm" id="mp-lobby-name-input" type="text" maxlength="16" placeholder="Rider" />
          </div>

          <div class="mp-lobby-section">
            <span class="strip-label">SIKE-KAR PAINT</span>
            <div class="mp-color-grid">${mpColorButtonsHtml}</div>
          </div>

          <div class="mp-lobby-section">
            <span class="strip-label">SPELL LOADOUT (1 ACTIVE OR 1 PASSIVE)</span>
            <div class="mp-skill-sublabel">ACTIVE SPELLS</div>
            <div class="mp-skill-grid">${mpActiveSkillButtonsHtml}</div>
            <div class="mp-skill-sublabel">PASSIVE ABILITIES</div>
            <div class="mp-skill-grid mp-skill-grid-passive">${mpPassiveSkillButtonsHtml}</div>
            <div class="mp-skill-caption" id="mp-skill-caption"></div>
          </div>

          <div class="mp-lobby-section">
            <span class="strip-label">RACE TARGET (FIRST TO COMPLETE)</span>
            <div class="mp-fare-pills" id="mp-fare-host-wrap">${mpFareButtonsHtml}</div>
            <div class="mp-fare-readonly hidden" id="mp-fare-readonly">TARGET: 5 FARES (HOST SETS)</div>
          </div>

          <div class="mp-lobby-footer">
            <button type="button" class="t-btn t-btn-lg" id="btn-mp-ready">READY UP</button>
            <button type="button" class="t-btn t-btn-primary t-btn-lg hidden" id="btn-mp-start">START MATCH</button>
            <p class="mp-lobby-hint" id="mp-lobby-hint"></p>
          </div>
        </div>
      </section>

      <!-- Screen 3: Dedicated Guide Page -->
      <section class="overlay-screen hidden" id="screen-guide">
        <div class="ticket-shell guide-shell">
          <div class="shell-topbar">
            <button type="button" class="t-btn t-btn-sm" id="btn-guide-back">BACK</button>
            <h2 class="shell-title">STREET MANUAL</h2>
            <span class="shell-spacer"></span>
          </div>

          <div class="guide-tabs" id="guide-tabs">
            <button type="button" class="guide-tab active" data-tab="modes">MODES &amp; RULES</button>
            <button type="button" class="guide-tab" data-tab="skills">SKILLS</button>
            <button type="button" class="guide-tab" data-tab="items">ITEMS &amp; TOWN</button>
          </div>

          <div class="guide-body">
            <div class="guide-panel" data-panel="modes">
              <div class="guide-list">
                <div class="guide-row-item">
                  <img class="guide-thumb" src="/assets/ui/mode-survival.webp" alt="" />
                  <div class="guide-row-copy">
                    <div class="guide-row-head"><strong>SURVIVAL &amp; EXTRACTION</strong><span class="guide-tag">1M / 3M / 5M</span></div>
                    <p>Timer starts on your first input after a 10s Police Dispatch head start. Complete your fare quota (1 / 3 / 5 fares) and outlast the clock to unlock the Golden Pagoda route on radar.</p>
                  </div>
                </div>
                <div class="guide-row-item">
                  <img class="guide-thumb" src="/assets/ui/mode-infinite.webp" alt="" />
                  <div class="guide-row-copy">
                    <div class="guide-row-head"><strong>INFINITE MODE</strong><span class="guide-tag">HIGH SCORE</span></div>
                    <p>Escalating Heat 1–5 waves and endless passenger fares. Destroyed cruisers respawn from Police HQ.</p>
                  </div>
                </div>
                <div class="guide-row-item">
                  <img class="guide-thumb" src="/assets/ui/passenger.webp" alt="" />
                  <div class="guide-row-copy">
                    <div class="guide-row-head"><strong>PASSENGER FARES</strong><span class="guide-tag">PRESS F · +500</span></div>
                    <p>Enter a gold Pickup ring and press F (or tap PICK UP) to board (2s channel; 1s with Street Smart in MP)—adding real sidecar weight! Drive to the jade Dropoff beacon and press F for +500 score and -25% skill cooldown.</p>
                  </div>
                </div>
                <div class="guide-row-item">
                  <img class="guide-thumb" src="/assets/ui/drift.webp" alt="" />
                  <div class="guide-row-copy">
                    <div class="guide-row-head"><strong>DRIFT &amp; CURFEW</strong><span class="guide-tag">SPACE / RIGHT-CLICK / TOUCH</span></div>
                    <p>Hold Drift (or Right-Click on PC) while steering to charge Tier 1 (Gold) or Tier 2 (Crimson) turbo boosts. Do not hide along the outer perimeter fence—loitering 3s triggers a 5s curfew countdown.</p>
                  </div>
                </div>
              </div>
            </div>

            <div class="guide-panel hidden" data-panel="skills">
              <div class="guide-list">
                <div class="guide-section-head">ACTIVE SPELLS</div>
                ${guideActiveSkillsHtml}
                <div class="guide-section-head">PASSIVE ABILITIES · SUPPRESSED 3s BY EMP</div>
                ${guidePassiveSkillsHtml}
                <div class="guide-row-item">
                  <img class="guide-thumb" src="/assets/ui/laphet-yay.webp" alt="Laphet Yay" />
                  <div class="guide-row-copy">
                    <div class="guide-row-head"><strong>LAPHET YAY CUP</strong><span class="guide-tag">+50 HP / 5s · HOT</span></div>
                    <p>Tea cups heal +10 HP/s for 5s (+50 HP total, or +25 HP for The Brute). Taking combat, hazard, or heavy-wall damage interrupts the heal (minor wall scrapes do not). Grants no cooldown reduction.</p>
                  </div>
                </div>
              </div>
            </div>

            <div class="guide-panel hidden" data-panel="items">
              <div class="guide-list">
                ${guideItemsHtml}
                <div class="guide-row-item">
                  <img class="guide-thumb" src="/assets/ui/repair-wrench.webp" alt="Repair Garage" />
                  <div class="guide-row-copy">
                    <div class="guide-row-head"><strong>TOWN DISTRICTS</strong><span class="guide-tag">8 LANDMARKS · 60s GARAGE CD</span></div>
                    <p>Park in the Southwest Repair Garage for 5s for a full HP restore (60s cooldown). All road items hold 1 charge with a 1s mobile arming windup and will not overwrite a held item. Pickups take 2s to board (contested when 2+ rivals enter in MP).</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Screen 4: Settings -->
      <section class="overlay-screen hidden" id="screen-settings">
        <div class="ticket-shell settings-shell">
          <div class="shell-topbar">
            <button type="button" class="t-btn t-btn-sm" id="btn-settings-back">BACK</button>
            <h2 class="shell-title">SETTINGS</h2>
            <span class="shell-spacer"></span>
          </div>

          <div class="settings-rows">
            <div class="setting-line">
              <div>
                <strong>SOUND FX &amp; ENGINE</strong>
                <span>Street bell, drift screech, siren &amp; bursts</span>
              </div>
              <button type="button" class="t-btn t-btn-sm" id="btn-setting-mute">ON</button>
            </div>

            <div class="setting-line">
              <div>
                <strong>CAMERA SHAKE</strong>
                <span>Reduce high-impact camera jolt</span>
              </div>
              <button type="button" class="t-btn t-btn-sm" id="btn-setting-shake">FULL</button>
            </div>

            <div class="setting-line">
              <div>
                <strong>FPS COUNTER</strong>
                <span>Show live frame rate below radar</span>
              </div>
              <button type="button" class="t-btn t-btn-sm" id="btn-setting-fps">OFF</button>
            </div>

            <div class="setting-line">
              <div>
                <strong>INPUT PLATFORM</strong>
                <span>Keyboard/Gamepad vs On-Screen Touch</span>
              </div>
              <div class="seg-pills">
                <button type="button" class="seg-btn" data-platform="pc">PC</button>
                <button type="button" class="seg-btn" data-platform="mobile">MOBILE</button>
              </div>
            </div>

            <div class="setting-line" id="settings-scheme-block">
              <div>
                <strong>MOBILE LAYOUT</strong>
                <span>Joystick (omni drive/steer) vs Classic 4-Steer</span>
              </div>
              <div class="seg-pills">
                <button type="button" class="seg-btn" data-scheme="joystick">JOYSTICK</button>
                <button type="button" class="seg-btn" data-scheme="buttons">BUTTONS</button>
              </div>
            </div>
          </div>

          <div class="controls-legend">
            <span><strong>PC</strong>: WASD/Arrows Drive · Space / Right-Click Drift (or Accel + Drift) · E Skill · Q Item · F Pickup/Drop · B Bell · C Rear · M Map · N Mute</span>
            <span><strong>MOBILE</strong>: Joy (Omni-Stick + Accel + Drift) · Buttons (Pedals + Accel + [↞ ◀ ▶ ↠]) · Tap/Pinch Map</span>
          </div>
          <div class="shell-version-footer" id="settings-version">${GAME_VERSION}</div>
        </div>
      </section>

      <!-- Screen 5: Pause -->
      <section class="overlay-screen hidden" id="screen-pause">
        <div class="ticket-shell compact-shell">
          <span class="ticket-kicker" id="pause-kicker">RUN PAUSED</span>
          <h2 class="shell-title" id="pause-title">PULL OVER</h2>
          <div class="ticket-actions">
            <button type="button" class="t-btn t-btn-primary" id="btn-pause-resume">RESUME</button>
            <button type="button" class="t-btn" id="btn-pause-restart">RESTART</button>
            <button type="button" class="t-btn hidden" id="btn-pause-settings">SETTINGS</button>
            <button type="button" class="t-btn" id="btn-pause-guide">GUIDE</button>
            <button type="button" class="t-btn t-btn-danger" id="btn-pause-home">BACK TO HOME</button>
          </div>
          <div class="shell-version-footer" id="pause-version">${GAME_VERSION}</div>
        </div>
      </section>

      <!-- Screen 6: Game Over -->
      <section class="overlay-screen hidden" id="screen-gameover">
        <div class="ticket-shell summary-shell">
          <span class="ticket-kicker" id="go-kicker">RUN OVER</span>
          <h2 class="go-headline" id="go-headline">BUSTED!</h2>
          <p class="go-sub" id="go-sub"></p>

          <div class="mp-standings hidden" id="go-mp-standings"></div>

          <div class="summary-grid" id="go-stats"></div>

          <div class="ticket-actions">
            <button type="button" class="t-btn t-btn-primary" id="btn-go-retry">PLAY AGAIN</button>
            <button type="button" class="t-btn" id="btn-go-home">BACK TO HOME</button>
          </div>
        </div>
      </section>

      <!-- Multi-Step Visual Tutorial Modal -->
      <section
        class="overlay-screen tutorial-overlay hidden"
        id="screen-tutorial"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tut-slide-title"
      >
        <div class="ticket-shell tutorial-shell" tabindex="-1">
          <div class="tut-header">
            <span class="tut-step-badge" id="tut-step-badge">1 / 6</span>
            <h2 class="tut-title" id="tut-slide-title" aria-live="polite">CONTROLS</h2>
            <button type="button" class="t-btn t-btn-sm tut-skip-btn" id="btn-tut-skip">SKIP</button>
          </div>

          <div class="tut-stage" id="tut-stage">
            <!-- Slide 1: Controls -->
            <div class="tut-slide" data-slide="0">
              <div class="tut-controls-grid">
                <div class="tut-col tut-col-pc">
                  <div class="tut-col-label">ON PC</div>
                  <div class="tut-pc-row">
                    <div class="tut-pc-copy"><strong>WASD</strong> to Move</div>
                    <div class="tut-media tut-icon-box" data-fallback="W A S D">
                      <img src="/assets/tutorial/wasd-keys.webp" alt="WASD Keys" draggable="false" />
                      <span class="tut-fallback-label">W A S D</span>
                    </div>
                  </div>
                  <div class="tut-pc-row">
                    <div class="tut-pc-copy">Hold <strong>SPACE</strong> or <strong>RIGHT CLICK</strong> to DRIFT!!</div>
                    <div class="tut-drift-icons">
                      <div class="tut-media tut-icon-box tut-icon-sm" data-fallback="SPACE">
                        <img src="/assets/tutorial/spacebar-key.webp" alt="Spacebar Key" draggable="false" />
                        <span class="tut-fallback-label">SPACE</span>
                      </div>
                      <span class="tut-or">OR</span>
                      <div class="tut-media tut-icon-box tut-icon-sm" data-fallback="R-CLICK">
                        <img src="/assets/tutorial/right-click-mouse.webp" alt="Right Click Mouse" draggable="false" />
                        <span class="tut-fallback-label">R-CLICK</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="tut-col tut-col-mobile">
                  <div class="tut-col-label">ON MOBILE</div>
                  <p class="tut-sub-copy">Pick <strong>Joystick</strong> or <strong>Buttons</strong> for CONTROL</p>
                  <div class="tut-mobile-compare">
                    <div class="tut-mobile-card">
                      <div class="tut-media tut-mobile-box" data-fallback="JOYSTICK">
                        <img src="/assets/tutorial/mobile-joystick.webp" alt="Mobile Joystick" draggable="false" />
                        <span class="tut-fallback-label">JOYSTICK</span>
                      </div>
                      <span class="tut-mobile-tag">JOYSTICK</span>
                    </div>
                    <span class="tut-vs">VS</span>
                    <div class="tut-mobile-card">
                      <div class="tut-media tut-mobile-box" data-fallback="BUTTONS">
                        <img src="/assets/tutorial/mobile-buttons.webp" alt="Mobile Buttons" draggable="false" />
                        <span class="tut-fallback-label">BUTTONS</span>
                      </div>
                      <span class="tut-mobile-tag">BUTTONS</span>
                    </div>
                  </div>
                </div>
              </div>
              <div class="tut-tip-bar">
                <img src="/assets/ui/drift.webp" alt="" draggable="false" />
                <span>Drifting Gives a Speed Boost!</span>
              </div>
            </div>

            <!-- Slide 2: Game Objective -->
            <div class="tut-slide hidden" data-slide="1">
              <p class="tut-lead">PICK UP passengers and DROP them OFF to earn FAREs</p>
              <div class="tut-obj-grid">
                <div class="tut-obj-card">
                  <div class="tut-media tut-shot-frame">
                    <img src="/assets/tutorial/passenger.webp" alt="Passenger Pickup Zone" draggable="false" />
                    <div class="tut-fallback-card">
                      <img src="/assets/ui/passenger.webp" alt="" draggable="false" />
                      <span>PASSENGER ZONE</span>
                    </div>
                  </div>
                  <div class="tut-obj-cap">
                    <strong>PASSENGER</strong>
                    <span>Pull into the glowing pickup zone &amp; press F</span>
                  </div>
                </div>
                <div class="tut-obj-card">
                  <div class="tut-media tut-shot-frame">
                    <img src="/assets/tutorial/dropoff.webp" alt="Drop-off Zone" draggable="false" />
                    <div class="tut-fallback-card">
                      <img src="/assets/ui/passenger.webp" alt="" draggable="false" />
                      <span>DROP-OFF ZONE</span>
                    </div>
                  </div>
                  <div class="tut-obj-cap">
                    <strong>DROP-OFF ZONE</strong>
                    <span>Follow the beacon to cash in your fare</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Slide 3: Abilities -->
            <div class="tut-slide hidden" data-slide="2">
              <p class="tut-lead">Pick <strong>1 ABILITY</strong> before each match</p>
              <div class="tut-abilities-grid">
                <div class="tut-ability-col is-active">
                  <div class="tut-ability-head">
                    <span class="tut-kind-pill is-active">ACTIVE</span>
                  </div>
                  <p class="tut-ability-copy">Press <strong>'E'</strong> (PC) or tap the <strong>ABILITY ICON</strong> (Mobile) to activate</p>
                  <div class="tut-icon-showcase is-active">
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/boom.webp" alt="Boom" draggable="false" />
                      <span>Boom</span>
                    </div>
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/jump.webp" alt="Jump" draggable="false" />
                      <span>Jump</span>
                    </div>
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/invisible.webp" alt="Invisible" draggable="false" />
                      <span>Invisible</span>
                    </div>
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/road-blocker.webp" alt="Road Blocker" draggable="false" />
                      <span>Blocker</span>
                    </div>
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/thingyan-splash.webp" alt="Thingyan Splash" draggable="false" />
                      <span>Splash</span>
                    </div>
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/tar-bomb.webp" alt="Tar-Bomb" draggable="false" />
                      <span>Tar-Bomb</span>
                    </div>
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/police-disguise.webp" alt="Police Disguise" draggable="false" />
                      <span>Disguise</span>
                    </div>
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/guardian.webp" alt="The Guardian" draggable="false" />
                      <span>Guardian</span>
                    </div>
                  </div>
                </div>

                <div class="tut-ability-col is-passive">
                  <div class="tut-ability-head">
                    <span class="tut-kind-pill is-passive">PASSIVE</span>
                  </div>
                  <p class="tut-ability-copy">Works automatically throughout the match or when certain conditions are met</p>
                  <div class="tut-icon-showcase is-passive">
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/role-model.webp" alt="The Role Model" draggable="false" />
                      <span>Role Model</span>
                    </div>
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/godlike-drifter.webp" alt="Apex Drifter" draggable="false" />
                      <span>Drifter</span>
                    </div>
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/accelerate.webp" alt="Accelerate" draggable="false" />
                      <span>Accelerate</span>
                    </div>
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/flash.webp" alt="The Flash" draggable="false" />
                      <span>Flash</span>
                    </div>
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/street-smart.webp" alt="Street Smart" draggable="false" />
                      <span>Street Smart</span>
                    </div>
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/adrenaline.webp" alt="Adrenaline" draggable="false" />
                      <span>Adrenaline</span>
                    </div>
                    <div class="tut-skill-chip">
                      <img src="/assets/skills/scavenger.webp" alt="Scavenger" draggable="false" />
                      <span>Scavenger</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Slide 4: On The Map -->
            <div class="tut-slide hidden" data-slide="3">
              <div class="tut-map-rows">
                <div class="tut-map-row">
                  <div class="tut-map-copy">
                    <strong class="tut-map-tag is-police">POLICE</strong>
                    <p>ROAM the map and chase you on sight. Get caught and you are <strong>BUSTED!</strong></p>
                  </div>
                  <div class="tut-media tut-shot-strip">
                    <img src="/assets/tutorial/police.webp" alt="Police Cruiser" draggable="false" />
                    <div class="tut-fallback-card">
                      <img src="/assets/ui/heat-badge.webp" alt="" draggable="false" />
                      <span>POLICE PATROL</span>
                    </div>
                  </div>
                </div>

                <div class="tut-map-row">
                  <div class="tut-map-copy">
                    <strong class="tut-map-tag is-items">ITEMS</strong>
                    <p>Random map pickups to escape police or sabotage other players in multiplayer. Press <strong>'Q'</strong> (PC) or tap the icon (Mobile) to use ITEMS</p>
                  </div>
                  <div class="tut-items-showcase">
                    <div class="tut-item-chip">
                      <img src="/assets/items/spikes.webp" alt="Spikes" draggable="false" />
                      <span>Spikes</span>
                    </div>
                    <div class="tut-item-chip">
                      <img src="/assets/items/barrel.webp" alt="Barrel" draggable="false" />
                      <span>Barrel</span>
                    </div>
                    <div class="tut-item-chip">
                      <img src="/assets/items/jammer.webp" alt="EMP" draggable="false" />
                      <span>EMP</span>
                    </div>
                    <div class="tut-item-chip">
                      <img src="/assets/items/rocket.webp" alt="Rocket" draggable="false" />
                      <span>Rocket</span>
                    </div>
                    <div class="tut-item-chip">
                      <img src="/assets/items/oil-slick.webp" alt="Oil Slick" draggable="false" />
                      <span>Oil Slick</span>
                    </div>
                    <div class="tut-item-chip">
                      <img src="/assets/items/toll-pass.webp" alt="Toll Pass" draggable="false" />
                      <span>Toll Pass</span>
                    </div>
                  </div>
                </div>

                <div class="tut-map-row">
                  <div class="tut-map-copy">
                    <strong class="tut-map-tag is-tea">TEA &amp; OBSTACLES</strong>
                    <p>Crashes drain HP. Grab <strong>Tea Cups</strong> to heal over 5s (heavy hits interrupt it)</p>
                  </div>
                  <div class="tut-tea-visual">
                    <div class="tut-tea-badge">
                      <img src="/assets/ui/laphet-yay.webp" alt="Laphet Yay Tea" draggable="false" />
                    </div>
                    <div class="tut-media tut-shot-strip">
                      <img src="/assets/tutorial/tea-obstacles.webp" alt="Tea Cup and Street Obstacles" draggable="false" />
                      <div class="tut-fallback-card">
                        <img src="/assets/ui/laphet-yay.webp" alt="" draggable="false" />
                        <span>TEA &amp; OBSTACLES</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Slide 5: Singleplayer -->
            <div class="tut-slide hidden" data-slide="4">
              <p class="tut-lead">There Are Two Single Player Game Modes</p>
              <div class="tut-sp-grid">
                <div class="tut-sp-modes">
                  <div class="tut-sp-mode">
                    <div class="tut-sp-icon">
                      <img src="/assets/ui/mode-survival.webp" alt="Survival Mode" draggable="false" />
                    </div>
                    <div class="tut-sp-copy">
                      <strong>SURVIVAL</strong>
                      <p>Reach the target fare before the timer runs out, then enter the <strong>Pagoda Portal</strong> to win.</p>
                    </div>
                  </div>
                  <div class="tut-sp-divider"></div>
                  <div class="tut-sp-mode">
                    <div class="tut-sp-icon">
                      <img src="/assets/ui/mode-infinite.webp" alt="Infinite Mode" draggable="false" />
                    </div>
                    <div class="tut-sp-copy">
                      <strong>INFINITE</strong>
                      <p>No timer. Rack up fares until you run out of <strong>LIVES</strong>.</p>
                    </div>
                  </div>
                </div>
                <div class="tut-sp-portal">
                  <div class="tut-media tut-shot-frame tut-portal-frame">
                    <img src="/assets/tutorial/pagoda-portal.webp" alt="Pagoda Extraction Portal" draggable="false" />
                    <div class="tut-fallback-card">
                      <img src="/assets/ui/mode-survival.webp" alt="" draggable="false" />
                      <span>PAGODA PORTAL</span>
                    </div>
                  </div>
                  <span class="tut-portal-cap">PAGODA PORTAL</span>
                </div>
              </div>
            </div>

            <!-- Slide 6: Multiplayer -->
            <div class="tut-slide hidden" data-slide="5">
              <div class="tut-mp-hero">
                <p class="tut-mp-tagline">YOU CAN LINK UP WITH YOUR FRIENDS AND PLAY TOGETHER.</p>
                <p class="tut-mp-sub">Race to the target fare while sabotaging others along the way!</p>
              </div>
              <div class="tut-mp-grid">
                <div class="tut-mp-card">
                  <div class="tut-mp-mock">
                    <span class="tut-mock-kicker">ROOM CODE</span>
                    <div class="tut-mock-code">YGN7</div>
                    <span class="tut-mock-pill is-jade">COPY INVITE LINK</span>
                  </div>
                  <p class="tut-mp-copy"><strong>Create a room</strong><br />Share YOUR ROOM CODE to your friends</p>
                </div>
                <div class="tut-mp-card">
                  <div class="tut-mp-mock">
                    <span class="tut-mock-kicker">ENTER CODE</span>
                    <div class="tut-mock-slots">
                      <span>Y</span><span>G</span><span>N</span><span>7</span>
                    </div>
                    <span class="tut-mock-pill is-ochre">JOIN ROOM</span>
                  </div>
                  <p class="tut-mp-copy"><strong>Enter a ROOM CODE</strong><br />and JOIN your friend's ROOM</p>
                </div>
              </div>
            </div>
          </div>

          <div class="tut-footer">
            <button type="button" class="t-btn t-btn-sm tut-back-btn" id="btn-tut-back">BACK</button>
            <div class="tut-dots" id="tut-dots" role="group" aria-label="Tutorial slides">
              <button type="button" class="tut-dot active" data-tut-dot="0" aria-label="Slide 1: Controls" aria-current="step"></button>
              <button type="button" class="tut-dot" data-tut-dot="1" aria-label="Slide 2: Game Objective"></button>
              <button type="button" class="tut-dot" data-tut-dot="2" aria-label="Slide 3: Abilities"></button>
              <button type="button" class="tut-dot" data-tut-dot="3" aria-label="Slide 4: On The Map"></button>
              <button type="button" class="tut-dot" data-tut-dot="4" aria-label="Slide 5: Singleplayer"></button>
              <button type="button" class="tut-dot" data-tut-dot="5" aria-label="Slide 6: Multiplayer"></button>
            </div>
            <button type="button" class="t-btn t-btn-primary t-btn-sm tut-next-btn" id="btn-tut-next">NEXT</button>
          </div>
        </div>
      </section>

      <!-- What's New / Patch Notes Modal -->
      <section
        class="overlay-screen modal-overlay hidden"
        id="screen-patch-notes"
        role="dialog"
        aria-modal="true"
        aria-labelledby="patch-notes-title"
      >
        <div class="ticket-shell patch-notes-shell" tabindex="-1">
          <div class="modal-topbar">
            <span class="version-pill version-pill-static">${GAME_VERSION}</span>
            <h2 class="tut-title" id="patch-notes-title">WHAT'S NEW</h2>
            <button type="button" class="t-btn t-btn-sm modal-close-x" id="btn-patch-notes-x" aria-label="Close patch notes">&times;</button>
          </div>
          <div class="patch-notes-body" id="patch-notes-body">
            ${patchNotesHtml}
          </div>
          <div class="modal-footer">
            <button type="button" class="t-btn t-btn-primary" id="btn-patch-notes-close">GOT IT!</button>
          </div>
        </div>
      </section>

      <!-- Solo Run Stats Modal -->
      <section
        class="overlay-screen modal-overlay hidden"
        id="screen-solo-stats"
        role="dialog"
        aria-modal="true"
        aria-labelledby="solo-stats-title"
      >
        <div class="ticket-shell solo-stats-shell" tabindex="-1">
          <div class="modal-topbar">
            <span class="version-pill version-pill-static">SOLO TELEMETRY</span>
            <h2 class="tut-title" id="solo-stats-title">RUN STATS</h2>
            <button type="button" class="t-btn t-btn-sm modal-close-x" id="btn-solo-stats-x" aria-label="Close run stats">&times;</button>
          </div>
          <div class="solo-stats-body" id="solo-stats-body"></div>
          <div class="modal-footer solo-stats-footer">
            <button type="button" class="t-btn t-btn-danger t-btn-sm" id="btn-solo-stats-clear">CLEAR STATS</button>
            <button type="button" class="t-btn t-btn-primary t-btn-sm" id="btn-solo-stats-close">CLOSE</button>
          </div>
        </div>
      </section>

      <!-- Mobile Landscape Gate (Portrait blocker when platformMode === 'mobile') -->
      <section
        class="overlay-screen mobile-gate-overlay hidden"
        id="mobile-landscape-gate"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mlg-title"
      >
        <div class="ticket-shell compact-shell mobile-prompt-shell">
          <div class="mobile-rotate-graphic" aria-hidden="true">
            <svg viewBox="0 0 64 64" width="60" height="60">
              <rect class="rotate-phone-outline" x="18" y="8" width="28" height="48" rx="4" />
              <circle class="rotate-phone-dot" cx="32" cy="50" r="2.2" />
              <path
                class="rotate-arrow"
                d="M11 26c-3 6-2 14 4 19l-3 3 9 1-1-9-3 3c-4-3.5-5-9.5-2.5-14.5z"
              />
            </svg>
          </div>
          <span class="ticket-kicker">LANDSCAPE REQUIRED</span>
          <h2 class="shell-title" id="mlg-title">ROTATE TO LANDSCAPE</h2>
          <p class="mobile-prompt-copy" id="mlg-copy">
            Turn your phone sideways for full steering room, crisp radar view, and smooth drifting.
          </p>
          <button type="button" class="t-btn t-btn-primary" id="btn-mobile-gate-fs">
            ENTER FULLSCREEN &amp; ROTATE
          </button>
          <p class="mobile-gate-note hidden" id="mlg-fallback-note">
            Turn your phone sideways — if rotation does not switch automatically, unlock Portrait Orientation Lock in your device settings.
          </p>
        </div>
      </section>

      <!-- Mobile Fullscreen Prompt (Dismissible once per page load in landscape) -->
      <section
        class="overlay-screen mobile-fs-overlay hidden"
        id="mobile-fullscreen-prompt"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mfs-title"
      >
        <div class="ticket-shell compact-shell mobile-prompt-shell">
          <span class="ticket-kicker">BETTER IN FULLSCREEN</span>
          <h2 class="shell-title" id="mfs-title">PLAY FULLSCREEN</h2>
          <p class="mobile-prompt-copy">
            Hide browser bars for a wider street view and cleaner thumb controls while drifting.
          </p>
          <div class="ticket-actions">
            <button type="button" class="t-btn t-btn-primary" id="btn-mobile-fs-enter">
              PLAY IN FULLSCREEN
            </button>
            <button type="button" class="t-btn" id="btn-mobile-fs-dismiss">NOT NOW</button>
          </div>
        </div>
      </section>
    `;
  }

  private collectChoiceButtons(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-platform]').forEach((btn) => {
      const p = btn.dataset.platform as PlatformMode;
      const list = this.platformBtns.get(p) ?? [];
      list.push(btn);
      this.platformBtns.set(p, list);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-scheme]').forEach((btn) => {
      const s = btn.dataset.scheme as MobileControlScheme;
      const list = this.schemeBtns.get(s) ?? [];
      list.push(btn);
      this.schemeBtns.set(s, list);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
      this.modeBtns.set(btn.dataset.mode as GameMode, btn);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-dur]').forEach((btn) => {
      const sec = Number(btn.dataset.dur) as SurvivalDurationSec;
      this.durationBtns.set(sec, btn);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-diff]').forEach((btn) => {
      const diff = btn.dataset.diff as SoloDifficulty | undefined;
      if (diff) this.difficultyBtns.set(diff, btn);
    });

    this.root.querySelectorAll<HTMLButtonElement>('.skill-pick-btn[data-skill]').forEach((btn) => {
      this.skillSelectBtns.set(btn.dataset.skill as SkillId, btn);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-mp-color]').forEach((btn) => {
      const id = btn.dataset.mpColor;
      if (id) this.mpColorBtns.set(id, btn);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-mp-skill]').forEach((btn) => {
      const id = btn.dataset.mpSkill as SkillId | undefined;
      if (id) this.mpSkillBtns.set(id, btn);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-mp-fare]').forEach((btn) => {
      const fare = Number(btn.dataset.mpFare) as FareTarget;
      this.mpFareBtns.set(fare, btn);
    });
  }

  private bindUIEvents(): void {
    this.q('#btn-landing-play').addEventListener('click', () => this.actions.onOpenSetup());
    this.q('#btn-landing-mp').addEventListener('click', () => this.actions.onOpenMultiplayer());
    this.q('#btn-landing-tutorial').addEventListener('click', () => this.actions.onOpenTutorial());
    this.q('#btn-landing-version').addEventListener('click', () => this.actions.onOpenPatchNotes());
    this.q('#btn-landing-patch-notes').addEventListener('click', () =>
      this.actions.onOpenPatchNotes(),
    );
    this.q('#btn-landing-stats').addEventListener('click', () => this.actions.onOpenSoloStats());
    this.q('#btn-landing-guide').addEventListener('click', () => this.actions.onOpenGuide());
    this.q('#btn-landing-settings').addEventListener('click', () => this.actions.onOpenSettings());

    this.q('#btn-patch-notes-x').addEventListener('click', () => this.actions.onClosePatchNotes());
    this.q('#btn-patch-notes-close').addEventListener('click', () =>
      this.actions.onClosePatchNotes(),
    );
    this.patchNotesOverlayEl.addEventListener('click', (e) => {
      if (e.target === this.patchNotesOverlayEl) {
        this.actions.onClosePatchNotes();
      }
    });
    this.patchNotesOverlayEl.addEventListener('keydown', (e) => {
      if (!this.patchNotesOpen || e.key !== 'Tab') return;
      this.trapDialogFocus(this.patchNotesOverlayEl, this.patchNotesShellEl, e);
    });

    this.q('#btn-solo-stats-x').addEventListener('click', () => this.actions.onCloseSoloStats());
    this.q('#btn-solo-stats-close').addEventListener('click', () => this.actions.onCloseSoloStats());
    this.soloStatsClearBtn.addEventListener('click', () => this.actions.onClearSoloStats());
    this.soloStatsOverlayEl.addEventListener('click', (e) => {
      if (e.target === this.soloStatsOverlayEl) {
        this.actions.onCloseSoloStats();
      }
    });
    this.soloStatsOverlayEl.addEventListener('keydown', (e) => {
      if (!this.soloStatsOpen || e.key !== 'Tab') return;
      this.trapDialogFocus(this.soloStatsOverlayEl, this.soloStatsShellEl, e);
    });

    this.hudTutorialBtn.addEventListener('click', () => this.actions.onOpenTutorial());
    this.tutorialSkipBtn.addEventListener('click', () => this.actions.onCloseTutorial());
    this.tutorialBackBtn.addEventListener('click', () => this.stepTutorial(-1));
    this.tutorialNextBtn.addEventListener('click', () => {
      if (this.isTutorialLastSlide()) {
        this.actions.onCloseTutorial();
      } else {
        this.stepTutorial(1);
      }
    });
    for (const dot of this.tutorialDots) {
      dot.addEventListener('click', () => {
        const idx = Number(dot.dataset.tutDot);
        if (!Number.isNaN(idx)) {
          this.setTutorialSlide(idx);
        }
      });
    }
    this.tutorialOverlayEl
      .querySelectorAll<HTMLImageElement>('.tut-media > img')
      .forEach((img) => {
        const markFallback = () => {
          img.closest('.tut-media')?.classList.add('is-fallback');
        };
        img.addEventListener('error', markFallback);
        if (img.complete && img.naturalWidth === 0) {
          markFallback();
        }
      });
    this.tutorialStageEl.addEventListener(
      'touchstart',
      (e) => {
        if (!this.tutorialOpen || e.touches.length !== 1) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('button')) return;
        this.tutorialSwipeActive = true;
        this.tutorialSwipeStartX = e.touches[0].clientX;
        this.tutorialSwipeStartY = e.touches[0].clientY;
      },
      { passive: true },
    );
    this.tutorialStageEl.addEventListener(
      'touchend',
      (e) => {
        if (!this.tutorialSwipeActive || !this.tutorialOpen) return;
        this.tutorialSwipeActive = false;
        const touch = e.changedTouches[0];
        if (!touch) return;
        const dx = touch.clientX - this.tutorialSwipeStartX;
        const dy = touch.clientY - this.tutorialSwipeStartY;
        if (Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          if (dx < 0) {
            if (!this.isTutorialLastSlide()) {
              this.stepTutorial(1);
            }
          } else {
            this.stepTutorial(-1);
          }
        }
      },
      { passive: true },
    );
    this.tutorialStageEl.addEventListener('touchcancel', () => {
      this.tutorialSwipeActive = false;
    });
    this.tutorialOverlayEl.addEventListener('keydown', (e) => {
      if (!this.tutorialOpen || e.key !== 'Tab') return;
      this.trapDialogFocus(this.tutorialOverlayEl, this.tutorialShellEl, e);
    });

    this.q('#btn-setup-back').addEventListener('click', () => this.actions.onBackToLanding());
    this.q('#btn-setup-start').addEventListener('click', () => this.actions.onStartGame());

    this.q('#btn-mp-entry-back').addEventListener('click', () => this.actions.onBackToLanding());
    this.mpHostBtn.addEventListener('click', () => this.actions.onHostRoom(this.mpNameInput.value));
    this.mpJoinBtn.addEventListener('click', () =>
      this.actions.onJoinRoom(this.mpCodeInput.value, this.mpNameInput.value),
    );
    this.mpCodeInput.addEventListener('input', () => {
      this.mpCodeInput.value = this.mpCodeInput.value
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 4);
    });
    this.mpCodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.actions.onJoinRoom(this.mpCodeInput.value, this.mpNameInput.value);
      }
    });

    this.q('#btn-mp-lobby-leave').addEventListener('click', () => this.actions.onLeaveMpRoom());
    this.mpCopyLinkBtn.addEventListener('click', () => {
      const code = this.mpLobbyCodeEl.textContent?.trim() ?? '';
      if (!code || code === '----') return;
      const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}`;
      navigator.clipboard?.writeText(inviteUrl).catch(() => {
        // Clipboard permission unavailable in non-HTTPS contexts; show URL in hint fallback
        this.mpLobbyHintEl.textContent = `Invite link: ${inviteUrl}`;
      });
      this.mpCopyLinkBtn.textContent = 'COPIED!';
      window.clearTimeout(this.copyResetTimer);
      this.copyResetTimer = window.setTimeout(() => {
        this.mpCopyLinkBtn.textContent = 'COPY INVITE LINK';
      }, 1500);
    });

    this.mpLobbyNameInput.addEventListener('change', () => {
      this.actions.onUpdateMpName(this.mpLobbyNameInput.value);
    });
    this.mpLobbyNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.mpLobbyNameInput.blur();
      }
    });

    for (const [colorId, btn] of this.mpColorBtns) {
      btn.addEventListener('click', () => this.actions.onSelectMpColor(colorId));
    }
    for (const [skillId, btn] of this.mpSkillBtns) {
      btn.addEventListener('click', () => {
        this.renderMpSkillCaption(skillId);
        this.actions.onSelectMpSkill(skillId);
      });
    }
    for (const [fare, btn] of this.mpFareBtns) {
      btn.addEventListener('click', () => this.actions.onSetFareTarget(fare));
    }
    this.mpReadyBtn.addEventListener('click', () => this.actions.onToggleMpReady());
    this.mpStartBtn.addEventListener('click', () => this.actions.onStartMpMatch());

    this.q('#btn-guide-back').addEventListener('click', () => this.actions.onCloseGuide());
    this.q('#btn-settings-back').addEventListener('click', () => this.actions.onCloseSettings());

    this.q('#btn-pause-resume').addEventListener('click', () => this.actions.onResumeGame());
    this.pauseRestartBtn.addEventListener('click', () => this.actions.onRestartGame());
    this.pauseSettingsBtn.addEventListener('click', () => this.actions.onOpenPauseSettings());
    this.pauseGuideBtn.addEventListener('click', () => this.actions.onOpenGuide());
    this.pauseHomeBtn.addEventListener('click', () => {
      if (this.sessionMode === 'multiplayer') {
        this.actions.onLeaveMpRoom();
      } else {
        this.actions.onBackToLanding();
      }
    });

    this.goRetryBtn.addEventListener('click', () => {
      if (this.sessionMode === 'multiplayer') {
        this.actions.onBackToMpLobby();
      } else {
        this.actions.onRestartGame();
      }
    });
    this.goHomeBtn.addEventListener('click', () => {
      if (this.sessionMode === 'multiplayer') {
        this.actions.onLeaveMpRoom();
      } else {
        this.actions.onBackToLanding();
      }
    });

    // Guide tabs
    this.root.querySelectorAll<HTMLButtonElement>('.guide-tab').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const target = tabBtn.dataset.tab as 'modes' | 'skills' | 'items';
        this.activeGuideTab = target;
        this.root.querySelectorAll<HTMLButtonElement>('.guide-tab').forEach((t) => {
          t.classList.toggle('active', t.dataset.tab === this.activeGuideTab);
        });
        this.root.querySelectorAll<HTMLElement>('.guide-panel').forEach((panel) => {
          panel.classList.toggle('hidden', panel.dataset.panel !== this.activeGuideTab);
        });
      });
    });

    // Platform & scheme buttons
    for (const [mode, btns] of this.platformBtns) {
      btns.forEach((b) => b.addEventListener('click', () => this.actions.onSetPlatformMode(mode)));
    }
    for (const [scheme, btns] of this.schemeBtns) {
      btns.forEach((b) =>
        b.addEventListener('click', () => this.actions.onSetMobileControlScheme(scheme)),
      );
    }

    // Mode / duration / difficulty / skill setup
    for (const [mode, btn] of this.modeBtns) {
      btn.addEventListener('click', () => this.actions.onSetGameMode(mode));
    }
    for (const [sec, btn] of this.durationBtns) {
      btn.addEventListener('click', () => this.actions.onSetSurvivalDuration(sec));
    }
    for (const [diff, btn] of this.difficultyBtns) {
      btn.addEventListener('click', () => this.actions.onSetSoloDifficulty(diff));
    }
    for (const [skillId, btn] of this.skillSelectBtns) {
      btn.addEventListener('click', () => this.actions.onSetSkill(skillId));
    }

    this.muteToggleBtn.addEventListener('click', () => this.actions.onToggleMute());
    this.shakeToggleBtn.addEventListener('click', () => this.actions.onToggleReduceShake());
    this.fpsToggleBtn.addEventListener('click', () => this.actions.onToggleShowFps());

    // HUD buttons (blur on click so Spacebar Drift/Accelerate never re-triggers focused buttons)
    this.bellBtn.addEventListener('click', () => {
      this.bellBtn.blur();
      this.actions.onRingBell();
    });
    this.hudMuteBtn.addEventListener('click', () => {
      this.hudMuteBtn.blur();
      this.actions.onToggleMute();
    });
    this.hudPauseBtn.addEventListener('click', () => {
      this.hudPauseBtn.blur();
      this.actions.onPauseGame();
    });
    this.hudSkillSlot.addEventListener('click', () => {
      this.hudSkillSlot.blur();
      if (this.currentSkillIsPassive) return;
      this.actions.onActivateSkill();
    });
    this.hudItemSlot.addEventListener('click', () => {
      this.hudItemSlot.blur();
      this.actions.onUseItem();
    });
    this.hudInteractBtn.addEventListener('click', () => {
      this.hudInteractBtn.blur();
      this.actions.onInteract();
    });

    window.addEventListener('blur', () => this.clearTransientHolds());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.clearTransientHolds();
      }
    });

    this.hudEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });

    // Live Full-Town Map open (tap radar) & view/target-mode interactions
    this.radarFrameEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    this.radarFrameEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.currentState === 'playing' && !this.mobileGateOpen) {
        this.toggleFullMap();
      }
    });
    this.fullMapOverlayEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.overlayBackdropPointerDown = e.target === this.fullMapOverlayEl;
    });
    this.fullMapOverlayEl.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const validBackdropDismiss =
        e.target === this.fullMapOverlayEl &&
        this.overlayBackdropPointerDown &&
        performance.now() - this.fullMapOpenedAt > 250;
      this.overlayBackdropPointerDown = false;
      if (!validBackdropDismiss) return;
      if (this.fullMapMode === 'view') {
        this.closeFullMap();
      } else {
        this.cancelRoadBlockerTargetMode();
      }
    });
    this.fullMapCardEl.addEventListener('click', (e) => {
      e.stopPropagation();
    });
    this.fullMapCloseBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.isRoadBlockerTargetMode()) {
        this.cancelRoadBlockerTargetMode();
      } else {
        this.closeFullMap();
      }
    });

    const getCanvasCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
      const rect = this.fullMapCanvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return {
        x: ((clientX - rect.left) / rect.width) * this.fullMapCanvas.width,
        y: ((clientY - rect.top) / rect.height) * this.fullMapCanvas.height,
      };
    };

    const getCanvasSnap = (e: PointerEvent): RoadBlockerPlacement | null => {
      const pt = getCanvasCoords(e.clientX, e.clientY);
      if (!pt) return null;
      const worldPt = this.fullMapToWorld(pt.x, pt.y);
      return snapWorldPointToRoadBlocker(worldPt.x, worldPt.z);
    };

    this.fullMapCanvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });

    this.fullMapCanvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.fullMapOpen) return;
        e.preventDefault();
        e.stopPropagation();
        const pt = getCanvasCoords(e.clientX, e.clientY);
        if (!pt) return;
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        this.zoomMapAtCanvasPoint(pt.x, pt.y, this.mapZoom * factor);
      },
      { passive: false },
    );

    this.fullMapCanvas.addEventListener('pointermove', (e) => {
      if (!this.fullMapOpen) return;
      const pt = getCanvasCoords(e.clientX, e.clientY);
      if (!pt) return;

      if (this.activeMapPointers.has(e.pointerId)) {
        this.activeMapPointers.set(e.pointerId, pt);
      }

      if (this.activeMapPointers.size === 2) {
        e.preventDefault();
        this.wasPinching = true;
        this.didMapDrag = true;
        const pts = Array.from(this.activeMapPointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;
        const inner = this.fullMapCanvas.width - UIManager.FULL_MAP_PAD * 2;
        const span = (WORLD_HALF_SIZE * 2) / this.mapZoom;
        this.mapCenterX -= ((midX - this.pinchPrevMidX) / inner) * span;
        this.mapCenterZ -= ((midY - this.pinchPrevMidY) / inner) * span;
        this.clampMapCamera();
        if (this.pinchPrevDist > 8 && dist > 8) {
          this.zoomMapAtCanvasPoint(midX, midY, this.mapZoom * (dist / this.pinchPrevDist));
        }
        this.pinchPrevDist = dist;
        this.pinchPrevMidX = midX;
        this.pinchPrevMidY = midY;
        return;
      }

      if (this.activeMapPointers.size === 1 && this.activeMapPointers.has(e.pointerId)) {
        e.preventDefault();
        const totalMove = Math.hypot(pt.x - this.mapDragStartX, pt.y - this.mapDragStartY);
        if (totalMove > 6) {
          this.didMapDrag = true;
          this.fullMapCanvas.classList.add('is-dragging');
        }
        if (this.didMapDrag) {
          const inner = this.fullMapCanvas.width - UIManager.FULL_MAP_PAD * 2;
          const span = (WORLD_HALF_SIZE * 2) / this.mapZoom;
          this.mapCenterX -= ((pt.x - this.mapDragLastX) / inner) * span;
          this.mapCenterZ -= ((pt.y - this.mapDragLastY) / inner) * span;
          this.clampMapCamera();
        }
        this.mapDragLastX = pt.x;
        this.mapDragLastY = pt.y;
        return;
      }

      if (this.isRoadBlockerTargetMode() && e.pointerType !== 'touch') {
        if (this.fullMapMode === 'tar_bomb') {
          const worldPt = this.fullMapToWorld(pt.x, pt.y);
          const cx = Math.max(-WORLD_HALF_SIZE + 6, Math.min(WORLD_HALF_SIZE - 6, worldPt.x));
          const cz = Math.max(-WORLD_HALF_SIZE + 6, Math.min(WORLD_HALF_SIZE - 6, worldPt.z));
          this.hoverTarBomb = { x: cx, z: cz };
          this.hoverBlocker = null;
        } else {
          this.hoverBlocker = getCanvasSnap(e);
          this.hoverTarBomb = null;
        }
      }
    });

    this.fullMapCanvas.addEventListener('pointerleave', () => {
      this.hoverBlocker = null;
      this.hoverTarBomb = null;
    });

    this.fullMapCanvas.addEventListener('pointerdown', (e) => {
      if (!this.fullMapOpen) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const pt = getCanvasCoords(e.clientX, e.clientY);
      if (!pt) return;
      try {
        this.fullMapCanvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }
      this.activeMapPointers.set(e.pointerId, pt);
      if (this.activeMapPointers.size === 1) {
        this.didMapDrag = false;
        this.wasPinching = false;
        this.mapDragStartX = pt.x;
        this.mapDragStartY = pt.y;
        this.mapDragLastX = pt.x;
        this.mapDragLastY = pt.y;
      } else if (this.activeMapPointers.size === 2) {
        this.wasPinching = true;
        this.didMapDrag = true;
        this.fullMapCanvas.classList.remove('is-dragging');
        const pts = Array.from(this.activeMapPointers.values());
        this.pinchPrevDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        this.pinchPrevMidX = (pts[0].x + pts[1].x) * 0.5;
        this.pinchPrevMidY = (pts[0].y + pts[1].y) * 0.5;
      }
    });

    const onMapPointerEnd = (e: PointerEvent) => {
      const wasActive = this.activeMapPointers.delete(e.pointerId);
      this.fullMapCanvas.classList.remove('is-dragging');
      if (this.activeMapPointers.size < 2) {
        this.pinchPrevDist = 0;
      }
      if (this.activeMapPointers.size === 1) {
        const remaining = Array.from(this.activeMapPointers.values())[0];
        if (remaining) {
          this.mapDragStartX = remaining.x;
          this.mapDragStartY = remaining.y;
          this.mapDragLastX = remaining.x;
          this.mapDragLastY = remaining.y;
        }
        return;
      }
      if (!wasActive) return;

      if (
        e.type === 'pointerup' &&
        this.isRoadBlockerTargetMode() &&
        !this.didMapDrag &&
        !this.wasPinching
      ) {
        if (this.fullMapMode === 'tar_bomb') {
          const pt = getCanvasCoords(e.clientX, e.clientY);
          if (pt) {
            const worldPt = this.fullMapToWorld(pt.x, pt.y);
            const tx = Math.max(-WORLD_HALF_SIZE + 6, Math.min(WORLD_HALF_SIZE - 6, worldPt.x));
            const tz = Math.max(-WORLD_HALF_SIZE + 6, Math.min(WORLD_HALF_SIZE - 6, worldPt.z));
            const now = performance.now();
            const isDoubleTap =
              now - this.lastTapAt <= 320 &&
              Math.hypot(e.clientX - this.lastTapX, e.clientY - this.lastTapY) <= 24;
            this.pendingTarBomb = { x: tx, z: tz };
            this.fullMapConfirmBtn.disabled = false;
            this.fullMapWarnEl.classList.add('hidden');
            window.clearTimeout(this.fullMapWarnTimeout);
            if (isDoubleTap) {
              this.lastTapAt = 0;
              this.confirmPendingRoadBlocker();
            } else {
              this.lastTapAt = now;
              this.lastTapX = e.clientX;
              this.lastTapY = e.clientY;
            }
          }
        } else {
          const snapped = getCanvasSnap(e);
          if (snapped) {
            const now = performance.now();
            const isDoubleTap =
              now - this.lastTapAt <= 320 &&
              Math.hypot(e.clientX - this.lastTapX, e.clientY - this.lastTapY) <= 24;
            this.pendingBlocker = snapped;
            this.fullMapConfirmBtn.disabled = false;
            this.fullMapWarnEl.classList.add('hidden');
            window.clearTimeout(this.fullMapWarnTimeout);
            if (isDoubleTap) {
              this.lastTapAt = 0;
              this.confirmPendingRoadBlocker();
            } else {
              this.lastTapAt = now;
              this.lastTapX = e.clientX;
              this.lastTapY = e.clientY;
            }
          } else {
            this.lastTapAt = 0;
            this.showFullMapWarning('TAP CLOSER TO A ROAD');
          }
        }
      }
      this.wasPinching = false;
      this.didMapDrag = false;
    };

    this.fullMapCanvas.addEventListener('pointerup', onMapPointerEnd);
    this.fullMapCanvas.addEventListener('pointercancel', onMapPointerEnd);
    this.fullMapCanvas.addEventListener('lostpointercapture', onMapPointerEnd);

    this.fullMapConfirmBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.confirmPendingRoadBlocker();
    });
    this.fullMapCancelBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.cancelRoadBlockerTargetMode();
    });

    this.hudFullscreenBtn.addEventListener('click', () => {
      this.hudFullscreenBtn.blur();
      if (!this.isFullscreenActive()) {
        void this.enterFullscreenAndLandscape();
      } else {
        const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };
        if (typeof document.exitFullscreen === 'function') {
          document.exitFullscreen().catch(() => {
            // Ignore
          });
        } else if (typeof doc.webkitExitFullscreen === 'function') {
          Promise.resolve(doc.webkitExitFullscreen()).catch(() => {
            // Ignore
          });
        }
      }
    });

    this.mobileGateFsBtn.addEventListener('click', () => {
      window.clearTimeout(this.mobileGateFallbackTimer);
      void this.enterFullscreenAndLandscape().then(() => {
        if (!this.mobileGateOpen) return;
        this.mobileGateFallbackTimer = window.setTimeout(() => {
          if (this.mobileGateOpen) {
            this.mobileGateFallbackNoteEl.classList.remove('hidden');
          }
        }, 120);
      });
    });

    this.mobileFsEnterBtn.addEventListener('click', () => {
      this.fullscreenPromptDismissed = true;
      void this.enterFullscreenAndLandscape();
    });

    this.mobileFsDismissBtn.addEventListener('click', () => {
      this.fullscreenPromptDismissed = true;
      this.evaluateMobilePrompts();
    });

    const onFullscreenChanged = () => {
      this.syncFullscreenButton();
      this.evaluateMobilePrompts();
    };
    document.addEventListener('fullscreenchange', onFullscreenChanged);
    document.addEventListener('webkitfullscreenchange', onFullscreenChanged);

    const onViewportChanged = () => this.evaluateMobilePrompts();
    window.addEventListener('resize', onViewportChanged);
    window.addEventListener('orientationchange', () => {
      onViewportChanged();
      window.clearTimeout(this.orientationPromptTimer);
      this.orientationPromptTimer = window.setTimeout(onViewportChanged, 120);
    });

    // Rearview hold
    const setRear = (active: boolean) => {
      this.touchController.setLookBack(active);
      this.rearViewBtn.classList.toggle('active', active);
    };
    this.rearViewBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        this.rearViewBtn.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
      setRear(true);
    });
    const clearRear = () => setRear(false);
    this.rearViewBtn.addEventListener('pointerup', clearRear);
    this.rearViewBtn.addEventListener('pointercancel', clearRear);
    this.rearViewBtn.addEventListener('lostpointercapture', clearRear);
    this.rearViewBtn.addEventListener('pointerleave', clearRear);
  }

  private renderSkillCaption(skillId: SkillId): void {
    const s = SKILLS_CATALOG[skillId] ?? SKILLS_CATALOG.boom;
    const tag =
      s.kind === 'passive' && s.passiveSubtitle
        ? `PASSIVE · ${s.passiveSubtitle.toUpperCase()}`
        : s.cooldownLabel;
    this.setupSkillCaptionEl.innerHTML = `
      <div class="setup-hero-medallion" data-skill="${s.id}" data-kind="${s.kind}">
        <img src="${s.icon}" alt="${s.name}" />
      </div>
      <div class="setup-hero-copy">
        <div class="setup-hero-head">
          <strong>${s.name}</strong>
          <span class="caption-cd${s.kind === 'passive' ? ' is-passive' : ''}">${tag}</span>
        </div>
        <span class="caption-desc">${s.detailDesc}</span>
      </div>
    `;
  }

  private renderMpSkillCaption(skillId: SkillId): void {
    const s = SKILLS_CATALOG[skillId] ?? SKILLS_CATALOG.boom;
    const tag =
      s.kind === 'passive' && s.passiveSubtitle
        ? `PASSIVE · ${s.passiveSubtitle.toUpperCase()}`
        : s.cooldownLabel;
    const mpTag = s.mpOnly ? '<span class="caption-cd is-mp-only">MP ONLY</span>' : '';
    this.mpSkillCaptionEl.innerHTML = `
      <strong>${s.name}</strong>
      <span class="caption-cd${s.kind === 'passive' ? ' is-passive' : ''}">${tag}</span>
      ${mpTag}
      <span class="mp-cap-desc">${s.shortDesc}</span>
    `;
  }

  private syncFullscreenButton(): void {
    const isFs = this.isFullscreenActive();
    this.hudFullscreenBtn.innerHTML = isFs ? SVG_EXIT_FULLSCREEN : SVG_FULLSCREEN;
  }

  private supportsFullscreen(): boolean {
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    return (
      typeof docEl.requestFullscreen === 'function' ||
      typeof docEl.webkitRequestFullscreen === 'function'
    );
  }

  private supportsOrientationLock(): boolean {
    const orient = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    return typeof orient?.lock === 'function';
  }

  private isFullscreenActive(): boolean {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
  }

  private syncTouchVisibility(): void {
    const isMobile = this.currentSettings?.platformMode === 'mobile';
    this.touchController.setVisible(
      this.currentState === 'playing' &&
        isMobile &&
        !this.mobileGateOpen &&
        !this.tutorialOpen &&
        !this.patchNotesOpen &&
        !this.soloStatsOpen,
    );
  }

  /** Attempt browser fullscreen followed by landscape orientation lock inside a user gesture. */
  private async enterFullscreenAndLandscape(): Promise<boolean> {
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    try {
      if (!this.isFullscreenActive()) {
        if (typeof docEl.requestFullscreen === 'function') {
          await docEl.requestFullscreen();
        } else if (typeof docEl.webkitRequestFullscreen === 'function') {
          await Promise.resolve(docEl.webkitRequestFullscreen());
        }
      }
    } catch {
      // Ignore fullscreen rejection if blocked by platform/browser policy
    }

    try {
      const orient = screen.orientation as ScreenOrientation & {
        lock?: (orientation: string) => Promise<void>;
      };
      if (typeof orient?.lock === 'function') {
        await orient.lock('landscape');
      }
    } catch {
      // Ignore orientation lock failures on unsupported/locked devices
    }

    this.syncFullscreenButton();
    this.evaluateMobilePrompts();
    return this.isFullscreenActive() && window.innerWidth >= window.innerHeight;
  }

  /** Re-evaluate portrait landscape gate and opening fullscreen prompt for mobile mode. */
  evaluateMobilePrompts(): void {
    const isMobile = this.currentSettings?.platformMode === 'mobile';
    const isPortrait = window.innerHeight > window.innerWidth;
    const nextGateOpen = isMobile && isPortrait;
    const wasGateOpen = this.mobileGateOpen;
    const wasFsPromptOpen = !this.mobileFullscreenPromptEl.classList.contains('hidden');
    this.mobileGateOpen = nextGateOpen;

    this.mobileLandscapeGateEl.classList.toggle('hidden', !nextGateOpen);

    if (nextGateOpen) {
      const canAttemptAuto = this.supportsFullscreen() || this.supportsOrientationLock();
      this.mobileGateFsBtn.classList.toggle('hidden', !canAttemptAuto);
      if (!canAttemptAuto) {
        this.mobileGateFallbackNoteEl.classList.remove('hidden');
      } else if (!wasGateOpen) {
        this.mobileGateFallbackNoteEl.classList.add('hidden');
      }
    } else {
      window.clearTimeout(this.mobileGateFallbackTimer);
      this.mobileGateFallbackNoteEl.classList.add('hidden');
    }

    if (this.isFullscreenActive()) {
      this.fullscreenPromptDismissed = true;
    }

    const canShowOpeningPrompt =
      this.currentState !== 'playing' &&
      this.currentState !== 'paused' &&
      this.currentState !== 'gameover';
    const showFullscreenPrompt =
      isMobile &&
      !nextGateOpen &&
      canShowOpeningPrompt &&
      !this.isFullscreenActive() &&
      !this.fullscreenPromptDismissed &&
      this.supportsFullscreen();
    this.mobileFullscreenPromptEl.classList.toggle('hidden', !showFullscreenPrompt);

    if ((nextGateOpen && !wasGateOpen) || (showFullscreenPrompt && !wasFsPromptOpen)) {
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        !active.closest('#mobile-landscape-gate, #mobile-fullscreen-prompt')
      ) {
        active.blur();
      }
    }

    this.syncTouchVisibility();

    if (
      this.pendingFirstVisitTutorial &&
      !nextGateOpen &&
      !showFullscreenPrompt &&
      this.currentState === 'landing' &&
      !this.tutorialOpen
    ) {
      this.pendingFirstVisitTutorial = false;
      this.actions.onOpenTutorial();
    } else if (
      this.pendingAutoPatchNotes &&
      !this.pendingFirstVisitTutorial &&
      !nextGateOpen &&
      !showFullscreenPrompt &&
      this.currentState === 'landing' &&
      !this.tutorialOpen &&
      !this.patchNotesOpen &&
      !this.soloStatsOpen
    ) {
      this.pendingAutoPatchNotes = false;
      this.actions.onOpenPatchNotes();
    }

    // Auto-pause Solo runs when rotating back to portrait; keep MP world live underneath
    if (
      nextGateOpen &&
      !wasGateOpen &&
      this.currentState === 'playing' &&
      this.sessionMode === 'solo'
    ) {
      this.actions.onPauseGame();
    }
  }

  isMobileGateOpen(): boolean {
    return this.mobileGateOpen;
  }

  queueFirstVisitTutorial(): void {
    this.pendingFirstVisitTutorial = true;
    this.evaluateMobilePrompts();
  }

  queuePatchNotesAutoOpen(): void {
    this.pendingAutoPatchNotes = true;
    this.evaluateMobilePrompts();
  }

  openTutorial(slide = 0): void {
    if (!this.tutorialOpen) {
      const active = document.activeElement;
      this.tutorialReturnFocus =
        active instanceof HTMLElement && active !== document.body ? active : null;
    }
    this.pendingFirstVisitTutorial = false;
    this.tutorialOpen = true;
    this.setTutorialSlide(slide);
    this.tutorialOverlayEl.classList.remove('hidden');
    this.tutorialShellEl.focus({ preventScroll: true });
    this.syncTouchVisibility();
  }

  closeTutorial(): void {
    if (!this.tutorialOpen) return;
    this.tutorialOpen = false;
    this.tutorialSwipeActive = false;
    this.tutorialOverlayEl.classList.add('hidden');
    const returnFocus = this.tutorialReturnFocus;
    this.tutorialReturnFocus = null;
    this.syncTouchVisibility();
    if (returnFocus?.isConnected && returnFocus.offsetParent !== null) {
      returnFocus.focus({ preventScroll: true });
    }
    this.evaluateMobilePrompts();
  }

  openPatchNotes(): void {
    if (this.soloStatsOpen) {
      this.closeSoloStats();
    }
    if (!this.patchNotesOpen) {
      const active = document.activeElement;
      this.patchNotesReturnFocus =
        active instanceof HTMLElement && active !== document.body ? active : null;
    }
    this.pendingAutoPatchNotes = false;
    this.patchNotesOpen = true;
    this.patchNotesOverlayEl.classList.remove('hidden');
    this.patchNotesShellEl.focus({ preventScroll: true });
    this.syncTouchVisibility();
  }

  closePatchNotes(): void {
    if (!this.patchNotesOpen) return;
    this.patchNotesOpen = false;
    this.patchNotesOverlayEl.classList.add('hidden');
    const returnFocus = this.patchNotesReturnFocus;
    this.patchNotesReturnFocus = null;
    this.syncTouchVisibility();
    if (returnFocus?.isConnected && returnFocus.offsetParent !== null) {
      returnFocus.focus({ preventScroll: true });
    }
  }

  isPatchNotesOpen(): boolean {
    return this.patchNotesOpen;
  }

  openSoloStats(summary: SoloAnalyticsSummary): void {
    if (this.patchNotesOpen) {
      this.actions.onClosePatchNotes();
    }
    if (!this.soloStatsOpen) {
      const active = document.activeElement;
      this.soloStatsReturnFocus =
        active instanceof HTMLElement && active !== document.body ? active : null;
    }
    this.soloStatsOpen = true;
    this.renderSoloStats(summary);
    this.soloStatsOverlayEl.classList.remove('hidden');
    this.soloStatsShellEl.focus({ preventScroll: true });
    this.syncTouchVisibility();
  }

  renderSoloStats(summary: SoloAnalyticsSummary): void {
    this.soloStatsClearBtn.disabled = summary.totalRuns === 0;
    if (summary.totalRuns === 0) {
      this.soloStatsBodyEl.innerHTML = `
        <div class="solo-empty-card">
          <strong>NO SOLO RUNS RECORDED YET</strong>
          <p>Finish or wreck in a Solo run to track your fares, win rate, favorite skill, and death breakdown.</p>
        </div>
      `;
      return;
    }

    const winPct = Math.round(summary.winRate * 100);
    const favSkillName = summary.favoriteSkillId
      ? (SKILLS_CATALOG[summary.favoriteSkillId]?.name ?? summary.favoriteSkillId)
      : '—';

    const deathChipsHtml = SOLO_DEATH_SOURCES.map(
      (src) =>
        `<span class="solo-death-chip">${SOLO_DEATH_LABELS[src]}: ${summary.deathSources[src] ?? 0}</span>`,
    ).join('');

    const skillRowsHtml = (Object.entries(summary.bySkill) as [SkillId, NonNullable<SoloAnalyticsSummary['bySkill'][SkillId]>][])
      .sort((a, b) => b[1].runs - a[1].runs || b[1].bestScore - a[1].bestScore)
      .map(([skillId, stats]) => {
        const meta = SKILLS_CATALOG[skillId];
        const name = meta ? meta.name : skillId;
        const icon = meta ? meta.icon : '/assets/skills/boom.webp';
        return `
          <div class="solo-skill-row">
            <img class="solo-skill-icon" src="${escapeHtml(icon)}" alt="" />
            <span class="solo-skill-name">${escapeHtml(name)}</span>
            <span class="solo-skill-metrics">${stats.runs} RUNS · ${stats.wins} WIN · ${stats.totalFares} FARES · BEST ${stats.bestScore.toLocaleString()}</span>
          </div>
        `;
      })
      .join('');

    const recentRunsHtml = summary.recentRuns
      .slice(0, 10)
      .map((run) => {
        const meta = SKILLS_CATALOG[run.skillId];
        const skillName = meta ? meta.name : run.skillId;
        const badgeCls = run.outcome === 'win' ? 'is-win' : 'is-loss';
        const badgeText = run.outcome === 'win' ? 'WIN' : 'END';
        const modeLabel =
          run.mode === 'survival'
            ? `SURV ${Math.round(run.survivalDurationSec / 60)}M`
            : 'INFINITE';
        const reasonLabel = SOLO_REASON_LABELS[run.reason] ?? run.reason.toUpperCase();
        const timeSec = Math.round(run.survivalTimeSec);
        return `
          <div class="solo-run-row">
            <span class="solo-run-badge ${badgeCls}">${badgeText}</span>
            <div class="solo-run-main">
              <span class="solo-run-title">${escapeHtml(modeLabel)} (${escapeHtml(run.difficulty.toUpperCase())}) · ${escapeHtml(skillName)}</span>
              <span class="solo-run-meta">${escapeHtml(reasonLabel)} · ${run.faresDone} Fares · ${timeSec}s · Heat ${run.peakHeat} · ${run.deaths} Deaths</span>
            </div>
            <span class="solo-run-score">${run.score.toLocaleString()}</span>
          </div>
        `;
      })
      .join('');

    this.soloStatsBodyEl.innerHTML = `
      <div class="solo-kpi-grid">
        <div class="solo-kpi-card">
          <span class="solo-kpi-label">RUNS</span>
          <strong class="solo-kpi-value">${summary.totalRuns}</strong>
          <span class="solo-kpi-sub">${summary.wins}W / ${summary.losses}L</span>
        </div>
        <div class="solo-kpi-card">
          <span class="solo-kpi-label">WIN RATE</span>
          <strong class="solo-kpi-value">${winPct}%</strong>
          <span class="solo-kpi-sub">Survival wins</span>
        </div>
        <div class="solo-kpi-card">
          <span class="solo-kpi-label">BEST SCORE</span>
          <strong class="solo-kpi-value">${summary.bestScore.toLocaleString()}</strong>
          <span class="solo-kpi-sub">Top Solo run</span>
        </div>
        <div class="solo-kpi-card">
          <span class="solo-kpi-label">TOTAL FARES</span>
          <strong class="solo-kpi-value">${summary.totalFares}</strong>
          <span class="solo-kpi-sub">Passengers</span>
        </div>
        <div class="solo-kpi-card">
          <span class="solo-kpi-label">TOP SKILL</span>
          <strong class="solo-kpi-value" title="${escapeHtml(favSkillName)}">${escapeHtml(favSkillName)}</strong>
          <span class="solo-kpi-sub">Most picked</span>
        </div>
      </div>

      <div>
        <div class="solo-stats-subhead">DEATH BREAKDOWN (${summary.totalDeaths} TOTAL)</div>
        <div class="solo-death-bar">${deathChipsHtml}</div>
      </div>

      <div>
        <div class="solo-stats-subhead">BY SKILL</div>
        <div class="solo-skill-list">${skillRowsHtml}</div>
      </div>

      <div>
        <div class="solo-stats-subhead">RECENT RUNS (UP TO 10)</div>
        <div class="solo-runs-list">${recentRunsHtml}</div>
      </div>
    `;
  }

  closeSoloStats(): void {
    if (!this.soloStatsOpen) return;
    this.soloStatsOpen = false;
    this.soloStatsOverlayEl.classList.add('hidden');
    const returnFocus = this.soloStatsReturnFocus;
    this.soloStatsReturnFocus = null;
    this.syncTouchVisibility();
    if (returnFocus?.isConnected && returnFocus.offsetParent !== null) {
      returnFocus.focus({ preventScroll: true });
    }
  }

  isSoloStatsOpen(): boolean {
    return this.soloStatsOpen;
  }

  /** Keep keyboard focus inside an open modal dialog while Tab cycles through it. */
  private trapDialogFocus(overlayEl: HTMLElement, shellEl: HTMLElement, e: KeyboardEvent): void {
    const focusables = Array.from(
      overlayEl.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el.offsetParent !== null);
    if (focusables.length === 0) {
      e.preventDefault();
      shellEl.focus({ preventScroll: true });
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    const activeInside = active instanceof HTMLElement && overlayEl.contains(active);
    if (e.shiftKey && (!activeInside || active === first || active === shellEl)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (!activeInside || active === last)) {
      e.preventDefault();
      first.focus();
    }
  }

  isTutorialOpen(): boolean {
    return this.tutorialOpen;
  }

  getTutorialSlideIndex(): number {
    return this.tutorialSlideIndex;
  }

  isTutorialLastSlide(): boolean {
    return this.tutorialSlideIndex >= this.tutorialSlides.length - 1;
  }

  stepTutorial(delta: number): void {
    if (!this.tutorialOpen) return;
    this.setTutorialSlide(this.tutorialSlideIndex + delta);
  }

  private setTutorialSlide(index: number): void {
    const count = this.tutorialSlides.length;
    const clamped = Math.max(0, Math.min(count - 1, index));
    this.tutorialSlideIndex = clamped;

    this.tutorialSlides.forEach((el, idx) => {
      el.classList.toggle('hidden', idx !== clamped);
    });
    this.tutorialDots.forEach((dot, idx) => {
      const active = idx === clamped;
      dot.classList.toggle('active', active);
      if (active) {
        dot.setAttribute('aria-current', 'step');
      } else {
        dot.removeAttribute('aria-current');
      }
    });

    this.tutorialStepEl.textContent = `${clamped + 1} / ${count}`;
    this.tutorialTitleEl.textContent = TUTORIAL_SLIDE_TITLES[clamped] ?? 'TUTORIAL';

    const isFirst = clamped === 0;
    const isLast = clamped === count - 1;
    this.tutorialBackBtn.disabled = isFirst;
    this.tutorialBackBtn.classList.toggle('is-hidden-slot', isFirst);
    this.tutorialNextBtn.textContent = isLast ? 'GOT IT!' : 'NEXT';
  }

  private subscribeBus(): void {
    this.bus.on('scoreChanged', ({ score, delta }) => {
      this.targetScore = score;
      if (delta > 0) {
        this.scoreDeltaEl.textContent = `+${delta}`;
        this.scoreDeltaEl.classList.add('show');
        window.clearTimeout(this.scoreDeltaTimeout);
        this.scoreDeltaTimeout = window.setTimeout(() => {
          this.scoreDeltaEl.classList.remove('show');
        }, 900);
      }
    });

    this.bus.on('heatChanged', ({ heat }) => {
      const pips = this.heatStarsEl.querySelectorAll<HTMLElement>('.heat-pip');
      pips.forEach((pip, idx) => pip.classList.toggle('active', idx < heat));
    });

    this.bus.on(
      'healthChanged',
      ({ health, maxHealth, shield = 0, maxShield = 0, shieldJammed = false }) => {
        const pct = Math.max(0, Math.min(100, (health / maxHealth) * 100));
        const rounded = `${Math.ceil(health)}`;
        const fillState = pct <= 25 ? 'critical' : pct <= 55 ? 'warn' : 'ok';

        this.healthBarEl.style.width = `${pct.toFixed(1)}%`;
        this.healthBarEl.dataset.state = fillState;
        this.healthPctEl.textContent = rounded;

        const hasShieldSlot = maxShield > 0;
        this.hpMeterEl.classList.toggle('has-shield', hasShieldSlot);
        this.shieldBarEl.classList.toggle('hidden', !hasShieldSlot);
        this.shieldNumEl.classList.toggle('hidden', !hasShieldSlot);
        if (hasShieldSlot) {
          const shPct = Math.max(0, Math.min(100, (shield / maxShield) * 100));
          this.shieldBarEl.style.width = `${shPct.toFixed(1)}%`;
          this.shieldBarEl.classList.toggle('is-jammed', Boolean(shieldJammed));
          this.shieldNumEl.classList.toggle('is-jammed', Boolean(shieldJammed));
          this.shieldNumEl.textContent = shieldJammed ? 'JAM' : `+${Math.floor(shield)}`;
        }
      },
    );

    this.bus.on('bustedChanged', ({ progress }) => {
      const active = progress > 1;
      this.bustedBannerEl.classList.toggle('hidden', !active);
      this.bustedBarEl.style.width = `${Math.min(100, progress).toFixed(1)}%`;
    });

    this.bus.on('graceChanged', ({ waitingForInput, graceSeconds }) => {
      if (waitingForInput) {
        this.graceBannerEl.textContent =
          this.currentSettings?.platformMode === 'mobile'
            ? 'DRIVE TO START'
            : 'PRESS ANY DRIVE KEY TO START';
        this.graceBannerEl.classList.remove('hidden');
        this.graceBannerEl.classList.add('waiting');
      } else if (graceSeconds > 0.05) {
        this.graceBannerEl.textContent = `POLICE DISPATCH IN ${Math.ceil(graceSeconds)}s`;
        this.graceBannerEl.classList.remove('hidden', 'waiting');
      } else {
        this.graceBannerEl.classList.add('hidden');
      }
    });

    this.bus.on('extractionChanged', ({ active, distMeters, quotaMet, faresLeft }) => {
      if (active) {
        this.extractionBannerEl.textContent = `EXTRACT AT PAGODA — ${Math.round(distMeters)}m`;
        this.extractionBannerEl.classList.remove('hidden', 'locked');
      } else if (!quotaMet && faresLeft > 0) {
        this.extractionBannerEl.textContent = `FINISH ${faresLeft} FARE${faresLeft > 1 ? 'S' : ''} TO OPEN PAGODA`;
        this.extractionBannerEl.classList.remove('hidden');
        this.extractionBannerEl.classList.add('locked');
      } else {
        this.extractionBannerEl.classList.add('hidden');
      }
    });

    this.bus.on('perimeterWarning', ({ active, secondsLeft }) => {
      this.perimeterBannerEl.classList.toggle('hidden', !active);
      if (active) {
        this.perimeterBannerEl.textContent = `RETURN TO TOWN! ${secondsLeft.toFixed(1)}s`;
      }
    });

    this.bus.on('repairProgress', ({ active, progress }) => {
      this.repairBannerEl.classList.toggle('hidden', !active);
      if (active) {
        this.repairBarEl.style.width = `${Math.min(100, progress * 100).toFixed(1)}%`;
      }
    });

    this.bus.on('teaHotChanged', ({ active, ratePerSec }) => {
      this.hpMeterEl.classList.toggle('tea-hot', active);
      this.teaHotBadgeEl.classList.toggle('hidden', !active);
      if (active) {
        this.teaHotBadgeEl.textContent = `+${Math.round(ratePerSec)}/s`;
      }
    });

    this.bus.on('fareChanged', (fare: FareHudState) => {
      this.farePillEl.classList.toggle('has-passenger', fare.hasPassenger);
      const quotaPrefix =
        fare.faresRequired > 0 ? `[${fare.faresDone}/${fare.faresRequired}] ` : `[${fare.faresDone}] `;
      const dualTag =
        fare.maxPassengers > 1 ? `(${fare.passengersAboard}/${fare.maxPassengers}) ` : '';
      const boardSecLabel =
        this.sessionMode === 'multiplayer' && this.currentSkillId === 'street_smart' ? '1s' : '2s';

      const isMobile = this.currentSettings?.platformMode === 'mobile';
      const isChanneling = !fare.channelContested && fare.channelProgress > 0;
      this.hudInteractBtn.classList.toggle('can-interact', fare.canInteract);
      this.hudInteractBtn.classList.toggle('mode-pickup', fare.interactAction === 'pickup');
      this.hudInteractBtn.classList.toggle('mode-dropoff', fare.interactAction === 'dropoff');
      this.hudInteractBtn.classList.toggle('is-channeling', isChanneling);
      this.hudInteractBtn.classList.toggle('is-contested', fare.channelContested);

      if (fare.channelContested) {
        this.hudInteractLabel.textContent = isMobile ? 'CONTESTED!' : 'PICKUP CONTESTED!';
        this.hudInteractProgressEl.style.width = '0%';
        this.fareTextEl.textContent = `${quotaPrefix}${dualTag}PICKUP CONTESTED!`;
        this.fareDwellEl.style.width = '0%';
      } else if (isChanneling) {
        const pct = Math.min(100, Math.round(fare.channelProgress * 100));
        this.hudInteractLabel.textContent = isMobile ? `BOARDING... ${pct}%` : `BOARDING PASSENGER... ${pct}%`;
        this.hudInteractProgressEl.style.width = `${pct}%`;
        this.fareTextEl.textContent = `${quotaPrefix}${dualTag}BOARDING... ${pct}%`;
        this.fareDwellEl.style.width = `${pct}%`;
      } else if (fare.canInteract && fare.interactAction === 'pickup') {
        this.hudInteractLabel.textContent = isMobile ? 'PICK UP' : `TO BOARD PASSENGER (${boardSecLabel})`;
        this.hudInteractProgressEl.style.width = '0%';
        this.fareTextEl.textContent = `${quotaPrefix}${dualTag}PRESS F TO BOARD (${boardSecLabel})`;
        this.fareDwellEl.style.width = '0%';
      } else if (fare.canInteract && fare.interactAction === 'dropoff') {
        this.hudInteractLabel.textContent = isMobile ? 'DROP OFF' : 'TO DROP OFF PASSENGER';
        this.hudInteractProgressEl.style.width = '0%';
        this.fareTextEl.textContent = `${quotaPrefix}${dualTag}PRESS F TO DROP OFF`;
        this.fareDwellEl.style.width = '100%';
      } else if (fare.hasPassenger) {
        this.hudInteractLabel.textContent = 'TO INTERACT';
        this.hudInteractProgressEl.style.width = '0%';
        this.fareTextEl.textContent = `${quotaPrefix}${dualTag}DROP: ${fare.destinationName.toUpperCase()}`;
        this.fareDwellEl.style.width = '100%';
      } else {
        this.hudInteractLabel.textContent = 'TO INTERACT';
        this.hudInteractProgressEl.style.width = '0%';
        this.fareTextEl.textContent =
          this.sessionMode === 'multiplayer'
            ? `${quotaPrefix}${fare.destinationName.toUpperCase()}`
            : `${quotaPrefix}${dualTag}PICKUP PASSENGER`;
        this.fareDwellEl.style.width = '0%';
      }
    });

    this.bus.on('driftChanged', ({ isDrifting, charge, tier, boostActive }) => {
      const pct = Math.min(100, charge);
      this.driftBarEl.style.width = `${pct.toFixed(1)}%`;
      this.driftBarEl.dataset.tier = boostActive ? 'boost' : String(tier);
      if (this.currentSkillId === 'accelerate') {
        this.driftStatusEl.textContent = boostActive ? 'NITRO ACTIVE' : 'NITRO GRIP READY';
      } else if (boostActive) {
        this.driftStatusEl.textContent = 'TURBO BOOST!';
      } else if (isDrifting) {
        this.driftStatusEl.textContent = tier === 2 ? 'SUPER CHARGE!' : tier === 1 ? 'BOOST READY' : 'DRIFTING...';
      } else {
        this.driftStatusEl.textContent = 'DRIFT READY';
      }
    });

    this.bus.on('driftCallout', ({ phase, points, combo, rankLabel, tier }) => {
      if (phase === 'clear') {
        if (performance.now() < this.driftCashLockUntil) return;
        this.driftCalloutEl.classList.add('hidden');
        this.driftCalloutEl.classList.remove('pop-rank', 'is-cashin');
        return;
      }

      window.clearTimeout(this.driftCashTimeout);
      if (phase !== 'cash_in') {
        this.driftCashLockUntil = 0;
        this.driftCalloutEl.classList.remove('is-cashin');
      }

      this.driftCalloutEl.classList.remove('hidden');
      this.driftCalloutEl.dataset.tier = String(tier);

      if (combo >= 2) {
        this.dcComboEl.textContent = `${combo}× COMBO`;
        this.dcComboEl.classList.remove('hidden');
      } else {
        this.dcComboEl.classList.add('hidden');
      }

      if (rankLabel) {
        this.dcRankEl.textContent = rankLabel;
        this.dcRankEl.classList.remove('hidden');
      } else {
        this.dcRankEl.classList.add('hidden');
      }

      this.dcPtsEl.textContent = `+${points.toLocaleString()}`;

      if (phase === 'rank_up') {
        this.driftCalloutEl.classList.remove('pop-rank');
        void this.driftCalloutEl.offsetWidth;
        this.driftCalloutEl.classList.add('pop-rank');
      } else if (phase === 'cash_in') {
        this.driftCalloutEl.classList.remove('pop-rank', 'is-cashin');
        void this.driftCalloutEl.offsetWidth;
        this.driftCalloutEl.classList.add('is-cashin');
        this.driftCashLockUntil = performance.now() + 1120;
        this.driftCashTimeout = window.setTimeout(() => {
          this.driftCalloutEl.classList.add('hidden');
          this.driftCalloutEl.classList.remove('is-cashin');
        }, 1150);
      }
    });

    this.bus.on('skillChanged', (skill: SkillHudState) => {
      this.currentSkillId = skill.skillId;
      this.currentSkillIsPassive = skill.isPassive;

      const isJammed = skill.disabledRemaining > 0;
      const isLive =
        !isJammed &&
        (skill.activeRemaining > 0 ||
          skill.highlight === 'active_toggle' ||
          skill.isAccelerating ||
          skill.targetingActive);
      const hasCharge = skill.charges > 0;
      const isZeroChargeCd =
        skill.maxCharges > 0 && !hasCharge && skill.cooldownRemaining > 0 && skill.activeRemaining <= 0;
      const isRechargingPartial =
        skill.maxCharges > 1 &&
        hasCharge &&
        skill.charges < skill.maxCharges &&
        skill.cooldownRemaining > 0;
      const passiveAlert = !isJammed && skill.isPassive && Boolean(skill.passiveAlert);

      const isGuardian = skill.skillId === 'guardian';
      const guardianReady = isGuardian && !isJammed && Boolean(skill.guardianDetonateReady);
      const isGuardianCharging = isGuardian && !isJammed && !guardianReady;

      this.hudSkillSlot.dataset.skill = skill.skillId;
      this.hudSkillSlot.dataset.kind = skill.kind;
      this.hudSkillSlot.title = skill.isPassive
        ? skill.skillId === 'accelerate'
          ? 'Accelerate (Passive · Hold Accel for Nitro Grip)'
          : `${skill.name} (Passive)`
        : isGuardian
          ? guardianReady
            ? 'Detonate Shield (E)'
            : 'Build >10 Shield to Detonate'
          : 'Activate Skill (E)';
      if (this.hudSkillImg.getAttribute('src') !== skill.icon) {
        this.hudSkillImg.src = skill.icon;
      }

      const showCharges = skill.maxCharges > 1;
      this.hudSkillChargesBadge.classList.toggle('hidden', !showCharges);
      if (showCharges) {
        this.hudSkillChargesBadge.textContent = String(skill.charges);
        this.hudSkillChargesBadge.classList.toggle('is-empty', skill.charges <= 0);
      }

      const rechargePct =
        isRechargingPartial && skill.maxCooldown > 0
          ? Math.max(0, Math.min(100, (1 - skill.cooldownRemaining / skill.maxCooldown) * 100))
          : 0;
      this.hudSkillRechargeBar.style.width = `${rechargePct.toFixed(1)}%`;

      let cdPct = 0;

      if (isJammed) {
        this.hudSkillBadge.textContent = `JAM ${skill.disabledRemaining.toFixed(1)}s`;
        this.hudSkillBadge.classList.remove('hidden', 'is-live', 'is-passive-badge', 'is-alert');
        this.hudSkillBadge.classList.add('is-jammed');
        cdPct = 100;
      } else if (skill.isPassive) {
        cdPct =
          isZeroChargeCd && skill.maxCooldown > 0
            ? Math.min(1, skill.cooldownRemaining / skill.maxCooldown) * 100
            : 0;
        this.hudSkillBadge.textContent = skill.passiveStatusText;
        this.hudSkillBadge.classList.remove('hidden', 'is-jammed');
        this.hudSkillBadge.classList.add('is-passive-badge');
        this.hudSkillBadge.classList.toggle('is-live', skill.activeRemaining > 0 || skill.isAccelerating);
        this.hudSkillBadge.classList.toggle('is-alert', passiveAlert);
      } else if (isGuardian) {
        if (skill.shield >= 25) {
          this.hudSkillBadge.textContent = 'FULL BLAST';
          this.hudSkillBadge.classList.remove('hidden', 'is-jammed', 'is-passive-badge', 'is-alert');
          this.hudSkillBadge.classList.add('is-live');
        } else if (guardianReady) {
          this.hudSkillBadge.textContent = 'DETONATE';
          this.hudSkillBadge.classList.remove('hidden', 'is-jammed', 'is-passive-badge', 'is-alert');
          this.hudSkillBadge.classList.add('is-live');
        } else {
          this.hudSkillBadge.textContent = `SHD ${Math.floor(skill.shield)}/25`;
          this.hudSkillBadge.classList.remove('hidden', 'is-live', 'is-jammed', 'is-passive-badge', 'is-alert');
          cdPct = Math.max(0, Math.min(100, (1 - Math.min(10, skill.shield) / 10) * 100));
        }
      } else if (skill.targetingActive) {
        this.hudSkillBadge.textContent = 'AIM';
        this.hudSkillBadge.classList.remove('hidden', 'is-jammed', 'is-passive-badge', 'is-alert');
        this.hudSkillBadge.classList.add('is-live');
      } else if (isLive) {
        this.hudSkillBadge.textContent =
          skill.skillId === 'tar' ? 'STOP' : `${skill.activeRemaining.toFixed(1)}s`;
        this.hudSkillBadge.classList.remove('hidden', 'is-jammed', 'is-passive-badge', 'is-alert');
        this.hudSkillBadge.classList.add('is-live');
      } else if (isZeroChargeCd) {
        this.hudSkillBadge.textContent = `${Math.ceil(skill.cooldownRemaining)}s`;
        this.hudSkillBadge.classList.remove('hidden', 'is-live', 'is-jammed', 'is-passive-badge', 'is-alert');
        cdPct =
          skill.maxCooldown > 0
            ? Math.min(1, skill.cooldownRemaining / skill.maxCooldown) * 100
            : 0;
      } else {
        this.hudSkillBadge.textContent = '';
        this.hudSkillBadge.classList.add('hidden');
        this.hudSkillBadge.classList.remove('is-live', 'is-jammed', 'is-passive-badge', 'is-alert');
      }

      this.hudSkillCdFill.style.height = `${cdPct.toFixed(1)}%`;

      this.hudSkillSlot.classList.toggle('is-passive', skill.isPassive);
      this.hudSkillSlot.classList.toggle('is-passive-alert', passiveAlert);
      this.hudSkillSlot.classList.toggle('is-jammed', isJammed);
      this.hudSkillSlot.classList.toggle('on-cooldown', isZeroChargeCd || isGuardianCharging);
      this.hudSkillSlot.classList.toggle('is-recharging', isRechargingPartial);
      this.hudSkillSlot.classList.toggle('is-active', isLive);
      this.hudSkillSlot.classList.toggle('hl-rammed-boost', !isJammed && skill.highlight === 'rammed_boost');
      this.hudSkillSlot.classList.toggle('hl-rammed-penalty', !isJammed && skill.highlight === 'rammed_penalty');

      // Bottom-center Gas Bar rendered strictly for Accelerate users
      const showGas = skill.skillId === 'accelerate';
      this.gasMeterEl.classList.toggle('hidden', !showGas);
      if (showGas) {
        const gasPct = Math.max(0, Math.min(100, skill.gasLevel * 100));
        this.gasBarEl.style.width = `${gasPct.toFixed(1)}%`;
        let gasState = 'ready';
        let gasLabel = '100%';
        if (isJammed) {
          gasState = 'jammed';
          gasLabel = 'JAM';
        } else if (skill.isAccelerating) {
          gasState = 'burning';
          gasLabel = 'BOOST';
        } else if (skill.gasLevel <= 0.005) {
          gasState = 'empty';
          gasLabel =
            skill.gasIdleRemaining > 0 ? `WAIT ${Math.ceil(skill.gasIdleRemaining)}s` : 'EMPTY';
        } else if (skill.gasLevel < 0.995 && skill.gasIdleRemaining > 0) {
          gasState = 'idle';
          gasLabel = `WAIT ${Math.ceil(skill.gasIdleRemaining)}s`;
        } else if (skill.gasLevel < 0.995) {
          gasState = 'recharging';
          gasLabel = `${Math.round(gasPct)}%`;
        }
        this.gasMeterEl.dataset.state = gasState;
        this.gasMeterEl.dataset.low =
          skill.gasLevel > 0.005 && skill.gasLevel <= 0.25 && !isJammed ? 'true' : 'false';
        this.gasPctEl.textContent = gasLabel;
      }

      this.touchController.updateSkillState(skill);
    });

    this.bus.on('itemChanged', (item: ItemHudState) => {
      const hasItem = Boolean(item.itemId && item.ammo > 0);
      const isArming = hasItem && item.armingRemaining > 0;
      this.hudItemSlot.dataset.item = hasItem && item.itemId ? item.itemId : '';
      this.hudItemSlot.classList.toggle('disabled', !hasItem);
      this.hudItemSlot.classList.toggle('has-item', hasItem);
      this.hudItemSlot.classList.toggle('is-arming', isArming);

      if (hasItem && item.itemId) {
        if (this.hudItemImg.getAttribute('src') !== item.icon) {
          this.hudItemImg.src = item.icon;
        }
        this.hudItemImg.classList.remove('hidden');
        this.hudItemEmpty.classList.add('hidden');
        this.hudItemCount.textContent = isArming
          ? `ARM ${item.armingRemaining.toFixed(1)}s`
          : `×${item.ammo}`;
        this.hudItemCount.classList.remove('hidden');
      } else {
        this.hudItemImg.classList.add('hidden');
        this.hudItemEmpty.classList.remove('hidden');
        this.hudItemCount.classList.add('hidden');
      }

      const showTollPass = item.tollPassRemaining > 0.05;
      this.tollPassMeterEl.classList.toggle('hidden', !showTollPass);
      if (showTollPass) {
        const frac = Math.max(0, Math.min(1, item.tollPassRemaining / Math.max(1, item.tollPassMax)));
        this.tollPassBarEl.style.width = `${(frac * 100).toFixed(1)}%`;
        this.tollPassTimeEl.textContent = `${item.tollPassRemaining.toFixed(1)}s`;
      }

      this.touchController.updateItemState(item);
    });

    this.bus.on('popup', ({ text, tone }) => {
      const el = document.createElement('div');
      el.className = `popup-msg ${tone}`;
      el.textContent = text;
      this.popupStackEl.appendChild(el);
      if (this.popupStackEl.children.length > 3) {
        this.popupStackEl.firstElementChild?.remove();
      }
      window.setTimeout(() => el.remove(), 1750);
    });

    this.bus.on('settingsChanged', (s) => this.applySettings(s));
  }

  private applySettings(s: GameSettings): void {
    this.currentSettings = s;
    const isMobile = s.platformMode === 'mobile';
    document.body.classList.toggle('platform-mobile', isMobile);
    document.body.classList.toggle('platform-pc', !isMobile);
    document.body.classList.toggle('mobile-scheme-buttons', isMobile && s.mobileControlScheme === 'buttons');

    this.hudMuteBtn.innerHTML = s.muted ? SVG_VOLUME_OFF : SVG_VOLUME_ON;
    this.muteToggleBtn.textContent = s.muted ? 'MUTED' : 'ON';
    this.shakeToggleBtn.textContent = s.reduceShake ? 'REDUCED' : 'FULL';
    this.showFps = s.showFps;
    this.fpsToggleBtn.textContent = s.showFps ? 'ON' : 'OFF';
    this.fpsToggleBtn.classList.toggle('active', s.showFps);
    this.syncTelemetryVisibility();

    this.landingSchemeWrap.classList.toggle('hidden', !isMobile);
    this.settingsSchemeBlock.classList.toggle('hidden', !isMobile);
    this.durationRowEl.classList.toggle('hidden', s.selectedMode !== 'survival');

    for (const [mode, btns] of this.platformBtns) {
      btns.forEach((b) => b.classList.toggle('active', mode === s.platformMode));
    }
    for (const [scheme, btns] of this.schemeBtns) {
      btns.forEach((b) => b.classList.toggle('active', scheme === s.mobileControlScheme));
    }
    for (const [mode, btn] of this.modeBtns) {
      btn.classList.toggle('active', mode === s.selectedMode);
    }
    for (const [sec, btn] of this.durationBtns) {
      btn.classList.toggle('active', sec === s.survivalDuration);
    }
    for (const [diff, btn] of this.difficultyBtns) {
      btn.classList.toggle('active', diff === s.soloDifficulty);
    }
    const soloSkill = isMpOnlySkill(s.selectedSkill) ? 'boom' : s.selectedSkill;
    for (const [skillId, btn] of this.skillSelectBtns) {
      btn.classList.toggle('active', skillId === soloSkill);
    }

    this.renderSkillCaption(soloSkill);
    if (this.sessionMode === 'solo') {
      this.modeBadgeEl.textContent =
        s.selectedMode === 'survival'
          ? `SURVIVAL ${s.survivalDuration / 60}M`
          : 'INFINITE';
    } else {
      this.modeBadgeEl.textContent = `MP · TARGET ${this.mpFareTarget} FARES`;
    }

    this.touchController.setScheme(s.mobileControlScheme);
    this.evaluateMobilePrompts();
  }

  setSessionMode(mode: SessionMode, fareTarget?: FareTarget): void {
    this.sessionMode = mode;
    if (fareTarget) {
      this.mpFareTarget = fareTarget;
    }
    const isMp = mode === 'multiplayer';
    document.body.classList.toggle('mp-session', isMp);

    if (isMp) {
      this.modeBadgeEl.textContent = `MP · TARGET ${this.mpFareTarget} FARES`;
      this.pauseKickerEl.textContent = 'MULTIPLAYER ROOM';
      this.pauseTitleEl.textContent = 'MENU (LIVE WORLD)';
      this.pauseRestartBtn.classList.add('hidden');
      this.pauseGuideBtn.classList.add('hidden');
      this.pauseSettingsBtn.classList.remove('hidden');
      this.pauseHomeBtn.textContent = 'LEAVE ROOM';
      this.heatStarsEl.classList.remove('hidden');
      this.farePillEl.classList.remove('hidden');
      this.hudItemSlot.classList.remove('hidden');
      this.hudInteractBtn.classList.remove('hidden');
      this.mpScoreboardEl.classList.remove('hidden');
      this.soloLivesEl.classList.add('hidden');
      this.mpRespawnBannerEl.classList.add('hidden');
      this.graceBannerEl.classList.add('hidden');
      this.extractionBannerEl.classList.add('hidden');
      this.perimeterBannerEl.classList.add('hidden');
      this.repairBannerEl.classList.add('hidden');
      this.bustedBannerEl.classList.add('hidden');
    } else {
      const s = this.currentSettings;
      this.modeBadgeEl.textContent =
        s?.selectedMode === 'survival'
          ? `SURVIVAL ${s.survivalDuration / 60}M`
          : 'INFINITE';
      this.pauseKickerEl.textContent = 'RUN PAUSED';
      this.pauseTitleEl.textContent = 'PULL OVER';
      this.pauseRestartBtn.classList.remove('hidden');
      this.pauseGuideBtn.classList.remove('hidden');
      this.pauseSettingsBtn.classList.add('hidden');
      this.pauseHomeBtn.textContent = 'BACK TO HOME';
      this.heatStarsEl.classList.remove('hidden');
      this.farePillEl.classList.remove('hidden');
      this.hudItemSlot.classList.remove('hidden');
      this.hudInteractBtn.classList.remove('hidden');
      this.mpScoreboardEl.classList.add('hidden');
      this.mpScoreboardEl.innerHTML = '';
      this.mpRespawnBannerEl.classList.add('hidden');
    }
    this.syncTelemetryVisibility();
  }

  private syncTelemetryVisibility(): void {
    const showPing = this.sessionMode === 'multiplayer';
    const showFps = this.showFps;
    this.hudTelPingEl.classList.toggle('hidden', !showPing);
    this.hudTelFpsEl.classList.toggle('hidden', !showFps);
    this.hudTelemetryEl.classList.toggle('hidden', !showPing && !showFps);
  }

  updatePing(snapshot: PingSnapshot): void {
    let text = 'WAKING...';
    let tone: 'good' | 'warn' | 'bad' = 'warn';

    if (snapshot.status === 'online') {
      const ms = snapshot.emaMs ?? snapshot.rttMs ?? 0;
      text = `PING ${ms}ms`;
      tone = ms < 80 ? 'good' : ms < 180 ? 'warn' : 'bad';
    } else if (snapshot.status === 'offline') {
      text = 'OFFLINE';
      tone = 'bad';
    }

    for (const el of [this.mpEntryPingEl, this.mpLobbyPingEl, this.hudTelPingEl]) {
      el.textContent = text;
      el.dataset.tone = tone;
    }
  }

  updateFps(fps: number): void {
    if (!this.showFps) return;
    this.hudTelFpsEl.textContent = `FPS ${Math.round(fps)}`;
  }

  renderMpScoreboard(
    players: PlayerRaceState[],
    localPlayerId: string | null,
    fareTarget: number,
  ): void {
    this.mpScoreboardEl.innerHTML = '';
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const color = getColorOption(p.colorId);
      const row = document.createElement('div');
      row.className = 'mp-sb-row';
      if (p.id === localPlayerId) row.classList.add('is-you');
      if (i === 0 && p.faresDone > 0) row.classList.add('is-leader');
      if (p.respawning) row.classList.add('is-down');

      const dot = document.createElement('span');
      dot.className = 'mp-sb-dot';
      dot.style.backgroundColor = color.cssHex;

      const nameEl = document.createElement('span');
      nameEl.className = 'mp-sb-name';
      nameEl.textContent = p.id === localPlayerId ? `${p.name} (YOU)` : p.name;

      const badge = document.createElement('span');
      badge.className = 'mp-sb-carry';
      if (p.respawning) {
        badge.textContent = '✕';
        badge.classList.add('down');
      } else if (p.hasPassenger) {
        badge.textContent = '●';
        badge.classList.add('busy');
      }

      const deathsEl = document.createElement('span');
      const dCount = p.deathsTowardPenalty ?? 0;
      deathsEl.className = `mp-sb-deaths${dCount >= 2 ? ' is-warn' : ''}`;
      deathsEl.title = 'Deaths toward -1 fare penalty (every 3 deaths)';
      deathsEl.textContent = `☠${dCount}/3`;

      const countEl = document.createElement('strong');
      countEl.className = 'mp-sb-fares';
      countEl.textContent = `${p.faresDone}/${fareTarget}`;

      row.append(dot, nameEl, badge, deathsEl, countEl);
      this.mpScoreboardEl.appendChild(row);
    }
  }

  setMpRespawnBanner(active: boolean, reasonLabel = 'WRECKED', secondsLeft = 0): void {
    this.mpRespawnBannerEl.classList.toggle('hidden', !active);
    if (active) {
      this.mpRespawnBannerEl.textContent = `${reasonLabel} — RESPAWNING IN ${secondsLeft.toFixed(1)}s`;
    }
  }

  updateSoloLives(remaining: number, maxLives: number): void {
    if (this.sessionMode === 'multiplayer') {
      this.soloLivesEl.classList.add('hidden');
      return;
    }
    this.soloLivesEl.classList.remove('hidden');
    const total = Math.max(1, maxLives);
    const left = Math.max(0, Math.min(total, remaining));
    let hearts = '';
    for (let i = 0; i < total; i++) {
      hearts += `<span class="life-heart${i < left ? '' : ' is-lost'}">♥</span>`;
    }
    this.soloLivesEl.innerHTML = `<span class="lives-lbl">LIVES</span>${hearts}`;
  }

  setMpEntryState(opts: {
    defaultName?: string;
    prefillCode?: string;
    connecting?: boolean;
    error?: string | null;
  }): void {
    if (opts.defaultName !== undefined && this.mpNameInput.value.trim() === '') {
      this.mpNameInput.value = opts.defaultName;
    }
    if (opts.prefillCode !== undefined) {
      this.mpCodeInput.value = opts.prefillCode.toUpperCase().slice(0, 4);
    }
    const busy = Boolean(opts.connecting);
    this.mpHostBtn.disabled = busy;
    this.mpJoinBtn.disabled = busy;
    this.mpEntryStatusEl.classList.toggle('hidden', !busy);

    const err = opts.error?.trim() ?? '';
    this.mpEntryErrorEl.textContent = err;
    this.mpEntryErrorEl.classList.toggle('hidden', err.length === 0);
  }

  renderMpLobby(
    room: RoomSnapshot,
    localPlayerId: string | null,
    notice?: string | null,
  ): void {
    this.mpLobbyCodeEl.textContent = room.code;
    this.mpLobbyCountEl.textContent = `${room.players.length} / 4`;

    const isHost = localPlayerId !== null && room.hostId === localPlayerId;
    const localMember = room.players.find((p) => p.id === localPlayerId) ?? null;

    if (localMember && document.activeElement !== this.mpLobbyNameInput) {
      this.mpLobbyNameInput.value = localMember.name;
    }

    this.mpLobbyRosterEl.innerHTML = '';
    for (const player of room.players) {
      const color = getColorOption(player.colorId);
      const row = document.createElement('div');
      row.className = 'mp-roster-row';
      if (player.id === localPlayerId) row.classList.add('is-you');

      const left = document.createElement('div');
      left.className = 'mp-roster-left';

      const chip = document.createElement('span');
      chip.className = 'mp-roster-color';
      chip.style.backgroundColor = color.cssHex;

      const nameEl = document.createElement('strong');
      nameEl.className = 'mp-roster-name';
      nameEl.textContent = player.name;

      left.append(chip, nameEl);

      if (player.id === localPlayerId) {
        const youBadge = document.createElement('span');
        youBadge.className = 'mp-tag mp-tag-you';
        youBadge.textContent = 'YOU';
        left.appendChild(youBadge);
      }
      if (player.id === room.hostId) {
        const hostBadge = document.createElement('span');
        hostBadge.className = 'mp-tag mp-tag-host';
        hostBadge.textContent = 'HOST';
        left.appendChild(hostBadge);
      }

      const right = document.createElement('div');
      right.className = 'mp-roster-right';

      const skillBadge = document.createElement('span');
      skillBadge.className = 'mp-tag mp-tag-skill';
      skillBadge.textContent = SKILLS_CATALOG[player.skillId]?.name ?? player.skillId;

      const statusBadge = document.createElement('span');
      if (player.id === room.hostId) {
        statusBadge.className = 'mp-tag mp-tag-ready';
        statusBadge.textContent = 'HOST READY';
      } else {
        statusBadge.className = player.ready ? 'mp-tag mp-tag-ready' : 'mp-tag mp-tag-wait';
        statusBadge.textContent = player.ready ? 'READY' : 'WAITING';
      }

      right.append(skillBadge, statusBadge);
      row.append(left, right);
      this.mpLobbyRosterEl.appendChild(row);
    }

    for (const [colorId, btn] of this.mpColorBtns) {
      btn.classList.toggle('active', localMember?.colorId === colorId);
    }
    for (const [skillId, btn] of this.mpSkillBtns) {
      btn.classList.toggle('active', localMember?.skillId === skillId);
    }
    this.renderMpSkillCaption(localMember?.skillId ?? 'boom');
    for (const [fare, btn] of this.mpFareBtns) {
      btn.classList.toggle('active', room.fareTarget === fare);
    }

    this.mpFareHostWrapEl.classList.toggle('hidden', !isHost);
    this.mpFareReadonlyEl.classList.toggle('hidden', isHost);
    this.mpFareReadonlyEl.textContent = `TARGET: ${room.fareTarget} FARES (HOST SETS)`;

    this.mpReadyBtn.classList.toggle('hidden', isHost);
    this.mpStartBtn.classList.toggle('hidden', !isHost);

    if (isHost) {
      const hasEnoughPlayers = room.players.length >= 2;
      const allGuestsReady = room.players.every((p) => p.id === room.hostId || p.ready);
      const canStart = hasEnoughPlayers && allGuestsReady;
      this.mpStartBtn.disabled = !canStart;
      if (!hasEnoughPlayers) {
        this.mpLobbyHintEl.textContent = 'Share the room code or invite link — need at least 2 riders to start.';
      } else if (!allGuestsReady) {
        this.mpLobbyHintEl.textContent = 'Waiting for all guests to click READY UP.';
      } else {
        this.mpLobbyHintEl.textContent = `All ${room.players.length} riders ready! Click START MATCH to drop in.`;
      }
    } else {
      const ready = Boolean(localMember?.ready);
      this.mpReadyBtn.textContent = ready ? 'CANCEL READY' : 'READY UP';
      this.mpReadyBtn.classList.toggle('t-btn-jade', !ready);
      this.mpLobbyHintEl.textContent = ready
        ? 'You are ready! Waiting for the host to launch.'
        : 'Pick your paint & skill, then press READY UP.';
    }

    const note = notice?.trim() ?? '';
    this.mpLobbyNoticeEl.textContent = note;
    this.mpLobbyNoticeEl.classList.toggle('hidden', note.length === 0);
  }

  syncRemoteNameplates(plates: RemoteNameplateData[]): void {
    const activeIds = new Set<string>();
    for (const plate of plates) {
      activeIds.add(plate.id);
      let el = this.nameplatePool.get(plate.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'mp-nameplate';
        const dot = document.createElement('span');
        dot.className = 'mp-np-dot';
        const text = document.createElement('span');
        text.className = 'mp-np-name';
        el.append(dot, text);
        this.mpNameplateLayerEl.appendChild(el);
        this.nameplatePool.set(plate.id, el);
      }

      const dot = el.firstElementChild as HTMLElement;
      const nameEl = el.lastElementChild as HTMLElement;
      dot.style.backgroundColor = plate.colorCss;
      if (nameEl.textContent !== plate.name) {
        nameEl.textContent = plate.name;
      }
      el.style.transform = `translate3d(${Math.round(plate.x)}px, ${Math.round(plate.y)}px, 0) translate(-50%, -100%)`;
      el.style.opacity = plate.distance > 110 ? '0.68' : '1';
    }

    for (const [id, el] of this.nameplatePool) {
      if (!activeIds.has(id)) {
        el.remove();
        this.nameplatePool.delete(id);
      }
    }
  }

  getTouchInput(): TouchInputSnapshot {
    if (this.mobileGateOpen || this.tutorialOpen || this.patchNotesOpen || this.soloStatsOpen) {
      return { throttle: 0, brake: 0, steer: 0, drift: false, lookBack: false, accelHeld: false };
    }
    return this.touchController.sample();
  }

  resetScoreDisplay(): void {
    this.displayedScore = 0;
    this.targetScore = 0;
    this.scoreValEl.textContent = '0';
  }

  setGameState(state: GameState, stats?: GameSummaryStats): void {
    this.currentState = state;
    this.landingEl.classList.toggle('hidden', state !== 'landing');
    this.setupEl.classList.toggle('hidden', state !== 'setup');
    this.mpEntryEl.classList.toggle('hidden', state !== 'mp_entry');
    this.mpLobbyEl.classList.toggle('hidden', state !== 'mp_lobby');
    this.guideEl.classList.toggle('hidden', state !== 'guide');
    this.settingsEl.classList.toggle('hidden', state !== 'settings');
    this.pauseEl.classList.toggle('hidden', state !== 'paused');
    this.gameOverEl.classList.toggle('hidden', state !== 'gameover');

    const inRun = state === 'playing' || state === 'paused';
    this.hudEl.classList.toggle('hidden', !inRun);
    this.copHpLayerEl.classList.toggle('hidden', state !== 'playing');
    this.mpNameplateLayerEl.classList.toggle('hidden', !inRun || this.sessionMode !== 'multiplayer');
    this.floatingLayerEl.classList.toggle('hidden', !inRun);

    if (this.tutorialOpen && (state === 'gameover' || (state !== 'landing' && state !== 'playing'))) {
      this.actions.onCloseTutorial();
    }
    if (state !== 'landing') {
      if (this.patchNotesOpen) {
        this.actions.onClosePatchNotes();
      }
      if (this.soloStatsOpen) {
        this.actions.onCloseSoloStats();
      }
    }

    this.evaluateMobilePrompts();

    if (state !== 'playing') {
      this.closeFullMap();
      this.rearViewBtn.classList.remove('active');
      window.clearTimeout(this.driftCashTimeout);
      this.driftCashLockUntil = 0;
      this.driftCalloutEl.classList.add('hidden');
      this.driftCalloutEl.classList.remove('pop-rank', 'is-cashin');
    }

    if (this.sessionMode !== 'multiplayer' || !inRun) {
      this.syncRemoteNameplates([]);
    }

    if (state === 'gameover' && stats) {
      this.renderGameOver(stats);
    }
  }

  spawnFloatingNumber(
    screenX: number,
    screenY: number,
    text: string,
    kind: 'damage' | 'heal' | 'hit_cop' | 'score',
  ): void {
    const el = document.createElement('div');
    el.className = `floating-num fn-${kind}`;
    el.textContent = text;
    el.style.left = `${Math.round(screenX)}px`;
    el.style.top = `${Math.round(screenY)}px`;
    this.floatingLayerEl.appendChild(el);
    window.setTimeout(() => el.remove(), 880);
  }

  syncCopHealthBars(bars: CopHpBarData[]): void {
    const activeIds = new Set<number>();
    for (const b of bars) {
      activeIds.add(b.id);
      let el = this.copBarPool.get(b.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'cop-hp-bar';
        el.innerHTML = '<div class="cop-hp-fill"></div>';
        this.copHpLayerEl.appendChild(el);
        this.copBarPool.set(b.id, el);
      }
      el.style.transform = `translate3d(${Math.round(b.x)}px, ${Math.round(b.y)}px, 0)`;
      el.classList.toggle('stunned', b.stunned);
      const fill = el.firstElementChild as HTMLElement;
      fill.style.width = `${Math.max(0, Math.min(100, b.pct * 100)).toFixed(0)}%`;
    }

    for (const [id, el] of this.copBarPool) {
      if (!activeIds.has(id)) {
        el.remove();
        this.copBarPool.delete(id);
      }
    }
  }

  private renderGameOver(stats: GameSummaryStats): void {
    const kicker = this.q('#go-kicker');
    const headline = this.q('#go-headline');
    const sub = this.q('#go-sub');
    const grid = this.q('#go-stats');

    const mm = String(Math.floor(stats.survivalTime / 60)).padStart(2, '0');
    const ss = String(Math.floor(stats.survivalTime % 60)).padStart(2, '0');

    if (stats.isMultiplayer && stats.mpStandings) {
      const targetFares = stats.mpTargetFares ?? this.mpFareTarget;
      const isWinner =
        Boolean(stats.mpLocalPlayerId) && stats.mpWinnerId === stats.mpLocalPlayerId;
      const winner = stats.mpStandings.find((s) => s.id === stats.mpWinnerId);
      const winnerName = winner?.name ?? 'RIDER';

      kicker.textContent =
        stats.mpReason === 'opponents_left'
          ? `FORFEIT WIN · TARGET ${targetFares} FARES`
          : `RACE COMPLETE · TARGET ${targetFares} FARES`;
      headline.textContent = isWinner ? 'YOU WIN!' : `${winnerName.toUpperCase()} WINS!`;
      headline.className = isWinner ? 'go-headline win' : 'go-headline lose';
      sub.textContent =
        stats.mpReason === 'opponents_left'
          ? 'All rivals disconnected or left the room.'
          : `${winnerName} hit ${targetFares} completed fares first.`;

      this.goMpStandingsEl.innerHTML = '';
      this.goMpStandingsEl.classList.remove('hidden');
      for (const s of stats.mpStandings) {
        const color = getColorOption(s.colorId);
        const row = document.createElement('div');
        row.className = 'mp-standing-row';
        if (s.id === stats.mpLocalPlayerId) row.classList.add('is-you');
        if (s.id === stats.mpWinnerId) row.classList.add('is-winner');

        const rank = document.createElement('span');
        rank.className = 'mp-st-rank';
        rank.textContent = `#${s.rank}`;

        const chip = document.createElement('span');
        chip.className = 'mp-roster-color';
        chip.style.backgroundColor = color.cssHex;

        const name = document.createElement('strong');
        name.className = 'mp-st-name';
        name.textContent = s.name;

        row.append(rank, chip, name);

        if (s.id === stats.mpLocalPlayerId) {
          const youTag = document.createElement('span');
          youTag.className = 'mp-tag mp-tag-you';
          youTag.textContent = 'YOU';
          row.appendChild(youTag);
        }
        if (!s.connected) {
          const dcTag = document.createElement('span');
          dcTag.className = 'mp-tag';
          dcTag.textContent = 'LEFT';
          row.appendChild(dcTag);
        }

        const fares = document.createElement('span');
        fares.className = 'mp-st-fares';
        fares.textContent = `${s.faresDone}/${targetFares} FARES`;

        const pts = document.createElement('strong');
        pts.className = 'mp-st-score';
        pts.textContent = `${Math.floor(s.score).toLocaleString()} PTS`;

        row.append(fares, pts);
        this.goMpStandingsEl.appendChild(row);
      }

      grid.innerHTML = `
        <div class="stat-cell"><span>YOUR SCORE</span><strong>${Math.floor(stats.score).toLocaleString()}</strong></div>
        <div class="stat-cell"><span>MATCH TIME</span><strong>${mm}:${ss}</strong></div>
        <div class="stat-cell"><span>YOUR FARES</span><strong>${stats.faresDone}/${targetFares}</strong></div>
        <div class="stat-cell"><span>BEST DRIFT</span><strong>+${Math.floor(stats.bestDrift)}</strong></div>
      `;

      this.goRetryBtn.textContent = 'BACK TO LOBBY';
      this.goHomeBtn.textContent = 'LEAVE ROOM';
      return;
    }

    this.goMpStandingsEl.innerHTML = '';
    this.goMpStandingsEl.classList.add('hidden');
    this.goRetryBtn.textContent = 'PLAY AGAIN';
    this.goHomeBtn.textContent = 'BACK TO HOME';

    if (stats.reason === 'survived') {
      kicker.textContent = 'EXTRACTION COMPLETE';
      headline.textContent = 'SURVIVED!';
      headline.className = 'go-headline win';
      sub.textContent = 'You met your fare quota and reached the Golden Pagoda.';
    } else if (stats.reason === 'quota_missed') {
      kicker.textContent = 'QUOTA SHORTFALL';
      headline.textContent = 'TIME UP!';
      headline.className = 'go-headline lose';
      sub.textContent = 'You missed the Survival fare quota before the clock expired.';
    } else if (stats.reason === 'out_of_bounds') {
      kicker.textContent = 'CURFEW BREACH';
      headline.textContent = 'PERIMETER BUSTED!';
      headline.className = 'go-headline lose';
      sub.textContent = 'Patrol units sealed off the outer perimeter fence.';
    } else if (stats.reason === 'wrecked') {
      kicker.textContent = 'TOTALED FRAME';
      headline.textContent = 'WRECKED!';
      headline.className = 'go-headline lose';
      sub.textContent = 'Visit the SW Repair Garage or collect Laphet Yay cups to mend HP.';
    } else {
      kicker.textContent = 'PURSUIT ENDED';
      headline.textContent = 'BUSTED!';
      headline.className = 'go-headline lose';
      sub.textContent = 'Surrounded! Use Drift Boosts, Skills, or Road Items to break free.';
    }

    const fareVal =
      stats.faresRequired > 0
        ? `${stats.faresDone}/${stats.faresRequired}`
        : `${stats.faresDone}`;

    grid.innerHTML = `
      <div class="stat-cell"><span>FINAL SCORE</span><strong>${Math.floor(stats.score).toLocaleString()}</strong></div>
      <div class="stat-cell"><span>RUN TIME</span><strong>${mm}:${ss}</strong></div>
      <div class="stat-cell"><span>FARES</span><strong>${fareVal}</strong></div>
      <div class="stat-cell"><span>BEST DRIFT</span><strong>+${Math.floor(stats.bestDrift)}</strong></div>
      <div class="stat-cell"><span>COPS WRECKED / JUKED</span><strong>${stats.copsJuked}</strong></div>
      <div class="stat-cell"><span>PEAK HEAT</span><strong>LVL ${stats.peakHeat}</strong></div>
    `;
  }

  clearTransientHolds(): void {
    this.touchController.reset();
    this.activeMapPointers.clear();
    this.didMapDrag = false;
    this.wasPinching = false;
    this.pinchPrevDist = 0;
    this.fullMapCanvas.classList.remove('is-dragging');
  }

  isFullMapOpen(): boolean {
    return this.fullMapOpen;
  }

  isRoadBlockerTargetMode(): boolean {
    return (
      this.fullMapOpen &&
      (this.fullMapMode === 'road_blocker' || this.fullMapMode === 'tar_bomb')
    );
  }

  openFullMapForRoadBlocker(): void {
    if (this.currentState !== 'playing') return;
    this.fullMapOpen = true;
    this.fullMapMode = 'road_blocker';
    this.mapZoom = 2.2;
    this.mapCenterX = this.lastPlayerX;
    this.mapCenterZ = this.lastPlayerZ;
    this.clampMapCamera();
    this.fullMapOpenedAt = performance.now();
    this.overlayBackdropPointerDown = false;
    this.activeMapPointers.clear();
    this.didMapDrag = false;
    this.wasPinching = false;
    this.lastTapAt = 0;
    this.fullMapCanvas.classList.remove('is-dragging');
    this.pendingBlocker = null;
    this.hoverBlocker = null;
    this.pendingTarBomb = null;
    this.hoverTarBomb = null;
    this.fullMapConfirmBtn.textContent = 'PLACE BARRIER [SPACE]';
    this.fullMapConfirmBtn.disabled = true;
    this.fullMapHintEl.textContent = 'DOUBLE-TAP ROAD TO PLACE · SPACE CONFIRM · DRAG/ZOOM';
    this.fullMapWarnEl.classList.add('hidden');
    window.clearTimeout(this.fullMapWarnTimeout);
    this.fullMapConfirmBarEl.classList.remove('hidden');
    this.fullMapOverlayEl.classList.add('is-target-mode');
    this.fullMapOverlayEl.classList.remove('hidden');
  }

  openFullMapForTarBomb(): void {
    if (this.currentState !== 'playing') return;
    this.fullMapOpen = true;
    this.fullMapMode = 'tar_bomb';
    this.mapZoom = 2.0;
    this.mapCenterX = this.lastPlayerX;
    this.mapCenterZ = this.lastPlayerZ;
    this.clampMapCamera();
    this.fullMapOpenedAt = performance.now();
    this.overlayBackdropPointerDown = false;
    this.activeMapPointers.clear();
    this.didMapDrag = false;
    this.wasPinching = false;
    this.lastTapAt = 0;
    this.fullMapCanvas.classList.remove('is-dragging');
    this.pendingBlocker = null;
    this.hoverBlocker = null;
    this.pendingTarBomb = null;
    this.hoverTarBomb = null;
    this.fullMapConfirmBtn.textContent = 'DROP TAR-BOMB [SPACE]';
    this.fullMapConfirmBtn.disabled = true;
    this.fullMapHintEl.textContent = 'DOUBLE-TAP TARGET FOR TAR-BOMB (10m) · SPACE CONFIRM · DRAG/ZOOM';
    this.fullMapWarnEl.classList.add('hidden');
    window.clearTimeout(this.fullMapWarnTimeout);
    this.fullMapConfirmBarEl.classList.remove('hidden');
    this.fullMapOverlayEl.classList.add('is-target-mode');
    this.fullMapOverlayEl.classList.remove('hidden');
  }

  confirmPendingRoadBlocker(): boolean {
    if (!this.isRoadBlockerTargetMode()) return false;
    if (this.fullMapMode === 'tar_bomb') {
      if (!this.pendingTarBomb) {
        this.showFullMapWarning('TAP A TARGET ON THE MAP FIRST');
        return false;
      }
      const target = this.pendingTarBomb;
      this.closeFullMap();
      this.actions.onConfirmTarBomb(target.x, target.z);
      return true;
    }
    if (!this.pendingBlocker) {
      this.showFullMapWarning('SELECT A ROAD SEGMENT FIRST');
      return false;
    }
    const placement = this.pendingBlocker;
    this.closeFullMap();
    this.actions.onConfirmRoadBlocker(placement.x, placement.z, placement.spanAxis);
    return true;
  }

  cancelRoadBlockerTargetMode(): void {
    if (!this.isRoadBlockerTargetMode()) return;
    this.closeFullMap();
    this.actions.onCancelRoadBlocker();
  }

  private showFullMapWarning(msg: string): void {
    this.fullMapWarnEl.textContent = msg;
    this.fullMapWarnEl.classList.remove('hidden');
    window.clearTimeout(this.fullMapWarnTimeout);
    this.fullMapWarnTimeout = window.setTimeout(() => {
      this.fullMapWarnEl.classList.add('hidden');
    }, 1800);
  }

  toggleFullMap(): void {
    if (this.currentState !== 'playing') return;
    if (this.isRoadBlockerTargetMode()) {
      this.cancelRoadBlockerTargetMode();
      return;
    }
    if (this.fullMapOpen) {
      this.closeFullMap();
    } else {
      this.fullMapOpen = true;
      this.fullMapMode = 'view';
      this.mapZoom = 1;
      this.mapCenterX = 0;
      this.mapCenterZ = 0;
      this.fullMapOpenedAt = performance.now();
      this.overlayBackdropPointerDown = false;
      this.activeMapPointers.clear();
      this.didMapDrag = false;
      this.wasPinching = false;
      this.lastTapAt = 0;
      this.fullMapCanvas.classList.remove('is-dragging');
      this.fullMapHintEl.textContent = 'SCROLL / PINCH ZOOM · DRAG TO PAN · M / ESC TO CLOSE';
      this.fullMapConfirmBarEl.classList.add('hidden');
      this.fullMapWarnEl.classList.add('hidden');
      this.fullMapOverlayEl.classList.remove('is-target-mode', 'hidden');
    }
  }

  closeFullMap(): void {
    if (!this.fullMapOpen) return;
    this.fullMapOpen = false;
    this.fullMapMode = 'view';
    this.activeMapPointers.clear();
    this.didMapDrag = false;
    this.wasPinching = false;
    this.overlayBackdropPointerDown = false;
    this.fullMapCanvas.classList.remove('is-dragging');
    this.pendingBlocker = null;
    this.hoverBlocker = null;
    this.pendingTarBomb = null;
    this.hoverTarBomb = null;
    this.fullMapConfirmBtn.textContent = 'PLACE BARRIER [SPACE]';
    this.fullMapConfirmBtn.disabled = true;
    window.clearTimeout(this.fullMapWarnTimeout);
    this.fullMapWarnEl.classList.add('hidden');
    this.fullMapConfirmBarEl.classList.add('hidden');
    this.fullMapHintEl.textContent = 'SCROLL / PINCH ZOOM · DRAG TO PAN · M / ESC TO CLOSE';
    this.fullMapOverlayEl.classList.remove('is-target-mode');
    this.fullMapOverlayEl.classList.add('hidden');
  }

  private clampMapCamera(): void {
    this.mapZoom = Math.max(1, Math.min(3.2, this.mapZoom));
    const halfSpan = WORLD_HALF_SIZE / this.mapZoom;
    const maxCenter = Math.max(0, WORLD_HALF_SIZE - halfSpan);
    this.mapCenterX = Math.max(-maxCenter, Math.min(maxCenter, this.mapCenterX));
    this.mapCenterZ = Math.max(-maxCenter, Math.min(maxCenter, this.mapCenterZ));
  }

  private zoomMapAtCanvasPoint(cx: number, cy: number, nextZoom: number): void {
    const before = this.fullMapToWorld(cx, cy);
    const pad = UIManager.FULL_MAP_PAD;
    const inner = this.fullMapCanvas.width - pad * 2;
    this.mapZoom = Math.max(1, Math.min(3.2, nextZoom));
    const newSpan = (WORLD_HALF_SIZE * 2) / this.mapZoom;
    const fracX = (cx - pad) / inner - 0.5;
    const fracY = (cy - pad) / inner - 0.5;
    this.mapCenterX = before.x - fracX * newSpan;
    this.mapCenterZ = before.z - fracY * newSpan;
    this.clampMapCamera();
  }

  /** Converts world (x, z) coordinates to north-up full-map canvas pixel coordinates. */
  worldToFullMap(wx: number, wz: number): { x: number; y: number } {
    const pad = UIManager.FULL_MAP_PAD;
    const inner = this.fullMapCanvas.width - pad * 2;
    const halfSpan = WORLD_HALF_SIZE / this.mapZoom;
    const span = halfSpan * 2;
    return {
      x: pad + ((wx - this.mapCenterX + halfSpan) / span) * inner,
      y: pad + ((wz - this.mapCenterZ + halfSpan) / span) * inner,
    };
  }

  /** Converts north-up full-map canvas pixel coordinates back to world (x, z) coordinates. */
  fullMapToWorld(cx: number, cy: number): { x: number; z: number } {
    const pad = UIManager.FULL_MAP_PAD;
    const inner = this.fullMapCanvas.width - pad * 2;
    const halfSpan = WORLD_HALF_SIZE / this.mapZoom;
    const span = halfSpan * 2;
    return {
      x: ((cx - pad) / inner) * span - halfSpan + this.mapCenterX,
      z: ((cy - pad) / inner) * span - halfSpan + this.mapCenterZ,
    };
  }

  private drawBadgeCircle(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    bg: string,
    border: string,
    label: string,
    textColor: string,
    r = 7.2,
  ): void {
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.font = `900 ${r >= 9 ? 11 : r >= 7 ? 9 : 8}px "Trebuchet MS", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y + 0.6);
  }

  private drawPersonPin(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r = 8,
    isDropped = false,
  ): void {
    ctx.fillStyle = isDropped ? '#f97316' : '#e5a93b';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#090706';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    const s = r / 8;
    ctx.fillStyle = '#090706';
    ctx.beginPath();
    ctx.arc(x, y - 2.3 * s, 2.0 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y + 4.4 * s, 3.6 * s, Math.PI, 0);
    ctx.fill();
  }

  private drawFlagPin(ctx: CanvasRenderingContext2D, x: number, y: number, r = 8): void {
    ctx.fillStyle = '#2a9d6f';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f3e9d2';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const s = r / 8;
    ctx.strokeStyle = '#090706';
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath();
    ctx.moveTo(x - 2.2 * s, y + 4 * s);
    ctx.lineTo(x - 2.2 * s, y - 4 * s);
    ctx.stroke();
    ctx.fillStyle = '#f3e9d2';
    ctx.beginPath();
    ctx.moveTo(x - 1.8 * s, y - 4 * s);
    ctx.lineTo(x + 4.0 * s, y - 1.5 * s);
    ctx.lineTo(x - 1.8 * s, y + 1.0 * s);
    ctx.closePath();
    ctx.fill();
  }

  private drawLandmarkBadge(
    ctx: CanvasRenderingContext2D,
    kind: TownWorld['landmarks'][number]['kind'],
    lx: number,
    ly: number,
    scaleFactor = 1,
  ): void {
    switch (kind) {
      case 'police_station':
        this.drawBadgeCircle(ctx, lx, ly, '#2563eb', '#f3e9d2', 'P', '#ffffff', 7.2 * scaleFactor);
        break;
      case 'tea_shop':
        this.drawBadgeCircle(ctx, lx, ly, '#16a34a', '#f3e9d2', 'T', '#ffffff', 7.2 * scaleFactor);
        break;
      case 'repair_shop':
        this.drawBadgeCircle(ctx, lx, ly, '#0d9488', '#f3e9d2', 'R', '#ffffff', 7.2 * scaleFactor);
        break;
      case 'drift_field': {
        const halfBox = 11 * scaleFactor;
        ctx.strokeStyle = '#e5a93b';
        ctx.lineWidth = 1.4;
        ctx.strokeRect(lx - halfBox, ly - halfBox, halfBox * 2, halfBox * 2);
        this.drawBadgeCircle(ctx, lx, ly, '#d97706', '#090706', 'D', '#090706', 6.4 * scaleFactor);
        break;
      }
      case 'pagoda':
        this.drawBadgeCircle(ctx, lx, ly, '#e5a93b', '#090706', '★', '#090706', 8.2 * scaleFactor);
        break;
      case 'supermarket':
        this.drawBadgeCircle(ctx, lx, ly, '#ea580c', '#f3e9d2', 'M', '#ffffff', 6.4 * scaleFactor);
        break;
      case 'monument':
        this.drawBadgeCircle(ctx, lx, ly, '#7c3aed', '#f3e9d2', 'H', '#ffffff', 6.4 * scaleFactor);
        break;
      case 'park':
        this.drawBadgeCircle(ctx, lx, ly, '#15803d', '#f3e9d2', 'K', '#ffffff', 6.4 * scaleFactor);
        break;
    }
  }

  updateLiveWidgets(
    speedMs: number,
    clockSeconds: number,
    rollAngle: number,
    playerX: number,
    playerZ: number,
    playerYaw: number,
    hasPassenger: boolean,
    world: TownWorld,
    cops: PoliceUnit[],
    activeObjective: RadarObjectiveMarker | RadarObjectiveMarker[] | null,
    rivals: RivalRadarMarker[] = [],
    totalRiders?: number,
    crates: CrateRadarMarker[] = [],
  ): void {
    this.lastPlayerX = playerX;
    this.lastPlayerZ = playerZ;
    this.displayedScore += (this.targetScore - this.displayedScore) * 0.22;
    this.scoreValEl.textContent = Math.round(this.displayedScore).toLocaleString();

    const m = Math.floor(Math.max(0, clockSeconds) / 60);
    const s = Math.floor(Math.max(0, clockSeconds) % 60);
    this.timeValEl.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    this.timeValEl.classList.toggle(
      'urgent',
      this.sessionMode === 'solo' &&
        this.currentSettings?.selectedMode === 'survival' &&
        clockSeconds <= 15 &&
        clockSeconds > 0,
    );

    const kmh = Math.round(Math.abs(speedMs) * 3.6);
    this.speedNumEl.textContent = String(kmh);

    const leanDeg = Math.round((rollAngle * 180) / Math.PI);
    const riderCount = totalRiders ?? rivals.length + 1;
    this.balanceSubEl.textContent = hasPassenger
      ? `PASSENGER ON BOARD (${leanDeg >= 0 ? '+' : ''}${leanDeg}°)`
      : this.sessionMode === 'multiplayer'
        ? `FIRST TO ${this.mpFareTarget} FARES (${riderCount} ${riderCount === 1 ? 'RIDER' : 'RIDERS'})`
        : 'EMPTY SIDECAR';

    const objectiveList = Array.isArray(activeObjective)
      ? activeObjective
      : activeObjective
        ? [activeObjective]
        : [];
    this.drawCenteredRadar(playerX, playerZ, playerYaw, world, cops, objectiveList, rivals);
    if (this.fullMapOpen) {
      this.renderFullMap(playerX, playerZ, playerYaw, world, cops, objectiveList, rivals, crates);
    }
  }

  private drawCenteredRadar(
    playerX: number,
    playerZ: number,
    playerYaw: number,
    world: TownWorld,
    cops: PoliceUnit[],
    activeObjectives: RadarObjectiveMarker[],
    rivals: RivalRadarMarker[],
  ): void {
    const ctx = this.minimapCtx;
    const size = this.minimapCanvas.width;
    const half = size * 0.5;
    const radius = half - 4;
    const radarRange = 135;
    const scale = radius / radarRange;

    const cos = Math.cos(playerYaw);
    const sin = Math.sin(playerYaw);
    const toRadar = (wx: number, wz: number): [number, number] => {
      const dx = wx - playerX;
      const dz = wz - playerZ;
      const rx = dx * cos - dz * sin;
      const rz = dx * sin + dz * cos;
      return [half + rx * scale, half + rz * scale];
    };

    ctx.clearRect(0, 0, size, size);

    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, radius, 0, Math.PI * 2);
    ctx.clip();

    // Base tarmac fill
    ctx.fillStyle = '#161310';
    ctx.fillRect(0, 0, size, size);

    // 1. Road grid rotated relative to player heading
    ctx.strokeStyle = '#332c25';
    ctx.lineWidth = Math.max(2.5, 11 * scale);
    for (const c of AVENUE_COORDS) {
      const [ax1, ay1] = toRadar(c, -WORLD_HALF_SIZE);
      const [ax2, ay2] = toRadar(c, WORLD_HALF_SIZE);
      ctx.beginPath();
      ctx.moveTo(ax1, ay1);
      ctx.lineTo(ax2, ay2);
      ctx.stroke();

      const [bx1, by1] = toRadar(-WORLD_HALF_SIZE, c);
      const [bx2, by2] = toRadar(WORLD_HALF_SIZE, c);
      ctx.beginPath();
      ctx.moveTo(bx1, by1);
      ctx.lineTo(bx2, by2);
      ctx.stroke();
    }

    // 2. Elevated 3D Flyover ribbon at x = -48, z in [-44, 44]
    const [fx1, fy1] = toRadar(-48, -44);
    const [fx2, fy2] = toRadar(-48, 44);
    ctx.strokeStyle = '#6c7a89';
    ctx.lineWidth = Math.max(3, 9 * scale);
    ctx.beginPath();
    ctx.moveTo(fx1, fy1);
    ctx.lineTo(fx2, fy2);
    ctx.stroke();

    // 3. Town perimeter ring
    ctx.strokeStyle = '#c8372d';
    ctx.lineWidth = 1.5;
    const [p1x, p1y] = toRadar(-WORLD_HALF_SIZE, -WORLD_HALF_SIZE);
    const [p2x, p2y] = toRadar(WORLD_HALF_SIZE, -WORLD_HALF_SIZE);
    const [p3x, p3y] = toRadar(WORLD_HALF_SIZE, WORLD_HALF_SIZE);
    const [p4x, p4y] = toRadar(-WORLD_HALF_SIZE, WORLD_HALF_SIZE);
    ctx.beginPath();
    ctx.moveTo(p1x, p1y);
    ctx.lineTo(p2x, p2y);
    ctx.lineTo(p3x, p3y);
    ctx.lineTo(p4x, p4y);
    ctx.closePath();
    ctx.stroke();

    // 4. Special Town Landmarks (intuitive circular letter badges)
    for (const lm of world.landmarks) {
      const [lx, ly] = toRadar(lm.x, lm.z);
      if (Math.hypot(lx - half, ly - half) > radius + 14) continue;
      this.drawLandmarkBadge(ctx, lm.kind, lx, ly, 1);
    }

    // 5. Survival Golden Pagoda BFS Route Polyline when Extraction is open
    if (world.isExtractionActive()) {
      const route = world.getRoadPathPoints(
        playerX,
        playerZ,
        world.extractionPos.x,
        world.extractionPos.z,
      );
      if (route.length >= 2) {
        ctx.strokeStyle = '#2a9d6f';
        ctx.lineWidth = 3;
        ctx.beginPath();
        const [rx0, ry0] = toRadar(route[0].x, route[0].z);
        ctx.moveTo(rx0, ry0);
        for (let i = 1; i < route.length; i++) {
          const [rxi, ryi] = toRadar(route[i].x, route[i].z);
          ctx.lineTo(rxi, ryi);
        }
        ctx.stroke();
      }

      const [ex, ey] = toRadar(world.extractionPos.x, world.extractionPos.z);
      ctx.strokeStyle = '#e5a93b';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(ex, ey, 11, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 6. Active Road Blockers on radar
    for (const rb of world.getActiveRoadBlockers()) {
      const x1 = rb.spanAxis === 'x' ? rb.x - ROAD_BLOCKER_HALF_SPAN : rb.x;
      const z1 = rb.spanAxis === 'z' ? rb.z - ROAD_BLOCKER_HALF_SPAN : rb.z;
      const x2 = rb.spanAxis === 'x' ? rb.x + ROAD_BLOCKER_HALF_SPAN : rb.x;
      const z2 = rb.spanAxis === 'z' ? rb.z + ROAD_BLOCKER_HALF_SPAN : rb.z;
      const [bx1, by1] = toRadar(x1, z1);
      const [bx2, by2] = toRadar(x2, z2);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#090706';
      ctx.lineWidth = 6.2;
      ctx.beginPath();
      ctx.moveTo(bx1, by1);
      ctx.lineTo(bx2, by2);
      ctx.stroke();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(bx1, by1);
      ctx.lineTo(bx2, by2);
      ctx.stroke();
      ctx.restore();
    }

    // 7. Active Pickups (Person icon) / Dropoff (Flag icon) inside radar
    for (const obj of activeObjectives) {
      const [ox, oy] = toRadar(obj.x, obj.z);
      if (Math.hypot(ox - half, oy - half) <= radius - 4) {
        if (obj.isDropoff) {
          this.drawFlagPin(ctx, ox, oy, 8);
        } else {
          this.drawPersonPin(ctx, ox, oy, 8, Boolean(obj.isDropped));
        }
      }
    }

    // 8. Police Cruisers (chasing = bright red + white rim, patrolling = slate, stunned = cyan)
    for (const cop of cops) {
      if (cop.destroyed) continue;
      const [cx, cy] = toRadar(cop.pos.x, cop.pos.z);
      if (cop.stunTimer > 0) {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(cx, cy, 3.1, 0, Math.PI * 2);
        ctx.fill();
      } else if (cop.isChasing) {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(cx, cy, 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else {
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 8. Remote Multiplayer Rivals inside radar (disguised rivals appear as standard police dots)
    for (const rival of rivals) {
      const [rx, ry] = toRadar(rival.x, rival.z);
      if (Math.hypot(rx - half, ry - half) > radius - 3) continue;
      if (rival.disguisedAsPolice) {
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.arc(rx, ry, 2.6, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.save();
      ctx.translate(rx, ry);
      ctx.rotate(playerYaw - rival.yaw);
      ctx.fillStyle = rival.colorCss;
      ctx.strokeStyle = '#090706';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4.4, 4.5);
      ctx.lineTo(0, 2);
      ctx.lineTo(-4.4, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();

    // Rim indicators for off-radar rivals (hide disguised rivals from rim indicator)
    for (const rival of rivals) {
      if (rival.disguisedAsPolice) continue;
      const [rx, ry] = toRadar(rival.x, rival.z);
      const dx = rx - half;
      const dy = ry - half;
      if (Math.hypot(dx, dy) > radius - 3) {
        const ang = Math.atan2(dy, dx);
        const mx = half + Math.cos(ang) * (radius - 3);
        const my = half + Math.sin(ang) * (radius - 3);
        ctx.save();
        ctx.fillStyle = rival.colorCss;
        ctx.strokeStyle = '#090706';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(mx, my, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Rim directional markers for off-radar objectives / extraction
    for (const obj of activeObjectives) {
      const [ox, oy] = toRadar(obj.x, obj.z);
      const dx = ox - half;
      const dy = oy - half;
      if (Math.hypot(dx, dy) > radius - 4) {
        const ang = Math.atan2(dy, dx);
        const mx = half + Math.cos(ang) * (radius - 3);
        const my = half + Math.sin(ang) * (radius - 3);
        if (obj.isDropoff) {
          this.drawFlagPin(ctx, mx, my, 6.2);
        } else {
          this.drawPersonPin(ctx, mx, my, 6.2, Boolean(obj.isDropped));
        }
      }
    }

    if (world.isExtractionActive()) {
      const [ex, ey] = toRadar(world.extractionPos.x, world.extractionPos.z);
      const dx = ex - half;
      const dy = ey - half;
      if (Math.hypot(dx, dy) > radius - 4) {
        const ang = Math.atan2(dy, dx);
        const mx = half + Math.cos(ang) * (radius - 3);
        const my = half + Math.sin(ang) * (radius - 3);
        this.drawBadgeCircle(ctx, mx, my, '#e5a93b', '#090706', '★', '#090706', 6.5);
      }
    }

    // Crisp outer lacquer bezel
    ctx.strokeStyle = '#e5a93b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(half, half, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Rotating North ("N") indicator on rim
    const nx = half + Math.sin(playerYaw) * (radius - 9);
    const ny = half - Math.cos(playerYaw) * (radius - 9);
    this.drawBadgeCircle(ctx, nx, ny, '#090706', '#e5a93b', 'N', '#e5a93b', 6.2);

    // Player Sike-Kar fixed dead-center pointing UP
    ctx.fillStyle = '#f3e9d2';
    ctx.beginPath();
    ctx.moveTo(half, half - 6);
    ctx.lineTo(half + 4.4, half + 4.5);
    ctx.lineTo(half, half + 2);
    ctx.lineTo(half - 4.4, half + 4.5);
    ctx.closePath();
    ctx.fill();
  }

  private renderFullMap(
    playerX: number,
    playerZ: number,
    playerYaw: number,
    world: TownWorld,
    cops: PoliceUnit[],
    activeObjectives: RadarObjectiveMarker[],
    rivals: RivalRadarMarker[],
    crates: CrateRadarMarker[],
  ): void {
    const ctx = this.fullMapCtx;
    const size = this.fullMapCanvas.width;
    const pad = UIManager.FULL_MAP_PAD;
    const inner = size - pad * 2;
    const scale = (inner / (WORLD_HALF_SIZE * 2)) * this.mapZoom;

    ctx.clearRect(0, 0, size, size);

    // Base dark town ground
    ctx.fillStyle = '#14110f';
    ctx.fillRect(0, 0, size, size);

    // Viewport fill & clip so zoomed world stays crisp inside frame
    ctx.fillStyle = '#1b1714';
    ctx.fillRect(pad, pad, inner, inner);

    ctx.save();
    ctx.beginPath();
    ctx.rect(pad, pad, inner, inner);
    ctx.clip();

    // Subtle city blocks tint between avenues
    ctx.fillStyle = 'rgba(46, 39, 33, 0.42)';
    const halfW = 7 * scale;
    const blockStarts = [-WORLD_HALF_SIZE, ...AVENUE_COORDS];
    const blockEnds = [...AVENUE_COORDS, WORLD_HALF_SIZE];
    for (let i = 0; i < blockStarts.length; i++) {
      for (let j = 0; j < blockEnds.length; j++) {
        const p0 = this.worldToFullMap(blockStarts[i], blockStarts[j]);
        const p1 = this.worldToFullMap(blockEnds[i], blockEnds[j]);
        const rx = p0.x + (i === 0 ? 3 : halfW + 2);
        const ry = p0.y + (j === 0 ? 3 : halfW + 2);
        const rw = p1.x - (i === blockEnds.length - 1 ? 3 : halfW + 2) - rx;
        const rh = p1.y - (j === blockEnds.length - 1 ? 3 : halfW + 2) - ry;
        if (rw > 4 && rh > 4) {
          ctx.fillRect(rx, ry, rw, rh);
        }
      }
    }

    // 1. North-up avenue road grid
    ctx.strokeStyle = '#3d342b';
    ctx.lineWidth = Math.max(8, 13 * scale);
    ctx.lineCap = 'butt';
    for (const c of AVENUE_COORDS) {
      const a0 = this.worldToFullMap(c, -WORLD_HALF_SIZE);
      const a1 = this.worldToFullMap(c, WORLD_HALF_SIZE);
      ctx.beginPath();
      ctx.moveTo(a0.x, a0.y);
      ctx.lineTo(a1.x, a1.y);
      ctx.stroke();

      const b0 = this.worldToFullMap(-WORLD_HALF_SIZE, c);
      const b1 = this.worldToFullMap(WORLD_HALF_SIZE, c);
      ctx.beginPath();
      ctx.moveTo(b0.x, b0.y);
      ctx.lineTo(b1.x, b1.y);
      ctx.stroke();
    }

    // Center dashed lane markings for road clarity
    ctx.save();
    ctx.strokeStyle = 'rgba(229, 169, 59, 0.25)';
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 6]);
    for (const c of AVENUE_COORDS) {
      const a0 = this.worldToFullMap(c, -WORLD_HALF_SIZE);
      const a1 = this.worldToFullMap(c, WORLD_HALF_SIZE);
      ctx.beginPath();
      ctx.moveTo(a0.x, a0.y);
      ctx.lineTo(a1.x, a1.y);
      ctx.stroke();

      const b0 = this.worldToFullMap(-WORLD_HALF_SIZE, c);
      const b1 = this.worldToFullMap(WORLD_HALF_SIZE, c);
      ctx.beginPath();
      ctx.moveTo(b0.x, b0.y);
      ctx.lineTo(b1.x, b1.y);
      ctx.stroke();
    }
    ctx.restore();

    // 2. Elevated 3D Flyover ribbon at x = -48, z in [-44, 44]
    const f0 = this.worldToFullMap(-48, -44);
    const f1 = this.worldToFullMap(-48, 44);
    ctx.strokeStyle = '#7b8a9b';
    ctx.lineWidth = Math.max(5, 9 * scale);
    ctx.beginPath();
    ctx.moveTo(f0.x, f0.y);
    ctx.lineTo(f1.x, f1.y);
    ctx.stroke();

    // 3. Curfew perimeter border
    const tl = this.worldToFullMap(-WORLD_HALF_SIZE, -WORLD_HALF_SIZE);
    const br = this.worldToFullMap(WORLD_HALF_SIZE, WORLD_HALF_SIZE);
    ctx.strokeStyle = '#c8372d';
    ctx.lineWidth = 2;
    ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);

    // 4. Town Landmarks
    for (const lm of world.landmarks) {
      const p = this.worldToFullMap(lm.x, lm.z);
      this.drawLandmarkBadge(ctx, lm.kind, p.x, p.y, 1.15);
    }

    // 5. Extraction route + ring if open
    if (world.isExtractionActive()) {
      const route = world.getRoadPathPoints(
        playerX,
        playerZ,
        world.extractionPos.x,
        world.extractionPos.z,
      );
      if (route.length >= 2) {
        ctx.strokeStyle = '#2a9d6f';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        const r0 = this.worldToFullMap(route[0].x, route[0].z);
        ctx.moveTo(r0.x, r0.y);
        for (let i = 1; i < route.length; i++) {
          const ri = this.worldToFullMap(route[i].x, route[i].z);
          ctx.lineTo(ri.x, ri.y);
        }
        ctx.stroke();
      }
      const ex = this.worldToFullMap(world.extractionPos.x, world.extractionPos.z);
      ctx.strokeStyle = '#e5a93b';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(ex.x, ex.y, 15, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 6. Active Road Blockers on Full Map
    for (const rb of world.getActiveRoadBlockers()) {
      const p1 = this.worldToFullMap(
        rb.spanAxis === 'x' ? rb.x - ROAD_BLOCKER_HALF_SPAN : rb.x,
        rb.spanAxis === 'z' ? rb.z - ROAD_BLOCKER_HALF_SPAN : rb.z,
      );
      const p2 = this.worldToFullMap(
        rb.spanAxis === 'x' ? rb.x + ROAD_BLOCKER_HALF_SPAN : rb.x,
        rb.spanAxis === 'z' ? rb.z + ROAD_BLOCKER_HALF_SPAN : rb.z,
      );
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#090706';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.restore();
    }

    // Road Blocker Target Mode hover ghost & confirmed selection preview
    if (this.fullMapMode === 'road_blocker') {
      const drawBlockerPreview = (placement: RoadBlockerPlacement, isPending: boolean) => {
        const p1 = this.worldToFullMap(
          placement.spanAxis === 'x' ? placement.x - ROAD_BLOCKER_HALF_SPAN : placement.x,
          placement.spanAxis === 'z' ? placement.z - ROAD_BLOCKER_HALF_SPAN : placement.z,
        );
        const p2 = this.worldToFullMap(
          placement.spanAxis === 'x' ? placement.x + ROAD_BLOCKER_HALF_SPAN : placement.x,
          placement.spanAxis === 'z' ? placement.z + ROAD_BLOCKER_HALF_SPAN : placement.z,
        );
        const pc = this.worldToFullMap(placement.x, placement.z);
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.01);

        ctx.save();
        if (isPending) {
          ctx.strokeStyle = `rgba(245, 158, 11, ${(0.55 + pulse * 0.45).toFixed(2)})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(pc.x, pc.y, 13 + pulse * 4, 0, Math.PI * 2);
          ctx.stroke();

          ctx.lineCap = 'round';
          ctx.strokeStyle = '#090706';
          ctx.lineWidth = 10;
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.stroke();

          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.stroke();
        } else {
          ctx.globalAlpha = 0.55;
          ctx.lineCap = 'round';
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 5;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.stroke();
        }
        ctx.restore();
      };

      if (this.hoverBlocker) {
        drawBlockerPreview(this.hoverBlocker, false);
      }
      if (this.pendingBlocker) {
        drawBlockerPreview(this.pendingBlocker, true);
      }
    }

    // Active Tar-Bomb warning telegraphs & 10m tar zones
    for (const tb of world.tarBombTelegraphs) {
      const pc = this.worldToFullMap(tb.x, tb.z);
      const rPx = Math.max(6, tb.radius * scale);
      ctx.save();
      ctx.fillStyle = 'rgba(124, 58, 237, 0.28)';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pc.x, pc.y, rPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    for (const p of world.tarPuddles) {
      if (p.radius < 5) continue;
      const pc = this.worldToFullMap(p.x, p.z);
      const rPx = Math.max(6, p.radius * scale);
      ctx.save();
      ctx.fillStyle = 'rgba(29, 17, 43, 0.58)';
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pc.x, pc.y, rPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    if (this.fullMapMode === 'tar_bomb') {
      const drawTarBombPreview = (pt: { x: number; z: number }, isPending: boolean) => {
        const pc = this.worldToFullMap(pt.x, pt.z);
        const rPx = Math.max(10, 10 * scale);
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.01);
        ctx.save();
        if (isPending) {
          ctx.fillStyle = 'rgba(124, 58, 237, 0.28)';
          ctx.strokeStyle = `rgba(245, 158, 11, ${(0.65 + pulse * 0.35).toFixed(2)})`;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(pc.x, pc.y, rPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(pc.x, pc.y, rPx + 4 + pulse * 3, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(168, 85, 247, 0.7)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        } else {
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = 'rgba(124, 58, 237, 0.2)';
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.arc(pc.x, pc.y, rPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      };

      if (this.hoverTarBomb) {
        drawTarBombPreview(this.hoverTarBomb, false);
      }
      if (this.pendingTarBomb) {
        drawTarBombPreview(this.pendingTarBomb, true);
      }
    }

    // 7. Active Item Crates
    for (const crate of crates) {
      const p = this.worldToFullMap(crate.x, crate.z);
      const col =
        crate.itemId === 'spikes'
          ? '#e5a93b'
          : crate.itemId === 'barrel'
            ? '#d93829'
            : crate.itemId === 'jammer'
              ? '#38bdf8'
              : crate.itemId === 'oil_slick'
                ? '#a855f7'
                : crate.itemId === 'toll_pass'
                  ? '#22c55e'
                  : '#ff6b2b';
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = col;
      ctx.strokeStyle = '#090706';
      ctx.lineWidth = 1.4;
      ctx.fillRect(-4.2, -4.2, 8.4, 8.4);
      ctx.strokeRect(-4.2, -4.2, 8.4, 8.4);
      ctx.restore();
    }

    // 7. Active Pickups / Dropoffs
    for (const obj of activeObjectives) {
      const p = this.worldToFullMap(obj.x, obj.z);
      if (obj.isDropoff) {
        this.drawFlagPin(ctx, p.x, p.y, 10);
      } else {
        this.drawPersonPin(ctx, p.x, p.y, 10, Boolean(obj.isDropped));
      }
    }

    // 8. Police Cruisers
    for (const cop of cops) {
      if (cop.destroyed) continue;
      const p = this.worldToFullMap(cop.pos.x, cop.pos.z);
      if (cop.stunTimer > 0) {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.4, 0, Math.PI * 2);
        ctx.fill();
      } else if (cop.isChasing) {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else {
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 9. Visible Multiplayer Rivals (stealth invisibles already filtered out; disguised rivals render as police dots)
    for (const rival of rivals) {
      const p = this.worldToFullMap(rival.x, rival.z);
      if (rival.disguisedAsPolice) {
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.8, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(-rival.yaw);
      ctx.fillStyle = rival.colorCss;
      ctx.strokeStyle = '#090706';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(5.8, 6);
      ctx.lineTo(0, 2.5);
      ctx.lineTo(-5.8, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 10. Local Player Directional Arrow
    const lp = this.worldToFullMap(playerX, playerZ);
    ctx.save();
    ctx.translate(lp.x, lp.y);
    ctx.rotate(-playerYaw);
    ctx.fillStyle = '#f3e9d2';
    ctx.strokeStyle = '#090706';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -9.5);
    ctx.lineTo(6.8, 7);
    ctx.lineTo(0, 3.2);
    ctx.lineTo(-6.8, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Outer viewport border + HUD overlays above clipped world
    ctx.strokeStyle = 'rgba(229, 169, 59, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(pad, pad, inner, inner);

    this.drawBadgeCircle(ctx, pad + 12, pad + 12, '#090706', '#e5a93b', 'N', '#e5a93b', 9.5);

    if (this.mapZoom > 1.02) {
      const label = `${this.mapZoom.toFixed(1)}×`;
      ctx.save();
      ctx.fillStyle = 'rgba(9, 7, 6, 0.85)';
      ctx.strokeStyle = '#e5a93b';
      ctx.lineWidth = 1.2;
      ctx.fillRect(pad + inner - 48, pad + 4, 44, 18);
      ctx.strokeRect(pad + inner - 48, pad + 4, 44, 18);
      ctx.fillStyle = '#e5a93b';
      ctx.font = '900 10px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, pad + inner - 26, pad + 13.5);
      ctx.restore();
    }
  }
}
