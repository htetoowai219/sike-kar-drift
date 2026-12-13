import { ItemHudState, MobileControlScheme, SkillHudState } from '../types';

export interface TouchInputSnapshot {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  drift: boolean;
  lookBack: boolean;
  accelHeld: boolean;
}

type LeftButtonRole = 'front' | 'back';
type SteerButtonRole = 'drift-left' | 'turn-left' | 'turn-right' | 'drift-right';

export class TouchController {
  private readonly layer: HTMLElement;
  private readonly joystickLayout: HTMLElement;
  private readonly buttonsLayout: HTMLElement;

  // Joystick elements
  private readonly joyZone: HTMLElement;
  private readonly joyBase: HTMLElement;
  private readonly joyKnob: HTMLElement;
  private readonly joyDriftBtn: HTMLElement;
  private readonly joyDriftLabel: HTMLElement;
  private readonly joySkillBtn: HTMLElement;
  private readonly joyItemBtn: HTMLElement;

  // Classic Buttons elements
  private readonly btnPedalZone: HTMLElement;
  private readonly btnFront: HTMLElement;
  private readonly btnBack: HTMLElement;
  private readonly btnAccelPad: HTMLElement;
  private readonly btnSteerRow: HTMLElement;
  private readonly btnDriftLeft: HTMLElement;
  private readonly btnTurnLeft: HTMLElement;
  private readonly btnTurnRight: HTMLElement;
  private readonly btnDriftRight: HTMLElement;
  private readonly btnSkillBtn: HTMLElement;
  private readonly btnItemBtn: HTMLElement;

  private joyPointerId: number | null = null;
  private joyCenterX = 0;
  private joyCenterY = 0;
  private joyAnchorX = 0;
  private joyAnchorY = 0;
  private joySteer = 0;
  private joyThrottle = 0;
  private joyBrake = 0;

  private readonly joyDriftPointers = new Set<number>();
  private readonly btnAccelPointers = new Set<number>();
  private readonly btnLeftPointers = new Map<number, LeftButtonRole>();
  private readonly btnSteerPointers = new Map<
    number,
    { startedOn: SteerButtonRole; steer: number; drift: boolean }
  >();

  private lookBackHeld = false;
  private scheme: MobileControlScheme = 'joystick';
  private visible = false;
  private currentItemAmmo = 0;
  private currentSkillIsPassive = false;
  private accelEquipped = false;

  private readonly maxJoyRadius = 50;

