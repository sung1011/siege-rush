import {
  BASE_SALLY_CD,
  ENEMY_TYPES,
  GENERALS,
  INITIAL_SALLY_WARMUP,
  MAX_WALL_HP,
  SALLY_UPGRADES,
  SIEGE_SKILLS,
  STAGE_DURATION,
  STAGE_TIMELINE,
} from './config.js';
import { sfx } from './audio.js';
import { BattleRenderer } from './renderer.js';

const RING_CIRCUMFERENCE = 2 * Math.PI * 45;

const dom = {
  canvas: document.getElementById('battle-canvas'),
  hudTimer: document.getElementById('hud-timer'),
  hudPhase: document.getElementById('hud-phase'),
  hudWallText: document.getElementById('hud-wall-text'),
  hudWallFill: document.getElementById('hud-wall-fill'),
  hudLevel: document.getElementById('hud-level'),
  hudXpFill: document.getElementById('hud-xp-fill'),
  hudKills: document.getElementById('hud-kills'),
  hudChests: document.getElementById('hud-chests'),
  btnSpeed: document.getElementById('btn-speed'),
  btnMute: document.getElementById('btn-mute'),
  btnPause: document.getElementById('btn-pause'),
  alertBanner: document.getElementById('alert-banner'),
  alertIcon: document.getElementById('alert-icon'),
  alertText: document.getElementById('alert-text'),
  bossBar: document.getElementById('boss-bar'),
  bossName: document.getElementById('boss-name'),
  bossHpText: document.getElementById('boss-hp-text'),
  bossHpFill: document.getElementById('boss-hp-fill'),
  triumphToast: document.getElementById('triumph-toast'),
  triumphDetail: document.getElementById('triumph-detail'),
  skillSlots: document.getElementById('skill-slots'),
  dockGeneralName: document.getElementById('dock-general-name'),
  dockRetinueCount: document.getElementById('dock-retinue-count'),
  dockSynergyHint: document.getElementById('dock-synergy-hint'),
  dockSallyCdHint: document.getElementById('dock-sally-cd-hint'),
  btnSally: document.getElementById('btn-sally'),
  sallyRingProgress: document.getElementById('sally-ring-progress'),
  sallyBadge: document.getElementById('sally-badge'),
  sallyGlyph: document.getElementById('sally-glyph'),
  sallyLabel: document.getElementById('sally-label'),
  sallySub: document.getElementById('sally-sub'),
  modalStart: document.getElementById('modal-start'),
  generalGrid: document.getElementById('general-grid'),
  btnStartBattle: document.getElementById('btn-start-battle'),
  modalUpgrade: document.getElementById('modal-upgrade'),
  upgradeSourceTag: document.getElementById('upgrade-source-tag'),
  upgradeTitle: document.getElementById('upgrade-title'),
  upgradeCards: document.getElementById('upgrade-cards'),
  upgradeQueueNote: document.getElementById('upgrade-queue-note'),
  btnReroll: document.getElementById('btn-reroll'),
  rerollCount: document.getElementById('reroll-count'),
  modalPause: document.getElementById('modal-pause'),
  btnResume: document.getElementById('btn-resume'),
  btnRestartFromPause: document.getElementById('btn-restart-from-pause'),
  modalResult: document.getElementById('modal-result'),
  resultSeal: document.getElementById('result-seal'),
  resultTitle: document.getElementById('result-title'),
  resultSubtitle: document.getElementById('result-subtitle'),
  resultStats: document.getElementById('result-stats'),
  resultBuild: document.getElementById('result-build'),
  btnPlayAgain: document.getElementById('btn-play-again'),
  btnChangeGeneral: document.getElementById('btn-change-general'),
};

const renderer = new BattleRenderer(dom.canvas);

let selectedGeneralId = GENERALS[0].id;
let viewW = 420;
let viewH = 640;
let wallY = 566;

let state = null;
let lastFrameTime = 0;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function resizeCanvas() {
  const rect = dom.canvas.parentElement.getBoundingClientRect();
  const dims = renderer.resize(rect.width, rect.height);
  viewW = dims.viewW;
  viewH = dims.viewH;
  wallY = dims.wallY;
}

function createInitialState(generalId) {
  const general = GENERALS.find((g) => g.id === generalId) || GENERALS[0];
  return {
    mode: 'playing',
    general,
    time: 0,
    speedMult: 1,
    phaseLabel: '第1波',
    wallHp: MAX_WALL_HP,
    maxWallHp: MAX_WALL_HP,
    wallFlash: 0,
    level: 1,
    xp: 0,
    xpNeeded: 48,
    kills: 0,
    chestsCollected: 0,
    salliesLaunched: 0,
    rerollsLeft: 2,
    timelineIdx: 0,
    spawnTimer: 1.6,
    alertTimer: 0,
    triumphTimer: 0,
    upgradeOpenAt: 0,
    shake: 0,
    gateOpen: 0,
    focusTarget: null,
    // Start with SLOW single-arrow bow (1 trajectory, 1.45s reload) for true flow progression!
    slots: [
      { id: 'arrows', level: 1, cd: 0.55, maxCd: 1.45, fireFlash: 0 },
      null,
      null,
      null,
    ],
    sallyUpgrades: {},
    // Short 8s warm-up so player feels early slow-bow tension before first explosive Sally!
    sally: {
      status: 'cooling',
      cd: INITIAL_SALLY_WARMUP,
      maxCd: INITIAL_SALLY_WARMUP,
      phaseTimer: 0,
      stayMax: general.duration,
      x: viewW / 2,
      y: wallY + 10,
      vx: 0,
      vy: 0,
      facing: -Math.PI / 2,
      stridePhase: 0,
      dustTimer: 0,
      attackCd: 0,
      swingAnim: 0,
      swingSlowTimer: 0,
      whirlCd: 0,
      flameBuff: 0,
      carriedChests: 0,
      tripKills: 0,
      retinue: [],
      trail: [],
    },
    enemies: [],
    arrows: [],
    stuckArrows: [],
    logs: [],
    oilJars: [],
    oilPools: [],
    boulders: [],
    craters: [],
    chests: [],
    slashes: [],
    particles: [],
    shockwaves: [],
    floatTexts: [],
    upgradeQueue: [],
    currentChoices: [],
    bossSpawned: false,
    bossRef: null,
  };
}

// ================= UI Rendering =================

function renderGeneralPicker() {
  dom.generalGrid.innerHTML = '';
  for (const g of GENERALS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `general-card ${g.id === selectedGeneralId ? 'selected' : ''}`;
    btn.dataset.generalId = g.id;
    btn.innerHTML = `
      <div class="general-avatar" style="background:${g.color}">${g.icon}</div>
      <div class="general-meta">
        <div class="general-head">
          <strong>${g.name} · ${g.title}</strong>
          <span class="general-role">${g.tag}</span>
        </div>
        <div class="general-desc">${g.desc}</div>
      </div>
    `;
    btn.addEventListener('click', () => {
      sfx.unlock();
      selectedGeneralId = g.id;
      renderGeneralPicker();
    });
    dom.generalGrid.appendChild(btn);
  }
}

function renderSkillSlotsUI() {
  if (!state) return;
  dom.skillSlots.innerHTML = '';
  state.slots.forEach((slot, idx) => {
    const el = document.createElement('div');
    if (!slot) {
      el.className = 'skill-slot empty';
      el.innerHTML = `
        <span class="slot-icon">＋</span>
        <span class="slot-name">空槽位 ${idx + 1}</span>
      `;
    } else {
      const def = SIEGE_SKILLS[slot.id];
      const evolved = slot.level >= def.maxLevel;
      const pct = slot.maxCd > 0 ? clamp((1 - slot.cd / slot.maxCd) * 100, 0, 100) : 100;
      el.className = `skill-slot ${evolved ? 'evolved' : ''} ${slot.fireFlash > 0 ? 'firing' : ''}`;
      el.innerHTML = `
        <div class="slot-cd-veil" style="height:${pct}%"></div>
        <span class="slot-lvl">${evolved ? '超武' : `Lv.${slot.level}`}</span>
        <span class="slot-icon">${def.icon}</span>
        <span class="slot-name">${evolved ? def.evoName : def.name}</span>
      `;
    }
    dom.skillSlots.appendChild(el);
  });
}

