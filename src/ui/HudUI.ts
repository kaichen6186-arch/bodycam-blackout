import { GameEngine } from '../modes/GameEngine';
import { KillFeedEntry, RadioMessage } from '../types/game';
import { formatKeybind } from '../types/settings';
import { bus } from '../core/EventBus';
import { WEAPONS } from '../data/weaponsData';

export class HudUI {
  private root: HTMLElement;
  private liveLayer: HTMLElement | null = null;
  private modalLayer: HTMLElement | null = null;
  private killFeed: KillFeedEntry[] = [];
  private radioQueue: RadioMessage[] = [];
  private hitmarkerTimer = 0;
  private hitmarkerHeadshot = false;
  private banner: { title: string; subtitle: string; color: string; timer: number } | null = null;
  private damagePopup: { text: string; sub: string; color: string; timer: number } | null = null;
  private shopOpen = false;
  private squadOpen = false;
  private ammoPeekTimer = 0;
  private activeEngine: GameEngine | null = null;

  private waveData = { wave: 1, remaining: 0, isBlackout: false, isBoss: false, intermission: 0 };

  constructor(container: HTMLElement) {
    this.root = container;

    bus.on('kill', (k) => {
      this.killFeed.unshift(k);
      if (this.killFeed.length > 5) this.killFeed.pop();
    });
    bus.on('hitConfirm', (h) => {
      this.hitmarkerTimer = 0.16;
      this.hitmarkerHeadshot = h.zone === 'head';
    });
    bus.on('radio', (m) => {
      this.radioQueue.unshift(m);
      if (this.radioQueue.length > 3) this.radioQueue.pop();
    });
    bus.on('banner', (b) => {
      this.banner = {
        title: b.title,
        subtitle: b.subtitle ?? '',
        color: b.color === 'red' ? '#ef4444' : b.color === 'cyan' ? '#4cc9f0' : b.color === 'green' ? '#38d39f' : '#e5a93c',
        timer: b.duration ?? 2.5,
      };
    });
    bus.on('damagePopup', (d) => {
      this.damagePopup = { text: d.text, sub: d.sub ?? '', color: d.color, timer: 1.5 };
    });
    bus.on('waveChanged', (w) => {
      this.waveData = w;
    });
    bus.on('ammoChanged', () => {
      this.ammoPeekTimer = 3.2;
    });

    // Allow closing the paused Field Shop with Escape or the Field Shop hotkey (`B`)
    window.addEventListener('keydown', (e) => {
      if (!this.shopOpen || !this.activeEngine) return;
      const shopKey = this.activeEngine.settings.controls.keybinds.fieldShop;
      if (e.code === 'Escape' || e.code === shopKey) {
        e.preventDefault();
        e.stopPropagation();
        this.toggleShop(this.activeEngine, false);
      }
    });
  }

  private ensureLayers(): void {
    if (!this.liveLayer || !this.root.contains(this.liveLayer)) {
      this.root.innerHTML = `<div id="hud-live-layer"></div><div id="hud-modal-layer"></div>`;
      this.liveLayer = this.root.querySelector('#hud-live-layer');
      this.modalLayer = this.root.querySelector('#hud-modal-layer');
    }
  }

  toggleShop(engine: GameEngine, force?: boolean): void {
    this.activeEngine = engine;
    this.shopOpen = force !== undefined ? force : !this.shopOpen;
    if (this.shopOpen) {
      this.squadOpen = false;
      engine.hudModalOpen = true;
      engine.shopPaused = true;
      engine.input.setGameplayActive(false);
      engine.input.exitPointerLock();
    } else {
      engine.hudModalOpen = false;
      engine.shopPaused = false;
      if (engine.screen === 'playing') {
        engine.input.setGameplayActive(true);
        engine.input.requestPointerLock();
      }
    }
    this.renderModalLayer(engine);
  }

  toggleSquad(engine: GameEngine, force?: boolean): void {
    this.squadOpen = force !== undefined ? force : !this.squadOpen;
    if (this.squadOpen) {
      this.shopOpen = false;
      engine.hudModalOpen = true;
      engine.input.setGameplayActive(false);
      engine.input.exitPointerLock();
    } else {
      engine.hudModalOpen = false;
      if (engine.screen === 'playing') {
        engine.input.setGameplayActive(true);
        engine.input.requestPointerLock();
      }
    }
    this.renderModalLayer(engine);
  }

