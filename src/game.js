import {
  BASE_SALLY_CD,
  ENEMY_TYPES,
  GENERALS,
  MAX_WALL_HP,
  SALLY_UPGRADES,
  SIEGE_SKILLS,
  STAGE_DURATION,
  STAGE_TIMELINE,
} from './config.js';
import { sfx } from './audio.js';

const RING_CIRCUMFERENCE = 2 * Math.PI * 45; // Matches SVG r=45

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

const ctx = dom.canvas.getContext('2d');

let selectedGeneralId = GENERALS[0].id;
let viewW = 420;
let viewH = 640;
let wallY = 576;
let terrainProps = [];

// Core game state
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
  viewW = Math.max(300, Math.floor(rect.width));
  viewH = Math.max(360, Math.floor(rect.height));
  wallY = viewH - 64;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  dom.canvas.width = Math.floor(viewW * dpr);
  dom.canvas.height = Math.floor(viewH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  generateTerrainProps();
}

function generateTerrainProps() {
  terrainProps = [];
  const count = 18;
  for (let i = 0; i < count; i++) {
    const onLeft = i % 2 === 0;
    const x = onLeft ? rand(8, viewW * 0.17) : rand(viewW * 0.83, viewW - 8);
    const y = rand(24, wallY - 30);
    terrainProps.push({
      x,
      y,
      kind: i % 3 === 0 ? 'pine' : 'rock',
      size: rand(7, 13),
    });
  }
}

function createInitialState(generalId) {
  const general = GENERALS.find((g) => g.id === generalId) || GENERALS[0];
  return {
    mode: 'playing', // 'title' | 'playing' | 'upgrade' | 'paused' | 'victory' | 'defeat'
    general,
    time: 0,
    speedMult: 1,
    phaseLabel: '第1波',
    wallHp: MAX_WALL_HP,
    maxWallHp: MAX_WALL_HP,
    wallFlash: 0,
    level: 1,
    xp: 0,
    xpNeeded: 42,
    kills: 0,
    chestsCollected: 0,
    salliesLaunched: 0,
    rerollsLeft: 2,
    timelineIdx: 0,
    spawnTimer: 0.7,
    alertTimer: 0,
    triumphTimer: 0,
    shake: 0,
    gateOpen: 0, // 0 closed -> 1 open
    // 4 siege slots: pre-equip arrows Lv.1 so combat feels instant
    slots: [
      { id: 'arrows', level: 1, cd: 0.25, maxCd: 1.05, fireFlash: 0 },
      null,
      null,
      null,
    ],
    sallyUpgrades: {}, // id -> stacks
    // Sally Forth runtime
    sally: {
      status: 'ready', // 'ready' | 'cooling' | 'burst' | 'active' | 'retreat'
      cd: 0,
      maxCd: BASE_SALLY_CD,
      phaseTimer: 0,
      stayMax: general.duration,
      x: viewW / 2,
      y: wallY + 8,
      vx: 0,
      vy: 0,
      facing: -Math.PI / 2,
      attackCd: 0,
      whirlCd: 0,
      flameBuff: 0,
      carriedChests: 0,
      tripKills: 0,
      retinue: [],
      trail: [],
    },
    // Active world entities
    enemies: [],
    arrows: [],
    logs: [],
    oilJars: [],
    oilPools: [],
    boulders: [],
    craters: [],
    chests: [],
    particles: [],
    shockwaves: [],
    floatTexts: [],
    upgradeQueue: [],
    currentChoices: [],
    bossSpawned: false,
    bossRef: null,
  };
}

// ================= UI Builders =================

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

  // Boss Bar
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

  // Dock General Info
  const retinueTarget = getRetinueTargetCount();
  dom.dockGeneralName.textContent = `${state.general.name} · ${state.general.title}`;
  dom.dockRetinueCount.textContent = `精锐亲卫 ×${retinueTarget}`;
  dom.dockSynergyHint.textContent = state.general.synergyHint;

  // Sally Button State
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
    const ratio = clamp(1 - s.cd / s.maxCd, 0, 1);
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

  // Update skill slot veils smoothly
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