function updateHudUI() {
  if (!state) return;
  dom.hudTimer.textContent = formatTime(state.time);
  dom.hudPhase.textContent = state.phaseLabel;

  const hpPct = clamp((state.wallHp / state.maxWallHp) * 100, 0, 100);
  dom.hudWallText.textContent = `${Math.ceil(state.wallHp)} / ${state.maxWallHp}`;
  dom.hudWallFill.style.width = `${hpPct}%`;
  dom.hudWallFill.classList.toggle('danger', hpPct < 35);

  dom.hudLevel.textContent = `Lv.${state.level}`;
  dom.hudXpFill.style.width = `${clamp((state.xp / state.xpNeeded) * 100, 0, 100)}%`;
  dom.hudKills.textContent = `⚔ ${state.kills}`;
  dom.hudChests.textContent = `💎 ${state.chestsCollected}`;

  if (state.bossRef && !state.bossRef.dead) {
    const b = state.bossRef;
    const pct = clamp((b.hp / b.maxHp) * 100, 0, 100);
    dom.bossBar.classList.remove('hidden');
    dom.bossName.textContent = b.name;
    dom.bossHpText.textContent = `${Math.ceil(pct)}%`;
    dom.bossHpFill.style.width = `${pct}%`;
  } else {
    dom.bossBar.classList.add('hidden');
  }

  const retinueTarget = getRetinueTargetCount();
  dom.dockGeneralName.textContent = `${state.general.name} · ${state.general.title}`;
  dom.dockRetinueCount.textContent = `精锐亲卫 ×${retinueTarget}`;
  dom.dockSynergyHint.textContent = state.general.synergyHint;

  const s = state.sally;
  const hasChest = state.chests.length > 0;
  dom.btnSally.classList.remove('ready', 'cooling', 'active-sally', 'loot-alert');

  if (s.status === 'ready') {
    dom.btnSally.disabled = false;
    dom.btnSally.classList.add('ready');
    if (hasChest) dom.btnSally.classList.add('loot-alert');
    dom.sallyBadge.classList.toggle('hidden', !hasChest);
    dom.sallyBadge.textContent = `💎 抢宝×${state.chests.length}`;
    dom.sallyGlyph.textContent = state.general.icon;
    dom.sallyLabel.textContent = '出军';
    dom.sallySub.textContent = hasChest ? '立即抢宝' : '就绪';
    dom.sallyRingProgress.style.strokeDashoffset = '0';
    dom.sallyRingProgress.style.stroke = hasChest ? '#ffe873' : '#f5cb6e';
  } else if (s.status === 'cooling') {
    dom.btnSally.disabled = true;
    dom.btnSally.classList.add('cooling');
    dom.sallyBadge.classList.add('hidden');
    dom.sallyGlyph.textContent = '⏳';
    dom.sallyLabel.textContent = '整军';
    dom.sallySub.textContent = `${Math.ceil(s.cd)}s`;
    const ratio = clamp(1 - s.cd / Math.max(0.1, s.maxCd), 0, 1);
    dom.sallyRingProgress.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - ratio));
    dom.sallyRingProgress.style.stroke = '#d59e3d';
  } else {
    dom.btnSally.disabled = true;
    dom.btnSally.classList.add('active-sally');
    dom.sallyBadge.classList.toggle('hidden', s.carriedChests <= 0);
    dom.sallyBadge.textContent = `已夺宝×${s.carriedChests}`;
    dom.sallyGlyph.textContent = s.status === 'retreat' ? '🎺' : '⚔';
    dom.sallyLabel.textContent = s.status === 'retreat' ? '凯旋' : '破阵';
    dom.sallySub.textContent = s.status === 'retreat' ? '回城中' : `${Math.max(0, s.phaseTimer).toFixed(1)}s`;
    const ratio = s.status === 'retreat' ? 0 : clamp(s.phaseTimer / s.stayMax, 0, 1);
    dom.sallyRingProgress.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - ratio));
    dom.sallyRingProgress.style.stroke = '#ffcf5c';
  }

  const slotEls = dom.skillSlots.children;
  for (let i = 0; i < 4; i++) {
    const slot = state.slots[i];
    const el = slotEls[i];
    if (slot && el) {
      const veil = el.querySelector('.slot-cd-veil');
      if (veil) {
        const pct = slot.maxCd > 0 ? clamp((1 - slot.cd / slot.maxCd) * 100, 0, 100) : 100;
        veil.style.height = `${pct}%`;
      }
      el.classList.toggle('firing', slot.fireFlash > 0);
    }
  }
}

function showAlert(text, urgent = false, duration = 4.0) {
  dom.alertText.textContent = text;
  dom.alertIcon.textContent = urgent ? '⚠' : '⚑';
  dom.alertBanner.classList.toggle('urgent', urgent);
  dom.alertBanner.classList.remove('hidden');
  state.alertTimer = duration;
}

function showTriumphToast(kills, chests, healed) {
  const parts = [`斩敌 ${kills}`];
  if (chests > 0) parts.push(`夺宝 ×${chests}`);
  if (healed > 0) parts.push(`修城 +${Math.round(healed)}`);
  dom.triumphDetail.textContent = parts.join(' · ');
  dom.triumphToast.classList.remove('hidden');
  state.triumphTimer = 2.4;
}

// ================= Helpers & Stats =================

function getSallyStacks(id) {
  return (state && state.sallyUpgrades[id]) || 0;
}

function getRetinueTargetCount() {
  return state.general.retinueCount + getSallyStacks('sally_retinue') * 3;
}

function getSallyMaxCd() {
  const haste = getSallyStacks('sally_haste');
  return Math.max(8.5, BASE_SALLY_CD * Math.pow(0.8, haste));
}

function getSallyDuration() {
  return state.general.duration + getSallyStacks('sally_duration') * 1.8;
}

function getSallyDamageMult() {
  return 1 + getSallyStacks('sally_duration') * 0.35 + (state.level - 1) * 0.08;
}

function getSlotById(skillId) {
  return state.slots.find((s) => s && s.id === skillId) || null;
}

function addFloatText(x, y, text, color = '#fff7e0', size = 13, vy = -40) {
  state.floatTexts.push({
    x: x + rand(-7, 7),
    y,
    text,
    color,
    size,
    vy,
    life: 0.78,
    maxLife: 0.78,
  });
}

function spawnParticles(x, y, color, count = 8, speed = 85, size = 3.5, shape = 'circle') {
  for (let i = 0; i < count; i++) {
    const ang = rand(0, Math.PI * 2);
    const spd = rand(speed * 0.35, speed);
    state.particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      color,
      size: rand(size * 0.6, size * 1.3),
      shape,
      rot: rand(0, Math.PI * 2),
      life: rand(0.28, 0.56),
      maxLife: 0.56,
    });
  }
}

function addShockwave(x, y, maxR, color, lineWidth = 4, duration = 0.35) {
  state.shockwaves.push({
    x,
    y,
    r: 8,
    maxR,
    color,
    lineWidth,
    life: duration,
    maxLife: duration,
  });
}

function addSlashArc(x, y, angle, radius, color = '#ffe588', sweep = 2.0, width = 7) {
  state.slashes.push({
    x,
    y,
    angle,
    radius,
    color,
    sweep,
    width,
    life: 0.22,
    maxLife: 0.22,
  });
}

// ================= Enemy Spawning & Damage =================

function spawnEnemy(typeKey, customX = null, customY = null) {
  const def = ENEMY_TYPES[typeKey];
  if (!def) return null;

  const timeScale = 1 + (state.time / STAGE_DURATION) * 1.25;
  const maxHp = Math.round(def.hp * (def.isBoss ? 1 : timeScale));

  let x = customX !== null ? customX : rand(38, viewW - 38);
  let y = customY !== null ? customY : rand(-42, -16);
  let vx = 0;
  let vy = def.speed;

  if (def.isSupply) {
    const fromLeft = Math.random() < 0.5;
    x = fromLeft ? -20 : viewW + 20;
    y = rand(viewH * 0.28, viewH * 0.48);
    vx = fromLeft ? def.speed : -def.speed;
    vy = 3;
  }

  const enemy = {
    uid: Math.random().toString(36).slice(2),
    type: typeKey,
    name: def.name,
    x,
    y,
    vx,
    vy,
    baseSpeed: def.speed,
    radius: def.radius,
    hp: maxHp,
    maxHp,
    wallDps: def.wallDps,
    xp: def.xp,
    color: def.color,
    helmet: def.helmet,
    shielded: !!def.shielded,
    weakToArrows: !!def.weakToArrows,
    isSupply: !!def.isSupply,
    isDrum: !!def.isDrum,
    isWoodSiege: !!def.isWoodSiege,
    isBoss: !!def.isBoss,
    stopY: def.stopYRatio ? viewH * def.stopYRatio : null,
    alwaysDropChest: !!def.alwaysDropChest,
    hitFlash: 0,
    arrowMark: 0,
    stunTimer: 0,
    slowTimer: 0,
    armorBreak: 0,
    drumPulseCd: 2.4,
    bossChest70: false,
    bossChest35: false,
    wobblePhase: rand(0, Math.PI * 2),
    dead: false,
  };

  state.enemies.push(enemy);
  if (def.isBoss) {
    state.bossSpawned = true;
    state.bossRef = enemy;
  }
  return enemy;
}

function dropChest(x, y, label = '战利品金箱') {
  state.chests.push({
    x: clamp(x, 36, viewW - 36),
    y: clamp(y, 58, wallY - 46),
    life: 22,
    maxLife: 22,
    bob: rand(0, Math.PI * 2),
    label,
  });
  spawnParticles(x, y, '#ffe066', 14, 105, 3.8);
  addFloatText(x, y - 18, '💎 金箱掉落！', '#ffe275', 14, -36);
}

