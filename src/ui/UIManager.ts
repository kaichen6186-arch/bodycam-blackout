import { GameEngine, EngineScreen } from '../modes/GameEngine';
import { MainMenuUI } from './MainMenuUI';
import { HudUI } from './HudUI';
import { SettingsUI } from './SettingsUI';
import { renderAfterAction } from './AfterActionUI';
import { bus } from '../core/EventBus';
import { MatchSummary } from '../types/game';

export class UIManager {
  private root: HTMLElement;
  private engine: GameEngine;
  private menuUI = new MainMenuUI();
  private hudUI: HudUI;
  private pauseSettingsUI = new SettingsUI();
  private lastScreen: EngineScreen | null = null;
  private pauseShowSettings = false;
  private lastSummary: MatchSummary | null = null;
  private hudAccum = 0;

  // 3D Armory workbench mouse orbit state
  private dragging = false;
  private lastX = 0;
  private lastY = 0;

  constructor(root: HTMLElement, engine: GameEngine) {
    this.root = root;
    this.engine = engine;
    this.hudUI = new HudUI(root);

    bus.on('openShop', () => {
      if (this.engine.screen === 'playing') this.hudUI.toggleShop(this.engine);
    });
    bus.on('squadMenu', () => {
      if (this.engine.screen === 'playing') this.hudUI.toggleSquad(this.engine);
    });
    bus.on('matchEnded', (summary) => {
      this.lastSummary = summary;
      this.hudUI.closeOverlays();
      this.renderScreen('summary');
    });

    // Workbench drag-orbit on canvas
    engine.canvas.addEventListener('mousedown', (e) => {
      if (engine.screen === 'menu') {
        this.dragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      }
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.dragging || engine.screen !== 'menu') return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      engine.orbitYaw -= dx * 0.008;
      engine.orbitPitch = Math.max(-0.45, Math.min(0.65, engine.orbitPitch + dy * 0.006));
    });
    window.addEventListener('mouseup', () => {
      this.dragging = false;
    });
    engine.canvas.addEventListener(
      'wheel',
      (e) => {
        if (engine.screen === 'menu' && engine.armoryFocus) {
          engine.orbitZoom = Math.max(0.55, Math.min(2.8, engine.orbitZoom + Math.sign(e.deltaY) * 0.1));
        }
      },
      { passive: true }
    );

