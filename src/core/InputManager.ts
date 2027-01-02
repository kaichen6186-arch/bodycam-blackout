import { GameSettings, KeybindAction } from '../types/settings';
import { bus } from './EventBus';

export class InputManager {
  private canvas: HTMLCanvasElement;
  private settings: GameSettings;
  private keysDown = new Set<string>();
  private keysJustPressed = new Set<string>();
  private mouseDeltaX = 0;
  private mouseDeltaY = 0;
  private wheelDelta = 0;
  private pointerLocked = false;
  private active = false; // true only during active gameplay (not menu/pause)
  private capturingCallback: ((code: string) => void) | null = null;

  // Toggle states
  private crouchToggled = false;
  private adsToggled = false;
  private sprintToggled = false;
  private leanLeftToggled = false;
  private leanRightToggled = false;

  // Fallback drag-look when PointerLock isn't granted
  private fallbackLookActive = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  // PointerLock spike guard (macOS/Chrome fires warp spikes on lock entry & occasional outliers)
  private lockWarmupEvents = 0;
  private recentMouseMag = 6;

  constructor(canvas: HTMLCanvasElement, settings: GameSettings) {
    this.canvas = canvas;
    this.settings = settings;
    this.bindEvents();
  }

  updateSettings(settings: GameSettings): void {
    this.settings = settings;
  }

  setGameplayActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.keysDown.clear();
      this.keysJustPressed.clear();
      this.mouseDeltaX = 0;
      this.mouseDeltaY = 0;
      this.adsToggled = false;
      this.leanLeftToggled = false;
      this.leanRightToggled = false;
      this.sprintToggled = false;
    }
  }

  isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  requestPointerLock(): void {
    try {
      if (document.pointerLockElement !== this.canvas) {
        let p: Promise<void> | undefined;
        try {
          // Request raw OS mouse input without browser/OS warp acceleration when supported
          p = (this.canvas.requestPointerLock as any)?.({ unadjustedMovement: true });
        } catch {
          p = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
        }
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            try {
              const p2 = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
              if (p2 && typeof p2.catch === 'function') p2.catch(() => {});
            } catch {
              // fallback look works cleanly if browser blocks lock
            }
          });
        }
      }
    } catch {
      // ignore
    }
  }

  exitPointerLock(): void {
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } catch {
      // ignore
    }
  }

  startKeyCapture(cb: (code: string) => void): void {
    this.capturingCallback = cb;
  }

  cancelKeyCapture(): void {
    this.capturingCallback = null;
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.capturingCallback) {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        this.capturingCallback = null;
        return;
      }
      const cb = this.capturingCallback;
      this.capturingCallback = null;
      cb(e.code);
      return;
    }

    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    if (this.active && (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow'))) {
      e.preventDefault();
    }

    if (!this.keysDown.has(e.code)) {
      this.keysJustPressed.add(e.code);
      this.handleTogglePress(e.code);
    }
    this.keysDown.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  private onMouseDown = (e: MouseEvent): void => {
    const code = `Mouse${e.button}`;
    if (this.capturingCallback) {
      e.preventDefault();
      e.stopPropagation();
      const cb = this.capturingCallback;
      this.capturingCallback = null;
      cb(code);
      return;
    }

    if (!this.active) return;

    // Ignore clicks on UI overlays
    if (e.target !== this.canvas) return;

    if (!this.pointerLocked) {
      this.requestPointerLock();
      this.fallbackLookActive = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    }

    if (!this.keysDown.has(code)) {
      this.keysJustPressed.add(code);
      this.handleTogglePress(code);
    }
    this.keysDown.add(code);
  };

  private onMouseUp = (e: MouseEvent): void => {
    const code = `Mouse${e.button}`;
    this.keysDown.delete(code);
    if (e.button === 0) {
      this.fallbackLookActive = false;
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.active) return;
    if (this.pointerLocked) {
      // Ignore the first 2 events right after entering PointerLock (macOS/Chrome cursor warp spike)
      if (this.lockWarmupEvents > 0) {
        this.lockWarmupEvents--;
        return;
      }
      const rawX = e.movementX;
      const rawY = e.movementY;
      const mag = Math.hypot(rawX, rawY);
      // Reject true browser PointerLock teleport anomalies while preserving fast intentional flicks
      const outlierLimit = Math.max(170, this.recentMouseMag * 7.5 + 110);
      if (mag > 420 || (mag > outlierLimit && mag > 220)) {
        return;
      }
      this.recentMouseMag = this.recentMouseMag * 0.82 + Math.min(mag, 85) * 0.18;
      this.mouseDeltaX += rawX;
      this.mouseDeltaY += rawY;
    } else if (this.fallbackLookActive) {
      this.mouseDeltaX += e.clientX - this.lastPointerX;
      this.mouseDeltaY += e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    }
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.active) return;
    this.wheelDelta += Math.sign(e.deltaY);
  };

  private onContextMenu = (e: MouseEvent): void => {
    if (this.active || e.target === this.canvas) {
      e.preventDefault();
    }
  };

  private onBlur = (): void => {
    this.keysDown.clear();
    this.fallbackLookActive = false;
  };

  private onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
    if (this.pointerLocked) {
      this.lockWarmupEvents = 2;
      this.mouseDeltaX = 0;
      this.mouseDeltaY = 0;
      this.recentMouseMag = 6;
    }
    bus.emit('pointerLockChanged', this.pointerLocked);
  };

  private handleTogglePress(code: string): void {
    if (!this.active) return;
    const kb = this.settings.controls.keybinds;
    if (code === kb.crouch && this.settings.controls.toggleCrouch) {
      this.crouchToggled = !this.crouchToggled;
    }
    if (code === kb.ads && this.settings.controls.toggleAds) {
      this.adsToggled = !this.adsToggled;
    }
    if (code === kb.sprint && this.settings.controls.toggleSprint) {
      this.sprintToggled = !this.sprintToggled;
    }
    if (code === kb.leanLeft && this.settings.controls.toggleLean) {
      this.leanLeftToggled = !this.leanLeftToggled;
      if (this.leanLeftToggled) this.leanRightToggled = false;
    }
    if (code === kb.leanRight && this.settings.controls.toggleLean) {
      this.leanRightToggled = !this.leanRightToggled;
      if (this.leanRightToggled) this.leanLeftToggled = false;
    }
  }

  isHeld(action: KeybindAction): boolean {
    if (!this.active) return false;
    const code = this.settings.controls.keybinds[action];
    if (action === 'crouch' && this.settings.controls.toggleCrouch) return this.crouchToggled;
    if (action === 'ads' && this.settings.controls.toggleAds) return this.adsToggled;
    if (action === 'sprint' && this.settings.controls.toggleSprint) return this.sprintToggled;
    if (action === 'leanLeft' && this.settings.controls.toggleLean) return this.leanLeftToggled;
    if (action === 'leanRight' && this.settings.controls.toggleLean) return this.leanRightToggled;
    return this.keysDown.has(code);
  }

  wasPressed(action: KeybindAction): boolean {
    if (!this.active) return false;
    const code = this.settings.controls.keybinds[action];
    return this.keysJustPressed.has(code);
  }

  wasCodePressed(code: string): boolean {
    return this.keysJustPressed.has(code);
  }

  setCrouchState(v: boolean): void {
    this.crouchToggled = v;
  }

  setSprintState(v: boolean): void {
    this.sprintToggled = v;
  }

  consumeMouseDelta(): { x: number; y: number } {
    const res = { x: this.mouseDeltaX, y: this.mouseDeltaY };
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    return res;
  }

  consumeWheel(): number {
    const w = this.wheelDelta;
    this.wheelDelta = 0;
    return w;
  }

  endFrame(): void {
    this.keysJustPressed.clear();
  }
}