function damageEnemy(enemy, rawDmg, opts = {}) {
  if (enemy.dead) return false;

  let dmg = rawDmg;
  const source = opts.source || 'generic';
  let textColor = opts.color || '#fff8e3';
  let tagText = opts.tag || '';
  let isCrit = !!opts.crit;

  if (source === 'arrow') {
    if (enemy.weakToArrows) {
      dmg *= 1.85;
      isCrit = true;
    } else if (enemy.shielded && enemy.stunTimer <= 0 && enemy.armorBreak <= 0) {
      dmg *= 0.48;
      textColor = '#c5d2de';
      if (Math.random() < 0.3) tagText = '盾挡';
    }
  }

  if (source === 'burn' && enemy.isWoodSiege) {
    dmg *= 1.75;
    textColor = '#ff9843';
  }

  if (source === 'catapult' && (enemy.isWoodSiege || enemy.isBoss || enemy.isDrum)) {
    dmg *= 1.5;
    isCrit = true;
  }

  if (enemy.armorBreak > 0) {
    dmg *= 1.3;
  }

  if (source === 'sally') {
    if (enemy.stunTimer > 0) {
      dmg *= 2.6;
      isCrit = true;
      tagText = '破阵暴击!';
      textColor = '#ffd84d';
    } else if (enemy.arrowMark > 0) {
      dmg *= 1.85;
      isCrit = true;
      tagText = '箭伤斩杀!';
      textColor = '#ffe680';
      if (state.sally.status === 'active') {
        state.sally.phaseTimer = Math.min(state.sally.stayMax + 2, state.sally.phaseTimer + 0.14);
      }
    }
  }

  dmg = Math.max(1, Math.round(dmg));
  enemy.hp -= dmg;
  enemy.hitFlash = 0.12;

  if (opts.knockback && !enemy.isBoss) {
    const kb = enemy.isWoodSiege ? opts.knockback * 0.32 : opts.knockback;
    enemy.y = Math.max(16, enemy.y - kb);
    spawnParticles(enemy.x, enemy.y + enemy.radius * 0.6, '#b89b6d', 2, 35, 2.6);
  }
  if (opts.stun && !enemy.isBoss) {
    enemy.stunTimer = Math.max(enemy.stunTimer, opts.stun);
  }
  if (opts.slow) {
    enemy.slowTimer = Math.max(enemy.slowTimer, opts.slow);
  }
  if (opts.arrowMark) {
    enemy.arrowMark = Math.max(enemy.arrowMark, 4.5);
  }
  if (opts.armorBreak) {
    enemy.armorBreak = Math.max(enemy.armorBreak, 4.5);
  }

  if (enemy.isBoss) {
    const ratio = enemy.hp / enemy.maxHp;
    if (!enemy.bossChest70 && ratio <= 0.72) {
      enemy.bossChest70 = true;
      dropChest(enemy.x + rand(-40, 40), enemy.y + 42, '绝世锦囊');
      showAlert('💎 Boss 掉落【绝世锦囊】！快派大将出军抢夺进化超武！', true, 4.2);
    } else if (!enemy.bossChest35 && ratio <= 0.38) {
      enemy.bossChest35 = true;
      dropChest(enemy.x + rand(-40, 40), enemy.y + 42, '绝世锦囊');
      showAlert('💎 Boss 再次掉落【绝世锦囊】！最后一搏！', true, 4.2);
    }
  }

  if (tagText) {
    addFloatText(enemy.x, enemy.y - enemy.radius - 13, `${tagText} ${dmg}`, textColor, 14, -52);
  } else if (isCrit || source !== 'burn' || Math.random() < 0.38) {
    addFloatText(enemy.x, enemy.y - enemy.radius - 4, String(dmg), textColor, isCrit ? 15 : 12, -38);
  }

  if (enemy.hp <= 0) {
    killEnemy(enemy, source === 'sally');
    return true;
  }
  return false;
}

function killEnemy(enemy, bySally = false) {
  if (enemy.dead) return;
  enemy.dead = true;
  if (state.focusTarget === enemy) state.focusTarget = null;
  state.kills += 1;
  if (bySally) state.sally.tripKills += 1;

  if (state.sally.status === 'cooling') {
    const hasteMult = 1 + getSallyStacks('sally_haste');
    state.sally.cd = Math.max(0, state.sally.cd - 0.14 * hasteMult);
  }

  if (enemy.isWoodSiege || enemy.isSupply || enemy.isDrum) {
    spawnParticles(enemy.x, enemy.y, '#9c6732', 14, 130, 5, 'rect');
    spawnParticles(enemy.x, enemy.y, '#ff9843', 10, 95, 4);
    state.shake = Math.max(state.shake, enemy.isBoss ? 12 : 6);
  } else {
    spawnParticles(enemy.x, enemy.y, enemy.helmet, 5, 75, 3);
    spawnParticles(enemy.x, enemy.y, '#d6c19e', 4, 48, 4);
  }

  gainXp(enemy.xp);

  if (enemy.alwaysDropChest) {
    dropChest(enemy.x, enemy.y);
  } else if (enemy.type === 'shield' && Math.random() < 0.06) {
    dropChest(enemy.x, enemy.y);
  }

  if (enemy.isBoss) {
    sfx.triumph();
    endBattle(true);
  }
}

function gainXp(amount) {
  state.xp += amount;
  while (state.xp >= state.xpNeeded) {
    state.xp -= state.xpNeeded;
    state.level += 1;
    // Earned smooth XP curve: prevents early modal flooding & preserves flow state!
    state.xpNeeded = Math.round(48 + (state.level - 1) * 40 + Math.pow(state.level - 1, 2) * 12);
    queueUpgrade('军功晋升 · 择一军策', false);
  }
}

// ================= 4-Slot Auto Siege Skills =================

function updateSiegeSkills(dt) {
  for (const slot of state.slots) {
    if (!slot) continue;
    if (slot.fireFlash > 0) slot.fireFlash = Math.max(0, slot.fireFlash - dt);
    slot.cd -= dt;
    if (slot.cd <= 0 && state.enemies.length > 0) {
      fireSiegeSkill(slot);
    }
  }
}

function fireSiegeSkill(slot) {
  const lvl = slot.level;
  const evolved = lvl >= 5;
  slot.fireFlash = 0.24;

  if (slot.id === 'arrows') {
    // Lv.1 = SLOW 1-arrow trajectory (1.45s)! Escalates dramatically to 7-arrow golden storm!
    const count = [0, 1, 2, 2, 4, 7][lvl];
    const dmg = [0, 24, 28, 31, 35, 46][lvl];
    const pierce = lvl >= 5 ? 99 : lvl >= 3 ? 2 : 1;
    slot.maxCd = [0, 1.45, 1.25, 1.1, 0.94, 0.72][lvl];
    slot.cd = slot.maxCd;

    const target =
      state.focusTarget && !state.focusTarget.dead ? state.focusTarget : findLowestEnemy();
    const originX = count === 1 ? viewW / 2 - 61 : viewW / 2;
    const originY = wallY - 12;
    // Slight lead prediction for moving supply wagons
    const leadX = target ? target.x + (target.vx || 0) * 0.28 : viewW / 2;
    const leadY = target ? target.y + (target.isSupply ? 0 : target.baseSpeed * 0.16) : 80;
    const baseAngle = target ? Math.atan2(leadY - originY, leadX - originX) : -Math.PI / 2;

    const spread = count === 1 ? 0 : count === 2 ? 0.18 : evolved ? 0.76 : 0.44;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : i / (count - 1) - 0.5;
      const ang = baseAngle + t * spread;
      const speed = evolved ? 490 : lvl === 1 ? 350 : 400;
      const offsetX = count === 1 ? 0 : t * 26;
      state.arrows.push({
        x: originX + offsetX,
        y: originY,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        dmg,
        pierce,
        hitIds: new Set(),
        evolved,
        life: 1.85,
      });
    }
    sfx.arrow();
  } else if (slot.id === 'logs') {
    const lanes = [0, 1, 2, 2, 3, 3][lvl];
    const width = [0, 56, 68, 76, 84, 98][lvl];
    const dmg = [0, 28, 36, 48, 56, 78][lvl];
    slot.maxCd = [0, 4.4, 4.0, 3.6, 3.0, 2.5][lvl];
    slot.cd = slot.maxCd;

    const spacing = viewW / (lanes + 1);
    for (let i = 0; i < lanes; i++) {
      const lx = clamp(spacing * (i + 1) + rand(-22, 22), width / 2 + 16, viewW - width / 2 - 16);
      state.logs.push({
        x: lx,
        y: wallY - 14,
        vy: -(148 + lvl * 10),
        width,
        dmg,
        knockback: 26 + lvl * 6,
        stun: 1.45 + lvl * 0.2,
        evolved,
        hitIds: new Set(),
        rot: 0,
        life: 3.4,
      });
    }
    sfx.logRoll();
    state.shake = Math.max(state.shake, 2.5);
  } else if (slot.id === 'oil') {
    const jars = [0, 1, 1, 2, 2, 3][lvl];
    const radius = [0, 48, 62, 66, 74, 88][lvl];
    const dps = [0, 22, 32, 38, 54, 78][lvl];
    const dur = [0, 4.6, 5.2, 5.6, 7.0, 8.0][lvl];
    slot.maxCd = [0, 4.4, 4.0, 3.6, 3.2, 2.8][lvl];
    slot.cd = slot.maxCd;

    for (let i = 0; i < jars; i++) {
      const tgt = pickDenseEnemy() || findLowestEnemy();
      const tx = tgt ? clamp(tgt.x + rand(-24, 24), 48, viewW - 48) : rand(64, viewW - 64);
      const ty = tgt ? clamp(tgt.y + rand(-16, 20), 74, wallY - 62) : rand(140, wallY - 96);
      state.oilJars.push({
        sx: viewW / 2 + 60,
        sy: wallY - 12,
        tx,
        ty,
        t: 0,
        flight: 0.5 + i * 0.1,
        radius,
        dps,
        dur,
        evolved,
      });
    }
  } else if (slot.id === 'catapult') {
    const shots = [0, 1, 1, 1, 2, 2][lvl];
    const radius = [0, 52, 68, 72, 78, 96][lvl];
    const dmg = [0, 72, 96, 122, 150, 225][lvl];
    slot.maxCd = [0, 4.6, 4.2, 3.8, 3.2, 2.7][lvl];
    slot.cd = slot.maxCd;

    const sorted = [...state.enemies].sort((a, b) => b.hp - a.hp);
    for (let i = 0; i < shots; i++) {
      const tgt = sorted[i % sorted.length];
      if (!tgt) break;
      state.boulders.push({
        sx: 64,
        sy: wallY - 10,
        tx: clamp(tgt.x, 38, viewW - 38),
        ty: clamp(tgt.y + (tgt.isSupply ? 0 : tgt.baseSpeed * 0.35), 44, wallY - 46),
        t: 0,
        flight: 0.68 + i * 0.14,
        radius,
        dmg,
        shrapnel: lvl >= 3,
        evolved,
      });
    }
  }
}