    this.renderScreen('menu');
  }

  private renderScreen(screen: EngineScreen): void {
    this.lastScreen = screen;
    if (screen === 'menu') {
      this.hudUI.closeOverlays();
      this.pauseShowSettings = false;
      this.menuUI.render(this.root, this.engine);
    } else if (screen === 'loading') {
      this.hudUI.closeOverlays();
      this.renderLoading();
    } else if (screen === 'paused') {
      this.hudUI.closeOverlays();
      this.renderPause();
    } else if (screen === 'summary' && this.lastSummary) {
      renderAfterAction(this.root, this.lastSummary, {
        onPlayAgain: () => this.engine.startMatch(this.engine.currentConfig),
        onArmory: () => {
          this.menuUI.activeTab = 'armory';
          this.engine.returnToMenu();
        },
        onMenu: () => {
          this.menuUI.activeTab = 'deploy';
          this.engine.returnToMenu();
        },
      });
    } else if (screen === 'playing') {
      this.hudUI.update(0, this.engine);
    }
  }

  private renderLoading(): void {
    const pct = Math.max(0, Math.min(100, Math.round(this.engine.loadingProgress)));
    this.root.innerHTML = `
      <div class="modal-backdrop" style="background:rgba(5,7,10,0.96);flex-direction:column;gap:18px;">
        <div class="panel" style="width:min(520px,90vw);padding:32px;display:flex;flex-direction:column;gap:14px;">
          <div class="eyebrow" style="color:var(--amber);">● DEPLOYING OPERATION // ${this.engine.currentConfig.mode.toUpperCase()}</div>
          <h2 style="font-family:var(--font-display);font-size:38px;letter-spacing:0.1em;margin:0;">${this.engine.loadingMapName || this.engine.currentConfig.map.toUpperCase()}</h2>
          <div style="width:100%;height:6px;background:rgba(255,255,255,0.10);overflow:hidden;border-radius:1px;">
            <div id="load-bar-fill" style="height:100%;width:${pct}%;background:var(--amber);transition:width 0.12s linear;"></div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;" class="mono">
            <span id="load-stage-txt" style="font-size:11px;color:var(--text-dim);letter-spacing:0.1em;">${this.engine.loadingStage || 'PREPARING SECTOR...'}</span>
            <span id="load-pct-txt" style="font-size:12px;color:var(--amber);font-weight:700;">${pct}%</span>
          </div>
          <div class="mono muted" style="font-size:10px;border-top:1px solid var(--border);padding-top:10px;letter-spacing:0.08em;">
            [WASD] MOVE • [SHIFT] SPRINT • [C] CROUCH • [Q/E] LEAN • [F] LIGHT • [N] NVG • [R] RELOAD
          </div>
        </div>
      </div>
    `;
  }

  private renderPause(): void {
    if (this.pauseShowSettings) {
      this.root.innerHTML = `<div class="modal-backdrop"><div id="pause-set-slot" style="width:94vw;max-width:980px;height:86vh;"></div></div>`;
      const slot = this.root.querySelector('#pause-set-slot') as HTMLElement;
      this.pauseSettingsUI.render(slot, this.engine, () => {
        this.pauseShowSettings = false;
        this.renderPause();
      });
      return;
    }

    this.root.innerHTML = `
      <div class="modal-backdrop">
        <div class="panel" style="width:380px;padding:28px;display:flex;flex-direction:column;gap:12px;">
          <div class="eyebrow">OPERATION PAUSED</div>
          <h2 style="font-family:var(--font-display);font-size:34px;letter-spacing:0.12em;">BODYCAM: BLACKOUT</h2>
          <div class="mono muted" style="font-size:11px;margin-bottom:6px;">
            ${this.engine.currentConfig.mode.toUpperCase()} // ${this.engine.currentConfig.map.toUpperCase()}
          </div>
          <button class="btn btn-primary" id="pm-resume">Resume Operation</button>
          <button class="btn" id="pm-settings">Settings & Keybinds</button>
          <button class="btn" id="pm-restart">Restart Match</button>
          <button class="btn btn-danger" id="pm-menu">Exit to Main Menu</button>
        </div>
      </div>
    `;

    this.root.querySelector('#pm-resume')?.addEventListener('click', () => {
      this.engine.sound.playUI('click');
      this.engine.resumeMatch();
    });
    this.root.querySelector('#pm-settings')?.addEventListener('click', () => {
      this.engine.sound.playUI('click');
      this.pauseShowSettings = true;
      this.renderPause();
    });
    this.root.querySelector('#pm-restart')?.addEventListener('click', () => {
      this.engine.sound.playUI('click');
      this.engine.startMatch(this.engine.currentConfig);
    });
    this.root.querySelector('#pm-menu')?.addEventListener('click', () => {
      this.engine.sound.playUI('click');
      this.engine.returnToMenu();
    });
  }

  tick(dt: number): void {
    if (this.engine.screen !== this.lastScreen) {
      this.renderScreen(this.engine.screen);
    }
    if (this.engine.screen === 'loading') {
      const pct = Math.max(0, Math.min(100, Math.round(this.engine.loadingProgress)));
      const bar = this.root.querySelector('#load-bar-fill') as HTMLElement | null;
      const stage = this.root.querySelector('#load-stage-txt');
      const pctEl = this.root.querySelector('#load-pct-txt');
      if (bar) bar.style.width = `${pct}%`;
      if (stage) stage.textContent = this.engine.loadingStage;
      if (pctEl) pctEl.textContent = `${pct}%`;
    } else if (this.engine.screen === 'playing') {
      this.hudAccum += dt;
      if (this.hudAccum >= 0.05) { // crisp 20Hz DOM HUD refresh (zero lag on 3D frame rate!)
        this.hudUI.update(this.hudAccum, this.engine);
        this.hudAccum = 0;
      }
    }
  }
}
