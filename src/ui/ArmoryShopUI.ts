import { GameEngine } from '../modes/GameEngine';
import { WEAPONS, getWeaponById } from '../data/weaponsData';
import {
  ATTACHMENTS,
  DEFAULT_LOADOUT_CONFIG,
  WEAPON_SKINS,
  computeWeaponStats,
} from '../data/attachmentsData';
import { AttachmentSlot, WeaponCategory } from '../types/weapons';

export class ArmoryShopUI {
  private category: WeaponCategory | 'all' = 'all';
  private activeSlot: AttachmentSlot | 'skin' = 'optic';

  render(container: HTMLElement, engine: GameEngine): void {
    const profile = engine.profile;
    const rawId = engine.inspectWeaponId;
    const weaponId = WEAPONS.some((w) => w.id === rawId) ? rawId : 'mk18';
    const def = getWeaponById(weaponId);
    const owned = profile.unlockedWeapons.includes(weaponId);
    const eqPrimary = WEAPONS.some((w) => w.id === profile.equippedPrimary) ? profile.equippedPrimary : 'mk18';
    const eqSecondary = WEAPONS.some((w) => w.id === profile.equippedSecondary) ? profile.equippedSecondary : 'g19';
    const equippedAs =
      eqPrimary === weaponId ? 'PRIMARY' :
      eqSecondary === weaponId ? 'SECONDARY' : null;
    const cfg = profile.weaponAttachments[weaponId] ?? { ...DEFAULT_LOADOUT_CONFIG };
    const skinId = profile.weaponSkins[weaponId] ?? 'matte_black';
    const stats = computeWeaponStats(def, cfg);

    const list = this.category === 'all' ? WEAPONS : WEAPONS.filter((w) => w.category === this.category);

    const statBar = (label: string, val: number, cls = '') => `
      <div class="stat-row">
        <span class="muted">${label}</span>
        <div class="stat-track"><div class="stat-fill ${cls}" style="width:${val}%"></div></div>
        <span style="text-align:right;">${val}</span>
      </div>
    `;

    let slotItemsHtml = '';
    if (this.activeSlot === 'skin') {
      slotItemsHtml = WEAPON_SKINS.map((sk) => {
        const isOwned = profile.unlockedSkins.includes(sk.id);
        const isEq = skinId === sk.id;
        return `
          <button class="weapon-item ${isEq ? 'active' : ''}" data-skin="${sk.id}">
            <div>
              <div class="w-name" style="display:flex;align-items:center;gap:8px;">
                <span style="width:12px;height:12px;background:${sk.primaryColor};border:1px solid #fff3;display:inline-block;"></span>
                ${sk.name}
              </div>
              <div class="w-meta">${sk.description}</div>
            </div>
            <span class="mono" style="font-size:11px;color:${isEq ? 'var(--amber)' : isOwned ? 'var(--green)' : profile.credits >= sk.price ? 'var(--text)' : 'var(--red)'};">
              ${isEq ? 'ACTIVE' : isOwned ? 'EQUIP' : `${sk.price} CR`}
            </span>
          </button>
        `;
      }).join('');
    } else {
      const items = ATTACHMENTS.filter((a) => a.slot === this.activeSlot);
      slotItemsHtml = items.map((a) => {
        const isOwned = profile.unlockedAttachments.includes(a.id);
        const isEq = (cfg as any)[a.slot] === a.id;
        const integratedLabel =
          def.id === 'awm338' ? ['Integrated 8x Sniper Scope', 'Factory-mounted precision optic with mil-dot reticle.'] :
          def.id === 'm24' ? ['Integrated 6x Tactical Scope', 'Factory-mounted long-range optic with tactical reticle.'] :
          def.id === 'vss' ? ['Integrated 4x PSO-1 Scope', 'Factory-mounted Soviet illuminated rangefinder optic.'] : null;
        const displayName = integratedLabel && a.id === 'iron' ? integratedLabel[0] : a.name;
        const displayDesc = integratedLabel && a.id === 'iron' ? integratedLabel[1] : a.description;
        const badgeText = isEq
          ? 'FITTED'
          : !owned
            ? (isOwned ? 'UNLOCKED' : `${a.price} CR`)
            : isOwned
              ? 'EQUIP'
              : `${a.price} CR`;
        const badgeColor = isEq
          ? 'var(--amber)'
          : !owned
            ? 'var(--text-dim)'
            : isOwned
              ? 'var(--green)'
              : profile.credits >= a.price
                ? 'var(--text)'
                : 'var(--red)';
        return `
          <button class="weapon-item ${isEq ? 'active' : ''}" data-att="${a.id}" ${!owned && !isEq ? 'title="Purchase weapon to equip"' : ''}>
            <div>
              <div class="w-name">${displayName}</div>
              <div class="w-meta">${displayDesc}</div>
            </div>
            <span class="mono" style="font-size:11px;color:${badgeColor};">
              ${badgeText}
            </span>
          </button>
        `;
      }).join('');
    }

    container.innerHTML = `
      <div class="armory-layout">
        <!-- LEFT: 10 CURATED HIGH-POLY PBR WEAPONS -->
        <div class="panel armory-sidebar interactive">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <span class="eyebrow">ARSENAL (${WEAPONS.length})</span>
            <span class="credits-pill">${profile.credits.toLocaleString()} CR</span>
          </div>
          <div class="cat-pills">
            ${(['all', 'pistol', 'smg', 'rifle', 'shotgun', 'heavy'] as const)
              .map((c) => `<button class="pill ${this.category === c ? 'active' : ''}" data-cat="${c}">${c.toUpperCase()}</button>`)
              .join('')}
          </div>
          <div class="scroll-list">
            ${list.map((w) => {
              const own = profile.unlockedWeapons.includes(w.id);
              const eq = eqPrimary === w.id || eqSecondary === w.id;
              return `
                <button class="weapon-item ${w.id === weaponId ? 'active' : ''}" data-wpn="${w.id}">
                  <div>
                    <div class="w-name">${w.name}</div>
                    <div class="w-meta">${w.caliber.toUpperCase()} • ${w.rpm} RPM • ${w.slot.toUpperCase()}</div>
                  </div>
                  <span class="mono" style="font-size:10px;color:${eq ? 'var(--amber)' : own ? 'var(--green)' : 'var(--text-dim)'};">
                    ${eq ? 'EQUIPPED' : own ? 'OWNED' : `${w.price} CR`}
                  </span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <!-- CENTER: LIVE 3D WORKBENCH HINT -->
        <div style="display:flex;align-items:flex-end;justify-content:center;padding-bottom:6px;pointer-events:none;min-width:0;overflow:hidden;">
          <div class="armory-center-hint">DRAG TO ORBIT • SCROLL TO ZOOM</div>
        </div>

        <!-- RIGHT: STATS, BUY & ATTACHMENTS -->
        <div class="panel armory-sidebar interactive">
          <div>
            <div class="eyebrow">${def.category.toUpperCase()} // ${def.caliber.toUpperCase()}</div>
            <div style="font-family:var(--font-display);font-size:26px;font-weight:700;letter-spacing:0.06em;">${def.name}</div>
            <div class="muted" style="font-size:11px;margin-top:2px;">${def.description}</div>
          </div>

          <div style="display:flex;flex-direction:column;gap:5px;padding:10px 0;border-top:1px solid var(--border);border-bottom:1px solid var(--border);">
            ${statBar('DAMAGE', stats.bars.damage, 'amber')}
            ${statBar('FIRE RATE', stats.bars.fireRate)}
            ${statBar('ACCURACY', stats.bars.accuracy, 'good')}
            ${statBar('CONTROL', stats.bars.recoil)}
            ${statBar('RANGE', stats.bars.range)}
            ${statBar('MOBILITY', stats.bars.mobility)}
          </div>

          <div style="display:flex;gap:8px;">
            ${!owned
              ? `<button class="btn btn-primary" style="flex:1;" id="arm-buy" ${profile.credits < def.price ? 'disabled' : ''}>PURCHASE ${def.price} CR</button>`
              : equippedAs
                ? `<button class="btn" style="flex:1;" disabled>EQUIPPED AS ${equippedAs}</button>`
                : `<button class="btn btn-primary" style="flex:1;" id="arm-equip">EQUIP TO ${def.slot.toUpperCase()}</button>`
            }
          </div>

          <div class="cat-pills" style="margin-top:4px;">
            ${(['optic', 'muzzle', 'underbarrel', 'magazine', 'skin'] as const)
              .map((s) => `<button class="pill ${this.activeSlot === s ? 'active' : ''}" data-slot="${s}">${s.toUpperCase()}</button>`)
              .join('')}
          </div>

          <div class="scroll-list">${slotItemsHtml}</div>
        </div>
      </div>
    `;

    // Category filter
    container.querySelectorAll('[data-cat]').forEach((el) => {
      el.addEventListener('click', () => {
        engine.sound.playUI('click');
        this.category = el.getAttribute('data-cat') as any;
        this.render(container, engine);
      });
    });

    // Weapon select -> live 3D swap on turntable!
    container.querySelectorAll('[data-wpn]').forEach((el) => {
      el.addEventListener('click', () => {
        engine.sound.playUI('click');
        const id = el.getAttribute('data-wpn')!;
        engine.setWorkbenchWeapon(id);
        this.render(container, engine);
      });
    });

    // Buy weapon
    container.querySelector('#arm-buy')?.addEventListener('click', () => {
      if (profile.credits < def.price) return;
      const next = structuredClone(engine.profile);
      next.credits -= def.price;
      if (!next.unlockedWeapons.includes(def.id)) next.unlockedWeapons.push(def.id);
      if (!next.weaponAttachments[def.id]) next.weaponAttachments[def.id] = { ...DEFAULT_LOADOUT_CONFIG };
      if (def.slot === 'primary') next.equippedPrimary = def.id;
      else next.equippedSecondary = def.id;
      engine.updateProfile(next);
      engine.sound.playUI('buy');
      this.render(container, engine);
    });

    // Equip weapon
    container.querySelector('#arm-equip')?.addEventListener('click', () => {
      const next = structuredClone(engine.profile);
      if (def.slot === 'primary') next.equippedPrimary = def.id;
      else next.equippedSecondary = def.id;
      engine.updateProfile(next);
      engine.sound.playUI('click');
      this.render(container, engine);
    });

    // Attachment slot tab
    container.querySelectorAll('[data-slot]').forEach((el) => {
      el.addEventListener('click', () => {
        engine.sound.playUI('click');
        this.activeSlot = el.getAttribute('data-slot') as any;
        this.render(container, engine);
      });
    });

    // Scroll active weapon cleanly into center so selected items are never dimmed by bottom fade!
    requestAnimationFrame(() => {
      container.querySelector('.scroll-list .weapon-item.active')?.scrollIntoView({ block: 'center' });
    });

    // Attachment hover live 3D preview & click buy/equip
    container.querySelectorAll('[data-att]').forEach((el) => {
      const attId = el.getAttribute('data-att')!;
      const att = ATTACHMENTS.find((a) => a.id === attId)!;
      const badge = el.querySelector('span.mono') as HTMLElement | null;
      const origBadge = badge?.textContent ?? '';
      el.addEventListener('mouseenter', () => {
        el.classList.add('previewing');
        if (badge && !el.classList.contains('active')) badge.textContent = 'PREVIEW';
        engine.setWorkbenchWeapon(weaponId, { slot: att.slot, id: attId });
      });
      el.addEventListener('mouseleave', () => {
        el.classList.remove('previewing');
        if (badge) badge.textContent = origBadge;
        engine.setWorkbenchWeapon(weaponId);
      });
      el.addEventListener('click', () => {
        if (!owned) return;
        const next = structuredClone(engine.profile);
        if (!next.unlockedAttachments.includes(attId)) {
          if (next.credits < att.price) return;
          next.credits -= att.price;
          next.unlockedAttachments.push(attId);
          engine.sound.playUI('buy');
        } else {
          engine.sound.playUI('click');
        }
        if (!next.weaponAttachments[weaponId]) next.weaponAttachments[weaponId] = { ...DEFAULT_LOADOUT_CONFIG };
        (next.weaponAttachments[weaponId] as any)[att.slot] = attId;
        engine.updateProfile(next);
        engine.setWorkbenchWeapon(weaponId);
        this.render(container, engine);
      });
    });

    // Skin hover live 3D preview & click buy/equip
    container.querySelectorAll('[data-skin]').forEach((el) => {
      const skId = el.getAttribute('data-skin')!;
      const sk = WEAPON_SKINS.find((s) => s.id === skId)!;
      el.addEventListener('mouseenter', () => {
        engine.setWorkbenchWeapon(weaponId, undefined, skId);
      });
      el.addEventListener('mouseleave', () => {
        engine.setWorkbenchWeapon(weaponId);
      });
      el.addEventListener('click', () => {
        if (!owned) return;
        const next = structuredClone(engine.profile);
        if (!next.unlockedSkins.includes(skId)) {
          if (next.credits < sk.price) return;
          next.credits -= sk.price;
          next.unlockedSkins.push(skId);
          engine.sound.playUI('buy');
        } else {
          engine.sound.playUI('click');
        }
        next.weaponSkins[weaponId] = skId;
        engine.updateProfile(next);
        engine.setWorkbenchWeapon(weaponId);
        this.render(container, engine);
      });
    });
  }
}