function findLowestEnemy() {
  let best = null;
  let maxY = -999;
  for (const e of state.enemies) {
    if (!e.dead && !e.isSupply && e.y > maxY) {
      maxY = e.y;
      best = e;
    }
  }
  if (!best && state.enemies.length > 0) return state.enemies[0];
  return best;
}

function pickDenseEnemy() {
  if (state.enemies.length === 0) return null;
  const priority = state.enemies.find((e) => !e.dead && (e.shielded || e.isWoodSiege));
  if (priority && Math.random() < 0.7) return priority;
  return state.enemies[Math.floor(Math.random() * state.enemies.length)];
}

// ================= Sally Forth (出军) — Weighty Grounded Cavalry Physics =================

function triggerSallyForth() {
  if (!state || state.mode !== 'playing') return;
  const s = state.sally;
  if (s.status !== 'ready') return;

  sfx.unlock();
  sfx.sallyCharge();
  state.salliesLaunched += 1;
  state.shake = Math.max(state.shake, 7);

  s.status = 'burst';
  s.stayMax = getSallyDuration();
  s.phaseTimer = 0.65;
  s.maxCd = getSallyMaxCd();
  s.x = viewW / 2;
  s.y = wallY + 8;
  s.vx = 0;
  s.vy = -state.general.speed * 0.95;
  s.stridePhase = 0;
  s.dustTimer = 0;
  s.carriedChests = 0;
  s.tripKills = 0;
  s.attackCd = 0.1;
  s.swingAnim = 0;
  s.swingSlowTimer = 0;
  s.whirlCd = 0.8;
  s.flameBuff = state.general.special === 'flame_trail' ? s.stayMax : 0;
  s.trail = [];

  // Spawn Elite Cavalry Retinue in crisp wedge formation
  const count = getRetinueTargetCount();
  s.retinue = [];
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const rank = Math.floor(i / 2) + 1;
    s.retinue.push({
      x: viewW / 2 + side * rank * 14,
      y: wallY + 14 + rank * 8,
      vx: 0,
      vy: -state.general.speed * 0.8,
      offsetX: side * (18 + rank * 15),
      offsetY: 16 + rank * 13,
      attackCd: rand(0.08, 0.3),
      swingAnim: 0,
      phase: rand(0, Math.PI * 2),
    });
  }

  // Gate Burst Shockwave (instant wall rescue!)
  const isRoar = state.general.special === 'roar_knockback';
  const burstRadius = isRoar ? 205 : 135;
  addShockwave(viewW / 2, wallY - 8, burstRadius, isRoar ? '#68b7ff' : '#ffd262', 6, 0.48);
  spawnParticles(viewW / 2, wallY - 10, '#cbb082', 20, 145, 5);
  addFloatText(
    viewW / 2,
    wallY - 44,
    isRoar ? `${state.general.name}咆哮破阵！` : `${state.general.name}率精锐出军！`,
    '#ffe582',
    16,
    -46
  );

  for (const e of state.enemies) {
    if (e.dead) continue;
    const d = dist(e.x, e.y, viewW / 2, wallY - 8);
    if (d <= burstRadius) {
      damageEnemy(e, state.general.baseDamage * (isRoar ? 1.45 : 0.85) * getSallyDamageMult(), {
        source: 'sally',
        knockback: isRoar ? 90 : 54,
        stun: isRoar ? 2.1 : 0.85,
        color: '#ffe078',
      });
    }
  }
}

function triggerOilChainDetonation(originX, originY) {
  let triggered = 0;
  for (const pool of state.oilPools) {
    if (pool.detonated) continue;
    if (dist(pool.x, pool.y, originX, originY) <= pool.radius + 170) {
      pool.detonated = true;
      pool.life = Math.min(pool.life, 0.35);
      triggered++;
      addShockwave(pool.x, pool.y, pool.radius * 1.65, '#ff7722', 6, 0.42);
      spawnParticles(pool.x, pool.y, '#ff9838', 18, 150, 5);
      for (const e of state.enemies) {
        if (!e.dead && dist(e.x, e.y, pool.x, pool.y) <= pool.radius * 1.55) {
          damageEnemy(e, 95 * getSallyDamageMult(), {
            source: 'burn',
            crit: true,
            knockback: 22,
            color: '#ff9038',
            tag: triggered === 1 ? '火烧连营!' : '',
          });
        }
      }
    }
  }
  if (triggered > 0) {
    sfx.chainExplosion();
    state.shake = Math.max(state.shake, 9);
    addFloatText(originX, originY - 28, '🔥 火烧连营！', '#ff9b42', 17, -50);
  }
}

