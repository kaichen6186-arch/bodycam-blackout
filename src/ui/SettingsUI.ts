import { GameEngine } from '../modes/GameEngine';
import {
  DEFAULT_KEYBINDS,
  KEYBIND_LABELS,
  KeybindAction,
  QualityPreset,
  applyQualityPreset,
  formatKeybind,
} from '../types/settings';
import { StorageManager } from '../core/StorageManager';

type SettingsTab = 'graphics' | 'bodycam' | 'controls' | 'audio' | 'gameplay';

export class SettingsUI {
  private activeTab: SettingsTab = 'graphics';
  private listeningAction: KeybindAction | null = null;
  private onClose?: () => void;

  render(container: HTMLElement, engine: GameEngine, onClose?: () => void): void {
    this.onClose = onClose;
    const s = engine.settings;

    const sliderRow = (
      id: string,
      label: string,
      desc: string,
      min: number,
      max: number,
      step: number,
      val: number,
      fmt: (v: number) => string
    ) => `
      <div class="setting-row">
        <div><div class="s-label">${label}</div><div class="s-desc">${desc}</div></div>
        <div class="slider-control">
          <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}" />
          <span class="slider-val" id="${id}-val">${fmt(val)}</span>
        </div>
      </div>
    `;

    const selectRow = (
      id: string,
      label: string,
      desc: string,
      options: Array<[string, string]>,
      current: string
    ) => `
      <div class="setting-row">
        <div><div class="s-label">${label}</div><div class="s-desc">${desc}</div></div>
        <select id="${id}">
          ${options.map(([v, l]) => `<option value="${v}" ${v === current ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
    `;

    const toggleRow = (id: string, label: string, desc: string, checked: boolean) => `
      <div class="setting-row">
        <div><div class="s-label">${label}</div><div class="s-desc">${desc}</div></div>
        <button class="btn btn-sm ${checked ? 'btn-primary' : ''}" id="${id}">${checked ? 'ENABLED' : 'OFF'}</button>
      </div>
    `;

    let bodyHtml = '';
    if (this.activeTab === 'graphics') {
      const hw = engine.detectedHardware;
      const hwBanner = hw ? `
        <div class="setting-row" style="background:rgba(229,169,60,0.08);border:1px solid rgba(229,169,60,0.28);padding:9px 12px;border-radius:2px;margin-bottom:6px;">
          <div>
            <div class="s-label" style="color:var(--amber);">AUTO-DETECTED HARDWARE</div>
            <div class="s-desc">${hw.gpu} • ${hw.cores} threads • RECOMMENDED: <strong>${hw.recommendedPreset.toUpperCase()}</strong> (${hw.reason})</div>
          </div>
          <button class="btn btn-sm btn-primary" id="set-autodetect">AUTO-DETECT</button>
        </div>
      ` : '';
      bodyHtml = `
        ${hwBanner}
        ${toggleRow('set-fullscreen', 'Fullscreen Mode', 'Run immersion-first fullscreen during gameplay (F11 or Esc to exit).', s.graphics.fullscreen)}
        ${selectRow('set-preset', 'Quality Preset', 'Auto-selected from your specs on first launch. Adjust anytime.', [
          ['low', 'LOW (FAST 60+ FPS)'], ['medium', 'MEDIUM'], ['high', 'HIGH'], ['ultra', 'ULTRA'], ['max', 'MAX (PHOTOREAL)'], ['custom', 'CUSTOM']
        ], s.graphics.preset)}
        ${sliderRow('set-res', 'Resolution Scale', 'Internal 3D framebuffer multiplier.', 0.5, 1.5, 0.05, s.graphics.resolutionScale, (v) => `${Math.round(v * 100)}%`)}
        ${selectRow('set-shadow', 'Shadow Quality', 'Directional & tactical flashlight PCF shadow filtering.', [
          ['low', 'LOW (512)'], ['medium', 'MEDIUM (1024)'], ['high', 'HIGH (2048)'], ['ultra', 'ULTRA (2048)'], ['max', 'MAX (4096 SOFT)']
        ], s.graphics.shadowQuality)}
        ${selectRow('set-ao', 'N8AO Ambient Occlusion', 'Real-time ray-sampled contact shadows in corners & crevices.', [
          ['off', 'OFF'], ['low', 'LOW (HALF-RES)'], ['high', 'HIGH (HALF-RES)'], ['ultra', 'ULTRA (HALF-RES)'], ['max', 'MAX (FULL-RES 16×)']
        ], s.graphics.aoQuality)}
        ${toggleRow('set-smaa', 'SMAA Anti-Aliasing', 'High-quality edge smoothing over deferred HDR render.', s.graphics.smaa)}
        ${toggleRow('set-bloom', 'HDR Optical Bloom', 'Natural glow bleed around skies, windows, optics & lamps.', s.graphics.bloom)}
        ${sliderRow('set-bloom-int', 'Bloom Intensity', 'Strength of HDR highlight bloom.', 0, 1.4, 0.05, s.graphics.bloomIntensity, (v) => v.toFixed(2))}
        ${toggleRow('set-vol', 'Volumetric Dust & Beams', 'Volumetric flashlight cone and ambient light shafts.', s.graphics.volumetrics)}
        ${toggleRow('set-godrays', 'Raymarched Volumetric Godrays', 'Real shadow-occluded atmospheric light shafts (heavy).', s.graphics.godrays)}
        ${toggleRow('set-refl', 'Planar Wet Reflections', 'Real-time mirror puddles reflecting sky & buildings (heavy).', s.graphics.planarReflections)}
        ${sliderRow('set-decals', 'Bullet Hole & Blood Decals', 'Maximum persistent impact decals.', 20, 250, 10, s.graphics.decalLimit, (v) => `${Math.round(v)}`)}
        ${sliderRow('set-fov', 'Field of View (Vertical)', 'Wide FOV enhances the authentic action-cam look.', 70, 120, 1, s.graphics.fov, (v) => `${Math.round(v)}°`)}
        ${selectRow('set-tel', 'FPS / Telemetry Overlay', 'Display live framerate and GPU draw stats.', [
          ['off', 'OFF'], ['fps', 'FPS ONLY'], ['full', 'FULL TELEMETRY']
        ], s.graphics.telemetry)}
      `;
    } else if (this.activeTab === 'bodycam') {
      bodyHtml = `
        ${sliderRow('bc-dist', 'Fisheye Barrel Distortion', 'Brown-Conrady wide-angle tactical lens bend.', 0, 0.45, 0.01, s.bodycam.distortion, (v) => v.toFixed(2))}
        ${sliderRow('bc-ca', 'Chromatic Aberration', 'Radial RGB lens dispersion near screen edges.', 0, 0.015, 0.0005, s.bodycam.chromaticAberration, (v) => (v * 1000).toFixed(1))}
        ${sliderRow('bc-grain', 'High-ISO CMOS Grain', 'Luminance-aware sensor noise (stronger in shadows).', 0, 0.14, 0.004, s.bodycam.grain, (v) => `${Math.round(v * 1000)}`)}
        ${sliderRow('bc-sharp', 'Micro-Contrast Sharpness', 'Unsharp mask action-camera crispness.', 0, 1.2, 0.04, s.bodycam.sharpness, (v) => v.toFixed(2))}
        ${sliderRow('bc-hal', 'Sky / Lens Halation', 'Overcast sky & window glow bleed like cheap bodycam glass.', 0, 1.0, 0.04, s.bodycam.lensHalation, (v) => v.toFixed(2))}
        ${toggleRow('bc-ae', 'Dynamic Auto-Exposure', 'Sensor adapts when moving from dark rooms into daylight.', s.bodycam.autoExposure)}
        ${sliderRow('bc-ev', 'Exposure Bias (EV)', 'Manual brightness offset in stops.', -1.5, 1.5, 0.05, s.bodycam.exposureBias, (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`)}
        ${selectRow('bc-mount', 'Camera Mount Position', 'Changes perspective height like a chest vest vs helmet.', [
          ['chest', 'CHEST RIG (AUTHENTIC)'], ['helmet', 'HELMET MOUNT'], ['eye', 'STANDARD EYE LEVEL']
        ], s.bodycam.cameraMount)}
        ${sliderRow('bc-deadzone', 'Free-Aim Deadzone', 'Weapon leads camera view (Unrecord/BODYCAM style).', 0, 1.0, 0.05, s.bodycam.freeAimDeadzone, (v) => `${Math.round(v * 100)}%`)}
        ${sliderRow('bc-bob', 'Vest Headbob Intensity', 'Physical gait sway & breathing motion.', 0, 1.5, 0.05, s.bodycam.headbob, (v) => `${Math.round(v * 100)}%`)}
        ${sliderRow('bc-sway', 'Weapon Inertia & Sway', 'Trailing momentum of heavy firearms on flicks.', 0, 1.5, 0.05, s.bodycam.weaponSway, (v) => `${Math.round(v * 100)}%`)}
        ${toggleRow('bc-drops', 'Lens Rain & Blood Droplets', 'Refractive water & splatter droplets on camera lens.', s.bodycam.lensDroplets)}
        ${selectRow('bc-nvg', 'Night Vision Phosphor', 'Visual mode when activating NVG [N].', [
          ['white', 'WHITE PHOSPHOR (GPNVG-18)'], ['green', 'GREEN PHOSPHOR (PVS-14)'], ['thermal', 'AMBER THERMAL']
        ], s.bodycam.nvgPhosphor)}
        ${selectRow('bc-osd', 'Axon Bodycam OSD', 'Top-right recording stamp overlay.', [
          ['full', 'FULL AXON STAMP'], ['minimal', 'MINIMAL REC'], ['off', 'OFF']
        ], s.bodycam.osdStyle)}
        <div class="setting-row">
          <div><div class="s-label">Operator Callsign</div><div class="s-desc">Displayed in OSD, killfeed & scoreboard.</div></div>
          <input type="text" id="bc-callsign" value="${s.bodycam.callsign}" maxlength="18" />
        </div>
        <div class="setting-row">
          <div><div class="s-label">Unit ID Stamp</div><div class="s-desc">Axon bodycam metadata line.</div></div>
          <input type="text" id="bc-unit" value="${s.bodycam.unitId}" maxlength="24" />
        </div>
      `;
    } else if (this.activeTab === 'controls') {
      const actions = Object.keys(DEFAULT_KEYBINDS) as KeybindAction[];
      bodyHtml = `
        ${sliderRow('ctl-sens', 'Mouse Sensitivity', 'Global hipfire look sensitivity.', 0.2, 3.5, 0.05, s.controls.sensitivity, (v) => v.toFixed(2))}
        ${sliderRow('ctl-ads', 'ADS Sensitivity Multiplier', 'Look speed scaling while aiming down sights.', 0.2, 1.5, 0.02, s.controls.adsSensitivity, (v) => `${Math.round(v * 100)}%`)}
        ${toggleRow('ctl-inv', 'Invert Y-Axis', 'Invert vertical camera pitch.', s.controls.invertY)}
        ${toggleRow('ctl-tads', 'Toggle ADS', 'Click once to aim down sights instead of holding.', s.controls.toggleAds)}
        ${toggleRow('ctl-tcrouch', 'Toggle Crouch', 'Press once to stay crouched.', s.controls.toggleCrouch)}
        ${toggleRow('ctl-tsprint', 'Toggle Sprint', 'Press once to sprint continuously.', s.controls.toggleSprint)}
        ${toggleRow('ctl-tlean', 'Toggle Lean (Q/E)', 'Toggle lean corner-peeking instead of holding.', s.controls.toggleLean)}
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;">
          <div class="eyebrow">REMAPPABLE KEYBINDS — CLICK ANY ACTION TO REBIND</div>
          <button class="btn btn-sm" id="kb-reset">Reset Keybinds</button>
        </div>
        <div class="keybind-grid">
          ${actions.map((a) => `
            <button class="keybind-btn ${this.listeningAction === a ? 'listening' : ''}" data-bind="${a}">
              <span>${KEYBIND_LABELS[a]}</span>
              <span class="key-cap">${this.listeningAction === a ? 'PRESS KEY...' : formatKeybind(s.controls.keybinds[a])}</span>
            </button>
          `).join('')}
        </div>
      `;
    } else if (this.activeTab === 'audio') {
      bodyHtml = `
        ${sliderRow('au-master', 'Master Volume', 'Overall output level.', 0, 1, 0.02, s.audio.masterVolume, (v) => `${Math.round(v * 100)}%`)}
        ${sliderRow('au-sfx', 'SFX & Gunfire', 'Weapons, explosions, impacts, footsteps.', 0, 1, 0.02, s.audio.sfxVolume, (v) => `${Math.round(v * 100)}%`)}
        ${sliderRow('au-amb', 'Environmental Ambience', 'Wind, rain, underground bunker hum.', 0, 1, 0.02, s.audio.ambienceVolume, (v) => `${Math.round(v * 100)}%`)}
        ${sliderRow('au-voice', 'Squad Radio Comms', 'Filtered PTT tactical bot callouts.', 0, 1, 0.02, s.audio.voiceVolume, (v) => `${Math.round(v * 100)}%`)}
        ${sliderRow('au-ui', 'UI & Hitmarker Volume', 'Menu feedback and hit confirmations.', 0, 1, 0.02, s.audio.uiVolume, (v) => `${Math.round(v * 100)}%`)}
        ${toggleRow('au-clip', 'Bodycam Mic Clipping', 'Overdrive distortion simulating cheap MEMS mic overload.', s.audio.micClipping)}
        ${sliderRow('au-clip-int', 'Mic Clipping Intensity', 'Strength of authentic gunshot crunch/distortion.', 0, 1, 0.05, s.audio.micClippingIntensity, (v) => `${Math.round(v * 100)}%`)}
        ${toggleRow('au-agc', 'AGC Compression Ducking', 'Automatic gain ducking after loud transients.', s.audio.agc)}
        ${toggleRow('au-reverb', 'Acoustic Space Reverb', 'Switches between concrete indoor slapback & outdoor tail.', s.audio.reverb)}
        ${toggleRow('au-tin', 'Flashbang Ear Ringing', 'Tinnitus ring following close explosions/flashbangs.', s.audio.tinnitus)}
      `;
    } else {
      bodyHtml = `
        ${selectRow('gp-iff', 'Team & Enemy Indicators', 'Overhead markers for teammates and spotted hostiles.', [
          ['both', 'BOTH ALLIES & ENEMIES'], ['allies', 'TEAMMATES ONLY'], ['off', 'OFF (HARDCORE)']
        ], s.gameplay.iffIndicators)}
        ${selectRow('gp-iff-size', 'Indicator Size', 'Scale of overhead chevron/diamond markers.', [
          ['small', 'SMALL'], ['medium', 'MEDIUM (RECOMMENDED)'], ['large', 'LARGE']
        ], s.gameplay.iffIndicatorSize)}
        ${toggleRow('gp-iff-names', 'Show Operator Callsigns', 'Display name and distance beside unit markers.', s.gameplay.iffShowNames)}
        ${toggleRow('gp-iff-hp', 'Show Unit Health Bars', 'Display slim health bar beneath unit markers.', s.gameplay.iffShowHealth)}
        ${selectRow('gp-hud', 'HUD Immersion Mode', 'Hardcore dims ammo counter until reload or [I] inspect.', [
          ['hardcore', 'HARDCORE BODYCAM'], ['tactical', 'TACTICAL (RECOMMENDED)'], ['assist', 'FULL ASSIST']
        ], s.gameplay.hudMode)}
        ${selectRow('gp-ch', 'Center Crosshair', 'Authentic bodycam turns crosshair off or minimal dot.', [
          ['off', 'OFF (REALISTIC)'], ['dot', 'SUBTLE DOT'], ['dynamic', 'DYNAMIC']
        ], s.gameplay.crosshair)}
        ${selectRow('gp-hm', 'Hitmarker Feedback', 'Visual X confirm on enemy hit/headshot.', [
          ['off', 'OFF'], ['minimal', 'MINIMAL'], ['tactical', 'TACTICAL + HEADSHOT']
        ], s.gameplay.hitmarkerStyle)}
        ${toggleRow('gp-dmg', 'Damage Screen Pulse', 'Crimson peripheral vignette on taking hits.', s.gameplay.damageVignette)}
        ${selectRow('gp-diff', 'Default Bot Difficulty', 'Adjusts AI reaction time & burst accuracy.', [
          ['recruit', 'RECRUIT'], ['veteran', 'VETERAN'], ['tactical', 'TACTICAL'], ['nightmare', 'NIGHTMARE']
        ], s.gameplay.defaultDifficulty)}
        ${toggleRow('gp-gore-toggle', 'Blood & Gore', 'Arterial spray, tissue chunks, wall/floor splatter & expanding blood pools.', s.gameplay.goreLevel !== 'off')}
        ${selectRow('gp-gore', 'Gore Intensity', 'Adjust density of arterial mist, splatter decals, and gore chunks.', [
          ['off', 'OFF'], ['low', 'LOW'], ['high', 'HIGH']
        ], s.gameplay.goreLevel)}
        <div class="setting-row">
          <div><div class="s-label">Save Data Management</div><div class="s-desc">Export, import, or reset your profile & settings.</div></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
            <button class="btn btn-sm" id="gp-export">Export JSON</button>
            <button class="btn btn-sm" id="gp-import">Import</button>
            <button class="btn btn-sm btn-danger" id="gp-reset-set">Reset Settings</button>
            <button class="btn btn-sm btn-danger" id="gp-reset-pro">Wipe Profile</button>
          </div>
        </div>
        <input type="file" id="gp-import-file" accept="application/json" style="display:none;" />
      `;
    }

    container.innerHTML = `
      <div class="panel settings-wrap interactive">
        <div class="settings-tabs" style="justify-content:space-between;align-items:center;">
          <div style="display:flex;gap:4px;">
            ${(['graphics', 'bodycam', 'controls', 'audio', 'gameplay'] as SettingsTab[])
              .map((t) => `<button class="nav-tab ${this.activeTab === t ? 'active' : ''}" data-tab="${t}">${t === 'bodycam' ? 'BODYCAM OPTICS' : t === 'controls' ? 'CONTROLS & KEYS' : t === 'audio' ? 'AUDIO & DSP' : t.toUpperCase()}</button>`)
              .join('')}
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button class="btn btn-sm" id="set-reset-hdr">RESET DEFAULTS</button>
            ${this.onClose ? `<button class="btn btn-sm" id="set-close">Done</button>` : ''}
          </div>
        </div>
        <div class="settings-content">${bodyHtml}</div>
      </div>
    `;

    container.querySelector('#set-autodetect')?.addEventListener('click', () => {
      engine.sound.playUI('click');
      engine.runAutoDetectPreset(true);
      this.render(container, engine, this.onClose);
    });
    container.querySelector('#set-reset-hdr')?.addEventListener('click', () => {
      engine.sound.playUI('click');
      engine.updateSettings(StorageManager.resetSettings());
      this.render(container, engine, this.onClose);
    });
    container.querySelector('#set-close')?.addEventListener('click', () => {
      engine.sound.playUI('click');
      this.onClose?.();
    });

    container.querySelectorAll('[data-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        engine.sound.playUI('click');
        engine.input.cancelKeyCapture();
        this.listeningAction = null;
        this.activeTab = el.getAttribute('data-tab') as SettingsTab;
        this.render(container, engine, this.onClose);
      });
    });

    const save = (mut: (st: typeof s) => void, rerender = false) => {
      const next = structuredClone(engine.settings);
      mut(next);
      engine.updateSettings(next);
      if (rerender) this.render(container, engine, this.onClose);
    };

    const bindSlider = (id: string, fmt: (v: number) => string, apply: (st: typeof s, v: number) => void) => {
      const el = container.querySelector(`#${id}`) as HTMLInputElement | null;
      const valEl = container.querySelector(`#${id}-val`);
      if (!el) return;
      el.addEventListener('input', () => {
        const v = parseFloat(el.value);
        if (valEl) valEl.textContent = fmt(v);
        save((st) => apply(st, v), false);
      });
    };

    const bindSelect = (id: string, apply: (st: typeof s, v: string) => void) => {
      const el = container.querySelector(`#${id}`) as HTMLSelectElement | null;
      if (!el) return;
      el.addEventListener('change', () => {
        engine.sound.playUI('click');
        save((st) => apply(st, el.value), id === 'set-preset');
      });
    };

    const bindToggle = (id: string, get: (st: typeof s) => boolean, set: (st: typeof s, v: boolean) => void) => {
      const el = container.querySelector(`#${id}`);
      if (!el) return;
      el.addEventListener('click', () => {
        engine.sound.playUI('click');
        save((st) => set(st, !get(st)), true);
      });
    };

    // Graphics bindings
    const presetEl = container.querySelector('#set-preset') as HTMLSelectElement | null;
    presetEl?.addEventListener('change', () => {
      const v = presetEl.value as QualityPreset;
      if (v !== 'custom') {
        engine.updateSettings(applyQualityPreset(engine.settings, v));
        this.render(container, engine, this.onClose);
      }
    });
    bindToggle('set-fullscreen', (st) => st.graphics.fullscreen, (st, v) => {
      st.graphics.fullscreen = v;
      engine.applyFullscreen(v);
    });
    bindSlider('set-res', (v) => `${Math.round(v * 100)}%`, (st, v) => { st.graphics.resolutionScale = v; st.graphics.preset = 'custom'; });
    bindSelect('set-shadow', (st, v) => { st.graphics.shadowQuality = v as any; st.graphics.preset = 'custom'; });
    bindSelect('set-ao', (st, v) => { st.graphics.aoQuality = v as any; st.graphics.preset = 'custom'; });
    bindToggle('set-smaa', (st) => st.graphics.smaa, (st, v) => { st.graphics.smaa = v; st.graphics.preset = 'custom'; });
    bindToggle('set-bloom', (st) => st.graphics.bloom, (st, v) => { st.graphics.bloom = v; st.graphics.preset = 'custom'; });
    bindSlider('set-bloom-int', (v) => v.toFixed(2), (st, v) => { st.graphics.bloomIntensity = v; });
    bindToggle('set-vol', (st) => st.graphics.volumetrics, (st, v) => { st.graphics.volumetrics = v; });
    bindToggle('set-godrays', (st) => st.graphics.godrays, (st, v) => { st.graphics.godrays = v; st.graphics.preset = 'custom'; });
    bindToggle('set-refl', (st) => st.graphics.planarReflections, (st, v) => { st.graphics.planarReflections = v; st.graphics.preset = 'custom'; });
    bindSlider('set-decals', (v) => `${Math.round(v)}`, (st, v) => { st.graphics.decalLimit = Math.round(v); });
    bindSlider('set-fov', (v) => `${Math.round(v)}°`, (st, v) => { st.graphics.fov = Math.round(v); });
    bindSelect('set-tel', (st, v) => { st.graphics.telemetry = v as any; });

    // Bodycam bindings
    bindSlider('bc-dist', (v) => v.toFixed(2), (st, v) => { st.bodycam.distortion = v; });
    bindSlider('bc-ca', (v) => (v * 1000).toFixed(1), (st, v) => { st.bodycam.chromaticAberration = v; });
    bindSlider('bc-grain', (v) => `${Math.round(v * 1000)}`, (st, v) => { st.bodycam.grain = v; });
    bindSlider('bc-sharp', (v) => v.toFixed(2), (st, v) => { st.bodycam.sharpness = v; });
    bindSlider('bc-hal', (v) => v.toFixed(2), (st, v) => { st.bodycam.lensHalation = v; });
    bindToggle('bc-ae', (st) => st.bodycam.autoExposure, (st, v) => { st.bodycam.autoExposure = v; });
    bindSlider('bc-ev', (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`, (st, v) => { st.bodycam.exposureBias = v; });
    bindSelect('bc-mount', (st, v) => { st.bodycam.cameraMount = v as any; });
    bindSlider('bc-deadzone', (v) => `${Math.round(v * 100)}%`, (st, v) => { st.bodycam.freeAimDeadzone = v; });
    bindSlider('bc-bob', (v) => `${Math.round(v * 100)}%`, (st, v) => { st.bodycam.headbob = v; });
    bindSlider('bc-sway', (v) => `${Math.round(v * 100)}%`, (st, v) => { st.bodycam.weaponSway = v; });
    bindToggle('bc-drops', (st) => st.bodycam.lensDroplets, (st, v) => { st.bodycam.lensDroplets = v; });
    bindSelect('bc-nvg', (st, v) => { st.bodycam.nvgPhosphor = v as any; });
    bindSelect('bc-osd', (st, v) => { st.bodycam.osdStyle = v as any; });
    container.querySelector('#bc-callsign')?.addEventListener('change', (e) => {
      save((st) => { st.bodycam.callsign = ((e.target as HTMLInputElement).value || 'SPECTRE-1').toUpperCase(); });
    });
    container.querySelector('#bc-unit')?.addEventListener('change', (e) => {
      save((st) => { st.bodycam.unitId = ((e.target as HTMLInputElement).value || 'UNIT 417').toUpperCase(); });
    });

    // Controls bindings
    bindSlider('ctl-sens', (v) => v.toFixed(2), (st, v) => { st.controls.sensitivity = v; });
    bindSlider('ctl-ads', (v) => `${Math.round(v * 100)}%`, (st, v) => { st.controls.adsSensitivity = v; });
    bindToggle('ctl-inv', (st) => st.controls.invertY, (st, v) => { st.controls.invertY = v; });
    bindToggle('ctl-tads', (st) => st.controls.toggleAds, (st, v) => { st.controls.toggleAds = v; });
    bindToggle('ctl-tcrouch', (st) => st.controls.toggleCrouch, (st, v) => { st.controls.toggleCrouch = v; });
    bindToggle('ctl-tsprint', (st) => st.controls.toggleSprint, (st, v) => { st.controls.toggleSprint = v; });
    bindToggle('ctl-tlean', (st) => st.controls.toggleLean, (st, v) => { st.controls.toggleLean = v; });

    container.querySelector('#kb-reset')?.addEventListener('click', () => {
      engine.sound.playUI('click');
      save((st) => { st.controls.keybinds = { ...DEFAULT_KEYBINDS }; }, true);
    });
    container.querySelectorAll('[data-bind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.getAttribute('data-bind') as KeybindAction;
        this.listeningAction = action;
        this.render(container, engine, this.onClose);
        engine.input.startKeyCapture((code) => {
          save((st) => {
            // Swap conflict if another action uses this key
            const existing = (Object.keys(st.controls.keybinds) as KeybindAction[]).find(
              (k) => k !== action && st.controls.keybinds[k] === code
            );
            if (existing) st.controls.keybinds[existing] = st.controls.keybinds[action];
            st.controls.keybinds[action] = code;
          });
          this.listeningAction = null;
          engine.sound.playUI('click');
          this.render(container, engine, this.onClose);
        });
      });
    });

    // Audio bindings
    bindSlider('au-master', (v) => `${Math.round(v * 100)}%`, (st, v) => { st.audio.masterVolume = v; });
    bindSlider('au-sfx', (v) => `${Math.round(v * 100)}%`, (st, v) => { st.audio.sfxVolume = v; });
    bindSlider('au-amb', (v) => `${Math.round(v * 100)}%`, (st, v) => { st.audio.ambienceVolume = v; });
    bindSlider('au-voice', (v) => `${Math.round(v * 100)}%`, (st, v) => { st.audio.voiceVolume = v; });
    bindSlider('au-ui', (v) => `${Math.round(v * 100)}%`, (st, v) => { st.audio.uiVolume = v; });
    bindToggle('au-clip', (st) => st.audio.micClipping, (st, v) => { st.audio.micClipping = v; });
    bindSlider('au-clip-int', (v) => `${Math.round(v * 100)}%`, (st, v) => { st.audio.micClippingIntensity = v; });
    bindToggle('au-agc', (st) => st.audio.agc, (st, v) => { st.audio.agc = v; });
    bindToggle('au-reverb', (st) => st.audio.reverb, (st, v) => { st.audio.reverb = v; });
    bindToggle('au-tin', (st) => st.audio.tinnitus, (st, v) => { st.audio.tinnitus = v; });

    // Gameplay & Data bindings
    bindSelect('gp-iff', (st, v) => { st.gameplay.iffIndicators = v as any; });
    bindSelect('gp-iff-size', (st, v) => { st.gameplay.iffIndicatorSize = v as any; });
    bindToggle('gp-iff-names', (st) => st.gameplay.iffShowNames, (st, v) => { st.gameplay.iffShowNames = v; });
    bindToggle('gp-iff-hp', (st) => st.gameplay.iffShowHealth, (st, v) => { st.gameplay.iffShowHealth = v; });
    bindSelect('gp-hud', (st, v) => { st.gameplay.hudMode = v as any; });
    bindSelect('gp-ch', (st, v) => { st.gameplay.crosshair = v as any; });
    bindSelect('gp-hm', (st, v) => { st.gameplay.hitmarkerStyle = v as any; });
    bindToggle('gp-dmg', (st) => st.gameplay.damageVignette, (st, v) => { st.gameplay.damageVignette = v; });
    bindSelect('gp-diff', (st, v) => { st.gameplay.defaultDifficulty = v as any; });
    bindToggle(
      'gp-gore-toggle',
      (st) => st.gameplay.goreLevel !== 'off',
      (st, v) => {
        st.gameplay.goreLevel = v ? (st.gameplay.goreLevel === 'off' ? 'high' : st.gameplay.goreLevel) : 'off';
      }
    );
    bindSelect('gp-gore', (st, v) => {
      st.gameplay.goreLevel = v as any;
      this.render(container, engine, this.onClose);
    });

    container.querySelector('#gp-export')?.addEventListener('click', () => {
      StorageManager.exportSave(engine.settings, engine.profile);
    });
    const fileInput = container.querySelector('#gp-import-file') as HTMLInputElement | null;
    container.querySelector('#gp-import')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', async () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      const imported = await StorageManager.importSave(f);
      if (imported.settings) engine.updateSettings(imported.settings);
      if (imported.profile) engine.updateProfile(imported.profile);
      this.render(container, engine, this.onClose);
    });
    container.querySelector('#gp-reset-set')?.addEventListener('click', () => {
      engine.updateSettings(StorageManager.resetSettings());
      this.render(container, engine, this.onClose);
    });
    container.querySelector('#gp-reset-pro')?.addEventListener('click', () => {
      if (confirm('Reset operator rank, credits, and armory unlocks?')) {
        engine.updateProfile(StorageManager.resetProfile());
        this.render(container, engine, this.onClose);
      }
    });
  }
}