  constructor(
    root: HTMLElement,
    private readonly onActivateSkill: () => void,
    private readonly onUseItem: () => void,
  ) {
    this.layer = root.querySelector<HTMLElement>('#touch-layer')!;
    this.joystickLayout = root.querySelector<HTMLElement>('#touch-joystick-layout')!;
    this.buttonsLayout = root.querySelector<HTMLElement>('#touch-buttons-layout')!;

    this.joyZone = root.querySelector<HTMLElement>('#joy-zone')!;
    this.joyBase = root.querySelector<HTMLElement>('#joy-base')!;
    this.joyKnob = root.querySelector<HTMLElement>('#joy-knob')!;
    this.joyDriftBtn = root.querySelector<HTMLElement>('#joy-drift')!;
    this.joyDriftLabel = this.joyDriftBtn.querySelector<HTMLElement>('.t-drift-label')!;
    this.joySkillBtn = root.querySelector<HTMLElement>('#joy-skill')!;
    this.joyItemBtn = root.querySelector<HTMLElement>('#joy-item')!;

    this.btnPedalZone = root.querySelector<HTMLElement>('#btn-pedal-zone')!;
    this.btnFront = root.querySelector<HTMLElement>('#btn-front')!;
    this.btnBack = root.querySelector<HTMLElement>('#btn-back')!;
    this.btnAccelPad = root.querySelector<HTMLElement>('#btn-accel')!;
    this.btnSteerRow = root.querySelector<HTMLElement>('#btn-steer-row')!;
    this.btnDriftLeft = root.querySelector<HTMLElement>('#btn-drift-left')!;
    this.btnTurnLeft = root.querySelector<HTMLElement>('#btn-turn-left')!;
    this.btnTurnRight = root.querySelector<HTMLElement>('#btn-turn-right')!;
    this.btnDriftRight = root.querySelector<HTMLElement>('#btn-drift-right')!;
    this.btnSkillBtn = root.querySelector<HTMLElement>('#btn-skill')!;
    this.btnItemBtn = root.querySelector<HTMLElement>('#btn-item')!;

    this.bindJoystickEvents();
    this.bindButtonEvents();
    this.bindActionButtons();

    this.layer.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });
    window.addEventListener('blur', () => this.reset());
  }

  static template(): string {
    return `
      <div class="touch-layer hidden" id="touch-layer">
        <!-- Scheme A: Full Omni Joystick (Left) + Drift / Skill / Item (Right) -->
        <div class="touch-scheme" id="touch-joystick-layout">
          <div class="touch-left-slot">
            <div class="joy-zone" id="joy-zone" aria-label="Drive and Steer Joystick">
              <div class="joy-base" id="joy-base">
                <div class="joy-dir-arrows joy-arrows-hv">
                  <span class="ja-up">▲</span>
                  <span class="ja-left">◀</span>
                  <span class="ja-right">▶</span>
                  <span class="ja-down">▼</span>
                </div>
                <div class="joy-knob" id="joy-knob"></div>
              </div>
            </div>
          </div>

          <div class="touch-right-slot">
            <div class="joy-action-cluster" id="joy-action-cluster">
              <div class="mobile-ability-row">
                <button type="button" class="t-pad t-item-btn disabled" id="joy-item" aria-label="Use Road Item">
                  <img class="t-item-img hidden" src="" alt="" draggable="false" />
                  <span class="t-item-empty">NO ITEM</span>
                  <span class="t-item-tag"></span>
                </button>
                <button type="button" class="t-pad t-skill-btn" id="joy-skill" data-skill="boom" data-kind="active" aria-label="Activate Skill">
                  <span class="t-skill-cd"></span>
                  <img class="t-skill-img" src="/assets/skills/boom.webp" alt="" draggable="false" />
                  <span class="t-skill-charges hidden"></span>
                  <span class="t-skill-recharge"></span>
                  <span class="t-skill-timer hidden"></span>
                </button>
              </div>
              <button type="button" class="t-pad t-drift-main" id="joy-drift" aria-label="Drift">
                <img class="t-drift-img" src="/assets/ui/drift.webp" alt="" draggable="false" />
                <span class="t-drift-label">DRIFT</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Scheme B: Classic Pedals (Left) + Skill/Item + Accel + 4-Button Steer/Drift (Right) -->
        <div class="touch-scheme hidden" id="touch-buttons-layout">
          <div class="touch-left-slot">
            <div class="btn-pedal-zone" id="btn-pedal-zone">
              <button type="button" class="t-pad t-front-pad" id="btn-front">▲ FRONT</button>
              <button type="button" class="t-pad t-back-pad" id="btn-back">▼ BACK</button>
            </div>
          </div>

          <div class="touch-right-slot">
            <div class="btn-steer-zone" id="btn-steer-zone">
              <div class="mobile-ability-row">
                <button type="button" class="t-pad t-item-btn disabled" id="btn-item" aria-label="Use Road Item">
                  <img class="t-item-img hidden" src="" alt="" draggable="false" />
                  <span class="t-item-empty">NO ITEM</span>
                  <span class="t-item-tag"></span>
                </button>
                <button type="button" class="t-pad t-skill-btn" id="btn-skill" data-skill="boom" data-kind="active" aria-label="Activate Skill">
                  <span class="t-skill-cd"></span>
                  <img class="t-skill-img" src="/assets/skills/boom.webp" alt="" draggable="false" />
                  <span class="t-skill-charges hidden"></span>
                  <span class="t-skill-recharge"></span>
                  <span class="t-skill-timer hidden"></span>
                </button>
              </div>
              <button type="button" class="t-pad t-accel-pad hidden" id="btn-accel" aria-label="Accelerate">
                <span class="t-accel-arrow">▲</span>
                <span>ACCEL</span>
              </button>
              <div class="btn-steer-4row" id="btn-steer-row">
                <button type="button" class="t-pad t-steer-pad t-drift-steer" id="btn-drift-left" aria-label="Drift Left">
                  <span class="t-steer-arrow">↞</span>
                  <span class="t-drift-micro">DRIFT</span>
                </button>
                <button type="button" class="t-pad t-steer-pad" id="btn-turn-left" aria-label="Steer Left">
                  <span class="t-steer-arrow">◀</span>
                </button>
                <button type="button" class="t-pad t-steer-pad" id="btn-turn-right" aria-label="Steer Right">
                  <span class="t-steer-arrow">▶</span>
                </button>
                <button type="button" class="t-pad t-steer-pad t-drift-steer" id="btn-drift-right" aria-label="Drift Right">
                  <span class="t-steer-arrow">↠</span>
                  <span class="t-drift-micro">DRIFT</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.layer.classList.toggle('hidden', !visible);
    if (!visible) {
      this.reset();
    }
    this.syncAccelPadLayout();
  }

  setScheme(scheme: MobileControlScheme): void {
    if (this.scheme === scheme) return;
    this.scheme = scheme;
    this.reset();
    this.joystickLayout.classList.toggle('hidden', scheme !== 'joystick');
    this.buttonsLayout.classList.toggle('hidden', scheme !== 'buttons');
    this.syncAccelPadLayout();
  }

  private syncAccelPadLayout(): void {
    const showAccelPad = this.accelEquipped;
    this.btnAccelPad.classList.toggle('hidden', !showAccelPad);
    document.body.classList.toggle(
      'has-accel-pad',
      this.visible && this.scheme === 'buttons' && showAccelPad,
    );
  }

  setLookBack(active: boolean): void {
    this.lookBackHeld = active;
  }

  updateSkillState(skill: SkillHudState): void {
    this.currentSkillIsPassive = skill.isPassive;
    this.accelEquipped = skill.skillId === 'accelerate';
    if (!this.accelEquipped && this.btnAccelPointers.size > 0) {
      this.btnAccelPointers.clear();
      this.syncVisualStates();
    }
    if (skill.isPassive) {
      this.joySkillBtn.classList.remove('active');
      this.btnSkillBtn.classList.remove('active');
    }

    this.joyDriftBtn.classList.toggle('is-accel-drift', this.accelEquipped);
    this.joyDriftLabel.textContent = this.accelEquipped ? 'ACCEL' : 'DRIFT';
    for (const micro of this.buttonsLayout.querySelectorAll<HTMLElement>('.t-drift-micro')) {
      micro.textContent = this.accelEquipped ? 'ACCEL' : 'DRIFT';
    }
    this.syncAccelPadLayout();

    const isJammed = skill.disabledRemaining > 0;
    const isGuardian = skill.skillId === 'guardian';
    const guardianReady = isGuardian && !isJammed && Boolean(skill.guardianDetonateReady);
    const isGuardianCharging = isGuardian && !isJammed && !guardianReady;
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

    for (const btn of [this.joySkillBtn, this.btnSkillBtn]) {
      btn.dataset.skill = skill.skillId;
      btn.dataset.kind = skill.kind;
      btn.setAttribute(
        'aria-label',
        skill.isPassive ? `${skill.name} Passive` : 'Activate Skill',
      );
      const img = btn.querySelector<HTMLImageElement>('.t-skill-img')!;
      const timer = btn.querySelector<HTMLElement>('.t-skill-timer')!;
      const cd = btn.querySelector<HTMLElement>('.t-skill-cd')!;
      const chargesBadge = btn.querySelector<HTMLElement>('.t-skill-charges')!;
      const rechargeBar = btn.querySelector<HTMLElement>('.t-skill-recharge')!;

      if (img.getAttribute('src') !== skill.icon) {
        img.src = skill.icon;
      }

      const showCharges = skill.maxCharges > 1;
      chargesBadge.classList.toggle('hidden', !showCharges);
      if (showCharges) {
        chargesBadge.textContent = String(skill.charges);
        chargesBadge.classList.toggle('is-empty', skill.charges <= 0);
      }

      const rechargePct =
        isRechargingPartial && skill.maxCooldown > 0
          ? Math.max(0, Math.min(100, (1 - skill.cooldownRemaining / skill.maxCooldown) * 100))
          : 0;
      rechargeBar.style.width = `${rechargePct.toFixed(1)}%`;

      let pct = 0;

      if (isJammed) {
        timer.textContent = `JAM ${skill.disabledRemaining.toFixed(1)}s`;
        timer.classList.remove('hidden', 'is-live', 'is-passive-badge', 'is-alert');
        timer.classList.add('is-jammed');
        pct = 100;
      } else if (skill.isPassive) {
        timer.textContent = skill.passiveStatusText;
        timer.classList.remove('hidden', 'is-jammed');
        timer.classList.add('is-passive-badge');
        timer.classList.toggle('is-live', skill.activeRemaining > 0 || skill.isAccelerating);
        timer.classList.toggle('is-alert', passiveAlert);
        pct =
          isZeroChargeCd && skill.maxCooldown > 0
            ? Math.min(1, skill.cooldownRemaining / skill.maxCooldown) * 100
            : 0;
      } else if (isGuardian) {
        if (skill.shield >= 25) {
          timer.textContent = 'BLAST';
          timer.classList.remove('hidden', 'is-jammed', 'is-passive-badge', 'is-alert');
          timer.classList.add('is-live');
        } else if (guardianReady) {
          timer.textContent = 'DET';
          timer.classList.remove('hidden', 'is-jammed', 'is-passive-badge', 'is-alert');
          timer.classList.add('is-live');
        } else {
          timer.textContent = `${Math.floor(skill.shield)}/25`;
          timer.classList.remove('hidden', 'is-live', 'is-jammed', 'is-passive-badge', 'is-alert');
          pct = Math.max(0, Math.min(100, (1 - Math.min(10, skill.shield) / 10) * 100));
        }
      } else if (skill.targetingActive) {
        timer.textContent = 'AIM';
        timer.classList.remove('hidden', 'is-jammed', 'is-passive-badge', 'is-alert');
        timer.classList.add('is-live');
      } else if (isLive) {
        timer.textContent = skill.skillId === 'tar' ? 'STOP' : `${skill.activeRemaining.toFixed(1)}s`;
        timer.classList.remove('hidden', 'is-jammed', 'is-passive-badge', 'is-alert');
        timer.classList.add('is-live');
      } else if (isZeroChargeCd) {
        timer.textContent = `${Math.ceil(skill.cooldownRemaining)}s`;
        timer.classList.remove('hidden', 'is-live', 'is-jammed', 'is-passive-badge', 'is-alert');
        pct =
          skill.maxCooldown > 0
            ? Math.min(1, skill.cooldownRemaining / skill.maxCooldown) * 100
            : 0;
      } else {
        timer.textContent = '';
        timer.classList.add('hidden');
        timer.classList.remove('is-live', 'is-jammed', 'is-passive-badge', 'is-alert');
      }

      cd.style.height = `${pct.toFixed(1)}%`;

      btn.classList.toggle('is-passive', skill.isPassive);
      btn.classList.toggle('is-passive-alert', passiveAlert);
      btn.classList.toggle('is-jammed', isJammed);
      btn.classList.toggle('on-cooldown', isZeroChargeCd || isGuardianCharging);
      btn.classList.toggle('is-recharging', isRechargingPartial);
      btn.classList.toggle('is-active', isLive);
      btn.classList.toggle('hl-rammed-boost', !isJammed && skill.highlight === 'rammed_boost');
      btn.classList.toggle('hl-rammed-penalty', !isJammed && skill.highlight === 'rammed_penalty');
    }
  }

  updateItemState(item: ItemHudState): void {
    this.currentItemAmmo = item.itemId ? item.ammo : 0;
    const hasItem = Boolean(item.itemId && item.ammo > 0);
    const isArming = hasItem && item.armingRemaining > 0;

    for (const btn of [this.joyItemBtn, this.btnItemBtn]) {
      btn.dataset.item = hasItem && item.itemId ? item.itemId : '';
      const img = btn.querySelector<HTMLImageElement>('.t-item-img')!;
      const empty = btn.querySelector<HTMLElement>('.t-item-empty')!;
      const tag = btn.querySelector<HTMLElement>('.t-item-tag')!;

      btn.classList.toggle('disabled', !hasItem);
      btn.classList.toggle('has-item', hasItem);
      btn.classList.toggle('is-arming', isArming);

      if (hasItem && item.itemId) {
        if (img.getAttribute('src') !== item.icon) {
          img.src = item.icon;
        }
        img.classList.remove('hidden');
        empty.classList.add('hidden');
        tag.textContent = isArming ? `${item.armingRemaining.toFixed(1)}s` : `×${item.ammo}`;
        tag.classList.remove('hidden');
      } else {
        img.classList.add('hidden');
        empty.classList.remove('hidden');
        tag.classList.add('hidden');
      }
    }
  }

  sample(): TouchInputSnapshot {
    if (!this.visible) {
      return { throttle: 0, brake: 0, steer: 0, drift: false, lookBack: false, accelHeld: false };
    }

    if (this.scheme === 'joystick') {
      return {
        throttle: this.joyThrottle,
        brake: this.joyBrake,
        steer: this.joySteer,
        drift: this.joyDriftPointers.size > 0,
        lookBack: this.lookBackHeld,
        accelHeld: false,
      };
    }

    let throttle = 0;
    let brake = 0;
    for (const role of this.btnLeftPointers.values()) {
      if (role === 'front') throttle = 1;
      if (role === 'back') brake = 1;
    }

    let steerSum = 0;
    let steerCount = 0;
    let drift = false;
    for (const state of this.btnSteerPointers.values()) {
      if (state.steer !== 0) {
        steerSum += state.steer;
        steerCount += 1;
      }
      if (state.drift) drift = true;
    }

    return {
      throttle,
      brake,
      steer: steerCount > 0 ? Math.max(-1, Math.min(1, steerSum / steerCount)) : 0,
      drift,
      lookBack: this.lookBackHeld,
      accelHeld: this.accelEquipped && this.btnAccelPointers.size > 0,
    };
  }

  reset(): void {
    this.joyPointerId = null;
    this.joySteer = 0;
    this.joyThrottle = 0;
    this.joyBrake = 0;
    this.resetJoystickVisual();

    this.joyDriftPointers.clear();
    this.btnAccelPointers.clear();
    this.joySkillBtn.classList.remove('active');
    this.btnSkillBtn.classList.remove('active');
    this.btnLeftPointers.clear();
    this.btnSteerPointers.clear();
    this.lookBackHeld = false;
    this.syncVisualStates();
  }

  private bindActionButtons(): void {
    for (const btn of [this.joySkillBtn, this.btnSkillBtn]) {
      btn.addEventListener('pointerdown', (e) => {
        if (this.currentSkillIsPassive) return;
        e.preventDefault();
        e.stopPropagation();
        try {
          btn.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if capture fails on synthetic events
        }
        btn.classList.add('active');
        this.onActivateSkill();
      });
      const clear = () => {
        this.joySkillBtn.classList.remove('active');
        this.btnSkillBtn.classList.remove('active');
      };
      btn.addEventListener('pointerup', clear);
      btn.addEventListener('pointercancel', clear);
      btn.addEventListener('lostpointercapture', clear);
    }

    for (const btn of [this.joyItemBtn, this.btnItemBtn]) {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.currentItemAmmo <= 0) return;
        btn.classList.add('active');
        this.onUseItem();
      });
      const clear = () => btn.classList.remove('active');
      btn.addEventListener('pointerup', clear);
      btn.addEventListener('pointercancel', clear);
      btn.addEventListener('pointerleave', clear);
    }
  }

  private bindJoystickEvents(): void {
    this.joyZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.joyPointerId !== null) return;
      this.joyPointerId = e.pointerId;
      try {
        this.joyZone.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture fails on synthetic events
      }

      const rect = this.joyZone.getBoundingClientRect();
      this.joyAnchorX = rect.left + rect.width * 0.5;
      this.joyAnchorY = rect.top + rect.height * 0.5;

      const maxOriginShift = Math.max(0, rect.width * 0.5 - 56);
      const clampedStartX = Math.max(
        this.joyAnchorX - maxOriginShift,
        Math.min(this.joyAnchorX + maxOriginShift, e.clientX),
      );
      const clampedStartY = Math.max(
        this.joyAnchorY - maxOriginShift,
        Math.min(this.joyAnchorY + maxOriginShift, e.clientY),
      );
      this.joyCenterX = clampedStartX;
      this.joyCenterY = clampedStartY;

      this.joyBase.classList.add('active');
      this.joyBase.style.transform = `translate3d(${clampedStartX - this.joyAnchorX}px, ${clampedStartY - this.joyAnchorY}px, 0)`;
      this.updateJoystickFromPointer(e.clientX, e.clientY);
    });

    const onJoyMove = (e: PointerEvent) => {
      if (this.joyPointerId !== e.pointerId) return;
      e.preventDefault();
      this.updateJoystickFromPointer(e.clientX, e.clientY);
    };

    const onJoyUp = (e: PointerEvent) => {
      if (this.joyPointerId !== e.pointerId) return;
      this.joyPointerId = null;
      this.joySteer = 0;
      this.joyThrottle = 0;
      this.joyBrake = 0;
      this.resetJoystickVisual();
    };

    this.joyZone.addEventListener('pointermove', onJoyMove);
    this.joyZone.addEventListener('pointerup', onJoyUp);
    this.joyZone.addEventListener('pointercancel', onJoyUp);
    this.joyZone.addEventListener('lostpointercapture', onJoyUp);

    // Joystick Drift Button
    this.joyDriftBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        this.joyDriftBtn.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      this.joyDriftPointers.add(e.pointerId);
      this.syncVisualStates();
    });

    const onDriftUp = (e: PointerEvent) => {
      if (this.joyDriftPointers.delete(e.pointerId)) {
        this.syncVisualStates();
      }
    };
    this.joyDriftBtn.addEventListener('pointerup', onDriftUp);
    this.joyDriftBtn.addEventListener('pointercancel', onDriftUp);
    this.joyDriftBtn.addEventListener('lostpointercapture', onDriftUp);
  }

  private updateJoystickFromPointer(clientX: number, clientY: number): void {
    const dx = clientX - this.joyCenterX;
    const dy = clientY - this.joyCenterY;
    const dist = Math.hypot(dx, dy);
    const scale = dist > this.maxJoyRadius ? this.maxJoyRadius / dist : 1;
    const clampedX = dx * scale;
    const clampedY = dy * scale;

    this.joyKnob.style.transform = `translate3d(${clampedX}px, ${clampedY}px, 0)`;

    const normX = clampedX / this.maxJoyRadius;
    const normY = clampedY / this.maxJoyRadius;

    // Horizontal axis: drag left -> steer left (+1), drag right -> steer right (-1)
    const absX = Math.abs(normX);
    if (absX < 0.14) {
      this.joySteer = 0;
    } else {
      const mag = (absX - 0.14) / 0.86;
      this.joySteer = Math.sign(-normX) * Math.min(1, mag);
    }

    // Vertical axis: drag UP (negative Y) -> throttle, drag DOWN (positive Y) -> brake/reverse
    if (normY < -0.14) {
      this.joyThrottle = Math.min(1, (-normY - 0.14) / 0.86);
      this.joyBrake = 0;
    } else if (normY > 0.18) {
      this.joyThrottle = 0;
      this.joyBrake = Math.min(1, (normY - 0.18) / 0.82);
    } else {
      this.joyThrottle = 0;
      this.joyBrake = 0;
    }
  }

  private resetJoystickVisual(): void {
    this.joyBase.classList.remove('active');
    this.joyBase.style.transform = 'translate3d(0px, 0px, 0)';
    this.joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
  }

  private bindButtonEvents(): void {
    // Left pedals: Front / Back (with thumb slide across zone)
    this.btnPedalZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        this.btnPedalZone.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      const role = this.resolveLeftButtonAt(e.clientX, e.clientY);
      if (role) {
        this.btnLeftPointers.set(e.pointerId, role);
        this.syncVisualStates();
      }
    });

    this.btnPedalZone.addEventListener('pointermove', (e) => {
      if (!this.btnLeftPointers.has(e.pointerId)) return;
      e.preventDefault();
      const role = this.resolveLeftButtonAt(e.clientX, e.clientY);
      if (role) {
        this.btnLeftPointers.set(e.pointerId, role);
        this.syncVisualStates();
      }
    });

    const clearLeft = (e: PointerEvent) => {
      if (this.btnLeftPointers.delete(e.pointerId)) {
        this.syncVisualStates();
      }
    };
    this.btnPedalZone.addEventListener('pointerup', clearLeft);
    this.btnPedalZone.addEventListener('pointercancel', clearLeft);
    this.btnPedalZone.addEventListener('lostpointercapture', clearLeft);

    // Right 4-button steer row: [Drift-L] [Left] [Right] [Drift-R]
    this.btnSteerRow.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        this.btnSteerRow.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      const role = this.resolveSteerButtonAt(e.clientX, e.clientY);
      if (!role) return;
      this.btnSteerPointers.set(e.pointerId, this.stateForSteerRole(role));
      this.syncVisualStates();
    });

    this.btnSteerRow.addEventListener('pointermove', (e) => {
      const current = this.btnSteerPointers.get(e.pointerId);
      if (!current) return;
      e.preventDefault();
      const role = this.resolveSteerButtonAt(e.clientX, e.clientY);
      if (!role) return;
      const next = this.stateForSteerRole(role);
      current.steer = next.steer;
      current.drift = next.drift;
      this.syncVisualStates();
    });

    const clearSteer = (e: PointerEvent) => {
      if (this.btnSteerPointers.delete(e.pointerId)) {
        this.syncVisualStates();
      }
    };
    this.btnSteerRow.addEventListener('pointerup', clearSteer);
    this.btnSteerRow.addEventListener('pointercancel', clearSteer);
    this.btnSteerRow.addEventListener('lostpointercapture', clearSteer);

    this.btnAccelPad.addEventListener('pointerdown', (e) => {
      if (!this.accelEquipped) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        this.btnAccelPad.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      this.btnAccelPointers.add(e.pointerId);
      this.syncVisualStates();
    });
    const clearAccel = (e: PointerEvent) => {
      if (this.btnAccelPointers.delete(e.pointerId)) {
        this.syncVisualStates();
      }
    };
    this.btnAccelPad.addEventListener('pointerup', clearAccel);
    this.btnAccelPad.addEventListener('pointercancel', clearAccel);
    this.btnAccelPad.addEventListener('lostpointercapture', clearAccel);
  }

  private stateForSteerRole(role: SteerButtonRole): {
    startedOn: SteerButtonRole;
    steer: number;
    drift: boolean;
  } {
    switch (role) {
      case 'drift-left':
        return { startedOn: role, steer: 1, drift: true };
      case 'turn-left':
        return { startedOn: role, steer: 1, drift: false };
      case 'turn-right':
        return { startedOn: role, steer: -1, drift: false };
      case 'drift-right':
        return { startedOn: role, steer: -1, drift: true };
    }
  }

  private resolveLeftButtonAt(x: number, y: number): LeftButtonRole | null {
    const frontRect = this.btnFront.getBoundingClientRect();
    if (this.hitRect(frontRect, x, y, 8)) return 'front';
    const backRect = this.btnBack.getBoundingClientRect();
    if (this.hitRect(backRect, x, y, 8)) return 'back';
    return y < (frontRect.bottom + backRect.top) * 0.5 ? 'front' : 'back';
  }

  private resolveSteerButtonAt(x: number, y: number): SteerButtonRole | null {
    const candidates: Array<{ role: SteerButtonRole; rect: DOMRect }> = [
      { role: 'drift-left', rect: this.btnDriftLeft.getBoundingClientRect() },
      { role: 'turn-left', rect: this.btnTurnLeft.getBoundingClientRect() },
      { role: 'turn-right', rect: this.btnTurnRight.getBoundingClientRect() },
      { role: 'drift-right', rect: this.btnDriftRight.getBoundingClientRect() },
    ];

    for (const c of candidates) {
      if (this.hitRect(c.rect, x, y, 4)) return c.role;
    }

    // Nearest horizontal center fallback while sliding finger inside row
    let best: SteerButtonRole = 'turn-left';
    let bestDist = Infinity;
    for (const c of candidates) {
      const cx = c.rect.left + c.rect.width * 0.5;
      const dist = Math.abs(x - cx);
      if (dist < bestDist) {
        bestDist = dist;
        best = c.role;
      }
    }
    return best;
  }

  private hitRect(rect: DOMRect, x: number, y: number, pad: number): boolean {
    return (
      x >= rect.left - pad &&
      x <= rect.right + pad &&
      y >= rect.top - pad &&
      y <= rect.bottom + pad
    );
  }

  private syncVisualStates(): void {
    this.joyDriftBtn.classList.toggle('active', this.joyDriftPointers.size > 0);
    this.btnAccelPad.classList.toggle('active', this.btnAccelPointers.size > 0);

    let frontActive = false;
    let backActive = false;
    for (const role of this.btnLeftPointers.values()) {
      if (role === 'front') frontActive = true;
      if (role === 'back') backActive = true;
    }
    this.btnFront.classList.toggle('active', frontActive);
    this.btnBack.classList.toggle('active', backActive);

    let driftLeftActive = false;
    let turnLeftActive = false;
    let turnRightActive = false;
    let driftRightActive = false;
    for (const s of this.btnSteerPointers.values()) {
      if (s.steer > 0 && s.drift) driftLeftActive = true;
      else if (s.steer > 0 && !s.drift) turnLeftActive = true;
      else if (s.steer < 0 && !s.drift) turnRightActive = true;
      else if (s.steer < 0 && s.drift) driftRightActive = true;
    }

    this.btnDriftLeft.classList.toggle('active', driftLeftActive);
    this.btnTurnLeft.classList.toggle('active', turnLeftActive);
    this.btnTurnRight.classList.toggle('active', turnRightActive);
    this.btnDriftRight.classList.toggle('active', driftRightActive);
  }
}