function updateSally(dt) {
  const s = state.sally;

  const wantOpen =
    s.status === 'burst' || s.status === 'retreat' ? 1 : s.status === 'active' ? 0.35 : 0;
  state.gateOpen += (wantOpen - state.gateOpen) * Math.min(1, dt * 8);

  if (s.status === 'cooling') {
    s.cd -= dt;
    if (s.cd <= 0) {
      s.cd = 0;
      s.status = 'ready';
    }
    return;
  }

  if (s.status === 'ready') return;

  const g = state.general;
  const dmgMult = getSallyDamageMult();

  if (s.swingAnim > 0) s.swingAnim = Math.max(0, s.swingAnim - dt);
  if (s.swingSlowTimer > 0) s.swingSlowTimer = Math.max(0, s.swingSlowTimer - dt);
  if (s.flameBuff > 0) s.flameBuff = Math.max(0, s.flameBuff - dt);

  // Update grounded hoof-dust puffs
  for (let i = s.trail.length - 1; i >= 0; i--) {
    s.trail[i].life -= dt;
    if (s.trail[i].life <= 0) s.trail.splice(i, 1);
  }

  const curSpeed = Math.hypot(s.vx, s.vy);
  s.stridePhase += dt * (4 + curSpeed * 0.085);
  s.dustTimer -= dt;
  if (curSpeed > 32 && s.dustTimer <= 0) {
    s.dustTimer = 0.14;
    s.trail.push({
      x: s.x + rand(-5, 5),
      y: s.y + rand(-2, 3),
      size: rand(5.5, 8.5),
      life: 0.48,
      maxLife: 0.48,
      flame: s.flameBuff > 0,
    });
  }

  // Always scoop chests along path
  for (let i = state.chests.length - 1; i >= 0; i--) {
    const ch = state.chests[i];
    if (dist(s.x, s.y, ch.x, ch.y) <= g.lootRadius) {
      state.chests.splice(i, 1);
      s.carriedChests += 1;
      sfx.pickupChest();
      spawnParticles(ch.x, ch.y, '#ffe470', 16, 110, 4);
      addFloatText(s.x, s.y - 26, `💎 夺宝 ×${s.carriedChests}`, '#ffe46b', 15, -48);
    }
  }

  // Phase 1: Weighty burst out of city gate
  if (s.status === 'burst') {
    const desiredVx = 0;
    const desiredVy = -g.speed * 0.98;
    const steer = Math.min(1, dt * 6.5);
    s.vx += (desiredVx - s.vx) * steer;
    s.vy += (desiredVy - s.vy) * steer;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.phaseTimer -= dt;
    updateRetinuePositions(dt, dmgMult, false);
    if (s.phaseTimer <= 0) {
      s.status = 'active';
      s.phaseTimer = s.stayMax;
    }
    return;
  }

  // Phase 2: Grounded Cavalry Steering (Loot Priority -> High-value target -> Nearest cluster)
  if (s.status === 'active') {
    s.phaseTimer -= dt;

    let tx = viewW / 2;
    let ty = viewH * 0.46;
    let targetEnemy = null;

    if (state.chests.length > 0) {
      let bestChest = state.chests[0];
      let bestD = Infinity;
      for (const ch of state.chests) {
        const d = dist(s.x, s.y, ch.x, ch.y);
        if (d < bestD) {
          bestD = d;
          bestChest = ch;
        }
      }
      tx = bestChest.x;
      ty = bestChest.y;
    } else {
      let bestScore = Infinity;
      for (const e of state.enemies) {
        if (e.dead) continue;
        let d = dist(s.x, s.y, e.x, e.y);
        if (e.isSupply) d *= 0.42;
        else if (e.isDrum) d *= 0.56;
        else if (e.isWoodSiege) d *= 0.72;
        if (d < bestScore) {
          bestScore = d;
          targetEnemy = e;
        }
      }
      if (targetEnemy) {
        tx = targetEnemy.x;
        ty = targetEnemy.y;
      }
    }

    const dx = tx - s.x;
    const dy = ty - s.y;
    const d = Math.hypot(dx, dy);

    // Real cavalry momentum: slows smoothly on arrival & braces slightly when swinging weapon!
    const swingFactor = s.swingSlowTimer > 0 ? 0.42 : 1;
    const rushFactor = state.chests.length > 0 ? 1.08 : 1;
    const arriveFactor = clamp(d / 36, 0.2, 1);
    const maxSpd = g.speed * rushFactor * swingFactor * arriveFactor;

    const desiredVx = d > 6 ? (dx / d) * maxSpd : 0;
    const desiredVy = d > 6 ? (dy / d) * maxSpd : 0;
    const accel = Math.min(1, dt * 5.8); // Turning inertia eliminates air-hockey gliding!
    s.vx += (desiredVx - s.vx) * accel;
    s.vy += (desiredVy - s.vy) * accel;

    s.x = clamp(s.x + s.vx * dt, 26, viewW - 26);
    s.y = clamp(s.y + s.vy * dt, 38, wallY - 24);
    if (Math.hypot(s.vx, s.vy) > 8) {
      s.facing = Math.atan2(s.vy, s.vx);
    }

    // Oil Pool Synergy (Fire Enchant + Chain Detonation)
    for (const pool of state.oilPools) {
      if (!pool.detonated && dist(s.x, s.y, pool.x, pool.y) <= pool.radius + 14) {
        s.flameBuff = Math.max(s.flameBuff, 3.8);
        triggerOilChainDetonation(s.x, s.y);
        break;
      }
    }

    // Zhou Yu Flame Trail
    if (g.special === 'flame_trail' && Math.random() < dt * 3.0) {
      for (const e of state.enemies) {
        if (!e.dead && dist(e.x, e.y, s.x, s.y) < 48) {
          damageEnemy(e, 24 * dmgMult, { source: 'burn', color: '#ff9038' });
        }
      }
      spawnParticles(s.x, s.y + 8, '#ff8026', 3, 42, 3.4);
    }

    // General Cleave Attack with martial slash arc & brief weight slowdown
    s.attackCd -= dt;
    if (s.attackCd <= 0) {
      let hitAny = false;
      let swingAngle = s.facing;
      const slashDmg = g.baseDamage * dmgMult * (s.flameBuff > 0 ? 1.45 : 1);
      for (const e of state.enemies) {
        if (e.dead) continue;
        if (dist(s.x, s.y, e.x, e.y) <= g.cleaveRadius + e.radius) {
          if (!hitAny) swingAngle = Math.atan2(e.y - s.y, e.x - s.x);
          hitAny = true;
          damageEnemy(e, slashDmg, {
            source: 'sally',
            knockback: g.special === 'roar_knockback' ? 28 : 15,
            stun: g.special === 'roar_knockback' ? 0.55 : 0,
            color: s.flameBuff > 0 ? '#ff9938' : '#fff3b8',
          });
        }
      }
      if (hitAny) {
        s.attackCd = g.special === 'pierce_dash' ? 0.34 : 0.42;
        s.swingAnim = 0.22;
        s.swingSlowTimer = 0.16; // Brief grounded brace on weapon strike!
        sfx.slash();
        addSlashArc(
          s.x,
          s.y,
          swingAngle,
          g.cleaveRadius * 0.85,
          s.flameBuff > 0 ? '#ff8e2b' : '#ffe580',
          2.1,
          8
        );
      }
    }

    // Whirlwind Slash (无双旋风)
    const whirlLv = getSallyStacks('sally_whirl');
    if (whirlLv > 0) {
      s.whirlCd -= dt;
      if (s.whirlCd <= 0) {
        s.whirlCd = Math.max(0.95, 1.55 - whirlLv * 0.18);
        const wRad = 84 + whirlLv * 18;
        s.swingAnim = 0.24;
        addSlashArc(s.x, s.y, s.facing, wRad * 0.85, '#ffcf54', Math.PI * 1.8, 10);
        addShockwave(s.x, s.y, wRad, '#ffcf54', 4, 0.28);
        sfx.slash();
        for (const e of state.enemies) {
          if (!e.dead && dist(s.x, s.y, e.x, e.y) <= wRad + e.radius) {
            damageEnemy(e, g.baseDamage * (0.9 + whirlLv * 0.45) * dmgMult, {
              source: 'sally',
              knockback: 26,
              crit: true,
              color: '#ffe26a',
            });
          }
        }
      }
    }

    updateRetinuePositions(dt, dmgMult, false);

    if (s.phaseTimer <= 0) {
      s.status = 'retreat';
      sfx.retreatGong();
      addFloatText(s.x, s.y - 26, '🎺 鸣金收兵！', '#ffe078', 15, -40);
    }
    return;
  }

  // Phase 3: Orderly Swift Cavalry Pullback (not bullet teleport!)
  if (s.status === 'retreat') {
    const gx = viewW / 2;
    const gy = wallY + 12;
    const dx = gx - s.x;
    const dy = gy - s.y;
    const d = Math.hypot(dx, dy);
    const retreatSpd = g.speed * 1.32;

    if (d <= 16) {
      completeSallyTriumph();
    } else {
      const desiredVx = (dx / d) * retreatSpd;
      const desiredVy = (dy / d) * retreatSpd;
      const steer = Math.min(1, dt * 6.5);
      s.vx += (desiredVx - s.vx) * steer;
      s.vy += (desiredVy - s.vy) * steer;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.facing = Math.atan2(s.vy, s.vx);
      updateRetinuePositions(dt, dmgMult, true);
    }
  }
}

function updateRetinuePositions(dt, dmgMult, retreating = false) {
  const s = state.sally;
  const maxSpd = state.general.speed * (retreating ? 1.38 : 1.02);

  for (let i = 0; i < s.retinue.length; i++) {
    const r = s.retinue[i];
    if (r.swingAnim > 0) r.swingAnim = Math.max(0, r.swingAnim - dt);

    const tx = clamp(s.x + r.offsetX, 18, viewW - 18);
    const ty = clamp(s.y + r.offsetY, 26, wallY + (retreating ? 14 : -14));
    let dx = tx - r.x;
    let dy = ty - r.y;

    // Gentle separation from fellow riders so formation feels alive & physical
    for (let j = 0; j < s.retinue.length; j++) {
      if (i === j) continue;
      const o = s.retinue[j];
      const sepD = dist(r.x, r.y, o.x, o.y);
      if (sepD > 0.1 && sepD < 20) {
        dx += ((r.x - o.x) / sepD) * 24;
        dy += ((r.y - o.y) / sepD) * 24;
      }
    }

    const d = Math.hypot(dx, dy);
    const desiredVx = d > 5 ? (dx / d) * Math.min(maxSpd, d * 4.5) : 0;
    const desiredVy = d > 5 ? (dy / d) * Math.min(maxSpd, d * 4.5) : 0;
    const steer = Math.min(1, dt * 5.2);
    r.vx = (r.vx || 0) + (desiredVx - (r.vx || 0)) * steer;
    r.vy = (r.vy || 0) + (desiredVy - (r.vy || 0)) * steer;
    r.x += r.vx * dt;
    r.y += r.vy * dt;

    const rSpd = Math.hypot(r.vx, r.vy);
    r.phase += dt * (4 + rSpd * 0.09);

    if (!retreating) {
      r.attackCd -= dt;
      if (r.attackCd <= 0) {
        for (const e of state.enemies) {
          if (!e.dead && dist(r.x, r.y, e.x, e.y) <= 28 + e.radius) {
            r.attackCd = 0.56;
            r.swingAnim = 0.18;
            damageEnemy(e, 18 * dmgMult, {
              source: 'sally',
              knockback: 8,
              color: '#f7e5b7',
            });
            break;
          }
        }
      }
    }
  }
}

function completeSallyTriumph() {
  const s = state.sally;
  const chests = s.carriedChests;
  const kills = s.tripKills;

  s.status = 'cooling';
  s.maxCd = getSallyMaxCd();
  s.cd = s.maxCd;
  s.vx = 0;
  s.vy = 0;
  s.retinue = [];
  s.trail = [];

  sfx.triumph();
  addShockwave(viewW / 2, wallY, 85, '#ffd86b', 4, 0.35);

  let healed = 0;
  let bonusChests = 0;
  const greedStacks = getSallyStacks('sally_greed');
  if (greedStacks > 0) {
    healed = state.maxWallHp * 0.12 * greedStacks;
    state.wallHp = Math.min(state.maxWallHp, state.wallHp + healed);
    for (let i = 0; i < chests; i++) {
      if (Math.random() < 0.4 * greedStacks) bonusChests += 1;
    }
  }

  const totalChests = chests + bonusChests;
  state.chestsCollected += totalChests;

  showTriumphToast(kills, totalChests, healed);

  for (let i = 0; i < totalChests; i++) {
    const label = bonusChests > 0 && i >= chests ? '满载而归 · 额外锦囊！' : '大将凯旋 · 战利品锦囊';
    queueUpgrade(label, true);
  }
}

