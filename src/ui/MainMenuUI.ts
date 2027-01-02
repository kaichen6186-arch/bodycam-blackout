import { GameEngine } from '../modes/GameEngine';
import { GameModeId, MapId } from '../types/game';
import { WEAPONS } from '../data/weaponsData';
import { getRankFromXp } from '../data/ranksData';
import { CONTRACTS, PERKS } from '../data/attachmentsData';
import { ArmoryShopUI } from './ArmoryShopUI';
import { SettingsUI } from './SettingsUI';

export type MenuTab = 'deploy' | 'armory' | 'perks' | 'contracts' | 'career' | 'settings';

export class MainMenuUI {
  public activeTab: MenuTab = 'deploy';
  private armoryUI = new ArmoryShopUI();
  private settingsUI = new SettingsUI();

  render(container: HTMLElement, engine: GameEngine): void {
    const r = getRankFromXp(engine.profile.xp);
    engine.armoryFocus = this.activeTab === 'armory';

    container.innerHTML = `
      <div class="menu-shell">
        <div class="menu-topbar">
          <div class="brand-mark">
            <div class="brand-dot"></div>
            <div>
              <div class="brand-title">BODYCAM: <span>BLACKOUT</span></div>
              <div class="mono muted" style="font-size:8.5px;letter-spacing:0.16em;white-space:nowrap;">AXON TACTICAL SIMULATION // BUILD 5.5</div>
            </div>
          </div>

          <div class="nav-tabs">
            ${([
              ['deploy', 'DEPLOY'],
              ['armory', 'ARMORY & SHOP'],
              ['perks', 'PERKS'],
              ['contracts', 'CONTRACTS'],
              ['career', 'CAREER'],
              ['settings', 'SETTINGS'],
            ] as Array<[MenuTab, string]>).map(([id, label]) => `
              <button class="nav-tab ${this.activeTab === id ? 'active' : ''}" data-nav="${id}">${label}</button>
            `).join('')}
          </div>

          <div class="operator-badge">
            <div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="rank-pill">LVL ${r.rank}</span>
                <span style="font-family:var(--font-display);font-weight:700;letter-spacing:0.08em;">${engine.settings.bodycam.callsign}</span>
              </div>
              <div class="xp-bar"><div class="xp-bar-fill" style="width:${Math.round(r.progress * 100)}%"></div></div>
            </div>
            <div style="border-left:1px solid var(--border);padding-left:12px;">
              <div class="eyebrow" style="font-size:8px;color:var(--text-dim);">CREDITS</div>
              <div class="credits-pill">${engine.profile.credits.toLocaleString()} CR</div>
            </div>
          </div>
        </div>

        <div class="menu-body" id="menu-body-slot"></div>
      </div>
    `;

    container.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        engine.audio.unlock();
        engine.sound.playUI('click');
        this.activeTab = btn.getAttribute('data-nav') as MenuTab;
        if (this.activeTab === 'armory') {
          engine.setWorkbenchWeapon(engine.inspectWeaponId);
        }
        this.render(container, engine);
      });
    });

    const slot = container.querySelector('#menu-body-slot') as HTMLElement;
    if (this.activeTab === 'deploy') this.renderDeploy(slot, engine);
    else if (this.activeTab === 'armory') this.armoryUI.render(slot, engine);
    else if (this.activeTab === 'perks') this.renderPerks(slot, engine);
    else if (this.activeTab === 'contracts') this.renderContracts(slot, engine);
    else if (this.activeTab === 'career') this.renderCareer(slot, engine);
    else this.settingsUI.render(slot, engine);
  }

  private renderDeploy(slot: HTMLElement, engine: GameEngine): void {
    const cfg = engine.currentConfig;
    const modes: Array<[GameModeId, string, string]> = [
      ['tdm', 'TEAM DEATHMATCH', 'Bot Squad + Enemy AI'],
      ['zombies', 'ZOMBIE OUTBREAK', 'Waves, Boss & Blackouts'],
      ['ffa', 'KILLHOUSE FFA', 'Solo 8-Bot Arena'],
      ['range', 'FIRING RANGE', 'Targets & Ballistics Lab'],
    ];
    const maps: Array<[MapId, string, string]> = [
      ['millworks', 'SECTOR 04: MILLWORKS', 'Industrial Factory & Yard'],
      ['pripyat', 'PRIPYAT COURT', 'Rain Dusk CQB Block'],
      ['quarantine', 'SITE 19: SUBWAY', 'Pitch-Dark NVG Bunker'],
      ['range', 'KILLHOUSE RANGE', '10–75M Steel Targets'],
    ];

    slot.innerHTML = `
      <div class="deploy-layout">
        <div class="deploy-hero">
          <div class="eyebrow">● LIVE BODYCAM FEED // OPTICS CALIBRATED</div>
          <h1>RAW.<br/>UNFILTERED.<br/><span style="color:var(--amber);">TACTICAL.</span></h1>
          <p>
            Hyper-realistic chest-rig perspective with Brown-Conrady fisheye optics, real-time N8AO contact shadows, dynamic auto-exposure, free-aim deadzone, ${WEAPONS.length} customizable weapons, mic-clipped spatial gunfire, and tactical AI squads.
          </p>
        </div>

        <div class="panel deploy-card interactive">
          <div class="eyebrow">OPERATION SETUP</div>
          <div class="mode-grid">
            ${modes.map(([id, title, sub]) => `
              <button class="choice-card ${cfg.mode === id ? 'selected' : ''}" data-mode="${id}">
                <div class="c-title">${title}</div>
                <div class="c-sub">${sub}</div>
              </button>
            `).join('')}
          </div>

          <div class="eyebrow" style="margin-top:4px;">DEPLOYMENT SECTOR</div>
          <div class="map-row">
            ${maps.map(([id, title, sub]) => `
              <button class="choice-card ${cfg.map === id ? 'selected' : ''}" data-map="${id}">
                <div class="c-title" style="font-size:13px;">${title}</div>
                <div class="c-sub">${sub}</div>
              </button>
            `).join('')}
          </div>

          <div class="field-grid">
            <div class="field">
              <label>AI Difficulty</label>
              <select id="opt-diff">
                <option value="recruit" ${cfg.difficulty === 'recruit' ? 'selected' : ''}>Recruit</option>
                <option value="veteran" ${cfg.difficulty === 'veteran' ? 'selected' : ''}>Veteran</option>
                <option value="tactical" ${cfg.difficulty === 'tactical' ? 'selected' : ''}>Tactical</option>
                <option value="nightmare" ${cfg.difficulty === 'nightmare' ? 'selected' : ''}>Nightmare</option>
              </select>
            </div>
            <div class="field">
              <label>Lighting / Time</label>
              <select id="opt-time">
                <option value="default" ${cfg.timeOfDay === 'default' ? 'selected' : ''}>Standard Ops</option>
                <option value="blackout" ${cfg.timeOfDay === 'blackout' ? 'selected' : ''}>Total Blackout (NVG)</option>
              </select>
            </div>
            ${cfg.mode === 'tdm' ? `
              <div class="field">
                <label>Team Size</label>
                <select id="opt-size">
                  <option value="4" ${cfg.teamSize === 4 ? 'selected' : ''}>4 v 4</option>
                  <option value="5" ${cfg.teamSize === 5 ? 'selected' : ''}>5 v 5</option>
                  <option value="6" ${cfg.teamSize === 6 ? 'selected' : ''}>6 v 6</option>
                </select>
              </div>
              <div class="field">
                <label>Score Limit</label>
                <select id="opt-score">
                  <option value="25" ${cfg.scoreLimit === 25 ? 'selected' : ''}>25 Kills</option>
                  <option value="40" ${cfg.scoreLimit === 40 ? 'selected' : ''}>40 Kills</option>
                  <option value="60" ${cfg.scoreLimit === 60 ? 'selected' : ''}>60 Kills</option>
                </select>
              </div>
            ` : cfg.mode === 'zombies' ? `
              <div class="field" style="grid-column:span 2;">
                <label>Co-Op Friendly Bot Squadmates</label>
                <select id="opt-allies">
                  <option value="0" ${cfg.allyBotsZombies === 0 ? 'selected' : ''}>0 (Solo Hardcore)</option>
                  <option value="1" ${cfg.allyBotsZombies === 1 ? 'selected' : ''}>1 Bot Teammate</option>
                  <option value="2" ${cfg.allyBotsZombies === 2 ? 'selected' : ''}>2 Bot Teammates</option>
                  <option value="3" ${cfg.allyBotsZombies === 3 ? 'selected' : ''}>3 Bot Teammates</option>
                </select>
              </div>
            ` : ''}
          </div>

          <button class="btn btn-primary" id="btn-deploy" style="padding:14px;font-size:16px;margin-top:4px;">
            DEPLOY OPERATION →
          </button>
          <div class="mono muted" style="font-size:9px;text-align:center;white-space:nowrap;">
            [WASD] MOVE • [Q/E] LEAN • [F] LIGHT • [N] NVG • [B] SHOP • [Z] SQUAD
          </div>
        </div>
      </div>
    `;

    slot.querySelectorAll('[data-mode]').forEach((el) => {
      el.addEventListener('click', () => {
        engine.sound.playUI('click');
        const mode = el.getAttribute('data-mode') as GameModeId;
        engine.currentConfig.mode = mode;
        if (mode === 'range') engine.currentConfig.map = 'range';
        else if (engine.currentConfig.map === 'range') engine.currentConfig.map = 'millworks';
        this.renderDeploy(slot, engine);
      });
    });

    slot.querySelectorAll('[data-map]').forEach((el) => {
      el.addEventListener('click', () => {
        engine.sound.playUI('click');
        engine.currentConfig.map = el.getAttribute('data-map') as MapId;
        this.renderDeploy(slot, engine);
      });
    });

    slot.querySelector('#opt-diff')?.addEventListener('change', (e) => {
      engine.currentConfig.difficulty = (e.target as HTMLSelectElement).value as any;
    });
    slot.querySelector('#opt-time')?.addEventListener('change', (e) => {
      engine.currentConfig.timeOfDay = (e.target as HTMLSelectElement).value as any;
    });
    slot.querySelector('#opt-size')?.addEventListener('change', (e) => {
      engine.currentConfig.teamSize = parseInt((e.target as HTMLSelectElement).value, 10);
    });
    slot.querySelector('#opt-score')?.addEventListener('change', (e) => {
      engine.currentConfig.scoreLimit = parseInt((e.target as HTMLSelectElement).value, 10);
    });
    slot.querySelector('#opt-allies')?.addEventListener('change', (e) => {
      engine.currentConfig.allyBotsZombies = parseInt((e.target as HTMLSelectElement).value, 10);
    });

    slot.querySelector('#btn-deploy')?.addEventListener('click', () => {
      engine.audio.unlock();
      engine.sound.playUI('click');
      engine.startMatch(engine.currentConfig);
    });
  }

  private renderPerks(slot: HTMLElement, engine: GameEngine): void {
    const p = engine.profile;
    slot.innerHTML = `
      <div class="panel grid-panel interactive">
        <div style="display:flex;justify-content:space-between;align-items:flex-end;">
          <div>
            <div class="eyebrow">TACTICAL SPECIALIZATIONS</div>
            <h2 style="font-family:var(--font-display);font-size:32px;letter-spacing:0.08em;">OPERATOR PERKS (${p.activePerks.length}/3)</h2>
          </div>
          <span class="credits-pill">${p.credits.toLocaleString()} CR</span>
        </div>
        <div class="cards-grid">
          ${PERKS.map((pk) => {
            const owned = p.unlockedPerks.includes(pk.id);
            const active = p.activePerks.includes(pk.id);
            return `
              <div class="contract-card ${active ? 'done' : ''}">
                <div style="display:flex;justify-content:space-between;">
                  <span class="eyebrow">${pk.category}</span>
                  <span class="mono" style="font-size:11px;color:var(--amber);">${pk.effectShort}</span>
                </div>
                <div style="font-family:var(--font-display);font-size:20px;font-weight:700;">${pk.name}</div>
                <div class="muted" style="font-size:12px;flex:1;">${pk.description}</div>
                <button class="btn btn-sm ${active ? 'btn-primary' : ''}" data-perk="${pk.id}" ${!owned && p.credits < pk.price ? 'disabled' : ''}>
                  ${active ? 'EQUIPPED (CLICK REMOVE)' : owned ? 'EQUIP PERK' : `UNLOCK ${pk.price} CR`}
                </button>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    slot.querySelectorAll('[data-perk]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-perk')!;
        const pk = PERKS.find((x) => x.id === id)!;
        const next = structuredClone(engine.profile);
        if (!next.unlockedPerks.includes(id)) {
          if (next.credits < pk.price) return;
          next.credits -= pk.price;
          next.unlockedPerks.push(id);
          engine.sound.playUI('buy');
        } else {
          engine.sound.playUI('click');
        }
        if (next.activePerks.includes(id)) {
          next.activePerks = next.activePerks.filter((x) => x !== id);
        } else if (next.activePerks.length < 3) {
          next.activePerks.push(id);
        } else {
          next.activePerks.shift();
          next.activePerks.push(id);
        }
        engine.updateProfile(next);
        this.renderPerks(slot, engine);
      });
    });
  }

  private renderContracts(slot: HTMLElement, engine: GameEngine): void {
    const p = engine.profile;
    slot.innerHTML = `
      <div class="panel grid-panel interactive">
        <div class="eyebrow">AUTO-TRACKED OPERATIONS</div>
        <h2 style="font-family:var(--font-display);font-size:32px;letter-spacing:0.08em;">TACTICAL CONTRACTS</h2>
        <div class="cards-grid">
          ${CONTRACTS.map((c) => {
            const prog = Math.min(c.target, p.contractProgress[c.id] ?? 0);
            const claimed = p.contractsClaimed.includes(c.id);
            const pct = Math.round((prog / c.target) * 100);
            return `
              <div class="contract-card ${claimed ? 'done' : ''}">
                <div style="display:flex;justify-content:space-between;">
                  <span class="eyebrow" style="color:${claimed ? 'var(--green)' : 'var(--amber)'}">${claimed ? '✓ COMPLETED' : 'ACTIVE'}</span>
                  <span class="mono" style="font-size:11px;color:var(--green);">+${c.rewardCredits} CR</span>
                </div>
                <div style="font-family:var(--font-display);font-size:20px;font-weight:700;">${c.name}</div>
                <div class="muted" style="font-size:12px;">${c.description}</div>
                <div class="stat-track" style="margin-top:4px;"><div class="stat-fill ${claimed ? 'good' : 'amber'}" style="width:${pct}%"></div></div>
                <div class="mono muted" style="font-size:10px;display:flex;justify-content:space-between;">
                  <span>${prog} / ${c.target}</span>
                  <span>+${c.rewardXp} XP</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  private renderCareer(slot: HTMLElement, engine: GameEngine): void {
    const st = engine.profile.careerStats;
    const kd = st.deaths > 0 ? (st.kills / st.deaths).toFixed(2) : st.kills.toFixed(2);
    const acc = st.shotsFired > 0 ? ((st.shotsHit / st.shotsFired) * 100).toFixed(1) : '0.0';
    const tile = (label: string, val: string | number, color = 'var(--text)') => `
      <div class="contract-card">
        <span class="eyebrow" style="color:var(--text-dim);">${label}</span>
        <div style="font-family:var(--font-display);font-size:32px;font-weight:700;color:${color};">${val}</div>
      </div>
    `;

    slot.innerHTML = `
      <div class="panel grid-panel interactive">
        <div class="eyebrow">SERVICE RECORD // ${engine.settings.bodycam.callsign}</div>
        <h2 style="font-family:var(--font-display);font-size:32px;letter-spacing:0.08em;">CAREER STATISTICS</h2>
        <div class="cards-grid">
          ${tile('TOTAL ELIMINATIONS', st.kills, 'var(--amber)')}
          ${tile('K/D RATIO', kd)}
          ${tile('HEADSHOTS', st.headshots, 'var(--red)')}
          ${tile('SHOT ACCURACY', `${acc}%`, 'var(--cyan)')}
          ${tile('MATCHES PLAYED', st.matchesPlayed)}
          ${tile('OPERATIONS WON', st.matchesWon, 'var(--green)')}
          ${tile('ZOMBIE KILLS', st.zombieKills, 'var(--amber)')}
          ${tile('HIGHEST WAVE', `WAVE ${st.highestWave}`, 'var(--red)')}
          ${tile('BOSSES SLAIN', st.bossKills, 'var(--red)')}
          ${tile('WEAPONS OWNED', `${engine.profile.unlockedWeapons.length} / ${WEAPONS.length}`, 'var(--cyan)')}
          ${tile('SUPPRESSED KILLS', st.suppressedKills)}
          ${tile('LONGSHOTS (30M+)', st.longshotKills)}
        </div>
      </div>
    `;
  }
}