function showAlert(text, urgent = false, duration = 3.8) {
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
  state.triumphTimer = 2.2;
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
  return Math.max(7.5, BASE_SALLY_CD * Math.pow(0.78, haste));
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

function addFloatText(x, y, text, color = '#fff7e0', size = 13, vy = -44) {
  state.floatTexts.push({
    x: x + rand(-8, 8),
    y,
    text,
    color,
    size,
    vy,
    life: 0.78,
    maxLife: 0.78,
  });
}

function spawnParticles(x, y, color, count = 8, speed = 85, size = 3.5) {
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
      life: rand(0.28, 0.58),
      maxLife: 0.58,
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

// ================= Enemy Spawning & Damage =================

function spawnEnemy(typeKey, customX = null, customY = null) {
  const def = ENEMY_TYPES[typeKey];
  if (!def) return null;

  // Mild time scaling so late waves stay exciting without turning spongey
  const timeScale = 1 + (state.time / STAGE_DURATION) * 1.35;
  const maxHp = Math.round(def.hp * (def.isBoss ? 1 : timeScale));

  let x = customX !== null ? customX : rand(32, viewW - 32);
  let y = customY !== null ? customY : rand(-42, -16);
  let vx = 0;
  let vy = def.speed;

  if (def.isSupply) {
    const fromLeft = Math.random() < 0.5;
    x = fromLeft ? -18 : viewW + 18;
    y = rand(viewH * 0.24, viewH * 0.48);
    vx = fromLeft ? def.speed : -def.speed;
    vy = 4;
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
    drumPulseCd: 2.2,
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
    x: clamp(x, 32, viewW - 32),
    y: clamp(y, 50, wallY - 38),
    life: 20,
    maxLife: 20,
    bob: rand(0, Math.PI * 2),
    label,
  });
  spawnParticles(x, y, '#ffe066', 14, 110, 4);
  addFloatText(x, y - 16, '💎 金箱掉落！', '#ffe275', 14, -36);
}

function damageEnemy(enemy, rawDmg, opts = {}) {
  if (enemy.dead) return false;

  let dmg = rawDmg;
  const source = opts.source || 'generic';
  let textColor = opts.color || '#fff8e3';
  let tagText = opts.tag || '';
  let isCrit = !!opts.crit;

  // Soft counter rules: never 0 damage, counters feel awesome
  if (source === 'arrow') {
    if (enemy.weakToArrows) {
      dmg *= 1.85;
      isCrit = true;
    } else if (enemy.shielded && enemy.stunTimer <= 0 && enemy.armorBreak <= 0) {
      dmg *= 0.5;
      textColor = '#c5d2de';
      if (Math.random() < 0.25) tagText = '盾挡';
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

  // Synergies when General / Retinue hits enemies
  if (source === 'sally') {
    if (enemy.stunTimer > 0) {
      dmg *= 2.6;
      isCrit = true;
      tagText = '破阵暴击!';
      textColor = '#ffd84d';
    } else if (enemy.arrowMark > 0) {
      dmg *= 1.9;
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
    const kb = enemy.isWoodSiege ? opts.knockback * 0.35 : opts.knockback;
    enemy.y = Math.max(16, enemy.y - kb);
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

  // Boss milestone chests to create dramatic mid-fight Sally moments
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
    addFloatText(enemy.x, enemy.y - enemy.radius - 12, `${tagText} ${dmg}`, textColor, 14, -55);
  } else if (isCrit || source !== 'burn' || Math.random() < 0.4) {
    addFloatText(enemy.x, enemy.y - enemy.radius - 4, String(dmg), textColor, isCrit ? 15 : 12, -40);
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
  state.kills += 1;
  if (bySally) state.sally.tripKills += 1;

  // Siege kills accelerate Sally CD!
  if (state.sally.status === 'cooling') {
    const hasteMult = 1 + getSallyStacks('sally_haste');
    state.sally.cd = Math.max(0, state.sally.cd - 0.14 * hasteMult);
  }

  // Particles tailored to enemy type
  if (enemy.isWoodSiege || enemy.isSupply || enemy.isDrum) {
    spawnParticles(enemy.x, enemy.y, '#c89250', 16, 130, 5);
    spawnParticles(enemy.x, enemy.y, '#ff9843', 10, 95, 4);
    state.shake = Math.max(state.shake, enemy.isBoss ? 12 : 6);
  } else {
    spawnParticles(enemy.x, enemy.y, enemy.helmet, 7, 80, 3);
  }

  // Auto-absorb base XP so pacing stays silky smooth
  gainXp(enemy.xp);

  // Chest drops (high-value bonus treasure for Sally Forth!)
  if (enemy.alwaysDropChest) {
    dropChest(enemy.x, enemy.y);
  } else if (enemy.type === 'shield' && Math.random() < 0.08) {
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
    state.xpNeeded = Math.round(42 + (state.level - 1) * 26 + Math.pow(state.level, 1.38) * 6);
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
  slot.fireFlash = 0.22;

  if (slot.id === 'arrows') {
    const count = [0, 3, 5, 5, 7, 11][lvl];
    const dmg = [0, 17, 23, 27, 31, 44][lvl];
    const pierce = lvl >= 5 ? 99 : lvl >= 3 ? 2 : 1;
    slot.maxCd = [0, 1.05, 0.92, 0.85, 0.72, 0.56][lvl];
    slot.cd = slot.maxCd;

    // Aim toward nearest enemy to wall
    const target = findLowestEnemy();
    const originX = viewW / 2;
    const originY = wallY - 8;
    const baseAngle = target
      ? Math.atan2(target.y - originY, target.x - originX)
      : -Math.PI / 2;

    const spread = evolved ? 0.92 : 0.56;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : i / (count - 1) - 0.5;
      const ang = baseAngle + t * spread;
      const speed = evolved ? 490 : 410;
      state.arrows.push({
        x: originX + rand(-18, 18),
        y: originY,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        dmg,
        pierce,
        hitIds: new Set(),
        evolved,
        life: 1.6,
      });
    }
    sfx.arrow();
  } else if (slot.id === 'logs') {
    const lanes = [0, 1, 2, 2, 3, 3][lvl];
    const width = [0, 56, 68, 76, 84, 98][lvl];
    const dmg = [0, 26, 34, 48, 56, 78][lvl];
    slot.maxCd = [0, 3.9, 3.6, 3.3, 2.7, 2.3][lvl];
    slot.cd = slot.maxCd;

    const spacing = viewW / (lanes + 1);
    for (let i = 0; i < lanes; i++) {
      const lx = clamp(spacing * (i + 1) + rand(-24, 24), width / 2 + 12, viewW - width / 2 - 12);
      state.logs.push({
        x: lx,
        y: wallY - 10,
        vy: -(165 + lvl * 12),
        width,
        dmg,
        knockback: 26 + lvl * 6,
        stun: 1.4 + lvl * 0.2,
        evolved,
        hitIds: new Set(),
        rot: 0,
        life: 3.1,
      });
    }
    sfx.logRoll();
    state.shake = Math.max(state.shake, 2.5);
  } else if (slot.id === 'oil') {
    const jars = [0, 1, 1, 2, 2, 3][lvl];
    const radius = [0, 48, 62, 66, 74, 88][lvl];
    const dps = [0, 22, 32, 38, 54, 78][lvl];
    const dur = [0, 4.5, 5.2, 5.5, 7.0, 8.0][lvl];
    slot.maxCd = [0, 4.1, 3.8, 3.5, 3.1, 2.7][lvl];
    slot.cd = slot.maxCd;

    for (let i = 0; i < jars; i++) {
      const tgt = pickDenseEnemy() || findLowestEnemy();
      const tx = tgt ? clamp(tgt.x + rand(-26, 26), 44, viewW - 44) : rand(60, viewW - 60);
      const ty = tgt ? clamp(tgt.y + rand(-18, 22), 70, wallY - 54) : rand(140, wallY - 90);
      state.oilJars.push({
        sx: viewW / 2 + (i - (jars - 1) / 2) * 30,
        sy: wallY - 12,
        tx,
        ty,
        t: 0,
        flight: 0.45 + i * 0.08,
        radius,
        dps,
        dur,
        evolved,
      });
    }
  } else if (slot.id === 'catapult') {
    const shots = [0, 1, 1, 1, 2, 2][lvl];
    const radius = [0, 52, 68, 72, 78, 96][lvl];
    const dmg = [0, 68, 92, 118, 145, 220][lvl];
    slot.maxCd = [0, 4.3, 4.0, 3.7, 3.1, 2.6][lvl];
    slot.cd = slot.maxCd;

    const sorted = [...state.enemies].sort((a, b) => b.hp - a.hp);
    for (let i = 0; i < shots; i++) {
      const tgt = sorted[i % sorted.length];
      if (!tgt) break;
      state.boulders.push({
        sx: i % 2 === 0 ? 48 : viewW - 48,
        sy: wallY - 6,
        tx: clamp(tgt.x, 36, viewW - 36),
        ty: clamp(tgt.y + tgt.vy * 0.35, 42, wallY - 38),
        t: 0,
        flight: 0.62 + i * 0.12,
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
    if (!e.dead && e.y > maxY) {
      maxY = e.y;
      best = e;
    }
  }
  return best;
}

function pickDenseEnemy() {
  if (state.enemies.length === 0) return null;
  // Prefer shielded/wood siege or dense cluster
  const priority = state.enemies.find((e) => !e.dead && (e.shielded || e.isWoodSiege));
  if (priority && Math.random() < 0.65) return priority;
  return state.enemies[Math.floor(Math.random() * state.enemies.length)];
}

// ================= Sally Forth (出军) State Machine =================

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
  s.phaseTimer = 0.55;
  s.maxCd = getSallyMaxCd();
  s.x = viewW / 2;
  s.y = wallY + 6;
  s.carriedChests = 0;
  s.tripKills = 0;
  s.attackCd = 0;
  s.whirlCd = 0.6;
  s.flameBuff = state.general.special === 'flame_trail' ? s.stayMax : 0;
  s.trail = [];

  // Spawn Elite Retinue in crisp V-formation
  const count = getRetinueTargetCount();
  s.retinue = [];
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const rank = Math.floor(i / 2) + 1;
    s.retinue.push({
      x: viewW / 2 + side * rank * 14,
      y: wallY + 12 + rank * 6,
      offsetX: side * (16 + rank * 14),
      offsetY: 14 + rank * 12,
      attackCd: rand(0, 0.25),
      phase: rand(0, Math.PI * 2),
    });
  }

  // Gate Burst Shockwave (instant wall rescue!)
  const isRoar = state.general.special === 'roar_knockback';
  const burstRadius = isRoar ? 210 : 135;
  addShockwave(viewW / 2, wallY - 4, burstRadius, isRoar ? '#68b7ff' : '#ffd262', 6, 0.45);
  spawnParticles(viewW / 2, wallY - 6, '#f6d178', 22, 165, 4.5);
  addFloatText(
    viewW / 2,
    wallY - 38,
    isRoar ? `${state.general.name}咆哮破阵！` : `${state.general.name}率精锐出军！`,
    '#ffe582',
    16,
    -50
  );

  for (const e of state.enemies) {
    if (e.dead) continue;
    const d = dist(e.x, e.y, viewW / 2, wallY - 6);
    if (d <= burstRadius) {
      damageEnemy(e, state.general.baseDamage * (isRoar ? 1.5 : 0.9) * getSallyDamageMult(), {
        source: 'sally',
        knockback: isRoar ? 95 : 58,
        stun: isRoar ? 2.1 : 0.9,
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
    addFloatText(originX, originY - 26, '🔥 火烧连营！', '#ff9b42', 17, -55);
  }
}

function updateSally(dt) {
  const s = state.sally;

  // Smooth gate animation
  const wantOpen = s.status === 'burst' || s.status === 'retreat' ? 1 : s.status === 'active' ? 0.35 : 0;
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

  // Trail breadcrumbs
  s.trail.push({ x: s.x, y: s.y, life: 0.34, flame: s.flameBuff > 0 });
  for (let i = s.trail.length - 1; i >= 0; i--) {
    s.trail[i].life -= dt;
    if (s.trail[i].life <= 0) s.trail.splice(i, 1);
  }

  if (s.flameBuff > 0) {
    s.flameBuff = Math.max(0, s.flameBuff - dt);
  }

  // Always check loot pickup during burst/active/retreat so player never feels cheated!
  for (let i = state.chests.length - 1; i >= 0; i--) {
    const ch = state.chests[i];
    if (dist(s.x, s.y, ch.x, ch.y) <= g.lootRadius) {
      state.chests.splice(i, 1);
      s.carriedChests += 1;
      sfx.pickupChest();
      spawnParticles(ch.x, ch.y, '#ffe470', 16, 120, 4);
      addFloatText(s.x, s.y - 24, `💎 夺宝 ×${s.carriedChests}`, '#ffe46b', 15, -50);
    }
  }

  if (s.status === 'burst') {
    // Charge straight out into mid-lower arena
    s.y -= g.speed * 1.15 * dt;
    s.facing = -Math.PI / 2;
    s.phaseTimer -= dt;
    updateRetinuePositions(dt, dmgMult);
    if (s.phaseTimer <= 0) {
      s.status = 'active';
      s.phaseTimer = s.stayMax;
    }
    return;
  }

  if (s.status === 'active') {
    s.phaseTimer -= dt;

    // 1. Target selection: Chest first -> Supply/Drum -> Nearest/Dense enemy
    let tx = viewW / 2;
    let ty = viewH * 0.45;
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
      // Prioritize supply wagons or drum carts, else nearest enemy
      let bestScore = Infinity;
      for (const e of state.enemies) {
        if (e.dead) continue;
        let d = dist(s.x, s.y, e.x, e.y);
        if (e.isSupply) d *= 0.45;
        else if (e.isDrum) d *= 0.58;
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
    if (d > 6) {
      const moveSpeed = state.chests.length > 0 ? g.speed * 1.18 : g.speed;
      s.x = clamp(s.x + (dx / d) * moveSpeed * dt, 24, viewW - 24);
      s.y = clamp(s.y + (dy / d) * moveSpeed * dt, 34, wallY - 18);
      s.facing = Math.atan2(dy, dx);
    }

    // Oil Pool Synergy Check (Fire Enchant + Chain Detonation!)
    for (const pool of state.oilPools) {
      if (!pool.detonated && dist(s.x, s.y, pool.x, pool.y) <= pool.radius + 14) {
        s.flameBuff = Math.max(s.flameBuff, 3.6);
        triggerOilChainDetonation(s.x, s.y);
        break;
      }
    }

    // Zhou Yu Flame Trail drops burning mini patches
    if (g.special === 'flame_trail' && Math.random() < dt * 3.5) {
      for (const e of state.enemies) {
        if (!e.dead && dist(e.x, e.y, s.x, s.y) < 48) {
          damageEnemy(e, 26 * dmgMult, { source: 'burn', color: '#ff9038' });
        }
      }
      spawnParticles(s.x, s.y, '#ff8026', 3, 45, 3.5);
    }

    // General Cleave Attack
    s.attackCd -= dt;
    if (s.attackCd <= 0) {
      let hitAny = false;
      const slashDmg = g.baseDamage * dmgMult * (s.flameBuff > 0 ? 1.45 : 1);
      for (const e of state.enemies) {
        if (e.dead) continue;
        if (dist(s.x, s.y, e.x, e.y) <= g.cleaveRadius + e.radius) {
          hitAny = true;
          damageEnemy(e, slashDmg, {
            source: 'sally',
            knockback: g.special === 'roar_knockback' ? 28 : 14,
            stun: g.special === 'roar_knockback' ? 0.55 : 0,
            color: s.flameBuff > 0 ? '#ff9938' : '#fff3b8',
          });
        }
      }
      if (hitAny) {
        s.attackCd = g.special === 'pierce_dash' ? 0.28 : 0.36;
        sfx.slash();
        addShockwave(s.x, s.y, g.cleaveRadius, s.flameBuff > 0 ? '#ff8b33' : g.accent, 3, 0.18);
      }
    }

    // Upgraded Whirlwind Slash (无双旋风)
    const whirlLv = getSallyStacks('sally_whirl');
    if (whirlLv > 0) {
      s.whirlCd -= dt;
      if (s.whirlCd <= 0) {
        s.whirlCd = Math.max(0.85, 1.45 - whirlLv * 0.18);
        const wRad = 86 + whirlLv * 18;
        addShockwave(s.x, s.y, wRad, '#ffcf54', 5, 0.28);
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

    updateRetinuePositions(dt, dmgMult);

    if (s.phaseTimer <= 0) {
      s.status = 'retreat';
      sfx.retreatGong();
      addFloatText(s.x, s.y - 24, '🎺 鸣金收兵！', '#ffe078', 15, -42);
    }
    return;
  }

  if (s.status === 'retreat') {
    const gx = viewW / 2;
    const gy = wallY + 12;
    const dx = gx - s.x;
    const dy = gy - s.y;
    const d = Math.hypot(dx, dy);
    const retreatSpd = g.speed * 1.85;
    if (d <= retreatSpd * dt + 10) {
      completeSallyTriumph();
    } else {
      s.x += (dx / d) * retreatSpd * dt;
      s.y += (dy / d) * retreatSpd * dt;
      s.facing = Math.atan2(dy, dx);
      updateRetinuePositions(dt, dmgMult, true);
    }
  }
}

function updateRetinuePositions(dt, dmgMult, retreating = false) {
  const s = state.sally;
  const spd = state.general.speed * (retreating ? 1.9 : 1.05);
  for (const r of s.retinue) {
    r.phase += dt * 10;
    const tx = clamp(s.x + r.offsetX, 18, viewW - 18);
    const ty = clamp(s.y + r.offsetY, 24, wallY + (retreating ? 14 : -10));
    const dx = tx - r.x;
    const dy = ty - r.y;
    const d = Math.hypot(dx, dy);
    if (d > 4) {
      r.x += (dx / d) * Math.min(d, spd * dt);
      r.y += (dy / d) * Math.min(d, spd * dt);
    }

    if (!retreating) {
      r.attackCd -= dt;
      if (r.attackCd <= 0) {
        for (const e of state.enemies) {
          if (!e.dead && dist(r.x, r.y, e.x, e.y) <= 28 + e.radius) {
            r.attackCd = 0.52;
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
  s.cd = s.maxCd;
  s.retinue = [];
  s.trail = [];

  sfx.triumph();
  addShockwave(viewW / 2, wallY, 90, '#ffd86b', 4, 0.35);

  // Wall heal & bonus loot from 满载而归
  let healed = 0;
  let bonusChests = 0;
  const greedStacks = getSallyStacks('sally_greed');
  if (greedStacks > 0) {
    healed = state.maxWallHp * 0.12 * greedStacks;
    state.wallHp = Math.min(state.maxWallHp, state.wallHp + healed);
    for (let i = 0; i < chests; i++) {
      if (Math.random() < 0.45 * greedStacks) bonusChests += 1;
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

  // 1. Siege skills (unlock new or level up existing)
  for (const key of Object.keys(SIEGE_SKILLS)) {
    const def = SIEGE_SKILLS[key];
    const slot = getSlotById(key);
    if (!slot && hasEmptySlot) {
      pool.push({
        kind: 'siege_new',
        id: key,
        icon: def.icon,
        title: `部署【${def.name}】`,
        tag: '新器械',
        tagClass: 'siege',
        desc: def.levelDesc[0],
        syn: def.synergyDesc,
        weight: 2.2,
      });
    } else if (slot && slot.level < def.maxLevel) {
      const nextLv = slot.level + 1;
      const isEvo = nextLv === def.maxLevel;
      pool.push({
        kind: 'siege_up',
        id: key,
        icon: def.icon,
        title: isEvo ? `超武进化【${def.evoName}】` : `${def.name} Lv.${nextLv}`,
        tag: isEvo ? '超武进化' : '器械强化',
        tagClass: isEvo ? 'evo' : 'siege',
        desc: def.levelDesc[nextLv - 1],
        syn: def.synergyDesc,
        weight: isEvo ? (isChest ? 3.5 : 2.2) : 1.6,
      });
    }
  }

  // 2. Sally upgrades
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
        weight: isChest ? 1.8 : 1.15,
      });
    }
  }

  // Fallback if maxed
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

  // Weighted sample up to 3 distinct items
  const chosen = [];
  const temp = [...pool];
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
    btn.addEventListener('click', () => applyUpgradeChoice(idx));
    dom.upgradeCards.appendChild(btn);
  });
}

function applyUpgradeChoice(idx) {
  const opt = state.currentChoices[idx];
  if (!opt) return;

  if (opt.kind === 'siege_new') {
    const emptyIdx = state.slots.findIndex((s) => s === null);
    if (emptyIdx !== -1) {
      state.slots[emptyIdx] = { id: opt.id, level: 1, cd: 0.25, maxCd: 1, fireFlash: 0 };
    }
  } else if (opt.kind === 'siege_up') {
    const slot = getSlotById(opt.id);
    if (slot) {
      slot.level = Math.min(SIEGE_SKILLS[opt.id].maxLevel, slot.level + 1);
      slot.cd = Math.min(slot.cd, 0.2);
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

  // Trigger scripted timeline milestones
  while (
    state.timelineIdx < STAGE_TIMELINE.length &&
    state.time >= STAGE_TIMELINE[state.timelineIdx].time
  ) {
    const ev = STAGE_TIMELINE[state.timelineIdx];
    state.timelineIdx++;
    if (ev.phase) state.phaseLabel = ev.phase;
    if (ev.alert) showAlert(ev.alert, ev.urgent, ev.urgent ? 4.8 : 3.5);
    if (ev.spawn) {
      for (const grp of ev.spawn) {
        for (let i = 0; i < grp.count; i++) {
          spawnEnemy(grp.type);
        }
      }
    }
  }

  // Continuous ambient enemy trickle
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    const progress = clamp(state.time / STAGE_DURATION, 0, 1);
    state.spawnTimer = Math.max(0.45, 1.35 - progress * 0.85);
    const batch = progress < 0.2 ? 1 : progress < 0.6 ? 2 : 3;
    for (let i = 0; i < batch; i++) {
      const r = Math.random();
      if (state.time > 90 && r < 0.14) spawnEnemy('climber');
      else if (state.time > 32 && r < 0.34) spawnEnemy('shield');
      else if (state.time > 50 && r < 0.48) spawnEnemy('climber');
      else spawnEnemy('footman');
    }
  }

  updateSiegeSkills(dt);
  updateSally(dt);
  updateProjectiles(dt);
  updateEnemies(dt);
  updateChests(dt);
  updateEffects(dt);

  // Victory fallback if survived full 3:00 and boss is dead
  if (state.time >= STAGE_DURATION + 35 && (!state.bossRef || state.bossRef.dead)) {
    endBattle(true);
  }
}

function updateProjectiles(dt) {
  // Arrows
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

  // Rolling Logs
  for (let i = state.logs.length - 1; i >= 0; i--) {
    const lg = state.logs[i];
    lg.y += lg.vy * dt;
    lg.rot += dt * 10;
    lg.life -= dt;

    for (const e of state.enemies) {
      if (e.dead || lg.hitIds.has(e.uid)) continue;
      if (Math.abs(e.x - lg.x) <= lg.width / 2 + e.radius && Math.abs(e.y - lg.y) <= 18 + e.radius) {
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

  // Flying Oil Jars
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

  // Burning Oil Pools
  for (let i = state.oilPools.length - 1; i >= 0; i--) {
    const p = state.oilPools[i];
    p.life -= dt;
    p.tickCd -= dt;
    if (p.tickCd <= 0) {
      p.tickCd = 0.35;
      for (const e of state.enemies) {
        if (!e.dead && dist(e.x, e.y, p.x, p.y) <= p.radius + e.radius * 0.5) {
          damageEnemy(e, p.dps * 0.35, {
            source: 'burn',
            slow: 0.5,
            color: '#ff9a42',
          });
        }
      }
    }
    if (p.life <= 0) state.oilPools.splice(i, 1);
  }

  // Catapult Boulders
  for (let i = state.boulders.length - 1; i >= 0; i--) {
    const b = state.boulders[i];
    b.t += dt;
    if (b.t >= b.flight) {
      state.boulders.splice(i, 1);
      sfx.catapultBoom();
      state.shake = Math.max(state.shake, b.evolved ? 8 : 5);
      addShockwave(b.tx, b.ty, b.radius, b.evolved ? '#ff6a26' : '#e6c387', 5, 0.35);
      spawnParticles(b.tx, b.ty, '#a38968', 16, 125, 4.5);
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

      // Lv.3+ splitting shrapnel
      if (b.shrapnel) {
        for (let k = 0; k < 3; k++) {
          const ang = (k / 3) * Math.PI * 2 + rand(-0.3, 0.3);
          const sx = clamp(b.tx + Math.cos(ang) * 58, 28, viewW - 28);
          const sy = clamp(b.ty + Math.sin(ang) * 58, 36, wallY - 36);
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

    e.wobblePhase += dt * 7;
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
      // Escaped off screen
      if (e.x < -40 || e.x > viewW + 40) {
        state.enemies.splice(i, 1);
      }
      continue;
    }

    if (e.isDrum) {
      if (e.y < e.stopY) {
        e.y += e.baseSpeed * spdFactor * dt;
      } else {
        // Beat war drum to heal & boost nearby allies!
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

    // Standard marching toward city wall
    const stopLine = wallY - e.radius - 4;
    if (e.y < stopLine) {
      e.y = Math.min(stopLine, e.y + e.baseSpeed * spdFactor * dt);
      // Mild horizontal drift toward center gate when close
      const gatePull = (viewW / 2 - e.x) * 0.08 * dt;
      e.x = clamp(e.x + gatePull, 20, viewW - 20);
    } else {
      // Attacking our city wall!
      const wallDmg = e.wallDps * dt;
      state.wallHp = Math.max(0, state.wallHp - wallDmg);
      state.wallFlash = Math.max(state.wallFlash, 0.28);
      if (Math.random() < dt * 2.5) {
        sfx.wallHit();
        spawnParticles(e.x, wallY - 2, '#d5ba92', 3, 50, 2.5);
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
    p.vx *= 0.94;
    p.vy *= 0.94;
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
    : `坚守至 ${formatTime(state.time)}，再试一次调整肉鸽搭配或抓紧出军时机！`;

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

// ================= Canvas 2D Tactile Renderer =================

function renderBattlefield() {
  ctx.save();

  if (state && state.shake > 0.2) {
    ctx.translate(rand(-state.shake, state.shake), rand(-state.shake, state.shake));
  }

  // 1. Sunlit Sandstone Terrain
  const groundGrad = ctx.createLinearGradient(0, 0, 0, wallY);
  groundGrad.addColorStop(0, '#c8ae82');
  groundGrad.addColorStop(0.55, '#dcc599');
  groundGrad.addColorStop(1, '#cfb486');
  ctx.fillStyle = groundGrad;
  ctx.fillRect(0, 0, viewW, viewH);

  // Subtle central siege road leading to gate
  const roadW = viewW * 0.42;
  const roadX = (viewW - roadW) / 2;
  ctx.fillStyle = 'rgba(154, 121, 74, 0.24)';
  ctx.fillRect(roadX, 0, roadW, wallY);

  // Road wheel tracks
  ctx.strokeStyle = 'rgba(128, 96, 54, 0.2)';
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 12]);
  ctx.beginPath();
  ctx.moveTo(viewW / 2 - roadW * 0.26, 0);
  ctx.lineTo(viewW / 2 - roadW * 0.26, wallY - 12);
  ctx.moveTo(viewW / 2 + roadW * 0.26, 0);
  ctx.lineTo(viewW / 2 + roadW * 0.26, wallY - 12);
  ctx.stroke();
  ctx.setLineDash([]);

  // Embankment foliage & stones on edges
  for (const prop of terrainProps) {
    if (prop.kind === 'pine') {
      ctx.fillStyle = 'rgba(42, 30, 18, 0.22)';
      ctx.beginPath();
      ctx.ellipse(prop.x + 3, prop.y + 4, prop.size, prop.size * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4c6d45';
      ctx.beginPath();
      ctx.arc(prop.x, prop.y, prop.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#688c5c';
      ctx.beginPath();
      ctx.arc(prop.x - 2, prop.y - 2, prop.size * 0.58, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#a48d6b';
      ctx.beginPath();
      ctx.ellipse(prop.x, prop.y, prop.size * 0.9, prop.size * 0.55, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (!state) {
    drawCityWall(0, 0);
    ctx.restore();
    return;
  }

  // 2. Craters & Oil Pools (Ground layer)
  for (const c of state.craters) {
    const alpha = clamp(c.life / 4.5, 0, 1);
    ctx.fillStyle = c.molten
      ? `rgba(210, 74, 24, ${alpha * 0.5})`
      : `rgba(76, 56, 36, ${alpha * 0.38})`;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, c.r, c.r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const now = performance.now() / 1000;
  for (const p of state.oilPools) {
    const alpha = clamp(p.life / 1.2, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(42, 24, 14, 0.65)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.radius, p.radius * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();

    // Animated flame rim
    const flameGrad = ctx.createRadialGradient(p.x, p.y, p.radius * 0.15, p.x, p.y, p.radius);
    flameGrad.addColorStop(0, 'rgba(255, 200, 72, 0.72)');
    flameGrad.addColorStop(0.55, 'rgba(235, 92, 24, 0.58)');
    flameGrad.addColorStop(1, 'rgba(180, 38, 14, 0)');
    ctx.fillStyle = flameGrad;
    ctx.beginPath();
    ctx.ellipse(
      p.x,
      p.y,
      p.radius * (0.95 + Math.sin(now * 14 + p.x) * 0.06),
      p.radius * 0.78,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();
  }

  // 3. Catapult Landing Telegraphs
  for (const b of state.boulders) {
    const ratio = clamp(b.t / b.flight, 0, 1);
    ctx.strokeStyle = `rgba(196, 46, 32, ${0.35 + ratio * 0.5})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(b.tx, b.ty, b.radius * ratio, b.radius * 0.75 * ratio, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 4. Treasure Chests (high-contrast glowing gold)
  for (const ch of state.chests) {
    drawChest(ch, now);
  }

  // 5. Rolling Logs
  for (const lg of state.logs) {
    drawLog(lg);
  }

  // 6. Enemies (sorted by y for clean depth overlap)
  const sortedEnemies = [...state.enemies].sort((a, b) => a.y - b.y);
  for (const e of sortedEnemies) {
    drawEnemy(e);
  }

  // 7. Sally Forth General & Elite Retinue
  if (state.sally.status === 'burst' || state.sally.status === 'active' || state.sally.status === 'retreat') {
    drawSallyForce(now);
  }

  // 8. City Wall & Fortress Gate
  drawCityWall(state.gateOpen, state.wallFlash);

  // 9. Airborne Projectiles (Arrows, Oil Jars, Boulders)
  for (const a of state.arrows) {
    drawArrow(a);
  }
  for (const j of state.oilJars) {
    const t = clamp(j.t / j.flight, 0, 1);
    const arc = Math.sin(t * Math.PI) * 58;
    const x = j.sx + (j.tx - j.sx) * t;
    const y = j.sy + (j.ty - j.sy) * t - arc;
    ctx.fillStyle = '#5c2d16';
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff9933';
    ctx.beginPath();
    ctx.arc(x, y - 5, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const b of state.boulders) {
    const t = clamp(b.t / b.flight, 0, 1);
    const arc = Math.sin(t * Math.PI) * 115;
    const x = b.sx + (b.tx - b.sx) * t;
    const y = b.sy + (b.ty - b.sy) * t - arc;
    const sz = 10 + Math.sin(t * Math.PI) * 7;
    ctx.fillStyle = b.evolved ? '#b33418' : '#635648';
    ctx.beginPath();
    ctx.arc(x, y, sz, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = b.evolved ? '#ffae3d' : '#968775';
    ctx.beginPath();
    ctx.arc(x - sz * 0.28, y - sz * 0.28, sz * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }

  // 10. Shockwaves, Particles & Floating Combat Text
  for (const sw of state.shockwaves) {
    const alpha = clamp(sw.life / sw.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = sw.color;
    ctx.lineWidth = sw.lineWidth;
    ctx.beginPath();
    ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (const p of state.particles) {
    const alpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (const ft of state.floatTexts) {
    const alpha = clamp(ft.life / (ft.maxLife * 0.65), 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `900 ${ft.size}px "Noto Sans SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(26, 15, 8, 0.85)';
    ctx.strokeText(ft.text, ft.x, ft.y);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
    ctx.restore();
  }

  ctx.restore();
}

function drawCityWall(gateOpen, wallFlash) {
  const wallH = viewH - wallY;
  const gateW = 72;
  const gateLeft = viewW / 2 - gateW / 2;

  // Ground shadow directly above wall
  ctx.fillStyle = 'rgba(38, 25, 14, 0.24)';
  ctx.fillRect(0, wallY - 7, viewW, 9);

  // Main stone battlement wall
  const stoneGrad = ctx.createLinearGradient(0, wallY, 0, viewH);
  stoneGrad.addColorStop(0, wallFlash > 0 ? '#a85a47' : '#857867');
  stoneGrad.addColorStop(0.3, '#695d4f');
  stoneGrad.addColorStop(1, '#43392e');
  ctx.fillStyle = stoneGrad;
  ctx.fillRect(0, wallY, viewW, wallH);

  // Crenellations (垛口)
  const merlonW = 22;
  const gapW = 12;
  ctx.fillStyle = '#9a8c79';
  for (let x = 6; x < viewW - 6; x += merlonW + gapW) {
    if (x + merlonW > gateLeft - 6 && x < gateLeft + gateW + 6) continue;
    ctx.fillRect(x, wallY - 6, merlonW, 10);
    ctx.fillStyle = '#5c5043';
    ctx.fillRect(x, wallY + 3, merlonW, 2);
    ctx.fillStyle = '#9a8c79';
  }

  // Side Watchtowers with crimson war banners
  for (const tx of [24, viewW - 24]) {
    ctx.fillStyle = '#5c4e41';
    ctx.fillRect(tx - 18, wallY - 12, 36, 38);
    ctx.fillStyle = '#7e6c5a';
    ctx.fillRect(tx - 20, wallY - 14, 40, 8);
    // Banner flag
    const wave = Math.sin(performance.now() / 220 + tx) * 3;
    ctx.fillStyle = '#c42b23';
    ctx.beginPath();
    ctx.moveTo(tx, wallY - 30);
    ctx.lineTo(tx + 16, wallY - 26 + wave);
    ctx.lineTo(tx, wallY - 18);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#e5bd67';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tx, wallY - 32);
    ctx.lineTo(tx, wallY - 10);
    ctx.stroke();
  }

  // Central Gate Arch & Swinging Timber Doors
  ctx.fillStyle = '#251911';
  ctx.fillRect(gateLeft, wallY - 4, gateW, 44);

  // Arch stone border
  ctx.strokeStyle = '#b49f83';
  ctx.lineWidth = 4;
  ctx.strokeRect(gateLeft - 2, wallY - 4, gateW + 4, 44);

  // Left & right doors swing outward/inward based on gateOpen
  const doorW = (gateW / 2) * (1 - gateOpen * 0.85);
  ctx.fillStyle = '#6c3c1d';
  ctx.fillRect(gateLeft + 2, wallY, doorW - 2, 38);
  ctx.fillRect(gateLeft + gateW - doorW, wallY, doorW - 2, 38);

  // Brass door studs
  if (doorW > 12) {
    ctx.fillStyle = '#e2b150';
    for (let dy = 10; dy <= 30; dy += 10) {
      ctx.beginPath();
      ctx.arc(gateLeft + doorW * 0.55, wallY + dy, 2.2, 0, Math.PI * 2);
      ctx.arc(gateLeft + gateW - doorW * 0.55, wallY + dy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawEnemy(e) {
  const bob = Math.sin(e.wobblePhase) * 1.8;
  ctx.save();
  ctx.translate(e.x, e.y + bob);

  // Ground shadow
  ctx.fillStyle = 'rgba(30, 18, 10, 0.28)';
  ctx.beginPath();
  ctx.ellipse(0, e.radius * 0.72, e.radius * 0.92, e.radius * 0.48, 0, 0, Math.PI * 2);
  ctx.fill();

  if (e.isSupply) {
    // Golden Supply Wagon
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#8f581e';
    ctx.fillRect(-18, -11, 36, 22);
    ctx.fillStyle = '#f2c14e';
    ctx.fillRect(-13, -8, 26, 12);
    ctx.strokeStyle = '#3b2410';
    ctx.lineWidth = 2;
    ctx.strokeRect(-18, -11, 36, 22);
    // Wheels
    ctx.fillStyle = '#2d1c0f';
    ctx.fillRect(-15, 9, 8, 5);
    ctx.fillRect(7, 9, 8, 5);
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff5d1';
    ctx.fillText('粮', 0, 2);
  } else if (e.isDrum) {
    // War Drum Cart
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#7a1f1c';
    ctx.beginPath();
    ctx.arc(0, 0, e.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f5dfb3';
    ctx.beginPath();
    ctx.arc(0, 0, e.radius * 0.65, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7a1f1c';
    ctx.fillText('鼓', 0, 4);
  } else if (e.isWoodSiege) {
    // Battering Ram or Heavy Boss Chariot
    const w = e.radius * 1.6;
    const h = e.radius * 1.85;
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.color;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeStyle = e.helmet;
    ctx.lineWidth = e.isBoss ? 3.5 : 2.5;
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    // Front ram head
    ctx.fillStyle = e.helmet;
    ctx.beginPath();
    ctx.moveTo(-10, h / 2 - 2);
    ctx.lineTo(10, h / 2 - 2);
    ctx.lineTo(0, h / 2 + 12);
    ctx.closePath();
    ctx.fill();
    ctx.font = `900 ${e.isBoss ? 15 : 11}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff4d4';
    ctx.fillText(e.isBoss ? '帅' : '冲', 0, 4);
  } else {
    // Chibi Infantry / Shield / Climber
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.color;
    ctx.beginPath();
    ctx.arc(0, 0, e.radius, 0, Math.PI * 2);
    ctx.fill();

    // Helmet cap
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.helmet;
    ctx.beginPath();
    ctx.arc(0, -e.radius * 0.25, e.radius * 0.68, Math.PI, Math.PI * 2);
    ctx.fill();

    // Front iron shield
    if (e.shielded) {
      ctx.fillStyle = e.stunTimer > 0 ? '#8c99a8' : '#d5e0eb';
      ctx.strokeStyle = '#2c3847';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-e.radius * 0.95, e.radius * 0.15, e.radius * 1.9, 8, 3);
      ctx.fill();
      ctx.stroke();
    }

    // Climber ladder prop
    if (e.weakToArrows) {
      ctx.strokeStyle = '#d9b574';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(e.radius * 0.7, -12);
      ctx.lineTo(e.radius * 0.7, 10);
      ctx.moveTo(e.radius * 1.1, -12);
      ctx.lineTo(e.radius * 1.1, 10);
      ctx.stroke();
    }
  }

  // Status indicators (Arrow Mark / Stun)
  if (e.arrowMark > 0) {
    ctx.fillStyle = '#ffe15c';
    ctx.beginPath();
    ctx.moveTo(0, -e.radius - 11);
    ctx.lineTo(4, -e.radius - 7);
    ctx.lineTo(0, -e.radius - 3);
    ctx.lineTo(-4, -e.radius - 7);
    ctx.closePath();
    ctx.fill();
  }
  if (e.stunTimer > 0) {
    ctx.fillStyle = '#fff080';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('★', 0, -e.radius - 10);
  }

  // HP Bar (shown when damaged or high-value target)
  if (!e.isBoss && (e.hp < e.maxHp || e.isSupply || e.isDrum || e.isWoodSiege)) {
    const bw = Math.max(20, e.radius * 1.9);
    const bh = 4;
    ctx.fillStyle = 'rgba(20, 12, 8, 0.75)';
    ctx.fillRect(-bw / 2, -e.radius - 8, bw, bh);
    ctx.fillStyle = e.isSupply ? '#ffcf4d' : '#e34234';
    ctx.fillRect(-bw / 2, -e.radius - 8, bw * clamp(e.hp / e.maxHp, 0, 1), bh);
  }

  ctx.restore();
}

function drawChest(ch, now) {
  const bob = Math.sin(ch.bob) * 3.5;
  const x = ch.x;
  const y = ch.y + bob;

  ctx.save();
  ctx.translate(x, y);

  // Radiant pulsing golden aura
  const pulse = 1 + Math.sin(now * 6 + ch.x) * 0.14;
  const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, 26 * pulse);
  grad.addColorStop(0, 'rgba(255, 232, 110, 0.85)');
  grad.addColorStop(1, 'rgba(255, 196, 46, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 26 * pulse, 0, Math.PI * 2);
  ctx.fill();

  // Chest box
  ctx.fillStyle = '#a8341c';
  ctx.strokeStyle = '#ffdf6b';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(-12, -9, 24, 18, 4);
  ctx.fill();
  ctx.stroke();

  // Golden clasp
  ctx.fillStyle = '#ffe678';
  ctx.fillRect(-12, -2, 24, 4);
  ctx.fillRect(-3, -4, 6, 8);

  // Decay countdown ring
  const frac = clamp(ch.life / ch.maxLife, 0, 1);
  ctx.strokeStyle = frac < 0.3 ? '#ff4a38' : '#fff0a8';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
  ctx.stroke();

  ctx.restore();
}

function drawSallyForce(now) {
  const s = state.sally;
  const g = state.general;

  // Golden / flame dash trail
  for (const pt of s.trail) {
    const a = clamp(pt.life / 0.34, 0, 1);
    ctx.fillStyle = pt.flame ? `rgba(255, 128, 36, ${a * 0.45})` : `rgba(255, 214, 96, ${a * 0.38})`;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 13 * a, 0, Math.PI * 2);
    ctx.fill();
  }

  // Elite Retinue riders
  for (const r of s.retinue) {
    const bob = Math.sin(r.phase) * 2;
    ctx.save();
    ctx.translate(r.x, r.y + bob);
    ctx.fillStyle = 'rgba(26, 15, 8, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 7, 9, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = g.color;
    ctx.strokeStyle = '#ffe594';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fff5d6';
    ctx.beginPath();
    ctx.arc(0, -2, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Hero General Miniature
  const bob = Math.sin(now * 14) * 2;
  ctx.save();
  ctx.translate(s.x, s.y + bob);

  // Command aura ring
  ctx.strokeStyle = s.flameBuff > 0 ? '#ff8b2c' : '#ffe378';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, 21 + Math.sin(now * 10) * 2, 0, Math.PI * 2);
  ctx.stroke();

  // Body & crest
  ctx.fillStyle = g.color;
  ctx.strokeStyle = '#fff0b3';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // General initial
  ctx.font = '900 13px "Noto Sans SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff9e6';
  ctx.fillText(g.name[0], 0, 4.5);

  // Carried treasure indicator above general
  if (s.carriedChests > 0) {
    ctx.fillStyle = '#2c170b';
    ctx.beginPath();
    ctx.roundRect(-22, -36, 44, 15, 7);
    ctx.fill();
    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = '#ffe46e';
    ctx.fillText(`💎×${s.carriedChests}`, 0, -25);
  }

  // Remaining Sally duration bar under general
  if (s.status === 'active') {
    const bw = 34;
    ctx.fillStyle = 'rgba(20, 12, 8, 0.75)';
    ctx.fillRect(-bw / 2, 19, bw, 4);
    ctx.fillStyle = '#ffd95e';
    ctx.fillRect(-bw / 2, 19, bw * clamp(s.phaseTimer / s.stayMax, 0, 1), 4);
  }

  ctx.restore();
}

function drawArrow(a) {
  const ang = Math.atan2(a.vy, a.vx);
  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(ang);
  ctx.strokeStyle = a.evolved ? '#ffe266' : '#f7ead2';
  ctx.lineWidth = a.evolved ? 3 : 2;
  ctx.beginPath();
  ctx.moveTo(-12, 0);
  ctx.lineTo(6, 0);
  ctx.stroke();

  ctx.fillStyle = a.evolved ? '#ff9922' : '#d63f2f';
  ctx.beginPath();
  ctx.moveTo(8, 0);
  ctx.lineTo(2, -3.5);
  ctx.lineTo(2, 3.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawLog(lg) {
  ctx.save();
  ctx.translate(lg.x, lg.y);
  ctx.fillStyle = 'rgba(28, 17, 9, 0.28)';
  ctx.beginPath();
  ctx.roundRect(-lg.width / 2, -4, lg.width, 16, 6);
  ctx.fill();

  const grad = ctx.createLinearGradient(0, -10, 0, 10);
  grad.addColorStop(0, lg.evolved ? '#d45a1e' : '#9e6b3b');
  grad.addColorStop(0.5, lg.evolved ? '#7d2f12' : '#734a24');
  grad.addColorStop(1, '#4a2e14');
  ctx.fillStyle = grad;
  ctx.strokeStyle = lg.evolved ? '#ffb248' : '#3d2410';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-lg.width / 2, -9, lg.width, 18, 6);
  ctx.fill();
  ctx.stroke();

  // Rolling band stripes
  ctx.strokeStyle = 'rgba(255, 224, 170, 0.45)';
  ctx.lineWidth = 2;
  const stripeOffset = ((lg.rot * 6) % 14) - 7;
  ctx.beginPath();
  ctx.moveTo(-lg.width / 2 + 8, stripeOffset * 0.6);
  ctx.lineTo(lg.width / 2 - 8, stripeOffset * 0.6);
  ctx.stroke();
  ctx.restore();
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
  showAlert('城门已闭，连弩就位！击破粮车后点击【出军】抢宝！', false, 4.0);
}

function showStartMenu() {
  if (state) state.mode = 'title';
  renderGeneralPicker();
  dom.modalPause.classList.add('hidden');
  dom.modalResult.classList.add('hidden');
  dom.modalUpgrade.classList.add('hidden');
  dom.modalStart.classList.remove('hidden');
}

function bindEvents() {
  window.addEventListener('resize', resizeCanvas);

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

  // Keyboard ergonomics on desktop
  window.addEventListener('keydown', (e) => {
    if (!state) return;
    if (e.code === 'Space' && state.mode === 'playing') {
      e.preventDefault();
      triggerSallyForth();
    } else if (state.mode === 'upgrade' && ['Digit1', 'Digit2', 'Digit3'].includes(e.code)) {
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
    // Sub-step at 2x speed so collisions remain crisp
    const steps = state.speedMult > 1 ? 2 : 1;
    for (let i = 0; i < steps; i++) {
      updateSimulation(stepDt / steps);
      if (state.mode !== 'playing') break;
    }
    updateHudUI();
  }

  renderBattlefield();
  requestAnimationFrame(gameLoop);
}

// Bootstrap
resizeCanvas();
renderGeneralPicker();
bindEvents();
requestAnimationFrame(gameLoop);