// ================= Roguelike 3-Choice Upgrade System =================

function queueUpgrade(sourceLabel, isChest = false) {
  state.upgradeQueue.push({ sourceLabel, isChest });
  if (state.mode === 'playing') {
    openNextUpgradeModal();
  }
}

function buildUpgradeChoices(isChest = false) {
  const pool = [];
  const hasEmptySlot = state.slots.some((s) => s === null);
  const arrowSlot = getSlotById('arrows');

  for (const key of Object.keys(SIEGE_SKILLS)) {
    const def = SIEGE_SKILLS[key];
    const slot = getSlotById(key);
    if (!slot && hasEmptySlot) {
      pool.push({
        kind: 'siege_new',
        id: key,
        icon: def.icon,
        title: `架设【${def.name}】`,
        tag: '新器械',
        tagClass: 'siege',
        desc: def.levelDesc[0],
        syn: def.synergyDesc,
        weight: state.level <= 2 ? 1.85 : 2.1,
      });
    } else if (slot && slot.level < def.maxLevel) {
      const nextLv = slot.level + 1;
      const isEvo = nextLv === def.maxLevel;
      // Give Lv.1 -> Lv.2 arrows (1 arrow -> 2 arrows!) high priority early for huge flow payoff!
      const earlyArrowBoost = key === 'arrows' && slot.level === 1 ? 3.2 : 1.7;
      pool.push({
        kind: 'siege_up',
        id: key,
        icon: def.icon,
        title: isEvo ? `超武进化【${def.evoName}】` : `${def.name} Lv.${nextLv}`,
        tag: isEvo ? '超武进化' : '器械强化',
        tagClass: isEvo ? 'evo' : 'siege',
        desc: def.levelDesc[nextLv - 1],
        syn: def.synergyDesc,
        weight: isEvo ? (isChest ? 3.6 : 2.3) : earlyArrowBoost,
      });
    }
  }

  for (const su of SALLY_UPGRADES) {
    const stacks = getSallyStacks(su.id);
    if (stacks < su.maxStacks) {
      pool.push({
        kind: 'sally_up',
        id: su.id,
        icon: su.icon,
        title: `${su.name}${stacks > 0 ? ` +${stacks + 1}` : ''}`,
        tag: '出军强化',
        tagClass: 'sally',
        desc: su.desc,
        syn: su.synergyDesc,
        weight: isChest ? 1.85 : 1.1,
      });
    }
  }

  if (pool.length === 0) {
    pool.push(
      {
        kind: 'wall_heal',
        id: 'heal',
        icon: '🧱',
        title: '加固城防',
        tag: '城防补给',
        tagClass: 'siege',
        desc: '立即恢复 25% 城墙耐久，并立即重置【出军】冷却！',
        syn: '立刻再战一轮！',
        weight: 1,
      },
      {
        kind: 'instant_sally',
        id: 'refresh',
        icon: '⚔️',
        title: '三军振奋',
        tag: '战术补给',
        tagClass: 'sally',
        desc: '立即刷新【出军】冷却，并令大将本局攻击力永久 +20%',
        syn: '立即破阵！',
        weight: 1,
      }
    );
  }

  // Guarantee Lv.1->Lv.2 arrows shows up on the very first upgrade so player feels the 1->2 jump option!
  const chosen = [];
  const temp = [...pool];
  if (arrowSlot && arrowSlot.level === 1 && state.level === 2) {
    const idx = temp.findIndex((i) => i.kind === 'siege_up' && i.id === 'arrows');
    if (idx !== -1) chosen.push(temp.splice(idx, 1)[0]);
  }

  while (chosen.length < 3 && temp.length > 0) {
    const totalW = temp.reduce((sum, item) => sum + item.weight, 0);
    let r = Math.random() * totalW;
    let pickIdx = 0;
    for (let i = 0; i < temp.length; i++) {
      r -= temp[i].weight;
      if (r <= 0) {
        pickIdx = i;
        break;
      }
    }
    chosen.push(temp.splice(pickIdx, 1)[0]);
  }
  return chosen;
}

function openNextUpgradeModal() {
  if (state.upgradeQueue.length === 0) {
    state.mode = 'playing';
    dom.modalUpgrade.classList.add('hidden');
    return;
  }

  const next = state.upgradeQueue[0];
  state.mode = 'upgrade';
  state.upgradeOpenAt = performance.now();
  state.currentChoices = buildUpgradeChoices(next.isChest);
  sfx.levelUp();

  dom.upgradeSourceTag.textContent = next.sourceLabel;
  dom.upgradeTitle.textContent = next.isChest ? '开启战利品锦囊' : '军功晋升 · 择一军策';
  dom.rerollCount.textContent = String(state.rerollsLeft);
  dom.btnReroll.disabled = state.rerollsLeft <= 0;

  if (state.upgradeQueue.length > 1) {
    dom.upgradeQueueNote.textContent = `还有 ${state.upgradeQueue.length - 1} 份晋升/锦囊待开启`;
    dom.upgradeQueueNote.classList.remove('hidden');
  } else {
    dom.upgradeQueueNote.classList.add('hidden');
  }

  renderUpgradeCards();
  dom.modalUpgrade.classList.remove('hidden');
}

function renderUpgradeCards() {
  dom.upgradeCards.innerHTML = '';
  state.currentChoices.forEach((opt, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `upgrade-option ${opt.tagClass === 'sally' ? 'is-sally' : ''} ${opt.tagClass === 'evo' ? 'is-evo' : ''}`;
    btn.innerHTML = `
      <div class="upgrade-icon">${opt.icon}</div>
      <div class="upgrade-body">
        <div class="upgrade-top">
          <strong>${opt.title}</strong>
          <span class="u-tag ${opt.tagClass}">${opt.tag}</span>
        </div>
        <div class="upgrade-desc">${opt.desc}</div>
        <div class="upgrade-syn">${opt.syn}</div>
      </div>
    `;
    btn.addEventListener('click', () => {
      // 300ms anti-misclick grace window
      if (performance.now() - state.upgradeOpenAt < 300) return;
      applyUpgradeChoice(idx);
    });
    dom.upgradeCards.appendChild(btn);
  });
}

function applyUpgradeChoice(idx) {
  const opt = state.currentChoices[idx];
  if (!opt) return;

  if (opt.kind === 'siege_new') {
    const emptyIdx = state.slots.findIndex((s) => s === null);
    if (emptyIdx !== -1) {
      state.slots[emptyIdx] = { id: opt.id, level: 1, cd: 0.35, maxCd: 1, fireFlash: 0 };
    }
  } else if (opt.kind === 'siege_up') {
    const slot = getSlotById(opt.id);
    if (slot) {
      slot.level = Math.min(SIEGE_SKILLS[opt.id].maxLevel, slot.level + 1);
      slot.cd = Math.min(slot.cd, 0.25);
    }
  } else if (opt.kind === 'sally_up') {
    state.sallyUpgrades[opt.id] = (state.sallyUpgrades[opt.id] || 0) + 1;
    state.sally.maxCd = getSallyMaxCd();
    if (state.sally.status === 'cooling') {
      state.sally.cd = Math.min(state.sally.cd, state.sally.maxCd);
    }
  } else if (opt.kind === 'wall_heal') {
    state.wallHp = Math.min(state.maxWallHp, state.wallHp + state.maxWallHp * 0.25);
    state.sally.cd = 0;
    if (state.sally.status === 'cooling') state.sally.status = 'ready';
  } else if (opt.kind === 'instant_sally') {
    state.sally.cd = 0;
    if (state.sally.status === 'cooling') state.sally.status = 'ready';
    state.general = { ...state.general, baseDamage: Math.round(state.general.baseDamage * 1.2) };
  }

  renderSkillSlotsUI();
  state.upgradeQueue.shift();
  openNextUpgradeModal();
}

// ================= Simulation Step =================

