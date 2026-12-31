import {
  BASE_SALLY_CD,
  ENEMY_TYPES,
  GENERALS,
  INITIAL_SALLY_WARMUP,
  MAX_WALL_HP,
  SALLY_UPGRADES,
  SIEGE_SKILLS,
  STAGE_DURATION,
  STAGES,
  SYNERGIES,
} from './config.js';
import { getMetaBonuses } from './meta.js';

export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function rand(min, max) {
  return min + Math.random() * (max - min);
}

export function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export class SiegeEngine {
  constructor({
    generalId = GENERALS[0].id,
    stageId = STAGES[0].id,
    meta = null,
    viewW = 420,
    viewH = 640,
    wallY = 566,
    onEvent = () => {},
  } = {}) {
    this.viewW = viewW;
    this.viewH = viewH;
    this.wallY = wallY;
    this.onEvent = onEvent;

    const general = GENERALS.find((g) => g.id === generalId) || GENERALS[0];
    const stage = STAGES.find((s) => s.id === stageId) || STAGES[0];
    const bonuses = getMetaBonuses(meta);
    const maxWallHp = MAX_WALL_HP + bonuses.wallBonus;
    const baseWarmup = Math.max(5.5, INITIAL_SALLY_WARMUP - bonuses.sallyCdReduction * 0.4);

    this.state = {
      mode: 'playing', // 'playing' | 'upgrade' | 'paused' | 'victory' | 'defeat'
      general: { ...general },
      stage,
      bonuses,
      time: 0,
      speedMult: 1,
      phaseLabel: '第1波',
      wallHp: maxWallHp,
      maxWallHp,
      wallFlash: 0,
      level: 1,
      xp: 0,
      xpNeeded: 72,
      kills: 0,
      chestsCollected: 0,
      salliesLaunched: 0,
      rerollsLeft: 2,
      timelineIdx: 0,
      spawnTimer: 1.5,
      shake: 0,
      gateOpen: 0,
      duskAlpha: 0, // Smooth dusk warfire transition on Boss arrival
      focusTarget: null,
      hasUsedSallyOnce: false,
      slots: [
        { id: 'arrows', level: 1, branch: null, cd: 0.55, maxCd: 1.45, fireFlash: 0 },
        null,
        null,
        null,
      ],
      activeSynergies: [],
      sallyUpgrades: {},
      sally: {
        status: 'cooling',
        cd: baseWarmup,
        maxCd: baseWarmup,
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
        speedSurge: 0,
        whirlCd: 0,
        flameBuff: 0,
        carriedChests: 0,
        tripKills: 0,
        rallyOrder: null, // { x, y, life }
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
      // Telemetry & Flow Diagnostics
      telemetry: [{ t: 0, wallPct: 100, kills: 0, level: 1, enemies: 0 }],
      nextTelemetryAt: 15,
      metrics: {
        firstLevelTime: null,
        firstWallHitTime: null,
        upgradesIn60s: 0,
        totalUpgrades: 0,
        minWallPct: 100,
        maxStreak: 0,
      },
    };
  }

  setViewport(viewW, viewH, wallY) {
    this.viewW = viewW;
    this.viewH = viewH;
    this.wallY = wallY;
  }

  emit(type, payload = {}) {
    this.onEvent(type, payload);
  }

  getSallyStacks(id) {
    return this.state.sallyUpgrades[id] || 0;
  }

  getRetinueTargetCount() {
    return (
      this.state.general.retinueCount +
      this.state.bonuses.bonusRetinue +
      this.getSallyStacks('sally_retinue') * 3
    );
  }

  getSallyMaxCd() {
    const base = Math.max(11, BASE_SALLY_CD - this.state.bonuses.sallyCdReduction);
    const haste = this.getSallyStacks('sally_haste');
    return Math.max(7.5, base * Math.pow(0.8, haste));
  }

  getSallyDuration() {
    return this.state.general.duration + this.getSallyStacks('sally_duration') * 1.8;
  }

  getSallyDamageMult() {
    return (
      (1 + this.getSallyStacks('sally_duration') * 0.35 + (this.state.level - 1) * 0.08) *
      this.state.bonuses.sallyDmgMult
    );
  }

  getSlotById(skillId) {
    return this.state.slots.find((s) => s && s.id === skillId) || null;
  }

  hasSynergy(synId) {
    return this.state.activeSynergies.includes(synId);
  }

  recomputeSynergies() {
    const equippedIds = new Set(this.state.slots.filter(Boolean).map((s) => s.id));
    const prev = new Set(this.state.activeSynergies);
    const next = [];
    for (const syn of SYNERGIES) {
      if (syn.requires.every((r) => equippedIds.has(r))) {
        next.push(syn.id);
        if (!prev.has(syn.id)) {
          this.emit('alert', {
            text: `★ 羁绊激活【${syn.icon} ${syn.name}】：${syn.desc}`,
            urgent: false,
            duration: 4.5,
          });
          this.emit('synergyActivated', { synergy: syn });
        }
      }
    }
    this.state.activeSynergies = next;
  }

  getPotentialSynergyLabel(skillId) {
    const equippedIds = new Set(this.state.slots.filter(Boolean).map((s) => s.id));
    for (const syn of SYNERGIES) {
      if (!syn.requires.includes(skillId)) continue;
      const other = syn.requires.find((r) => r !== skillId);
      if (equippedIds.has(other) && !this.hasSynergy(syn.id)) {
        return `★ 可激活羁绊【${syn.icon} ${syn.name}】`;
      }
    }
    return null;
  }

  addFloatText(x, y, text, color = '#fff7e0', size = 13, vy = -40) {
    if (this.state.floatTexts.length > 48) this.state.floatTexts.shift();
    this.state.floatTexts.push({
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

  spawnParticles(x, y, color, count = 8, speed = 85, size = 3.5, shape = 'circle') {
    if (this.state.particles.length > 160) return;
    for (let i = 0; i < count; i++) {
      const ang = rand(0, Math.PI * 2);
      const spd = rand(speed * 0.35, speed);
      this.state.particles.push({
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

  addShockwave(x, y, maxR, color, lineWidth = 4, duration = 0.35) {
    this.state.shockwaves.push({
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

  addSlashArc(x, y, angle, radius, color = '#ffe588', sweep = 2.0, width = 7) {
    this.state.slashes.push({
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

  // ================= Interactive Orders =================

  handleTap(x, y) {
    const st = this.state;
    if (st.mode !== 'playing') return;

    // 1. If General is actively on the field, tapping issues a "军令突袭" Rally Redirect Order!
    if (st.sally.status === 'active') {
      const rx = clamp(x, 28, this.viewW - 28);
      const ry = clamp(y, 44, this.wallY - 26);
      st.sally.rallyOrder = { x: rx, y: ry, life: 3.4 };
      this.addShockwave(rx, ry, 34, '#ffe16e', 3, 0.35);
      this.addFloatText(rx, ry - 18, '⚑ 军令突袭', '#ffe680', 13, -30);
      this.emit('sfx', { name: 'rallyOrder' });
      return;
    }

    // 2. Otherwise, tap-to-focus an enemy target for wall archers
    let picked = null;
    let bestD = 42;
    for (const e of st.enemies) {
      if (e.dead) continue;
      const d = dist(x, y, e.x, e.y);
      if (d < bestD + e.radius) {
        bestD = d;
        picked = e;
      }
    }
    st.focusTarget = picked;
    if (picked) {
      this.addFloatText(picked.x, picked.y - picked.radius - 14, '◎ 集火', '#ffe880', 12, -26);
    }
  }

  // ================= Enemy Spawning & Damage =================

  spawnEnemy(typeKey, customX = null, customY = null) {
    const def = ENEMY_TYPES[typeKey];
    if (!def) return null;

    const st = this.state;
    const progress = clamp(st.time / STAGE_DURATION, 0, 1.2);
    const timeScale = (1 + progress * 1.65 + Math.pow(progress, 2.2) * 3.4) * st.stage.hpMult;
    const maxHp = Math.round(def.hp * (def.isBoss ? st.stage.hpMult : timeScale));

    // Spawn naturally emerging from the top enemy encampment gate/palisade (y ~ 26..44)
    let x = customX !== null ? customX : rand(42, this.viewW - 42);
    let y = customY !== null ? customY : rand(24, 42);
    let vx = 0;
    let vy = def.speed;

    if (def.isSupply) {
      const fromLeft = Math.random() < 0.5;
      x = fromLeft ? -20 : this.viewW + 20;
      y = rand(this.viewH * 0.28, this.viewH * 0.48);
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
      airZ: 0,
      vz: 0,
      spin: 0,
      rot: 0,
      baseSpeed: def.speed,
      radius: def.radius,
      hp: maxHp,
      maxHp,
      wallDps: def.wallDps,
      ramSlamDmg: def.ramSlamDmg || 0,
      ramSlamCd: def.ramSlamCd || 0,
      ramCharge: 0,
      ramSlamRecoil: 0,
      xp: def.xp,
      color: def.color,
      helmet: def.helmet,
      shielded: !!def.shielded,
      weakToArrows: !!def.weakToArrows,
      isClimber: !!def.isClimber,
      climbing: false,
      climbProgress: 0,
      isSupply: !!def.isSupply,
      isDrum: !!def.isDrum,
      isWoodSiege: !!def.isWoodSiege,
      isBoss: !!def.isBoss,
      stopY: def.stopYRatio ? this.viewH * def.stopYRatio : null,
      alwaysDropChest: !!def.alwaysDropChest,
      hitFlash: 0,
      arrowMark: 0,
      stunTimer: 0,
      slowTimer: 0,
      slowStrength: 0.52,
      armorBreak: 0,
      drumPulseCd: 2.4,
      bossChest70: false,
      bossChest35: false,
      wobblePhase: rand(0, Math.PI * 2),
      dead: false,
    };

    st.enemies.push(enemy);
    if (def.isBoss) {
      st.bossSpawned = true;
      st.bossRef = enemy;
    }
    return enemy;
  }

  dropChest(x, y, label = '战利品金箱') {
    this.state.chests.push({
      x: clamp(x, 36, this.viewW - 36),
      y: clamp(y, 66, this.wallY - 46),
      life: 24,
      maxLife: 24,
      bob: rand(0, Math.PI * 2),
      label,
    });
    this.spawnParticles(x, y, '#ffe066', 14, 105, 3.8);
    this.addFloatText(x, y - 18, '💎 金箱掉落！', '#ffe275', 14, -36);
  }

  damageWall(amount, heavySlam = false, impactX = this.viewW / 2) {
    const st = this.state;
    if (st.metrics.firstWallHitTime === null) {
      st.metrics.firstWallHitTime = Number(st.time.toFixed(1));
    }
    st.wallHp = Math.max(0, st.wallHp - amount);
    const pct = (st.wallHp / st.maxWallHp) * 100;
    st.metrics.minWallPct = Math.min(st.metrics.minWallPct, pct);
    st.wallFlash = Math.max(st.wallFlash, heavySlam ? 0.55 : 0.25);

    if (heavySlam) {
      st.shake = Math.max(st.shake, 9);
      this.emit('sfx', { name: 'ramSlam' });
      this.spawnParticles(impactX, this.wallY - 4, '#c7ab82', 14, 115, 4.2, 'rect');
      this.addShockwave(impactX, this.wallY - 2, 54, '#e05b3c', 4, 0.3);
      this.addFloatText(impactX, this.wallY - 24, `💥 城门重创 -${Math.round(amount)}`, '#ff7c5c', 14, -44);
    }

    if (st.wallHp <= 0) {
      this.endBattle(false);
    }
  }

  damageEnemy(enemy, rawDmg, opts = {}) {
    if (enemy.dead) return false;
    const st = this.state;

    let dmg = rawDmg;
    const source = opts.source || 'generic';
    let textColor = opts.color || '#fff8e3';
    let tagText = opts.tag || '';
    let isCrit = !!opts.crit;

    if (source === 'arrow') {
      if (enemy.weakToArrows) {
        dmg *= enemy.climbing ? 2.4 : 1.85;
        isCrit = true;
        if (enemy.climbing) {
          // Knock ladder climber right off the wall!
          enemy.climbing = false;
          enemy.climbProgress = 0;
          enemy.y = Math.max(48, enemy.y - 34);
          enemy.airZ = 4;
          enemy.vz = 150;
          enemy.spin = rand(-10, 10);
          tagText = '射落云梯!';
        }
      } else if (
        enemy.shielded &&
        enemy.stunTimer <= 0 &&
        enemy.armorBreak <= 0 &&
        !opts.ignoreShield
      ) {
        dmg *= 0.48;
        textColor = '#c5d2de';
        if (Math.random() < 0.28) tagText = '盾挡';
      }

      // Cross-slot Synergy: 破阵连射 (arrows + logs)
      if (this.hasSynergy('pierce_combo') && enemy.stunTimer > 0) {
        dmg *= 1.6;
        isCrit = true;
        if (!tagText) tagText = '破阵连射!';
        textColor = '#ffe473';
      }
    }

    if (source === 'burn' && enemy.isWoodSiege) {
      const oilSlot = this.getSlotById('oil');
      dmg *= oilSlot && oilSlot.branch === 'napalm' ? 2.2 : 1.75;
      textColor = '#ff9843';
    }

    if (source === 'catapult' && (enemy.isWoodSiege || enemy.isBoss || enemy.isDrum)) {
      const catSlot = this.getSlotById('catapult');
      dmg *= catSlot && catSlot.branch === 'siegebreaker' ? 2.0 : 1.5;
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
        if (st.sally.status === 'active') {
          st.sally.phaseTimer = Math.min(st.sally.stayMax + 2, st.sally.phaseTimer + 0.14);
        }
      }
    }

    dmg = Math.max(1, Math.round(dmg));
    enemy.hp -= dmg;
    enemy.hitFlash = 0.12;

    if (opts.knockback && !enemy.isBoss) {
      const kbFactor = enemy.isWoodSiege ? 0.22 : enemy.shielded ? 0.52 : 1;
      const kb = opts.knockback * kbFactor;
      enemy.y = Math.max(46, enemy.y - kb);
      if (enemy.climbing) {
        enemy.climbing = false;
        enemy.climbProgress = 0;
      }
      if (enemy.ramCharge > 0) {
        enemy.ramCharge = Math.max(0, enemy.ramCharge - 0.32);
      }
      if (!enemy.isWoodSiege && !enemy.isSupply && kb >= 16) {
        enemy.vz = Math.max(enemy.vz, 115 + Math.min(110, kb * 2.2));
        enemy.spin = (Math.random() < 0.5 ? -1 : 1) * rand(8, 15);
      }
      this.spawnParticles(enemy.x, enemy.y + enemy.radius * 0.6, '#b89b6d', 2, 35, 2.6);
    }

    if (opts.stun && !enemy.isBoss && !enemy.isWoodSiege) {
      enemy.stunTimer = Math.max(enemy.stunTimer, enemy.shielded ? opts.stun * 0.72 : opts.stun);
    }
    if (opts.slow) {
      enemy.slowTimer = Math.max(enemy.slowTimer, opts.slow);
      if (opts.slowStrength) {
        enemy.slowStrength = Math.min(enemy.slowStrength, opts.slowStrength);
      }
    }
    if (opts.arrowMark) {
      enemy.arrowMark = Math.max(enemy.arrowMark, 4.5);
    }
    if (opts.armorBreak) {
      enemy.armorBreak = Math.max(enemy.armorBreak, 4.8);
    }

    // Boss milestone chests
    if (enemy.isBoss) {
      const ratio = enemy.hp / enemy.maxHp;
      if (!enemy.bossChest70 && ratio <= 0.72) {
        enemy.bossChest70 = true;
        this.dropChest(enemy.x + rand(-40, 40), enemy.y + 44, '绝世锦囊');
        this.emit('alert', {
          text: '💎 Boss 掉落【绝世锦囊】！快派大将出军抢夺进化超武！',
          urgent: true,
          duration: 4.2,
        });
      } else if (!enemy.bossChest35 && ratio <= 0.38) {
        enemy.bossChest35 = true;
        this.dropChest(enemy.x + rand(-40, 40), enemy.y + 44, '绝世锦囊');
        this.emit('alert', {
          text: '💎 Boss 再次掉落【绝世锦囊】！最后一搏！',
          urgent: true,
          duration: 4.2,
        });
      }
    }

    if (tagText) {
      this.addFloatText(enemy.x, enemy.y - enemy.radius - 13, `${tagText} ${dmg}`, textColor, 14, -52);
    } else if (isCrit || source !== 'burn' || Math.random() < 0.38) {
      this.addFloatText(enemy.x, enemy.y - enemy.radius - 4, String(dmg), textColor, isCrit ? 15 : 12, -38);
    }

    if (enemy.hp <= 0) {
      this.killEnemy(enemy, source === 'sally');
      return true;
    }
    return false;
  }

  killEnemy(enemy, bySally = false) {
    if (enemy.dead) return;
    const st = this.state;
    enemy.dead = true;
    if (st.focusTarget === enemy) st.focusTarget = null;
    st.kills += 1;

    if (bySally) {
      st.sally.tripKills += 1;
      st.metrics.maxStreak = Math.max(st.metrics.maxStreak, st.sally.tripKills);
      // Lu Bu Red Hare speed surge on kill!
      if (st.general.special === 'unmatched_whirl') {
        st.sally.speedSurge = 1.2;
      }
    }

    if (st.sally.status === 'cooling') {
      const hasteMult = 1 + this.getSallyStacks('sally_haste');
      st.sally.cd = Math.max(0, st.sally.cd - 0.14 * hasteMult);
    }

    if (enemy.isWoodSiege || enemy.isSupply || enemy.isDrum) {
      this.spawnParticles(enemy.x, enemy.y, '#9c6732', 14, 130, 5, 'rect');
      this.spawnParticles(enemy.x, enemy.y, '#ff9843', 10, 95, 4);
      st.shake = Math.max(st.shake, enemy.isBoss ? 12 : 6);
    } else {
      this.spawnParticles(enemy.x, enemy.y, enemy.helmet, 5, 75, 3);
      this.spawnParticles(enemy.x, enemy.y, '#d6c19e', 4, 48, 4);
    }

    this.gainXp(enemy.xp);

    if (enemy.alwaysDropChest) {
      this.dropChest(enemy.x, enemy.y);
    } else if (enemy.type === 'shield' && Math.random() < 0.06) {
      this.dropChest(enemy.x, enemy.y);
    }

    if (enemy.isBoss) {
      this.emit('sfx', { name: 'triumph' });
      this.endBattle(true);
    }
  }

  gainXp(amount) {
    const st = this.state;
    st.xp += amount;
    while (st.xp >= st.xpNeeded) {
      st.xp -= st.xpNeeded;
      st.level += 1;
      if (st.metrics.firstLevelTime === null) {
        st.metrics.firstLevelTime = Number(st.time.toFixed(1));
      }
      st.xpNeeded = Math.round(64 + (st.level - 1) * 54 + Math.pow(st.level - 1, 2) * 16);
      this.queueUpgrade('军功晋升 · 择一军策', false);
    }
  }

  // ================= 4-Slot Auto Siege Weapons =================

  updateSiegeSkills(dt) {
    const st = this.state;
    for (const slot of st.slots) {
      if (!slot) continue;
      if (slot.fireFlash > 0) slot.fireFlash = Math.max(0, slot.fireFlash - dt);
      slot.cd -= dt;
      if (slot.cd <= 0 && st.enemies.length > 0) {
        this.fireSiegeSkill(slot);
      }
    }
  }

  fireSiegeSkill(slot) {
    const st = this.state;
    const lvl = slot.level;
    const evolved = lvl >= 5;
    const dmgMult = st.bonuses.siegeDmgMult;
    slot.fireFlash = 0.24;

    if (slot.id === 'arrows') {
      const isPierce = slot.branch === 'pierce';
      const isVolley = slot.branch === 'volley';
      let count = [0, 1, 2, 2, 4, 7][lvl];
      if (isVolley && lvl >= 3) count += 2;
      let dmg = [0, 24, 28, 32, 36, 48][lvl] * dmgMult;
      if (isPierce && lvl >= 3) dmg *= 1.25;
      let pierce = lvl >= 5 ? 99 : isPierce ? 3 : lvl >= 3 ? 2 : 1;
      if (this.hasSynergy('pierce_combo')) pierce += 1;
      const fireArrows = this.hasSynergy('fire_arrows');
      if (fireArrows) dmg *= 1.25;

      let cd = [0, 1.45, 1.25, 1.08, 0.92, 0.7][lvl];
      if (isVolley && lvl >= 3) cd *= 0.82;
      slot.maxCd = cd;
      slot.cd = cd;

      const target = st.focusTarget && !st.focusTarget.dead ? st.focusTarget : this.findLowestEnemy();
      const originX = count === 1 ? this.viewW / 2 - 61 : this.viewW / 2;
      const originY = this.wallY - 12;
      const leadX = target ? target.x + (target.vx || 0) * 0.28 : this.viewW / 2;
      const leadY = target ? target.y + (target.isSupply ? 0 : target.baseSpeed * 0.16) : 80;
      const baseAngle = target ? Math.atan2(leadY - originY, leadX - originX) : -Math.PI / 2;

      const spread = count === 1 ? 0 : count === 2 ? 0.18 : evolved ? 0.78 : 0.48;
      for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0 : i / (count - 1) - 0.5;
        const ang = baseAngle + t * spread;
        const speed = evolved ? 500 : lvl === 1 ? 355 : 405;
        const offsetX = count === 1 ? 0 : t * 28;
        st.arrows.push({
          x: originX + offsetX,
          y: originY,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed,
          dmg,
          pierce,
          ignoreShield: isPierce || evolved,
          flaming: fireArrows,
          hitIds: new Set(),
          evolved,
          life: 1.85,
        });
      }
      this.emit('sfx', { name: 'arrow' });
    } else if (slot.id === 'logs') {
      const isSpiked = slot.branch === 'spiked';
      const isRapid = slot.branch === 'rapid';
      const lanes = [0, 1, 2, 2, 3, 3][lvl];
      const width = [0, 56, 68, 76, 86, 100][lvl];
      let dmg = [0, 28, 36, 46, 58, 82][lvl] * dmgMult;
      if (isSpiked && lvl >= 3) dmg *= 1.65;
      let cd = [0, 4.4, 4.0, 3.6, 3.0, 2.5][lvl];
      if (isRapid && lvl >= 3) cd *= 0.7;
      slot.maxCd = cd;
      slot.cd = cd;

      const spacing = this.viewW / (lanes + 1);
      for (let i = 0; i < lanes; i++) {
        const lx = clamp(
          spacing * (i + 1) + rand(-22, 22),
          width / 2 + 16,
          this.viewW - width / 2 - 16
        );
        st.logs.push({
          x: lx,
          y: this.wallY - 14,
          vy: -(150 + lvl * 10 + (isRapid ? 35 : 0)),
          width,
          dmg,
          knockback: (26 + lvl * 6) * (isRapid ? 1.4 : 1),
          stun: (1.45 + lvl * 0.2) * (isSpiked ? 1.4 : 1),
          armorBreak: isSpiked || this.hasSynergy('quake_logs'),
          quake: this.hasSynergy('quake_logs'),
          evolved,
          hitIds: new Set(),
          rot: 0,
          life: 3.4,
        });
      }
      this.emit('sfx', { name: 'logRoll' });
      st.shake = Math.max(st.shake, 2.5);
    } else if (slot.id === 'oil') {
      const isTar = slot.branch === 'tar';
      const isNapalm = slot.branch === 'napalm';
      let jars = [0, 1, 1, 1, 2, 3][lvl];
      if (isNapalm && lvl >= 3) jars += 1;
      let radius = [0, 48, 62, 66, 74, 88][lvl];
      if (isTar && lvl >= 3) radius *= 1.3;
      const dps = [0, 23, 33, 40, 56, 82][lvl] * dmgMult * (isNapalm ? 1.25 : 1);
      const dur = [0, 4.6, 5.2, 5.8, 7.5, 8.2][lvl];
      slot.maxCd = [0, 4.4, 4.0, 3.6, 3.2, 2.8][lvl];
      slot.cd = slot.maxCd;

      for (let i = 0; i < jars; i++) {
        const tgt = this.pickDenseEnemy() || this.findLowestEnemy();
        const tx = tgt ? clamp(tgt.x + rand(-24, 24), 48, this.viewW - 48) : rand(64, this.viewW - 64);
        const ty = tgt ? clamp(tgt.y + rand(-16, 20), 74, this.wallY - 62) : rand(140, this.wallY - 96);
        st.oilJars.push({
          sx: this.viewW / 2 + 60,
          sy: this.wallY - 12,
          tx,
          ty,
          t: 0,
          flight: 0.5 + i * 0.1,
          radius,
          dps,
          dur,
          slowStrength: isTar ? 0.38 : 0.54,
          evolved,
        });
      }
    } else if (slot.id === 'catapult') {
      const isShrapnel = slot.branch === 'shrapnel';
      const isBreaker = slot.branch === 'siegebreaker';
      const shots = [0, 1, 1, 1, 2, 2][lvl];
      const radius = [0, 52, 68, 72, 78, 96][lvl];
      let dmg = [0, 74, 98, 124, 155, 235][lvl] * dmgMult;
      if (isBreaker && lvl >= 3) dmg *= 1.65;
      slot.maxCd = [0, 4.6, 4.2, 3.8, 3.2, 2.7][lvl];
      slot.cd = slot.maxCd;

      const sorted = [...st.enemies].sort((a, b) => b.hp - a.hp);
      for (let i = 0; i < shots; i++) {
        const tgt = sorted[i % sorted.length];
        if (!tgt) break;
        st.boulders.push({
          sx: 64,
          sy: this.wallY - 10,
          tx: clamp(tgt.x, 38, this.viewW - 38),
          ty: clamp(tgt.y + (tgt.isSupply ? 0 : tgt.baseSpeed * 0.35), 52, this.wallY - 46),
          t: 0,
          flight: 0.68 + i * 0.14,
          radius,
          dmg,
          shrapnelCount: isShrapnel ? 4 : lvl >= 4 ? 3 : 0,
          scorchedOil: this.hasSynergy('scorched_earth'),
          evolved,
        });
      }
    }
  }

  findLowestEnemy() {
    let best = null;
    let maxY = -999;
    for (const e of this.state.enemies) {
      if (!e.dead && !e.isSupply && e.y > maxY) {
        maxY = e.y;
        best = e;
      }
    }
    if (!best && this.state.enemies.length > 0) return this.state.enemies[0];
    return best;
  }

  pickDenseEnemy() {
    if (this.state.enemies.length === 0) return null;
    const priority = this.state.enemies.find((e) => !e.dead && (e.shielded || e.isWoodSiege));
    if (priority && Math.random() < 0.72) return priority;
    return this.state.enemies[Math.floor(Math.random() * this.state.enemies.length)];
  }

  // ================= Sally Forth (出军) — Weighty Grounded Cavalry =================

  triggerSallyForth() {
    const st = this.state;
    if (st.mode !== 'playing') return false;
    const s = st.sally;
    if (s.status !== 'ready') return false;

    st.hasUsedSallyOnce = true;
    st.salliesLaunched += 1;
    st.shake = Math.max(st.shake, 7);
    this.emit('sfx', { name: 'sallyCharge' });
    this.emit('heroBanner', { general: st.general });

    s.status = 'burst';
    s.stayMax = this.getSallyDuration();
    s.phaseTimer = 0.65;
    s.maxCd = this.getSallyMaxCd();
    s.x = this.viewW / 2;
    s.y = this.wallY + 8;
    s.vx = 0;
    s.vy = -st.general.speed * 0.95;
    s.stridePhase = 0;
    s.dustTimer = 0;
    s.carriedChests = 0;
    s.tripKills = 0;
    s.attackCd = 0.1;
    s.swingAnim = 0;
    s.swingSlowTimer = 0;
    s.speedSurge = 0;
    s.whirlCd = st.general.special === 'unmatched_whirl' ? 0.55 : 0.85;
    s.flameBuff = st.general.special === 'flame_trail' ? s.stayMax : 0;
    s.rallyOrder = null;
    s.trail = [];

    const count = this.getRetinueTargetCount();
    s.retinue = [];
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const rank = Math.floor(i / 2) + 1;
      s.retinue.push({
        x: this.viewW / 2 + side * rank * 14,
        y: this.wallY + 14 + rank * 8,
        vx: 0,
        vy: -st.general.speed * 0.8,
        offsetX: side * (18 + rank * 15),
        offsetY: 16 + rank * 13,
        attackCd: rand(0.08, 0.3),
        swingAnim: 0,
        phase: rand(0, Math.PI * 2),
      });
    }

    const isRoar = st.general.special === 'roar_knockback';
    const burstRadius = isRoar ? 205 : 135;
    this.addShockwave(this.viewW / 2, this.wallY - 8, burstRadius, isRoar ? '#68b7ff' : '#ffd262', 6, 0.48);
    this.spawnParticles(this.viewW / 2, this.wallY - 10, '#cbb082', 20, 145, 5);

    for (const e of st.enemies) {
      if (e.dead) continue;
      const d = dist(e.x, e.y, this.viewW / 2, this.wallY - 8);
      if (d <= burstRadius) {
        this.damageEnemy(e, st.general.baseDamage * (isRoar ? 1.45 : 0.85) * this.getSallyDamageMult(), {
          source: 'sally',
          knockback: isRoar ? 90 : 54,
          stun: isRoar ? 2.1 : 0.85,
          color: '#ffe078',
        });
      }
    }
    return true;
  }

  triggerOilChainDetonation(originX, originY) {
    const st = this.state;
    let triggered = 0;
    for (const pool of st.oilPools) {
      if (pool.detonated) continue;
      if (dist(pool.x, pool.y, originX, originY) <= pool.radius + 170) {
        pool.detonated = true;
        pool.life = Math.min(pool.life, 0.35);
        triggered++;
        this.addShockwave(pool.x, pool.y, pool.radius * 1.65, '#ff7722', 6, 0.42);
        this.spawnParticles(pool.x, pool.y, '#ff9838', 18, 150, 5);
        for (const e of st.enemies) {
          if (!e.dead && dist(e.x, e.y, pool.x, pool.y) <= pool.radius * 1.55) {
            this.damageEnemy(e, 98 * this.getSallyDamageMult(), {
              source: 'burn',
              crit: true,
              knockback: 24,
              color: '#ff9038',
              tag: triggered === 1 ? '火烧连营!' : '',
            });
          }
        }
      }
    }
    if (triggered > 0) {
      this.emit('sfx', { name: 'chainExplosion' });
      st.shake = Math.max(st.shake, 9);
      this.addFloatText(originX, originY - 28, '🔥 火烧连营！', '#ff9b42', 17, -50);
    }
  }

  updateSally(dt) {
    const st = this.state;
    const s = st.sally;

    const wantOpen =
      s.status === 'burst' || s.status === 'retreat' ? 1 : s.status === 'active' ? 0.35 : 0;
    st.gateOpen += (wantOpen - st.gateOpen) * Math.min(1, dt * 8);

    if (s.status === 'cooling') {
      s.cd -= dt;
      if (s.cd <= 0) {
        s.cd = 0;
        s.status = 'ready';
      }
      return;
    }

    if (s.status === 'ready') return;

    const g = st.general;
    const dmgMult = this.getSallyDamageMult();

    if (s.swingAnim > 0) s.swingAnim = Math.max(0, s.swingAnim - dt);
    if (s.swingSlowTimer > 0) s.swingSlowTimer = Math.max(0, s.swingSlowTimer - dt);
    if (s.speedSurge > 0) s.speedSurge = Math.max(0, s.speedSurge - dt);
    if (s.flameBuff > 0) s.flameBuff = Math.max(0, s.flameBuff - dt);

    if (s.rallyOrder) {
      s.rallyOrder.life -= dt;
      if (s.rallyOrder.life <= 0 || dist(s.x, s.y, s.rallyOrder.x, s.rallyOrder.y) < 30) {
        s.rallyOrder = null;
      }
    }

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

    // Scoop chests within magnet radius
    for (let i = st.chests.length - 1; i >= 0; i--) {
      const ch = st.chests[i];
      if (dist(s.x, s.y, ch.x, ch.y) <= g.lootRadius) {
        st.chests.splice(i, 1);
        s.carriedChests += 1;
        this.emit('sfx', { name: 'pickupChest' });
        this.spawnParticles(ch.x, ch.y, '#ffe470', 16, 110, 4);
        this.addFloatText(s.x, s.y - 26, `💎 夺宝 ×${s.carriedChests}`, '#ffe46b', 15, -48);
      }
    }

    if (s.status === 'burst') {
      const steer = Math.min(1, dt * 6.5);
      s.vx += (0 - s.vx) * steer;
      s.vy += (-g.speed * 0.98 - s.vy) * steer;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.phaseTimer -= dt;
      this.updateRetinuePositions(dt, dmgMult, false);
      if (s.phaseTimer <= 0) {
        s.status = 'active';
        s.phaseTimer = s.stayMax;
      }
      return;
    }

    if (s.status === 'active') {
      s.phaseTimer -= dt;

      let tx = this.viewW / 2;
      let ty = this.viewH * 0.46;

      if (s.rallyOrder) {
        // Player explicitly commanded a redirect charge!
        tx = s.rallyOrder.x;
        ty = s.rallyOrder.y;
      } else if (st.chests.length > 0) {
        let bestChest = st.chests[0];
        let bestD = Infinity;
        for (const ch of st.chests) {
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
        let targetEnemy = null;
        for (const e of st.enemies) {
          if (e.dead) continue;
          let d = dist(s.x, s.y, e.x, e.y);
          if (e.isSupply) d *= 0.4;
          else if (e.isDrum) d *= 0.54;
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

      const swingFactor = s.swingSlowTimer > 0 ? 0.42 : 1;
      const rushFactor = st.chests.length > 0 || s.rallyOrder ? 1.08 : 1;
      const surgeFactor = s.speedSurge > 0 ? 1.2 : 1;
      const arriveFactor = clamp(d / 34, 0.22, 1);
      const maxSpd = g.speed * rushFactor * swingFactor * surgeFactor * arriveFactor;

      const desiredVx = d > 6 ? (dx / d) * maxSpd : 0;
      const desiredVy = d > 6 ? (dy / d) * maxSpd : 0;
      const accel = Math.min(1, dt * 5.8);
      s.vx += (desiredVx - s.vx) * accel;
      s.vy += (desiredVy - s.vy) * accel;

      s.x = clamp(s.x + s.vx * dt, 26, this.viewW - 26);
      s.y = clamp(s.y + s.vy * dt, 48, this.wallY - 24);
      if (Math.hypot(s.vx, s.vy) > 8) {
        s.facing = Math.atan2(s.vy, s.vx);
      }

      // Oil Pool Synergy
      for (const pool of st.oilPools) {
        if (!pool.detonated && dist(s.x, s.y, pool.x, pool.y) <= pool.radius + 14) {
          s.flameBuff = Math.max(s.flameBuff, 3.8);
          this.triggerOilChainDetonation(s.x, s.y);
          break;
        }
      }

      // Zhou Yu Flame Trail
      if (g.special === 'flame_trail' && Math.random() < dt * 3.0) {
        for (const e of st.enemies) {
          if (!e.dead && dist(e.x, e.y, s.x, s.y) < 48) {
            this.damageEnemy(e, 24 * dmgMult, { source: 'burn', color: '#ff9038' });
          }
        }
        this.spawnParticles(s.x, s.y + 8, '#ff8026', 3, 42, 3.4);
      }

      // General Cleave Attack
      s.attackCd -= dt;
      if (s.attackCd <= 0) {
        let hitAny = false;
        let swingAngle = s.facing;
        const slashDmg = g.baseDamage * dmgMult * (s.flameBuff > 0 ? 1.45 : 1);
        for (const e of st.enemies) {
          if (e.dead) continue;
          if (dist(s.x, s.y, e.x, e.y) <= g.cleaveRadius + e.radius) {
            if (!hitAny) swingAngle = Math.atan2(e.y - s.y, e.x - s.x);
            hitAny = true;
            this.damageEnemy(e, slashDmg, {
              source: 'sally',
              knockback: g.special === 'roar_knockback' ? 30 : 18,
              stun: g.special === 'roar_knockback' ? 0.55 : 0,
              color: s.flameBuff > 0 ? '#ff9938' : '#fff3b8',
            });
          }
        }
        if (hitAny) {
          s.attackCd = g.special === 'pierce_dash' ? 0.34 : 0.42;
          s.swingAnim = 0.22;
          s.swingSlowTimer = 0.16;
          this.emit('sfx', { name: 'slash' });
          this.addSlashArc(
            s.x,
            s.y,
            swingAngle,
            g.cleaveRadius * 0.85,
            s.flameBuff > 0 ? '#ff8e2b' : g.id === 'lvbu' ? '#ff5478' : '#ffe580',
            2.1,
            8
          );
        }
      }

      // Whirlwind Slash (Innate for Lu Bu + Upgraded via 无双旋风)
      const innateWhirl = g.special === 'unmatched_whirl' ? 1 : 0;
      const whirlLv = this.getSallyStacks('sally_whirl') + innateWhirl;
      if (whirlLv > 0) {
        s.whirlCd -= dt;
        if (s.whirlCd <= 0) {
          s.whirlCd = Math.max(0.85, 1.5 - whirlLv * 0.16);
          const wRad = 86 + whirlLv * 16;
          s.swingAnim = 0.24;
          const col = g.id === 'lvbu' ? '#ff5478' : '#ffcf54';
          this.addSlashArc(s.x, s.y, s.facing, wRad * 0.85, col, Math.PI * 1.85, 10);
          this.addShockwave(s.x, s.y, wRad, col, 4, 0.28);
          this.emit('sfx', { name: 'slash' });
          for (const e of st.enemies) {
            if (!e.dead && dist(s.x, s.y, e.x, e.y) <= wRad + e.radius) {
              this.damageEnemy(e, g.baseDamage * (0.85 + whirlLv * 0.42) * dmgMult, {
                source: 'sally',
                knockback: 28,
                crit: true,
                color: '#ffe26a',
              });
            }
          }
        }
      }

      this.updateRetinuePositions(dt, dmgMult, false);

      if (s.phaseTimer <= 0) {
        s.status = 'retreat';
        s.rallyOrder = null;
        this.emit('sfx', { name: 'retreatGong' });
        this.addFloatText(s.x, s.y - 26, '🎺 鸣金收兵！', '#ffe078', 15, -40);
      }
      return;
    }

    if (s.status === 'retreat') {
      const gx = this.viewW / 2;
      const gy = this.wallY + 12;
      const dx = gx - s.x;
      const dy = gy - s.y;
      const d = Math.hypot(dx, dy);
      const retreatSpd = g.speed * 1.32;

      if (d <= 16) {
        this.completeSallyTriumph();
      } else {
        const steer = Math.min(1, dt * 6.5);
        s.vx += ((dx / d) * retreatSpd - s.vx) * steer;
        s.vy += ((dy / d) * retreatSpd - s.vy) * steer;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.facing = Math.atan2(s.vy, s.vx);
        this.updateRetinuePositions(dt, dmgMult, true);
      }
    }
  }

  updateRetinuePositions(dt, dmgMult, retreating = false) {
    const st = this.state;
    const s = st.sally;
    const maxSpd = st.general.speed * (retreating ? 1.38 : 1.02);

    for (let i = 0; i < s.retinue.length; i++) {
      const r = s.retinue[i];
      if (r.swingAnim > 0) r.swingAnim = Math.max(0, r.swingAnim - dt);

      const tx = clamp(s.x + r.offsetX, 18, this.viewW - 18);
      const ty = clamp(s.y + r.offsetY, 44, this.wallY + (retreating ? 14 : -14));
      let dx = tx - r.x;
      let dy = ty - r.y;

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
          for (const e of st.enemies) {
            if (!e.dead && dist(r.x, r.y, e.x, e.y) <= 28 + e.radius) {
              r.attackCd = 0.56;
              r.swingAnim = 0.18;
              this.damageEnemy(e, 18 * dmgMult, {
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

  completeSallyTriumph() {
    const st = this.state;
    const s = st.sally;
    const chests = s.carriedChests;
    const kills = s.tripKills;

    s.status = 'cooling';
    s.maxCd = this.getSallyMaxCd();
    s.cd = s.maxCd;
    s.vx = 0;
    s.vy = 0;
    s.retinue = [];
    s.trail = [];

    this.emit('sfx', { name: 'triumph' });
    this.addShockwave(this.viewW / 2, this.wallY, 85, '#ffd86b', 4, 0.35);

    let healed = 0;
    let bonusChests = 0;
    const greedStacks = this.getSallyStacks('sally_greed');
    if (greedStacks > 0) {
      healed = st.maxWallHp * 0.12 * greedStacks;
      st.wallHp = Math.min(st.maxWallHp, st.wallHp + healed);
      for (let i = 0; i < chests; i++) {
        if (Math.random() < 0.4 * greedStacks) bonusChests += 1;
      }
    }

    const totalChests = chests + bonusChests;
    st.chestsCollected += totalChests;

    this.emit('triumph', { kills, chests: totalChests, healed });

    for (let i = 0; i < totalChests; i++) {
      const label =
        bonusChests > 0 && i >= chests ? '满载而归 · 额外锦囊！' : '大将凯旋 · 战利品锦囊';
      this.queueUpgrade(label, true);
    }
  }

  // ================= Roguelike Choices (with Lv.3 Branches & Synergy Callouts) =================

  queueUpgrade(sourceLabel, isChest = false) {
    const st = this.state;
    st.metrics.totalUpgrades += 1;
    if (st.time <= 60) st.metrics.upgradesIn60s += 1;
    st.upgradeQueue.push({ sourceLabel, isChest });
    if (st.mode === 'playing') {
      this.openNextUpgrade();
    }
  }

  buildUpgradeChoices(isChest = false) {
    const st = this.state;
    const pool = [];
    const hasEmptySlot = st.slots.some((s) => s === null);
    const arrowSlot = this.getSlotById('arrows');

    for (const key of Object.keys(SIEGE_SKILLS)) {
      const def = SIEGE_SKILLS[key];
      const slot = this.getSlotById(key);
      if (!slot && hasEmptySlot) {
        const synCallout = this.getPotentialSynergyLabel(key);
        pool.push({
          kind: 'siege_new',
          id: key,
          icon: def.icon,
          title: `架设【${def.name}】`,
          tag: synCallout ? '新器械 · 羁绊' : '新器械',
          tagClass: synCallout ? 'evo' : 'siege',
          desc: def.levelDesc[0],
          syn: synCallout || def.synergyDesc,
          weight: synCallout ? 2.5 : st.level <= 2 ? 1.85 : 2.0,
        });
      } else if (slot && slot.level === 2 && def.branches) {
        // Lv.3 Branch Specialization! Offer both distinct paths in pool
        for (const br of Object.values(def.branches)) {
          pool.push({
            kind: 'siege_branch',
            id: key,
            branchId: br.id,
            icon: br.icon,
            title: `${def.name} Lv.3 · ${br.name}`,
            tag: '分支进化',
            tagClass: 'evo',
            desc: br.desc,
            syn: def.synergyDesc,
            weight: 2.1,
          });
        }
      } else if (slot && slot.level < def.maxLevel) {
        const nextLv = slot.level + 1;
        const isEvo = nextLv === def.maxLevel;
        const earlyArrowBoost = key === 'arrows' && slot.level === 1 ? 3.2 : 1.75;
        pool.push({
          kind: 'siege_up',
          id: key,
          icon: def.icon,
          title: isEvo ? `超武进化【${def.evoName}】` : `${def.name} Lv.${nextLv}`,
          tag: isEvo ? '超武进化' : '器械强化',
          tagClass: isEvo ? 'evo' : 'siege',
          desc: def.levelDesc[nextLv - 1],
          syn: def.synergyDesc,
          weight: isEvo ? (isChest ? 3.8 : 2.5) : earlyArrowBoost,
        });
      }
    }

    for (const su of SALLY_UPGRADES) {
      const stacks = this.getSallyStacks(su.id);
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

    const chosen = [];
    const temp = [...pool];

    // Guarantee Lv.1 -> Lv.2 arrows option on first level up so player feels the 1->2 jump!
    if (arrowSlot && arrowSlot.level === 1 && st.level === 2) {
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

  openNextUpgrade() {
    const st = this.state;
    if (st.upgradeQueue.length === 0) {
      st.mode = 'playing';
      this.emit('upgradeClosed');
      return;
    }
    const next = st.upgradeQueue[0];
    st.mode = 'upgrade';
    st.currentChoices = this.buildUpgradeChoices(next.isChest);
    this.emit('sfx', { name: 'levelUp' });
    this.emit('upgradeOpened', {
      sourceLabel: next.sourceLabel,
      isChest: next.isChest,
      choices: st.currentChoices,
      remaining: st.upgradeQueue.length - 1,
    });
  }

  rerollUpgrade() {
    const st = this.state;
    if (st.mode !== 'upgrade' || st.rerollsLeft <= 0) return false;
    st.rerollsLeft -= 1;
    const next = st.upgradeQueue[0];
    st.currentChoices = this.buildUpgradeChoices(next ? next.isChest : false);
    this.emit('upgradeRerolled', { choices: st.currentChoices, rerollsLeft: st.rerollsLeft });
    return true;
  }

  applyUpgradeChoice(idx) {
    const st = this.state;
    const opt = st.currentChoices[idx];
    if (!opt) return false;

    if (opt.kind === 'siege_new') {
      const emptyIdx = st.slots.findIndex((s) => s === null);
      if (emptyIdx !== -1) {
        st.slots[emptyIdx] = { id: opt.id, level: 1, branch: null, cd: 0.35, maxCd: 1, fireFlash: 0 };
      }
      this.recomputeSynergies();
    } else if (opt.kind === 'siege_branch') {
      const slot = this.getSlotById(opt.id);
      if (slot) {
        slot.level = 3;
        slot.branch = opt.branchId;
        slot.cd = Math.min(slot.cd, 0.25);
      }
    } else if (opt.kind === 'siege_up') {
      const slot = this.getSlotById(opt.id);
      if (slot) {
        slot.level = Math.min(SIEGE_SKILLS[opt.id].maxLevel, slot.level + 1);
        slot.cd = Math.min(slot.cd, 0.25);
      }
    } else if (opt.kind === 'sally_up') {
      st.sallyUpgrades[opt.id] = (st.sallyUpgrades[opt.id] || 0) + 1;
      st.sally.maxCd = this.getSallyMaxCd();
      if (st.sally.status === 'cooling') {
        st.sally.cd = Math.min(st.sally.cd, st.sally.maxCd);
      }
    } else if (opt.kind === 'wall_heal') {
      st.wallHp = Math.min(st.maxWallHp, st.wallHp + st.maxWallHp * 0.25);
      st.sally.cd = 0;
      if (st.sally.status === 'cooling') st.sally.status = 'ready';
    } else if (opt.kind === 'instant_sally') {
      st.sally.cd = 0;
      if (st.sally.status === 'cooling') st.sally.status = 'ready';
      st.general.baseDamage = Math.round(st.general.baseDamage * 1.2);
    }

    this.emit('slotsChanged');
    st.upgradeQueue.shift();
    this.openNextUpgrade();
    return true;
  }

  // ================= Core Update Step =================

  step(dt) {
    const st = this.state;
    if (st.mode !== 'playing') return;

    st.time += dt;
    if (st.shake > 0) st.shake = Math.max(0, st.shake - dt * 28);
    if (st.wallFlash > 0) st.wallFlash = Math.max(0, st.wallFlash - dt * 3);

    // Dusk atmosphere smooth fade when Boss arrives
    const wantDusk = st.bossSpawned || st.stage.theme === 'ember' ? (st.bossSpawned ? 1 : 0.32) : 0;
    st.duskAlpha += (wantDusk - st.duskAlpha) * Math.min(1, dt * 1.2);

    // 15s Telemetry snapshot for Flow Sparkline & diagnostics
    if (st.time >= st.nextTelemetryAt) {
      st.nextTelemetryAt += 15;
      st.telemetry.push({
        t: Math.floor(st.time),
        wallPct: Math.round((st.wallHp / st.maxWallHp) * 100),
        kills: st.kills,
        level: st.level,
        enemies: st.enemies.length,
      });
    }

    const timeline = st.stage.timeline;
    while (st.timelineIdx < timeline.length && st.time >= timeline[st.timelineIdx].time) {
      const ev = timeline[st.timelineIdx];
      st.timelineIdx++;
      if (ev.phase) st.phaseLabel = ev.phase;
      if (ev.alert) {
        this.emit('alert', { text: ev.alert, urgent: ev.urgent, duration: ev.urgent ? 4.8 : 3.6 });
      }
      if (ev.spawn) {
        for (const grp of ev.spawn) {
          for (let i = 0; i < grp.count; i++) {
            this.spawnEnemy(grp.type);
          }
        }
      }
    }

    // Continuous ambient stream matched to stage profile: calm early, thrilling siege surges late
    st.spawnTimer -= dt;
    if (st.spawnTimer <= 0) {
      const progress = clamp(st.time / STAGE_DURATION, 0, 1);
      if (st.time < 22) {
        st.spawnTimer = 1.9;
        this.spawnEnemy(st.stage.id === 'stage_3' && Math.random() < 0.35 ? 'climber' : 'footman');
      } else {
        st.spawnTimer = Math.max(0.5, 1.48 - progress * 0.96);
        const batch = progress < 0.32 ? 2 : progress < 0.68 ? 3 : 4;
        const prof = st.stage.spawnProfile;
        for (let i = 0; i < batch; i++) {
          const r = Math.random();
          if (st.time > 34 && r < prof.shieldRate) this.spawnEnemy('shield');
          else if (st.time > 50 && r < prof.shieldRate + prof.climberRate) this.spawnEnemy('climber');
          else this.spawnEnemy('footman');
        }
      }
    }

    this.updateSiegeSkills(dt);
    this.updateSally(dt);
    this.updateProjectiles(dt);
    this.updateEnemies(dt);
    this.updateChests(dt);
    this.updateEffects(dt);

    if (st.mode === 'playing' && st.time >= STAGE_DURATION + 42 && (!st.bossRef || st.bossRef.dead)) {
      this.endBattle(true);
    }
  }

  updateProjectiles(dt) {
    const st = this.state;

    for (let i = st.arrows.length - 1; i >= 0; i--) {
      const a = st.arrows[i];
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.life -= dt;
      let remove = a.life <= 0 || a.x < -30 || a.x > this.viewW + 30 || a.y < 10;

      // Cross-slot Synergy: Flaming arrow flying into oil pool triggers mini blast!
      if (!remove && a.flaming) {
        for (const pool of st.oilPools) {
          if (!pool.arrowBurstCd && dist(a.x, a.y, pool.x, pool.y) <= pool.radius * 0.75) {
            pool.arrowBurstCd = 1.6;
            this.addShockwave(a.x, a.y, 48, '#ff8d2b', 3, 0.25);
            this.spawnParticles(a.x, a.y, '#ff9833', 8, 85, 3.5);
            for (const e of st.enemies) {
              if (!e.dead && dist(e.x, e.y, a.x, a.y) <= 52 + e.radius) {
                this.damageEnemy(e, a.dmg * 0.85, { source: 'burn', color: '#ff9638' });
              }
            }
            break;
          }
        }
      }

      if (!remove) {
        for (const e of st.enemies) {
          if (e.dead || a.hitIds.has(e.uid)) continue;
          if (dist(a.x, a.y, e.x, e.y) <= e.radius + 7) {
            a.hitIds.add(e.uid);
            const ang = Math.atan2(a.vy, a.vx);
            if (st.stuckArrows.length < 28) {
              st.stuckArrows.push({ x: a.x, y: a.y, ang, life: 1.5 });
            }
            this.damageEnemy(e, a.dmg, {
              source: 'arrow',
              arrowMark: true,
              ignoreShield: a.ignoreShield,
              crit: a.evolved,
              color: a.flaming ? '#ffae47' : a.evolved ? '#ffe275' : '#fff6de',
            });
            a.pierce -= 1;
            if (a.pierce <= 0) {
              remove = true;
              break;
            }
          }
        }
      }
      if (remove) st.arrows.splice(i, 1);
    }

    for (let i = st.logs.length - 1; i >= 0; i--) {
      const lg = st.logs[i];
      lg.y += lg.vy * dt;
      lg.rot += dt * 10;
      lg.life -= dt;

      if (Math.random() < dt * 10) {
        this.spawnParticles(lg.x + rand(-lg.width * 0.35, lg.width * 0.35), lg.y + 8, '#b89b6d', 1, 30, 3);
      }

      for (const e of st.enemies) {
        if (e.dead || lg.hitIds.has(e.uid)) continue;
        if (
          Math.abs(e.x - lg.x) <= lg.width / 2 + e.radius &&
          Math.abs(e.y - lg.y) <= 18 + e.radius
        ) {
          lg.hitIds.add(e.uid);
          this.damageEnemy(e, lg.dmg * (lg.quake && (e.shielded || e.isWoodSiege) ? 1.35 : 1), {
            source: 'log',
            knockback: lg.knockback,
            stun: lg.stun,
            armorBreak: lg.armorBreak,
            color: '#f7d08a',
          });
          if (lg.evolved || lg.quake) {
            this.addShockwave(e.x, e.y, 46, lg.evolved ? '#ff7d26' : '#e0b86b', 3, 0.22);
            this.spawnParticles(e.x, e.y, lg.evolved ? '#ff8d38' : '#bfa072', 6, 80, 3.5);
          }
        }
      }

      if (lg.life <= 0 || lg.y < 24) st.logs.splice(i, 1);
    }

    for (let i = st.oilJars.length - 1; i >= 0; i--) {
      const j = st.oilJars[i];
      j.t += dt;
      if (j.t >= j.flight) {
        st.oilJars.splice(i, 1);
        this.emit('sfx', { name: 'oilSmash' });
        st.oilPools.push({
          x: j.tx,
          y: j.ty,
          radius: j.radius,
          dps: j.dps,
          life: j.dur,
          maxLife: j.dur,
          slowStrength: j.slowStrength || 0.52,
          tickCd: 0,
          arrowBurstCd: 0,
          detonated: false,
        });
        this.spawnParticles(j.tx, j.ty, '#ff8826', 12, 90, 4);
        if (j.evolved) {
          this.addShockwave(j.tx, j.ty, j.radius * 1.25, '#ff731c', 4, 0.3);
          for (const e of st.enemies) {
            if (!e.dead && dist(e.x, e.y, j.tx, j.ty) <= j.radius * 1.2) {
              this.damageEnemy(e, j.dps * 1.2, { source: 'burn', color: '#ff963b' });
            }
          }
        }
      }
    }

    for (let i = st.oilPools.length - 1; i >= 0; i--) {
      const p = st.oilPools[i];
      p.life -= dt;
      if (p.arrowBurstCd > 0) p.arrowBurstCd = Math.max(0, p.arrowBurstCd - dt);
      p.tickCd -= dt;
      if (p.tickCd <= 0) {
        p.tickCd = 0.36;
        for (const e of st.enemies) {
          if (!e.dead && dist(e.x, e.y, p.x, p.y) <= p.radius + e.radius * 0.5) {
            this.damageEnemy(e, p.dps * 0.36, {
              source: 'burn',
              slow: 0.55,
              slowStrength: p.slowStrength,
              color: '#ff9a42',
            });
          }
        }
      }
      if (p.life <= 0) st.oilPools.splice(i, 1);
    }

    for (let i = st.boulders.length - 1; i >= 0; i--) {
      const b = st.boulders[i];
      b.t += dt;
      if (b.t >= b.flight) {
        st.boulders.splice(i, 1);
        this.emit('sfx', { name: 'catapultBoom' });
        st.shake = Math.max(st.shake, b.evolved ? 8 : 5);
        this.addShockwave(b.tx, b.ty, b.radius, b.evolved ? '#ff6a26' : '#e6c387', 5, 0.35);
        this.spawnParticles(b.tx, b.ty, '#8c7a63', 14, 125, 4.5, 'rect');
        st.craters.push({ x: b.tx, y: b.ty, r: b.radius * 0.55, life: 4.5, molten: b.evolved });

        for (const e of st.enemies) {
          if (!e.dead && dist(e.x, e.y, b.tx, b.ty) <= b.radius + e.radius) {
            this.damageEnemy(e, b.dmg, {
              source: 'catapult',
              knockback: 24,
              stun: 0.75,
              armorBreak: true,
              crit: true,
              color: '#ffd26b',
            });
          }
        }

        // Cross-slot Synergy: 焦土轰炸 (oil + catapult) spawns burning oil patch on landing!
        if (b.scorchedOil) {
          st.oilPools.push({
            x: b.tx,
            y: b.ty,
            radius: 44,
            dps: 32 * st.bonuses.siegeDmgMult,
            life: 3.8,
            maxLife: 3.8,
            slowStrength: 0.55,
            tickCd: 0,
            arrowBurstCd: 0,
            detonated: false,
          });
        }

        if (b.shrapnelCount > 0) {
          for (let k = 0; k < b.shrapnelCount; k++) {
            const ang = (k / b.shrapnelCount) * Math.PI * 2 + rand(-0.3, 0.3);
            const sx = clamp(b.tx + Math.cos(ang) * 58, 28, this.viewW - 28);
            const sy = clamp(b.ty + Math.sin(ang) * 58, 48, this.wallY - 40);
            this.addShockwave(sx, sy, 32, '#e6b873', 2.5, 0.22);
            for (const e of st.enemies) {
              if (!e.dead && dist(e.x, e.y, sx, sy) <= 34 + e.radius) {
                this.damageEnemy(e, b.dmg * 0.44, { source: 'catapult', color: '#f5d28c' });
              }
            }
          }
        }
      }
    }
  }

  updateEnemies(dt) {
    const st = this.state;

    for (let i = st.enemies.length - 1; i >= 0; i--) {
      const e = st.enemies[i];
      if (e.dead) {
        st.enemies.splice(i, 1);
        continue;
      }

      e.wobblePhase += dt * 7.2;
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.arrowMark > 0) e.arrowMark = Math.max(0, e.arrowMark - dt);
      if (e.stunTimer > 0) e.stunTimer = Math.max(0, e.stunTimer - dt);
      if (e.slowTimer > 0) {
        e.slowTimer = Math.max(0, e.slowTimer - dt);
        if (e.slowTimer <= 0) e.slowStrength = 0.52;
      }
      if (e.armorBreak > 0) e.armorBreak = Math.max(0, e.armorBreak - dt);
      if (e.ramSlamRecoil > 0) e.ramSlamRecoil = Math.max(0, e.ramSlamRecoil - dt * 4);

      // Parabolic Knockback Air Physics (tumble & land dust!)
      if (e.airZ > 0 || e.vz > 0) {
        e.airZ += e.vz * dt;
        e.vz -= 460 * dt;
        e.rot += e.spin * dt;
        if (e.airZ <= 0) {
          e.airZ = 0;
          e.vz = 0;
          e.rot = 0;
          e.spin = 0;
          this.spawnParticles(e.x, e.y + 6, '#c2a678', 4, 42, 3);
        }
        continue;
      }

      // Damaged wood siege / Boss emits smoke & embers below 55% HP
      if ((e.isWoodSiege || e.isBoss) && e.hp / e.maxHp < 0.55 && Math.random() < dt * 7) {
        this.spawnParticles(
          e.x + rand(-12, 12),
          e.y - 6,
          Math.random() < 0.45 ? '#ff7c24' : '#4a3d35',
          1,
          28,
          3.8
        );
      }

      if (e.stunTimer > 0) continue;

      const spdFactor = e.slowTimer > 0 ? e.slowStrength : 1;

      if (e.isSupply) {
        e.x += e.vx * spdFactor * dt;
        e.y += e.vy * spdFactor * dt;
        if (e.x < -44 || e.x > this.viewW + 44) {
          if (st.focusTarget === e) st.focusTarget = null;
          st.enemies.splice(i, 1);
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
            this.addShockwave(e.x, e.y, 130, '#e04f3e', 3, 0.5);
            for (const ally of st.enemies) {
              if (!ally.dead && ally !== e && dist(ally.x, ally.y, e.x, e.y) <= 135) {
                ally.hp = Math.min(ally.maxHp, ally.hp + ally.maxHp * 0.09);
              }
            }
          }
        }
        continue;
      }

      const stopLine = this.wallY - e.radius - 16;
      if (e.y < stopLine) {
        e.y = Math.min(stopLine, e.y + e.baseSpeed * spdFactor * dt);
        const gatePull = (this.viewW / 2 - e.x) * 0.07 * dt;
        e.x = clamp(e.x + gatePull, 24, this.viewW - 24);
      } else {
        // Reached the wall! Distinct Siege Crisis Mechanics:
        if (e.isClimber) {
          // Ladder Climber scales the battlements!
          e.climbing = true;
          if (e.climbProgress < 1) {
            e.climbProgress = Math.min(1, e.climbProgress + dt * 0.34 * spdFactor);
          } else {
            this.damageWall(e.wallDps * dt, false, e.x);
          }
        } else if (e.ramSlamDmg > 0) {
          // Battering Ram / Boss winds up and SLAMS the gate violently!
          e.ramCharge += (dt * spdFactor) / e.ramSlamCd;
          if (e.ramCharge >= 1) {
            e.ramCharge = 0;
            e.ramSlamRecoil = 1;
            this.damageWall(e.ramSlamDmg, true, e.x);
          }
        } else {
          this.damageWall(e.wallDps * dt, false, e.x);
          if (Math.random() < dt * 2.5) {
            this.emit('sfx', { name: 'wallHit' });
            this.spawnParticles(e.x, this.wallY - 8, '#d5ba92', 3, 45, 2.5, 'rect');
          }
        }
        if (st.mode !== 'playing') return;
      }
    }
  }

  updateChests(dt) {
    for (let i = this.state.chests.length - 1; i >= 0; i--) {
      const ch = this.state.chests[i];
      ch.bob += dt * 4.5;
      ch.life -= dt;
      if (ch.life <= 0) this.state.chests.splice(i, 1);
    }
  }

  updateEffects(dt) {
    const st = this.state;
    for (let i = st.stuckArrows.length - 1; i >= 0; i--) {
      st.stuckArrows[i].life -= dt;
      if (st.stuckArrows[i].life <= 0) st.stuckArrows.splice(i, 1);
    }
    for (let i = st.slashes.length - 1; i >= 0; i--) {
      st.slashes[i].life -= dt;
      if (st.slashes[i].life <= 0) st.slashes.splice(i, 1);
    }
    for (let i = st.craters.length - 1; i >= 0; i--) {
      const c = st.craters[i];
      c.life -= dt;
      if (c.molten && Math.random() < dt * 4) {
        for (const e of st.enemies) {
          if (!e.dead && dist(e.x, e.y, c.x, c.y) <= c.r + e.radius) {
            this.damageEnemy(e, 14, { source: 'burn', color: '#ff8a36' });
          }
        }
      }
      if (c.life <= 0) st.craters.splice(i, 1);
    }
    for (let i = st.particles.length - 1; i >= 0; i--) {
      const p = st.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.93;
      p.vy *= 0.93;
      p.life -= dt;
      if (p.life <= 0) st.particles.splice(i, 1);
    }
    for (let i = st.shockwaves.length - 1; i >= 0; i--) {
      const sw = st.shockwaves[i];
      sw.life -= dt;
      const t = 1 - clamp(sw.life / sw.maxLife, 0, 1);
      sw.r = 8 + (sw.maxR - 8) * (1 - Math.pow(1 - t, 3));
      if (sw.life <= 0) st.shockwaves.splice(i, 1);
    }
    for (let i = st.floatTexts.length - 1; i >= 0; i--) {
      const ft = st.floatTexts[i];
      ft.y += ft.vy * dt;
      ft.vy *= 0.94;
      ft.life -= dt;
      if (ft.life <= 0) st.floatTexts.splice(i, 1);
    }
  }

  getTensionLevel() {
    const st = this.state;
    if (st.sally.status === 'burst' || st.sally.status === 'active') return 'sally';
    if (st.bossSpawned || st.wallHp / st.maxWallHp < 0.4) return 'crisis';
    let nearWall = 0;
    for (const e of st.enemies) {
      if (!e.dead && !e.isSupply && e.y > this.wallY - 125) nearWall++;
    }
    return nearWall >= 4 ? 'crisis' : 'ambient';
  }

  endBattle(victory) {
    const st = this.state;
    if (st.mode === 'victory' || st.mode === 'defeat') return;
    st.mode = victory ? 'victory' : 'defeat';
    st.telemetry.push({
      t: Math.floor(st.time),
      wallPct: Math.round((st.wallHp / st.maxWallHp) * 100),
      kills: st.kills,
      level: st.level,
      enemies: st.enemies.length,
    });
    this.emit('end', { victory });
  }
}
