import { MatchSummary } from '../types/game';
import { getRankInfo } from '../data/ranksData';

export function renderAfterAction(
  container: HTMLElement,
  summary: MatchSummary,
  callbacks: {
    onPlayAgain: () => void;
    onArmory: () => void;
    onMenu: () => void;
  }
): void {
  const rankUp = summary.newRank > summary.oldRank;
  const rankInfo = getRankInfo(summary.newRank);
  const kd = summary.deaths > 0 ? (summary.kills / summary.deaths).toFixed(2) : summary.kills.toFixed(2);

  container.innerHTML = `
    <div class="modal-backdrop">
      <div class="panel" style="width:620px;padding:30px;display:flex;flex-direction:column;gap:18px;">
        <div>
          <div class="eyebrow" style="color:${summary.victory ? 'var(--green)' : 'var(--red)'}">
            AFTER ACTION REPORT // ${summary.mode.toUpperCase()}
          </div>
          <h2 style="font-family:var(--font-display);font-size:44px;letter-spacing:0.1em;line-height:1;margin-top:6px;">
            ${summary.headline}
          </h2>
          <div class="mono muted" style="font-size:12px;margin-top:4px;">${summary.subline}</div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;">
          <div class="contract-card"><span class="eyebrow">ELIMINATIONS</span><b style="font-size:26px;font-family:var(--font-display);">${summary.kills}</b></div>
          <div class="contract-card"><span class="eyebrow">K/D RATIO</span><b style="font-size:26px;font-family:var(--font-display);">${kd}</b></div>
          <div class="contract-card"><span class="eyebrow">HEADSHOTS</span><b style="font-size:26px;font-family:var(--font-display);">${summary.headshots}</b></div>
          <div class="contract-card"><span class="eyebrow">ACCURACY</span><b style="font-size:26px;font-family:var(--font-display);">${summary.accuracy}%</b></div>
        </div>

        ${summary.mode === 'zombies' ? `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <div class="contract-card"><span class="eyebrow">WAVES SURVIVED</span><b style="font-size:24px;font-family:var(--font-display);color:var(--amber);">WAVE ${summary.wavesSurvived}</b></div>
            <div class="contract-card"><span class="eyebrow">BOSSES SLAIN</span><b style="font-size:24px;font-family:var(--font-display);color:var(--red);">${summary.bossesKilled}</b></div>
          </div>
        ` : ''}

        <div class="contract-card" style="flex-direction:row;justify-content:space-between;align-items:center;">
          <div>
            <span class="eyebrow">PROGRESSION REWARDS</span>
            <div style="font-family:var(--font-mono);font-size:13px;margin-top:4px;">
              +${summary.xpEarned} XP &nbsp;&nbsp; <span style="color:var(--green);">+${summary.creditsEarned} CR</span>
            </div>
          </div>
          <div style="text-align:right;">
            ${rankUp ? `<div class="eyebrow" style="color:var(--amber);">▲ RANK UP!</div>` : `<div class="eyebrow">CURRENT RANK</div>`}
            <div style="font-family:var(--font-display);font-size:18px;font-weight:700;">LVL ${rankInfo.rank} ${rankInfo.title}</div>
          </div>
        </div>

        ${summary.contractsCompleted.length > 0 ? `
          <div class="contract-card done">
            <span class="eyebrow" style="color:var(--green);">CONTRACTS COMPLETED</span>
            <div class="mono" style="font-size:12px;">${summary.contractsCompleted.join(' • ')}</div>
          </div>
        ` : ''}

        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:4px;">
          <button class="btn" id="aa-menu">Main Menu</button>
          <button class="btn" id="aa-armory">Armory Shop</button>
          <button class="btn btn-primary" id="aa-again">Deploy Again</button>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#aa-menu')?.addEventListener('click', callbacks.onMenu);
  container.querySelector('#aa-armory')?.addEventListener('click', callbacks.onArmory);
  container.querySelector('#aa-again')?.addEventListener('click', callbacks.onPlayAgain);
}