function updateSimulation(dt) {
  state.time += dt;
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 28);
  if (state.wallFlash > 0) state.wallFlash = Math.max(0, state.wallFlash - dt * 3);

  if (state.alertTimer > 0) {
    state.alertTimer -= dt;
    if (state.alertTimer <= 0) dom.alertBanner.classList.add('hidden');
  }
  if (state.triumphTimer > 0) {
    state.triumphTimer -= dt;
    if (state.triumphTimer <= 0) dom.triumphToast.classList.add('hidden');
  }

  while (
    state.timelineIdx < STAGE_TIMELINE.length &&
    state.time >= STAGE_TIMELINE[state.timelineIdx].time
  ) {
    const ev = STAGE_TIMELINE[state.timelineIdx];
    state.timelineIdx++;
    if (ev.phase) state.phaseLabel = ev.phase;
    if (ev.alert) showAlert(ev.alert, ev.urgent, ev.urgent ? 4.8 : 3.6);
    if (ev.spawn) {
      for (const grp of ev.spawn) {
        for (let i = 0; i < grp.count; i++) {
          spawnEnemy(grp.type);
        }
      }
    }
  }

  // Paced ambient enemy stream: calm & tense early, roaring horde late
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    const progress = clamp(state.time / STAGE_DURATION, 0, 1);
    if (state.time < 22) {
      // Measured early trickle matched to slow 1-arrow bow
      state.spawnTimer = 2.05;
      spawnEnemy('footman');
    } else {
      state.spawnTimer = Math.max(0.55, 1.65 - progress * 1.05);
      const batch = progress < 0.35 ? 1 : progress < 0.72 ? 2 : 3;
      for (let i = 0; i < batch; i++) {
        const r = Math.random();
        if (state.time > 95 && r < 0.16) spawnEnemy('climber');
        else if (state.time > 38 && r < 0.34) spawnEnemy('shield');
        else if (state.time > 60 && r < 0.48) spawnEnemy('climber');
        else spawnEnemy('footman');
      }
    }
  }

  updateSiegeSkills(dt);
  updateSally(dt);
  updateProjectiles(dt);
  updateEnemies(dt);
  updateChests(dt);
  updateEffects(dt);

  if (state.time >= STAGE_DURATION + 40 && (!state.bossRef || state.bossRef.dead)) {
    endBattle(true);
  }
}

function updateProjectiles(dt) {
  for (let i = state.arrows.length - 1; i >= 0; i--) {
    const a = state.arrows[i];
    a.x += a.vx * dt;
    a.y += a.vy * dt;
    a.life -= dt;
    let remove = a.life <= 0 || a.x < -30 || a.x > viewW + 30 || a.y < -30;

    if (!remove) {
      for (const e of state.enemies) {
        if (e.dead || a.hitIds.has(e.uid)) continue;
        if (dist(a.x, a.y, e.x, e.y) <= e.radius + 7) {
          a.hitIds.add(e.uid);
          const ang = Math.atan2(a.vy, a.vx);
          if (state.stuckArrows.length < 28) {
            state.stuckArrows.push({ x: a.x, y: a.y, ang, life: 1.5 });
          }
          damageEnemy(e, a.dmg, {
            source: 'arrow',
            arrowMark: true,
            crit: a.evolved,
            color: a.evolved ? '#ffe275' : '#fff6de',
          });
          a.pierce -= 1;
          if (a.pierce <= 0) {
            remove = true;
            break;
          }
        }
      }
    }
    if (remove) state.arrows.splice(i, 1);
  }

  for (let i = state.logs.length - 1; i >= 0; i--) {
    const lg = state.logs[i];
    lg.y += lg.vy * dt;
    lg.rot += dt * 10;
    lg.life -= dt;

    if (Math.random() < dt * 10) {
      spawnParticles(lg.x + rand(-lg.width * 0.35, lg.width * 0.35), lg.y + 8, '#b89b6d', 1, 30, 3);
    }

    for (const e of state.enemies) {
      if (e.dead || lg.hitIds.has(e.uid)) continue;
      if (
        Math.abs(e.x - lg.x) <= lg.width / 2 + e.radius &&
        Math.abs(e.y - lg.y) <= 18 + e.radius
      ) {
        lg.hitIds.add(e.uid);
        damageEnemy(e, lg.dmg, {
          source: 'log',
          knockback: lg.knockback,
          stun: lg.stun,
          color: '#f7d08a',
        });
        if (lg.evolved) {
          addShockwave(e.x, e.y, 44, '#ff7d26', 3, 0.2);
          spawnParticles(e.x, e.y, '#ff8d38', 6, 80, 3.5);
        }
      }
    }

    if (lg.life <= 0 || lg.y < -40) state.logs.splice(i, 1);
  }

  for (let i = state.oilJars.length - 1; i >= 0; i--) {
    const j = state.oilJars[i];
    j.t += dt;
    if (j.t >= j.flight) {
      state.oilJars.splice(i, 1);
      sfx.oilSmash();
      state.oilPools.push({
        x: j.tx,
        y: j.ty,
        radius: j.radius,
        dps: j.dps,
        life: j.dur,
        maxLife: j.dur,
        tickCd: 0,
        detonated: false,
      });
      spawnParticles(j.tx, j.ty, '#ff8826', 12, 90, 4);
      if (j.evolved) {
        addShockwave(j.tx, j.ty, j.radius * 1.25, '#ff731c', 4, 0.3);
        for (const e of state.enemies) {
          if (!e.dead && dist(e.x, e.y, j.tx, j.ty) <= j.radius * 1.2) {
            damageEnemy(e, j.dps * 1.2, { source: 'burn', color: '#ff963b' });
          }
        }
      }
    }
  }

  for (let i = state.oilPools.length - 1; i >= 0; i--) {
    const p = state.oilPools[i];
    p.life -= dt;
    p.tickCd -= dt;
    if (p.tickCd <= 0) {
      p.tickCd = 0.36;
      for (const e of state.enemies) {
        if (!e.dead && dist(e.x, e.y, p.x, p.y) <= p.radius + e.radius * 0.5) {
          damageEnemy(e, p.dps * 0.36, {
            source: 'burn',
            slow: 0.5,
            color: '#ff9a42',
          });
        }
      }
    }
    if (p.life <= 0) state.oilPools.splice(i, 1);
  }

  for (let i = state.boulders.length - 1; i >= 0; i--) {
    const b = state.boulders[i];
    b.t += dt;
    if (b.t >= b.flight) {
      state.boulders.splice(i, 1);
      sfx.catapultBoom();
      state.shake = Math.max(state.shake, b.evolved ? 8 : 5);
      addShockwave(b.tx, b.ty, b.radius, b.evolved ? '#ff6a26' : '#e6c387', 5, 0.35);
      spawnParticles(b.tx, b.ty, '#8c7a63', 14, 125, 4.5, 'rect');
      state.craters.push({ x: b.tx, y: b.ty, r: b.radius * 0.55, life: 4.5, molten: b.evolved });

      for (const e of state.enemies) {
        if (!e.dead && dist(e.x, e.y, b.tx, b.ty) <= b.radius + e.radius) {
          damageEnemy(e, b.dmg, {
            source: 'catapult',
            knockback: 22,
            stun: 0.7,
            armorBreak: true,
            crit: true,
            color: '#ffd26b',
          });
        }
      }

      if (b.shrapnel) {
        for (let k = 0; k < 3; k++) {
          const ang = (k / 3) * Math.PI * 2 + rand(-0.3, 0.3);
          const sx = clamp(b.tx + Math.cos(ang) * 58, 28, viewW - 28);
          const sy = clamp(b.ty + Math.sin(ang) * 58, 36, wallY - 40);
          addShockwave(sx, sy, 32, '#e6b873', 2.5, 0.22);
          for (const e of state.enemies) {
            if (!e.dead && dist(e.x, e.y, sx, sy) <= 34 + e.radius) {
              damageEnemy(e, b.dmg * 0.42, { source: 'catapult', color: '#f5d28c' });
            }
          }
        }
      }
    }
  }
}

function updateEnemies(dt) {
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    const e = state.enemies[i];
    if (e.dead) {
      state.enemies.splice(i, 1);
      continue;
    }

    e.wobblePhase += dt * 7.2;
    if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
    if (e.arrowMark > 0) e.arrowMark = Math.max(0, e.arrowMark - dt);
    if (e.stunTimer > 0) e.stunTimer = Math.max(0, e.stunTimer - dt);
    if (e.slowTimer > 0) e.slowTimer = Math.max(0, e.slowTimer - dt);
    if (e.armorBreak > 0) e.armorBreak = Math.max(0, e.armorBreak - dt);

    if (e.stunTimer > 0) continue;

    const spdFactor = e.slowTimer > 0 ? 0.52 : 1;

    if (e.isSupply) {
      e.x += e.vx * spdFactor * dt;
      e.y += e.vy * spdFactor * dt;
      if (e.x < -44 || e.x > viewW + 44) {
        if (state.focusTarget === e) state.focusTarget = null;
        state.enemies.splice(i, 1);
      }
      continue;
    }

    if (e.isDrum) {
      if (e.y < e.stopY) {
        e.y += e.baseSpeed * spdFactor * dt;
      } else {
        e.drumPulseCd -= dt;
        if (e.drumPulseCd <= 0) {
          e.drumPulseCd = 2.8;
          addShockwave(e.x, e.y, 130, '#e04f3e', 3, 0.5);
          for (const ally of state.enemies) {
            if (!ally.dead && ally !== e && dist(ally.x, ally.y, e.x, e.y) <= 135) {
              ally.hp = Math.min(ally.maxHp, ally.hp + ally.maxHp * 0.1);
            }
          }
        }
      }
      continue;
    }

    // Stop right in front of moat / wall edge
    const stopLine = wallY - e.radius - 16;
    if (e.y < stopLine) {
      e.y = Math.min(stopLine, e.y + e.baseSpeed * spdFactor * dt);
      const gatePull = (viewW / 2 - e.x) * 0.07 * dt;
      e.x = clamp(e.x + gatePull, 24, viewW - 24);
    } else {
      const wallDmg = e.wallDps * dt;
      state.wallHp = Math.max(0, state.wallHp - wallDmg);
      state.wallFlash = Math.max(state.wallFlash, 0.28);
      if (Math.random() < dt * 2.5) {
        sfx.wallHit();
        spawnParticles(e.x, wallY - 8, '#d5ba92', 3, 45, 2.5, 'rect');
      }
      if (state.wallHp <= 0) {
        endBattle(false);
        return;
      }
    }
  }
}