  closeOverlays(): void {
    this.shopOpen = false;
    this.squadOpen = false;
    if (this.activeEngine) {
      this.activeEngine.hudModalOpen = false;
      this.activeEngine.shopPaused = false;
    }
    this.liveLayer = null;
    this.modalLayer = null;
  }

  private renderModalLayer(engine: GameEngine): void {
    this.ensureLayers();
    if (!this.modalLayer) return;

    if (!this.shopOpen && !this.squadOpen) {
      this.modalLayer.innerHTML = '';
      return;
    }

    const wState = engine.player.getActiveWeaponState();
    if (this.shopOpen) {
      const isRange = engine.currentConfig.mode === 'range';
      this.modalLayer.innerHTML = `
        <div class="modal-backdrop" id="shop-backdrop">
          <div class="panel" style="width:560px;padding:24px;display:flex;flex-direction:column;gap:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <div>
                <div class="eyebrow">${isRange ? 'RANGE ARMORY RACK // PAUSED' : 'FIELD SUPPLY TERMINAL // GAME PAUSED'}</div>
                <h3 style="font-family:var(--font-display);font-size:28px;">${isRange ? 'HOT-SWAP ANY WEAPON' : `${engine.zombiePoints.toLocaleString()} PTS AVAILABLE`}</h3>
              </div>
              <button class="btn btn-sm" id="shop-close">CLOSE</button>
            </div>
            ${isRange ? `
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;max-height:320px;overflow-y:auto;">
                ${WEAPONS.map((w) => `<button class="weapon-item" data-hot="${w.id}"><div><div class="w-name">${w.name}</div><div class="w-meta">${w.caliber.toUpperCase()}</div></div></button>`).join('')}
              </div>
            ` : `
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <button class="weapon-item" data-sup="ammo"><div><div class="w-name">FULL AMMO CRATE</div><div class="w-meta">Refill primary & sidearm</div></div><span class="credits-pill">250</span></button>
                <button class="weapon-item" data-sup="plate"><div><div class="w-name">ARMOR PLATES x2</div><div class="w-meta">+100 Armor + 2 Spares</div></div><span class="credits-pill">300</span></button>
                <button class="weapon-item" data-sup="medkit"><div><div class="w-name">TRAUMA MEDKITS x2</div><div class="w-meta">Stops bleed + heals 60 HP</div></div><span class="credits-pill">350</span></button>
                <button class="weapon-item" data-sup="grenades"><div><div class="w-name">ORDNANCE PACK</div><div class="w-meta">+2 Frag & +2 Flashbang</div></div><span class="credits-pill">300</span></button>
                <button class="weapon-item" data-sup="heal"><div><div class="w-name">INSTANT STIM</div><div class="w-meta">Restore 100% HP now</div></div><span class="credits-pill">400</span></button>
                <button class="weapon-item" data-sup="overclock"><div><div class="w-name">AP OVERCLOCK +1</div><div class="w-meta">Tier ${wState.overclockTier}/3 (+28% Dmg)</div></div><span class="credits-pill">1200</span></button>
              </div>
            `}
          </div>
        </div>
      `;

      this.modalLayer.querySelector('#shop-close')?.addEventListener('click', () => this.toggleShop(engine, false));
      this.modalLayer.querySelectorAll('[data-sup]').forEach((el) => {
        el.addEventListener('click', () => {
          engine.buySupplyItem(el.getAttribute('data-sup')!);
          this.renderModalLayer(engine); // refresh PTS & Tier cleanly!
        });
      });
      this.modalLayer.querySelectorAll('[data-hot]').forEach((el) => {
        el.addEventListener('click', () => {
          engine.player.hotEquipWeapon(el.getAttribute('data-hot')!, engine.vm);
          engine.sound.playUI('click');
          this.toggleShop(engine, false);
        });
      });
      return;
    }

    if (this.squadOpen) {
      this.modalLayer.innerHTML = `
        <div class="modal-backdrop">
          <div class="panel" style="width:420px;padding:22px;display:flex;flex-direction:column;gap:8px;">
            <div class="eyebrow">ALPHA SQUAD RADIO ORDERS</div>
            <button class="weapon-item" data-order="follow"><div class="w-name">1. FOLLOW ME</div><div class="w-meta">Tight escort formation</div></button>
            <button class="weapon-item" data-order="hold"><div class="w-name">2. HOLD POSITION</div><div class="w-meta">Anchor & defend sector</div></button>
            <button class="weapon-item" data-order="push"><div class="w-name">3. PUSH AGGRESSIVELY</div><div class="w-meta">Seek & clear hostiles</div></button>
            <button class="weapon-item" data-order="regroup"><div class="w-name">4. REGROUP ON LEAD</div><div class="w-meta">Rally immediately</div></button>
            <button class="btn btn-sm" id="squad-close" style="margin-top:6px;">CLOSE</button>
          </div>
        </div>
      `;
      this.modalLayer.querySelector('#squad-close')?.addEventListener('click', () => this.toggleSquad(engine, false));
      this.modalLayer.querySelectorAll('[data-order]').forEach((el) => {
        el.addEventListener('click', () => {
          engine.issueSquadOrder(el.getAttribute('data-order') as any);
          this.toggleSquad(engine, false);
        });
      });
    }
  }

