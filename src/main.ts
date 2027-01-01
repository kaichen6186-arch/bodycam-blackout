import './styles/main.css';
import { GameEngine } from './modes/GameEngine';
import { UIManager } from './ui/UIManager';
import { AssetManager } from './assets/AssetManager';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;

async function boot(): Promise<void> {
  uiRoot.innerHTML = `
    <div style="position:fixed;inset:0;background:#07090d;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;font-family:var(--font-mono);z-index:100;">
      <div style="display:flex;align-items:center;gap:10px;">
        <span class="brand-dot"></span>
        <span style="font-family:var(--font-display);font-size:38px;font-weight:700;letter-spacing:0.16em;">BODYCAM: <span style="color:var(--amber);">BLACKOUT</span></span>
      </div>
      <div style="font-size:11px;letter-spacing:0.18em;color:var(--text-dim);" id="boot-label">INITIALIZING PHOTO-SCANNED CC0 ASSETS...</div>
      <div style="width:360px;height:4px;background:rgba(255,255,255,0.12);border-radius:2px;overflow:hidden;">
        <div id="boot-bar" style="height:100%;width:4%;background:linear-gradient(90deg,var(--amber),#ffd07a);transition:width 0.12s ease;"></div>
      </div>
      <div style="font-size:11px;color:var(--amber);" id="boot-pct">4%</div>
    </div>
  `;

  const bar = document.getElementById('boot-bar')!;
  const label = document.getElementById('boot-label')!;
  const pct = document.getElementById('boot-pct')!;

  await AssetManager.get().preloadAll(8, (p, text) => {
    bar.style.width = `${p}%`;
    pct.textContent = `${p}%`;
    label.textContent = text;
  });

  const engine = new GameEngine(canvas);
  const ui = new UIManager(uiRoot, engine);
  (window as any).__BODYCAM__ = engine;

  let last = performance.now();
  function tickUI(now: number): void {
    requestAnimationFrame(tickUI);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    ui.tick(dt);
  }
  requestAnimationFrame(tickUI);
}

boot();