function updateChests(dt) {
  for (let i = state.chests.length - 1; i >= 0; i--) {
    const ch = state.chests[i];
    ch.bob += dt * 4.5;
    ch.life -= dt;
    if (ch.life <= 0) {
      state.chests.splice(i, 1);
    }
  }
}

function updateEffects(dt) {
  for (let i = state.stuckArrows.length - 1; i >= 0; i--) {
    state.stuckArrows[i].life -= dt;
    if (state.stuckArrows[i].life <= 0) state.stuckArrows.splice(i, 1);
  }

  for (let i = state.slashes.length - 1; i >= 0; i--) {
    state.slashes[i].life -= dt;
    if (state.slashes[i].life <= 0) state.slashes.splice(i, 1);
  }

  for (let i = state.craters.length - 1; i >= 0; i--) {
    const c = state.craters[i];
    c.life -= dt;
    if (c.molten && Math.random() < dt * 4) {
      for (const e of state.enemies) {
        if (!e.dead && dist(e.x, e.y, c.x, c.y) <= c.r + e.radius) {
          damageEnemy(e, 14, { source: 'burn', color: '#ff8a36' });
        }
      }
    }
    if (c.life <= 0) state.craters.splice(i, 1);
  }

  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.93;
    p.vy *= 0.93;
    p.life -= dt;
    if (p.life <= 0) state.particles.splice(i, 1);
  }

  for (let i = state.shockwaves.length - 1; i >= 0; i--) {
    const sw = state.shockwaves[i];
    sw.life -= dt;
    const t = 1 - clamp(sw.life / sw.maxLife, 0, 1);
    sw.r = 8 + (sw.maxR - 8) * (1 - Math.pow(1 - t, 3));
    if (sw.life <= 0) state.shockwaves.splice(i, 1);
  }

  for (let i = state.floatTexts.length - 1; i >= 0; i--) {
    const ft = state.floatTexts[i];
    ft.y += ft.vy * dt;
    ft.vy *= 0.94;
    ft.life -= dt;
    if (ft.life <= 0) state.floatTexts.splice(i, 1);
  }
}

function endBattle(victory) {
  state.mode = victory ? 'victory' : 'defeat';
  dom.modalUpgrade.classList.add('hidden');
  dom.modalPause.classList.add('hidden');

  dom.resultSeal.textContent = victory ? '孤城告捷' : '城破饮恨';
  dom.resultTitle.textContent = victory ? '大破敌军！' : '城防失守';
  dom.resultSubtitle.textContent = victory
    ? `${state.general.name}率精锐屡次破阵凯旋，孤城巍然屹立！`
    : `坚守至 ${formatTime(state.time)}，再试一次调整肉鸽搭配或把握出军时机！`;

  dom.resultStats.innerHTML = `
    <div class="stat-box"><span>坚守时长</span><strong>${formatTime(state.time)}</strong></div>
    <div class="stat-box"><span>累计斩敌</span><strong>${state.kills}</strong></div>
    <div class="stat-box"><span>大将出军</span><strong>${state.salliesLaunched} 次</strong></div>
    <div class="stat-box"><span>夺获宝箱</span><strong>💎 ${state.chestsCollected}</strong></div>
  `;

  dom.resultBuild.innerHTML = '';
  for (const slot of state.slots) {
    if (!slot) continue;
    const def = SIEGE_SKILLS[slot.id];
    const pill = document.createElement('span');
    pill.className = 'build-pill';
    pill.textContent = `${def.icon} ${slot.level >= 5 ? def.evoName : `${def.name} Lv.${slot.level}`}`;
    dom.resultBuild.appendChild(pill);
  }

  dom.modalResult.classList.remove('hidden');
}

// ================= Lifecycle & Events =================

function startBattle(generalId = selectedGeneralId) {
  sfx.unlock();
  selectedGeneralId = generalId;
  state = createInitialState(selectedGeneralId);
  dom.modalStart.classList.add('hidden');
  dom.modalPause.classList.add('hidden');
  dom.modalResult.classList.add('hidden');
  dom.modalUpgrade.classList.add('hidden');
  dom.alertBanner.classList.add('hidden');
  dom.triumphToast.classList.add('hidden');
  dom.btnSpeed.textContent = '1x';
  dom.btnSpeed.classList.remove('active');

  renderSkillSlotsUI();
  updateHudUI();
  showAlert('单箭守城初启！整军 8 秒后可派大将出军破阵', false, 4.0);
}

function showStartMenu() {
  if (state) state.mode = 'title';
  renderGeneralPicker();
  dom.modalPause.classList.add('hidden');
  dom.modalResult.classList.add('hidden');
  dom.modalUpgrade.classList.add('hidden');
  dom.modalStart.classList.remove('hidden');
}

function handleCanvasTap(ev) {
  if (!state || state.mode !== 'playing') return;
  const rect = dom.canvas.getBoundingClientRect();
  const x = ev.clientX - rect.left;
  const y = ev.clientY - rect.top;

  let picked = null;
  let bestD = 42;
  for (const e of state.enemies) {
    if (e.dead) continue;
    const d = dist(x, y, e.x, e.y);
    if (d < bestD + e.radius) {
      bestD = d;
      picked = e;
    }
  }
  state.focusTarget = picked;
  if (picked) {
    addFloatText(picked.x, picked.y - picked.radius - 14, '◎ 集火', '#ffe880', 12, -26);
  }
}

function bindEvents() {
  window.addEventListener('resize', resizeCanvas);
  dom.canvas.addEventListener('pointerdown', handleCanvasTap);

  dom.btnStartBattle.addEventListener('click', () => startBattle(selectedGeneralId));
  dom.btnSally.addEventListener('click', triggerSallyForth);

  dom.btnSpeed.addEventListener('click', () => {
    if (!state) return;
    sfx.unlock();
    state.speedMult = state.speedMult === 1 ? 2 : 1;
    dom.btnSpeed.textContent = `${state.speedMult}x`;
    dom.btnSpeed.classList.toggle('active', state.speedMult === 2);
  });

  dom.btnMute.addEventListener('click', () => {
    sfx.unlock();
    const muted = sfx.toggleMute();
    dom.btnMute.classList.toggle('muted', muted);
    dom.btnMute.innerHTML = muted
      ? `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>`
      : `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"></path></svg>`;
  });

  dom.btnPause.addEventListener('click', () => {
    if (!state) return;
    if (state.mode === 'playing') {
      state.mode = 'paused';
      dom.modalPause.classList.remove('hidden');
    } else if (state.mode === 'paused') {
      state.mode = 'playing';
      dom.modalPause.classList.add('hidden');
    }
  });

  dom.btnResume.addEventListener('click', () => {
    if (!state) return;
    state.mode = 'playing';
    dom.modalPause.classList.add('hidden');
  });

  dom.btnRestartFromPause.addEventListener('click', showStartMenu);
  dom.btnPlayAgain.addEventListener('click', () => startBattle(selectedGeneralId));
  dom.btnChangeGeneral.addEventListener('click', showStartMenu);

  dom.btnReroll.addEventListener('click', () => {
    if (!state || state.mode !== 'upgrade' || state.rerollsLeft <= 0) return;
    state.rerollsLeft -= 1;
    dom.rerollCount.textContent = String(state.rerollsLeft);
    dom.btnReroll.disabled = state.rerollsLeft <= 0;
    const next = state.upgradeQueue[0];
    state.currentChoices = buildUpgradeChoices(next ? next.isChest : false);
    renderUpgradeCards();
  });

  window.addEventListener('keydown', (e) => {
    if (!state) return;
    if (e.code === 'Space' && state.mode === 'playing') {
      e.preventDefault();
      triggerSallyForth();
    } else if (state.mode === 'upgrade' && ['Digit1', 'Digit2', 'Digit3'].includes(e.code)) {
      if (performance.now() - state.upgradeOpenAt < 300) return;
      const idx = Number(e.code.slice(-1)) - 1;
      applyUpgradeChoice(idx);
    } else if (e.code === 'KeyP' && (state.mode === 'playing' || state.mode === 'paused')) {
      dom.btnPause.click();
    }
  });
}

function gameLoop(ts) {
  if (!lastFrameTime) lastFrameTime = ts;
  const rawDt = Math.min(0.05, (ts - lastFrameTime) / 1000);
  lastFrameTime = ts;

  if (state && state.mode === 'playing') {
    const stepDt = rawDt * state.speedMult;
    const steps = state.speedMult > 1 ? 2 : 1;
    for (let i = 0; i < steps; i++) {
      updateSimulation(stepDt / steps);
      if (state.mode !== 'playing') break;
    }
    updateHudUI();
  }

  renderer.render(state, state && state.mode === 'playing' ? rawDt * state.speedMult : rawDt * 0.4);
  requestAnimationFrame(gameLoop);
}

resizeCanvas();
renderGeneralPicker();
bindEvents();
requestAnimationFrame(gameLoop);