  update(dt: number, engine: GameEngine): void {
    this.ensureLayers();
    if (!this.liveLayer) return;

    const now = Date.now();
    this.killFeed = this.killFeed.filter((k) => now - k.timestamp < 5500);
    this.radioQueue = this.radioQueue.filter((r) => now - r.timestamp < 5200);
    this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
    this.ammoPeekTimer = Math.max(0, this.ammoPeekTimer - dt);
    if (this.banner) {
      this.banner.timer -= dt;
      if (this.banner.timer <= 0) this.banner = null;
    }
    if (this.damagePopup) {
      this.damagePopup.timer -= dt;
      if (this.damagePopup.timer <= 0) this.damagePopup = null;
    }

    const s = engine.settings;
    const p = engine.player;
    const wDef = p.getActiveWeaponDef();
    const wState = p.getActiveWeaponState();
    const wStats = p.getActiveWeaponStats();
    const kb = s.controls.keybinds;

    // Live Axon timestamp
    const d = new Date();
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;

    // Compass bearing
    let deg = Math.round(((-p.yaw * 180) / Math.PI) % 360);
    if (deg < 0) deg += 360;
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const dirLabel = dirs[Math.round(deg / 45) % 8];

    // Hardcore dims ammo until reload/inspect
    const ammoOpacity =
      s.gameplay.hudMode === 'hardcore' && !wState.reloading && this.ammoPeekTimer <= 0 ? 0.14 : 0.96;

    // Mode Header
    let modeHudHtml = '';
    if (engine.currentConfig.mode === 'tdm') {
      const rem = Math.max(0, engine.currentConfig.timeLimitSeconds - Math.floor(engine.matchTime));
      const mm = Math.floor(rem / 60);
      const ss = String(rem % 60).padStart(2, '0');
      modeHudHtml = `
        <div class="score-bar">
          <span class="score-alpha">ALPHA ${engine.alphaScore}</span>
          <span class="muted">${mm}:${ss}</span>
          <span class="score-syn">${engine.syndicateScore} SYNDICATE</span>
        </div>
      `;
    } else if (engine.currentConfig.mode === 'zombies') {
      const boss = engine.zombieAI.getActiveBoss();
      const waveBannerActive = Boolean(this.banner && this.banner.title.startsWith('WAVE'));
      modeHudHtml = waveBannerActive ? '' : `
        <div class="score-bar">
          <span style="color:var(--amber);">WAVE ${String(this.waveData.wave).padStart(2, '0')}</span>
          <span class="muted">${this.waveData.intermission > 0 ? `NEXT: ${Math.ceil(this.waveData.intermission)}S` : `${this.waveData.remaining} HOSTILES`}</span>
          <span style="color:var(--green);">${engine.zombiePoints.toLocaleString()} PTS</span>
        </div>
        ${boss ? `
          <div class="boss-bar">
            <div class="eyebrow" style="color:var(--red);font-size:9px;">ARMORED JUGGERNAUT // HVT</div>
            <div class="boss-bar-track"><div class="boss-bar-fill" style="width:${Math.max(0, Math.round((boss.hp / boss.maxHp) * 100))}%"></div></div>
          </div>
        ` : ''}
      `;
    } else if (engine.currentConfig.mode === 'ffa') {
      modeHudHtml = `
        <div class="score-bar">
          <span style="color:var(--amber);">FFA // ${engine.playerKills} / ${engine.currentConfig.scoreLimit} KILLS</span>
        </div>
      `;
    } else {
      modeHudHtml = `
        <div class="score-bar">
          <span style="color:var(--cyan);">FIRING RANGE</span>
          <span class="muted">[${formatKeybind(kb.fieldShop)}] GUNS • [L] ${engine.rangeBlackout ? 'LIGHTS ON' : 'BLACKOUT'}</span>
        </div>
      `;
    }

    // Scoreboard when Tab held
    const showScoreboard = engine.input.isHeld('scoreboard') && engine.screen === 'playing';
    let scoreboardHtml = '';
    if (showScoreboard) {
      const rows = engine.getScoreboardRows();
      scoreboardHtml = `
        <div class="modal-backdrop" style="pointer-events:none;">
          <div class="panel" style="width:680px;padding:22px;">
            <div class="eyebrow">TACTICAL ROSTER // ${engine.currentConfig.map.toUpperCase()}</div>
            <table class="scoreboard-table" style="margin-top:10px;">
              <thead><tr><th>OPERATOR</th><th>TEAM</th><th>K</th><th>D</th><th>HS</th><th>SCORE</th></tr></thead>
              <tbody>
                ${rows.map((r) => `
                  <tr class="${r.isPlayer ? 'is-player' : ''}">
                    <td>${r.name}</td>
                    <td style="color:${r.team === 'alpha' ? 'var(--cyan)' : r.team === 'syndicate' ? 'var(--red)' : 'var(--amber)'}">${r.team.toUpperCase()}</td>
                    <td>${r.kills}</td>
                    <td>${r.deaths}</td>
                    <td>${r.headshots}</td>
                    <td>${r.score}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    const osdHtml =
      s.bodycam.osdStyle === 'off' ? '' :
      s.bodycam.osdStyle === 'minimal' ? `
        <div class="axon-osd">${stamp}</div>
      ` : `
        <div class="axon-osd">
          <div>${stamp} &nbsp;UTC</div>
          <div style="opacity:0.9;">AXON BODY 4 &nbsp; ${s.bodycam.unitId}</div>
        </div>
      `;

    const telHtml =
      s.graphics.telemetry === 'off' ? '' :
      s.graphics.telemetry === 'fps' ? `<div class="hud-telemetry">${engine.pipeline.telemetry.fps} FPS</div>` : `
        <div class="hud-telemetry">
          ${engine.pipeline.telemetry.fps} FPS (${engine.pipeline.telemetry.frameMs}ms)<br/>
          DRAW ${engine.pipeline.telemetry.drawCalls} • EV ${engine.pipeline.telemetry.exposure}
        </div>
      `;

    const hintChips: string[] = [];
    if (s.gameplay.hudMode !== 'hardcore') {
      if (engine.currentConfig.mode === 'zombies' || engine.currentConfig.mode === 'range') {
        hintChips.push(`${formatKeybind(kb.fieldShop)} SHOP`);
      }
    }

    // Sliding compass bearing tape
    const compassTape = [-30, -15, 0, 15, 30]
      .map((off) => {
        const b = (deg + off + 360) % 360;
        const lbl = b === 0 ? 'N' : b === 90 ? 'E' : b === 180 ? 'S' : b === 270 ? 'W' : String(b).padStart(3, '0');
        return `<span style="opacity:${off === 0 ? 1 : 0.80};color:${off === 0 ? '#ffffff' : 'rgba(226,232,240,0.92)'};font-weight:${off === 0 ? 700 : 500};">${off === 0 ? `▾ ${lbl}` : lbl}</span>`;
      })
      .join('&nbsp;&nbsp;•&nbsp;&nbsp;');

    const scoped = engine.vm.scopeBlend > 0.05 && p.alive;
    const isAcog = engine.vm.scopeType === 'acog';
    const scopeSvg = scoped
      ? engine.vm.scopeType === 'pso1'
        ? `<svg class="scope-reticle" viewBox="-200 -200 400 400" xmlns="http://www.w3.org/2000/svg">
            <line x1="-195" y1="0" x2="-18" y2="0" stroke="#080a0c" stroke-width="2.2"/>
            <line x1="18" y1="0" x2="195" y2="0" stroke="#080a0c" stroke-width="2.2"/>
            <line x1="0" y1="106" x2="0" y2="195" stroke="#080a0c" stroke-width="1.4" opacity="0.5"/>
            ${[-120,-80,-40,40,80,120].map((x) => `<line x1="${x}" y1="-6" x2="${x}" y2="6" stroke="#080a0c" stroke-width="1.5"/>`).join('')}
            <polyline points="-10,12 0,0 10,12" fill="none" stroke="#ff3828" stroke-width="2.4" stroke-linejoin="miter"/>
            <polyline points="-7,38 0,29 7,38" fill="none" stroke="#ff3828" stroke-width="1.8" opacity="0.85"/>
            <polyline points="-7,66 0,57 7,66" fill="none" stroke="#ff3828" stroke-width="1.8" opacity="0.75"/>
            <polyline points="-7,94 0,85 7,94" fill="none" stroke="#ff3828" stroke-width="1.8" opacity="0.65"/>
            <path d="M -132 108 Q -88 102 -50 70" fill="none" stroke="#080a0c" stroke-width="1.8"/>
            <line x1="-132" y1="108" x2="-48" y2="108" stroke="#080a0c" stroke-width="1.5"/>
            <text x="-132" y="122" fill="#182026" font-family="monospace" font-size="11" font-weight="700">1.7m</text>
          </svg>`
        : isAcog
          ? `<svg class="scope-reticle" viewBox="-200 -200 400 400" xmlns="http://www.w3.org/2000/svg">
              <line x1="-195" y1="0" x2="-108" y2="0" stroke="#080a0c" stroke-width="4.4"/>
              <line x1="108" y1="0" x2="195" y2="0" stroke="#080a0c" stroke-width="4.4"/>
              <line x1="-108" y1="0" x2="-24" y2="0" stroke="#080a0c" stroke-width="1.6"/>
              <line x1="24" y1="0" x2="108" y2="0" stroke="#080a0c" stroke-width="1.6"/>
              <line x1="0" y1="14" x2="0" y2="152" stroke="#080a0c" stroke-width="1.7"/>
              <line x1="0" y1="152" x2="0" y2="195" stroke="#080a0c" stroke-width="4.2"/>
              <line x1="-18" y1="36" x2="18" y2="36" stroke="#080a0c" stroke-width="1.6"/>
              <line x1="-13" y1="68" x2="13" y2="68" stroke="#080a0c" stroke-width="1.6"/>
              <line x1="-9" y1="104" x2="9" y2="104" stroke="#080a0c" stroke-width="1.6"/>
              <line x1="-6" y1="140" x2="6" y2="140" stroke="#080a0c" stroke-width="1.6"/>
              <text x="23" y="40" fill="#0b0e12" font-family="monospace" font-size="10" font-weight="700">4</text>
              <text x="18" y="72" fill="#0b0e12" font-family="monospace" font-size="10" font-weight="700">6</text>
              <text x="14" y="108" fill="#0b0e12" font-family="monospace" font-size="10" font-weight="700">8</text>
              ${[-84,-56,56,84].map((x) => `<line x1="${x}" y1="-5" x2="${x}" y2="5" stroke="#080a0c" stroke-width="1.4"/>`).join('')}
              <polyline points="-11,13 0,0 11,13" fill="none" stroke="#ff3020" stroke-width="3.0" stroke-linejoin="miter" filter="drop-shadow(0 0 3px rgba(255,48,32,0.85))"/>
              <line x1="0" y1="8" x2="0" y2="17" stroke="#ff3020" stroke-width="2.2"/>
            </svg>`
          : `<svg class="scope-reticle" viewBox="-200 -200 400 400" xmlns="http://www.w3.org/2000/svg">
              <line x1="-195" y1="0" x2="-12" y2="0" stroke="#080a0c" stroke-width="1.5"/>
              <line x1="12" y1="0" x2="195" y2="0" stroke="#080a0c" stroke-width="1.5"/>
              <line x1="0" y1="-195" x2="0" y2="-12" stroke="#080a0c" stroke-width="1.5"/>
              <line x1="0" y1="12" x2="0" y2="195" stroke="#080a0c" stroke-width="1.5"/>
              <line x1="-195" y1="0" x2="-142" y2="0" stroke="#080a0c" stroke-width="5.2"/>
              <line x1="142" y1="0" x2="195" y2="0" stroke="#080a0c" stroke-width="5.2"/>
              <line x1="0" y1="-195" x2="0" y2="-142" stroke="#080a0c" stroke-width="5.2"/>
              <line x1="0" y1="142" x2="0" y2="195" stroke="#080a0c" stroke-width="5.2"/>
              ${[-108,-78,-48,-24,24,48,78,108].map((t) => `<circle cx="${t}" cy="0" r="2.1" fill="#080a0c"/><circle cx="0" cy="${t}" r="2.1" fill="#080a0c"/>`).join('')}
              ${[32,62,92,122].map((y, i) => `<line x1="${-(9 - i)}" y1="${y}" x2="${9 - i}" y2="${y}" stroke="#080a0c" stroke-width="1.4"/>`).join('')}
              <circle cx="0" cy="0" r="2.6" fill="#ff2d20"/>
            </svg>`
      : '';

    const scopeLabel =
      engine.vm.scopeType === 'pso1' ? 'PSO-1 4×24' :
      isAcog ? 'TA31 ACOG 4×32' : 'MIL-DOT FFP';
    const scopeHtml = scoped
      ? `<div class="sniper-scope-surround ${isAcog ? 'acog' : ''}" style="opacity:${engine.vm.scopeBlend.toFixed(3)};"></div>
         <div class="scope-aperture ${isAcog ? 'acog' : ''}" style="opacity:${engine.vm.scopeBlend.toFixed(3)};transform:translate(${(engine.vm.scopeSwayX * 1400).toFixed(1)}px, ${(engine.vm.scopeSwayY * 1400).toFixed(1)}px);">
           ${scopeSvg}
           <div class="scope-readout">${engine.vm.currentZoom.toFixed(1)}× &nbsp;•&nbsp; ${scopeLabel}</div>
         </div>`
      : '';

    const iffMarkers = p.alive && !scoped ? engine.getProjectedIndicators() : [];
    const iffSizeClass = `iff-size-${s.gameplay.iffIndicatorSize}`;
    const iffHtml = iffMarkers.length > 0
      ? `<div id="hud-iff-layer">
          ${iffMarkers.map((m) => {
            const isAlly = m.team === 'alpha';
            const cls = isAlly ? 'ally' : 'enemy';
            const glyph = isAlly ? '▼' : '◆';
            const hpColor = isAlly ? '#4cc9f0' : '#ef4444';
            const shortLabel = m.name.includes('"') ? m.name.split('"')[1] : m.name;
            return `<div class="iff-marker ${cls} ${iffSizeClass} ${m.occluded ? 'occluded' : ''}" style="left:${m.xPct.toFixed(2)}%;top:${m.yPct.toFixed(2)}%;">
              ${s.gameplay.iffShowNames ? `<div class="iff-label">${shortLabel} <span>${m.dist}M</span></div>` : ''}
              <div class="iff-glyph">${glyph}</div>
              ${s.gameplay.iffShowHealth ? `<div class="iff-hp"><div class="iff-hp-fill" style="width:${Math.round(m.hpFrac * 100)}%;background:${hpColor};"></div></div>` : ''}
            </div>`;
          }).join('')}
        </div>`
      : '';

    this.liveLayer.innerHTML = `
      ${scopeHtml}
      <div class="hud-layer">
        ${iffHtml}
        ${osdHtml}
        ${telHtml}

        <div class="hud-top-center">
          <div class="compass-strip">${compassTape}</div>
          ${modeHudHtml}
        </div>

        <div class="killfeed">
          ${this.killFeed.map((k) => `
            <div class="kf-row">
              <span style="color:${k.killerTeam === 'alpha' ? 'var(--cyan)' : 'var(--red)'}">${k.killerName}</span>
              <span class="muted">[${k.weaponName}${k.headshot ? ' HS' : ''}]</span>
              <span style="color:${k.victimTeam === 'alpha' ? 'var(--cyan)' : k.victimTeam === 'zombie' ? 'var(--amber)' : 'var(--red)'}">${k.victimName}</span>
            </div>
          `).join('')}
        </div>

        <div class="radio-ticker">
          ${this.radioQueue.map((m) => `
            <div class="radio-msg ${m.priority}">
              <span style="color:var(--cyan);font-weight:700;">${m.sender}:</span> ${m.text}
            </div>
          `).join('')}
        </div>

        ${s.gameplay.crosshair !== 'off' && p.isAds === false && !scoped && p.alive && !(wStats.hasLaser && engine.vm.laserOn) ? `
          <div class="crosshair"><div class="ch-dot"></div></div>
        ` : ''}

        ${this.hitmarkerTimer > 0 && s.gameplay.hitmarkerStyle !== 'off' ? `
          <div class="hitmarker ${this.hitmarkerHeadshot ? 'headshot' : ''}"></div>
        ` : ''}

        ${this.damagePopup ? `
          <div style="position:fixed;top:44%;left:54%;font-family:var(--font-mono);font-weight:700;color:${this.damagePopup.color};text-shadow:0 1px 4px #000;">
            ${this.damagePopup.text}
            <div style="font-size:10px;color:#fff;">${this.damagePopup.sub}</div>
          </div>
        ` : ''}

        ${this.banner ? `
          <div class="center-banner" style="border-color:${this.banner.color};">
            <h2 style="color:${this.banner.color};">${this.banner.title}</h2>
            ${this.banner.subtitle ? `<p>${this.banner.subtitle}</p>` : ''}
          </div>
        ` : ''}

        <div class="hud-vitals">
          ${p.spawnInvulnTimer > 0 ? `
            <div class="mono" style="font-size:10px;letter-spacing:0.12em;color:var(--cyan);margin-bottom:3px;text-shadow:0 0 8px rgba(76,201,240,0.45);">
              ● SPAWN PROTECTION ${p.spawnInvulnTimer.toFixed(1)}S
            </div>
          ` : ''}
          <div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:11px;">
            <span>HP <b>${Math.ceil(p.hp)}</b>${p.bleeding ? ' <span style="color:var(--red);">BLEEDING</span>' : ''}</span>
            <span style="color:var(--cyan);">ARMOR <b>${Math.ceil(p.armor)}</b></span>
          </div>
          <div class="vital-track"><div class="vital-fill-hp ${p.hp < 35 ? 'low' : ''}" style="width:${(p.hp / p.maxHp) * 100}%"></div></div>
          <div class="vital-track"><div class="vital-fill-armor" style="width:${(p.armor / p.maxArmor) * 100}%"></div></div>
          <div class="vital-track" style="height:3px;"><div class="vital-fill-stam" style="width:${Math.min(100, p.stamina)}%"></div></div>
          <div class="gear-strip">
            <span class="gear-chip ${engine.vm.flashlightOn ? 'on' : ''}">${formatKeybind(kb.flashlight)} ${p.nvgActive ? 'IR FLOOD' : 'LIGHT'}</span>
            <span class="gear-chip ${p.nvgActive ? 'on' : ''}">${formatKeybind(kb.nvg)} NVG</span>
            <span class="gear-chip">${formatKeybind(kb.medkit)} MED ${p.medkits}</span>
            <span class="gear-chip">${formatKeybind(kb.armorPlate)} PLT ${p.sparePlates}</span>
            ${hintChips.map((h) => `<span class="gear-chip">${h}</span>`).join('')}
          </div>
        </div>

        <div class="hud-weapon" style="opacity:${ammoOpacity};">
          <div class="mono muted" style="font-size:10px;letter-spacing:0.14em;">
            ${wDef.caliber.toUpperCase()} • ${wDef.boltAction ? 'BOLT' : (wDef.fireModes[wState.fireModeIndex] ?? 'auto').toUpperCase()}${wStats.suppressed ? ' • SUPP' : ''}
          </div>
          <div style="font-family:var(--font-display);font-size:18px;font-weight:700;letter-spacing:0.08em;">${wDef.shortName}</div>
          <div class="ammo-big">
            ${wState.reloading ? '<span style="color:var(--amber);font-size:28px;">RELOADING</span>' : `${wState.ammoInMag}<span> / ${wState.reserveAmmo}</span>`}
          </div>
        </div>

        ${!p.alive ? `
          <div class="no-signal-overlay">
            <div style="font-size:32px;font-weight:700;">NO SIGNAL</div>
            <div style="font-size:13px;margin-top:8px;opacity:0.8;">RECONNECTING BODYCAM FEED... ${Math.ceil(p.deathTimer)}S</div>
          </div>
        ` : ''}
      </div>
      ${scoreboardHtml}
    `;
  }
}
