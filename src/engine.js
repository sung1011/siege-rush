import {
  ENEMY_TYPES,
  GENERALS,
  INITIAL_SALLY_WARMUP,
  MAX_ACTIVE_SALLIES,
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

    const stage = STAGES.find((s) => s.id === stageId) || STAGES[0];
    const bonuses = getMetaBonuses(meta);
    const maxWallHp = MAX_WALL_HP + bonuses.wallBonus;
    const firstWarmup = Math.max(5.5, INITIAL_SALLY_WARMUP - bonuses.sallyCdReduction * 0.4);

    // 4 Unified General Slots: Only Slot 0 (Zhang Liao, Lv.1 slow single arrow) starts deployed on the wall!
    // Slots 1-3 (Zhang Fei, Zhou Yu, Lu Bu) are recruited mid-battle via Roguelike "请将登城".
    const roster = GENERALS.map((g, idx) => ({
      general: { ...g },
      unlocked: idx === 0,
      skillId: g.skillId,
      skillLevel: idx === 0 ? 1 : 0,
      branch: null,
      garrisonCd: idx === 0 ? 0.55 : 0.35,
      maxGarrisonCd: idx === 0 ? 1.45 : 1.0,
      fireFlash: 0,
      sallyStatus: idx === 0 ? 'cooling' : 'locked', // 'locked' | 'cooling' | 'ready' | 'active'
      sallyCd: idx === 0 ? firstWarmup : 0,
      maxSallyCd: idx === 0 ? firstWarmup : g.baseCd,
    }));

    this.state = {
      mode: 'playing', // 'playing' | 'upgrade' | 'paused' | 'victory' | 'defeat'
      stage,
      bonuses,
      time: 0,
      speedMult: 1,
      phaseLabel: '第1波',
      wallHp: maxWallHp,
      maxWallHp,
      wallFlash: 0,
      hitstop: 0, // Crisp tactile freeze-frame on counter-play parries!
      level: 1,
      xp: 0,
      xpNeeded: 82,
      kills: 0,
      chestsCollected: 0,
      salliesLaunched: 0,
      parries: 0,
      rerollsLeft: 2,
      timelineIdx: 0,
      spawnTimer: 1.5,
      shake: 0,
      gateOpen: 0,
      duskAlpha: 0,
      focusTarget: null,
      hasUsedSallyOnce: false,
      roster,
      activeSynergies: [],
      sallyUpgrades: {},
      activeSallies: [], // Up to MAX_ACTIVE_SALLIES (2) mounted Generals fighting simultaneously!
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
      telemetry: [{ t: 0, wallPct: 100, kills: 0, level: 1, enemies: 0 }],
      nextTelemetryAt: 15,
      metrics: {
        firstLevelTime: null,
        firstWallHitTime: null,
        upgradesIn60s: 0,
        totalUpgrades: 0,
        minWallPct: 100,
        maxStreak: 0,
        parries: 0,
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

  getSlot(generalId) {
    return this.state.roster.find((r) => r.general.id === generalId) || null;
  }

  getSlotBySkill(skillId) {
    return this.state.roster.find((r) => r.unlocked && r.skillId === skillId) || null;
  }

  getSallyStacks(id) {
    return this.state.sallyUpgrades[id] || 0;
  }

  getRetinueCountFor(general) {
    return (
      general.retinueCount +
      this.state.bonuses.bonusRetinue +
      this.getSallyStacks('sally_retinue') * 2
    );
  }

  getGeneralMaxCd(general) {
    const base = Math.max(9.5, general.baseCd - this.state.bonuses.sallyCdReduction);
    const haste = this.getSallyStacks('sally_haste');
    return Math.max(7.0, base * Math.pow(0.82, haste));
  }

  getGeneralDuration(general) {
    return general.duration + this.getSallyStacks('sally_duration') * 1.6;
  }

  getSallyDamageMult() {
    const dualBonus = this.state.activeSallies.length >= 2 ? 1.25 : 1.0;
    return (
      (1 + this.getSallyStacks('sally_duration') * 0.32 + (this.state.level - 1) * 0.08) *
      this.state.bonuses.sallyDmgMult *
      dualBonus
    );
  }

  hasSynergy(synId) {
    return this.state.activeSynergies.includes(synId);
  }

  recomputeSynergies() {
    const equippedSkills = new Set(
      this.state.roster.filter((r) => r.unlocked).map((r) => r.skillId)
    );
    const prev = new Set(this.state.activeSynergies);
    const next = [];
    for (const syn of SYNERGIES) {
      if (syn.requires.every((r) => equippedSkills.has(r))) {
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
    const equippedSkills = new Set(
      this.state.roster.filter((r) => r.unlocked).map((r) => r.skillId)
    );
    for (const syn of SYNERGIES) {
      if (!syn.requires.includes(skillId)) continue;
      const other = syn.requires.find((r) => r !== skillId);
      if (equippedSkills.has(other) && !this.hasSynergy(syn.id)) {
        return `★ 可激活羁绊【${syn.icon} ${syn.name}】`;
      }
    }
    return null;
  }

  // Returns Map<generalId, enemyGeneral> for any currently telegraphing/charging enemy generals
  getCounterOpportunities() {
    const map = new Map();
    for (const e of this.state.enemies) {
      if (
        !e.dead &&
        e.isEnemyGeneral &&
        (e.castState === 'telegraph' || e.castState === 'charging') &&
        e.counterGeneralId
      ) {
        map.set(e.counterGeneralId, e);
      }
    }
    return map;
  }

  addFloatText(x, y, text, color = '#fff7e0', size = 13, vy = -40) {
    if (this.state.floatTexts.length > 52) this.state.floatTexts.shift();
    this.state.floatTexts.push({
      x: x + rand(-7, 7),
      y,
      text,
      color,
      size,
      vy,
      life: 0.82,
      maxLife: 0.82,
    });
  }

  spawnParticles(x, y, color, count = 8, speed = 85, size = 3.5, shape = 'circle') {
    if (this.state.particles.length > 170) return;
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

  // ================= Interactive Tap (Rally Nearest Active General OR Focus Enemy) =================

  handleTap(x, y) {
    const st = this.state;
    if (st.mode !== 'playing') return;

    const active = st.activeSallies.filter((s) => s.status === 'active');
    if (active.length > 0) {
      const rx = clamp(x, 28, this.viewW - 28);
      const ry = clamp(y, 46, this.wallY - 26);
      // Direct closest active General to rally point
      let chosen = active[0];
      let bestD = Infinity;
      for (const s of active) {
        const d = dist(s.x, s.y, rx, ry);
        if (d < bestD) {
          bestD = d;
          chosen = s;
        }
      }
      chosen.rallyOrder = { x: rx, y: ry, life: 3.4 };
      this.addShockwave(rx, ry, 34, '#ffe16e', 3, 0.35);
      this.addFloatText(rx, ry - 18, `⚑ ${chosen.general.name}转火`, '#ffe680', 13, -30);
      this.emit('sfx', { name: 'rallyOrder' });
      return;
    }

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
    const earlyRamp = def.isBoss ? 1 : 0.68 + 0.32 * clamp(st.time / 42, 0, 1);
    const timeScale = (1 + progress * 1.6 + Math.pow(progress, 2.2) * 3.3) * st.stage.hpMult * earlyRamp;
    const maxHp = Math.round(
      def.hp * (def.isBoss ? st.stage.hpMult : def.isEnemyGeneral ? (1 + progress * 0.65) * st.stage.hpMult : timeScale)
    );

    let x = customX !== null ? customX : rand(44, this.viewW - 44);
    let y = customY !== null ? customY : rand(24, 42);
    let vx = 0;
    let vy = def.speed;

    if (def.isSupply) {
      const fromLeft = Math.random() < 0.5;
      x = fromLeft ? -20 : this.viewW + 20;
      y = rand(this.viewH * 0.28, this.viewH * 0.48);
      vx = fromLeft ? def.speed : -def.speed;
      vy = 3;
    } else if (def.isEnemyGeneral && customX === null) {
      x = rand(this.viewW * 0.26, this.viewW * 0.74);
    }

    const enemy = {
      uid: Math.random().toString(36).slice(2),
      type: typeKey,
      name: def.name,
      shortChar: def.shortChar || '',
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
      shieldHp: 0, // Blue shield granted by Enemy Bulwark!
      maxShieldHp: 0,
      wallDps: def.wallDps || 0,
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
      isWoodSiege: !!def.isWoodSiege,
      isBoss: !!def.isBoss,
      isEnemyGeneral: !!def.isEnemyGeneral,
      stopY: def.stopYRatio ? this.viewH * def.stopYRatio : null,
      alwaysDropChest: !!def.alwaysDropChest,
      // Enemy General Casting State Machine
      castType: def.castType || null,
      castName: def.castName || '',
      castTelegraphMax: def.castTelegraph || 3.0,
      castInterval: def.castInterval || 10,
      counterGeneralId: def.counterGeneralId || null,
      castState: 'idle', // 'idle' | 'telegraph' | 'charging' | 'broken'
      castCd: def.isEnemyGeneral ? 1.4 : 0,
      castTimer: 0,
      hasteTimer: 0,
      hitFlash: 0,
      arrowMark: 0,
      stunTimer: 0,
      slowTimer: 0,
      slowStrength: 0.52,
      armorBreak: 0,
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
        if (Math.random() < 0.25) tagText = '盾挡';
      }

      if (this.hasSynergy('pierce_combo') && enemy.stunTimer > 0) {
        dmg *= 1.6;
        isCrit = true;
        if (!tagText) tagText = '破阵连射!';
        textColor = '#ffe473';
      }
    }

    if (source === 'burn' && (enemy.isWoodSiege || enemy.shieldHp > 0)) {
      const oilSlot = this.getSlotBySkill('oil');
      dmg *= oilSlot && oilSlot.branch === 'napalm' ? 2.2 : 1.75;
      textColor = '#ff9843';
    }

    if (source === 'catapult' && (enemy.isWoodSiege || enemy.isEnemyGeneral)) {
      const catSlot = this.getSlotBySkill('catapult');
      dmg *= catSlot && catSlot.branch === 'siegebreaker' ? 2.0 : 1.5;
      isCrit = true;
    }

    if (enemy.armorBreak > 0) {
      dmg *= 1.3;
    }

    // Channeling Super-Armor (霸体蓄力): normal poke reduced 65%, encouraging Counter-Parry!
    if (
      enemy.isEnemyGeneral &&
      (enemy.castState === 'telegraph' || enemy.castState === 'charging') &&
      !opts.isCounterBreak
    ) {
      dmg *= 0.35;
    }

    if (enemy.hasteTimer > 0 && !opts.isCounterBreak) {
      dmg *= 0.72;
    }

    if (source === 'sally') {
      if (enemy.stunTimer > 0) {
        dmg *= 2.5;
        isCrit = true;
        if (!tagText) tagText = '破阵暴击!';
        textColor = '#ffd84d';
      } else if (enemy.arrowMark > 0) {
        dmg *= 1.8;
        isCrit = true;
        if (!tagText) tagText = '箭伤斩杀!';
        textColor = '#ffe680';
        if (opts.sallyRef && opts.sallyRef.status === 'active') {
          opts.sallyRef.phaseTimer = Math.min(
            opts.sallyRef.stayMax + 2,
            opts.sallyRef.phaseTimer + 0.14
          );
        }
      }
    }

    dmg = Math.max(1, Math.round(dmg));

    // Absorb with blue shield first (unless fire melts it at 2x speed!)
    if (enemy.shieldHp > 0) {
      const shieldBurn = source === 'burn' ? dmg * 2 : dmg;
      if (shieldBurn >= enemy.shieldHp) {
        const overflow = Math.max(0, Math.round(dmg - enemy.shieldHp / (source === 'burn' ? 2 : 1)));
        enemy.shieldHp = 0;
        enemy.hp -= overflow;
        this.spawnParticles(enemy.x, enemy.y, '#7dd3fc', 8, 90, 3.5);
      } else {
        enemy.shieldHp -= shieldBurn;
        textColor = '#93c5fd';
      }
    } else {
      enemy.hp -= dmg;
    }

    enemy.hitFlash = 0.12;

    if (opts.knockback && !enemy.isBoss) {
      const kbFactor = enemy.isEnemyGeneral
        ? 0.28
        : enemy.isWoodSiege
          ? 0.22
          : enemy.shielded
            ? 0.52
            : 1;
      const kb = opts.knockback * kbFactor;
      enemy.y = Math.max(46, enemy.y - kb);
      if (enemy.climbing) {
        enemy.climbing = false;
        enemy.climbProgress = 0;
      }
      if (enemy.ramCharge > 0) {
        enemy.ramCharge = Math.max(0, enemy.ramCharge - 0.32);
      }
      if (!enemy.isWoodSiege && !enemy.isSupply && !enemy.isEnemyGeneral && kb >= 16) {
        enemy.vz = Math.max(enemy.vz, 115 + Math.min(110, kb * 2.2));
        enemy.spin = (Math.random() < 0.5 ? -1 : 1) * rand(8, 15);
      }
      this.spawnParticles(enemy.x, enemy.y + enemy.radius * 0.6, '#b89b6d', 2, 35, 2.6);
    }

    if (opts.stun && !enemy.isBoss && !enemy.isWoodSiege) {
      const stunMult = enemy.isEnemyGeneral ? (opts.forceStun ? 1 : 0.4) : enemy.shielded ? 0.72 : 1;
      enemy.stunTimer = Math.max(enemy.stunTimer, opts.stun * stunMult);
    }
    if (opts.slow) {
      enemy.slowTimer = Math.max(enemy.slowTimer, opts.slow);
      if (opts.slowStrength) enemy.slowStrength = Math.min(enemy.slowStrength, opts.slowStrength);
    }
    if (opts.arrowMark) enemy.arrowMark = Math.max(enemy.arrowMark, 4.5);
    if (opts.armorBreak) enemy.armorBreak = Math.max(enemy.armorBreak, 4.8);

    if (enemy.isBoss) {
      const ratio = enemy.hp / enemy.maxHp;
      if (!enemy.bossChest70 && ratio <= 0.72) {
        enemy.bossChest70 = true;
        this.dropChest(enemy.x + rand(-40, 40), enemy.y + 44, '绝世锦囊');
        this.emit('alert', {
          text: '💎 主帅掉落【绝世锦囊】！快派主将出征抢宝进化超武！',
          urgent: true,
          duration: 4.2,
        });
      } else if (!enemy.bossChest35 && ratio <= 0.38) {
        enemy.bossChest35 = true;
        this.dropChest(enemy.x + rand(-40, 40), enemy.y + 44, '绝世锦囊');
      }
    }

    if (tagText) {
      this.addFloatText(enemy.x, enemy.y - enemy.radius - 13, `${tagText} ${dmg}`, textColor, 14, -52);
    } else if (isCrit || source !== 'burn' || Math.random() < 0.36) {
      this.addFloatText(enemy.x, enemy.y - enemy.radius - 4, String(dmg), textColor, isCrit ? 15 : 12, -38);
    }

    if (enemy.hp <= 0) {
      this.killEnemy(enemy, opts.sallyRef || null);
      return true;
    }
    return false;
  }

  killEnemy(enemy, sallyRef = null) {
    if (enemy.dead) return;
    const st = this.state;
    enemy.dead = true;
    if (st.focusTarget === enemy) st.focusTarget = null;
    st.kills += 1;

    if (sallyRef) {
      sallyRef.tripKills += 1;
      st.metrics.maxStreak = Math.max(st.metrics.maxStreak, sallyRef.tripKills);
      if (sallyRef.general.special === 'unmatched_whirl') {
        sallyRef.speedSurge = 1.25;
      }
    }

    // Kills gently accelerate ALL cooling unlocked generals!
    const hasteMult = 1 + this.getSallyStacks('sally_haste') * 0.5;
    for (const slot of st.roster) {
      if (slot.unlocked && slot.sallyStatus === 'cooling') {
        slot.sallyCd = Math.max(0, slot.sallyCd - 0.1 * hasteMult);
      }
    }

    if (enemy.isWoodSiege || enemy.isSupply || enemy.isEnemyGeneral) {
      this.spawnParticles(enemy.x, enemy.y, '#9c6732', 14, 130, 5, 'rect');
      this.spawnParticles(enemy.x, enemy.y, '#ff9843', 12, 100, 4);
      st.shake = Math.max(st.shake, enemy.isBoss ? 12 : 7);
    } else {
      this.spawnParticles(enemy.x, enemy.y, enemy.helmet, 5, 75, 3);
      this.spawnParticles(enemy.x, enemy.y, '#d6c19e', 4, 48, 4);
    }

    this.gainXp(enemy.xp);

    if (enemy.alwaysDropChest) {
      this.dropChest(enemy.x, enemy.y);
    } else if (enemy.type === 'shield' && Math.random() < 0.05) {
      this.dropChest(enemy.x, enemy.y);
    }

    // Victory check: Boss defeated (Hold-the-City victory!)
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
      st.xpNeeded = Math.round(86 + (st.level - 1) * 64 + Math.pow(st.level - 1, 2) * 18);
      this.queueUpgrade('军功晋升 · 择一军策', false);
    }
  }

  // ================= 4 Garrison Auto-Fire Weapons =================

  updateGarrisonWeapons(dt) {
    const st = this.state;
    for (const slot of st.roster) {
      if (!slot.unlocked) continue;
      if (slot.fireFlash > 0) slot.fireFlash = Math.max(0, slot.fireFlash - dt);

      // Update independent Sally CD for cooling generals
      if (slot.sallyStatus === 'cooling') {
        slot.sallyCd -= dt;
        if (slot.sallyCd <= 0) {
          slot.sallyCd = 0;
          slot.sallyStatus = 'ready';
        }
      }

      // While a general is out on the battlefield, their wall garrison runs at 50% reserve rate (never zero!)
      const rateMult = slot.sallyStatus === 'active' ? 0.5 : 1.0;
      slot.garrisonCd -= dt * rateMult;
      if (slot.garrisonCd <= 0 && st.enemies.length > 0) {
        this.fireGarrisonSkill(slot);
      }
    }
  }

  fireGarrisonSkill(slot) {
    const st = this.state;
    const lvl = slot.skillLevel;
    const evolved = lvl >= 5;
    const dmgMult = st.bonuses.siegeDmgMult;
    slot.fireFlash = 0.24;

    if (slot.skillId === 'arrows') {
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
      slot.maxGarrisonCd = cd;
      slot.garrisonCd = cd;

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
    } else if (slot.skillId === 'logs') {
      const isSpiked = slot.branch === 'spiked';
      const isRapid = slot.branch === 'rapid';
      const lanes = [0, 1, 2, 2, 3, 3][lvl];
      const width = [0, 56, 68, 76, 86, 100][lvl];
      let dmg = [0, 28, 36, 46, 58, 82][lvl] * dmgMult;
      if (isSpiked && lvl >= 3) dmg *= 1.65;
      let cd = [0, 4.4, 4.0, 3.6, 3.0, 2.5][lvl];
      if (isRapid && lvl >= 3) cd *= 0.7;
      slot.maxGarrisonCd = cd;
      slot.garrisonCd = cd;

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
    } else if (slot.skillId === 'oil') {
      const isTar = slot.branch === 'tar';
      const isNapalm = slot.branch === 'napalm';
      let jars = [0, 1, 1, 1, 2, 3][lvl];
      if (isNapalm && lvl >= 3) jars += 1;
      let radius = [0, 48, 62, 66, 74, 88][lvl];
      if (isTar && lvl >= 3) radius *= 1.3;
      const dps = [0, 23, 33, 40, 56, 82][lvl] * dmgMult * (isNapalm ? 1.25 : 1);
      const dur = [0, 4.6, 5.2, 5.8, 7.5, 8.2][lvl];
      slot.maxGarrisonCd = [0, 4.4, 4.0, 3.6, 3.2, 2.8][lvl];
      slot.garrisonCd = slot.maxGarrisonCd;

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
    } else if (slot.skillId === 'catapult') {
      const isShrapnel = slot.branch === 'shrapnel';
      const isBreaker = slot.branch === 'siegebreaker';
      const shots = [0, 1, 1, 1, 2, 2][lvl];
      const radius = [0, 52, 68, 72, 78, 96][lvl];
      let dmg = [0, 74, 98, 124, 155, 235][lvl] * dmgMult;
      if (isBreaker && lvl >= 3) dmg *= 1.65;
      slot.maxGarrisonCd = [0, 4.6, 4.2, 3.8, 3.2, 2.7][lvl];
      slot.garrisonCd = slot.maxGarrisonCd;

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
    const priority = this.state.enemies.find(
      (e) => !e.dead && (e.shielded || e.shieldHp > 0 || e.isWoodSiege || e.isEnemyGeneral)
    );
    if (priority && Math.random() < 0.72) return priority;
    return this.state.enemies[Math.floor(Math.random() * this.state.enemies.length)];
  }

  // ================= 4-General Independent Sally & Counter-Parry System =================

  triggerGeneralSally(generalId) {
    const st = this.state;
    if (st.mode !== 'playing') return false;
    const slot = this.getSlot(generalId);
    if (!slot || !slot.unlocked || slot.sallyStatus !== 'ready') return false;
    if (st.activeSallies.length >= MAX_ACTIVE_SALLIES) return false;

    const g = slot.general;
    slot.sallyStatus = 'active';
    st.hasUsedSallyOnce = true;
    st.salliesLaunched += 1;
    st.shake = Math.max(st.shake, 7);

    const stayMax = this.getGeneralDuration(g);
    const laneOffset = st.activeSallies.length === 0 ? 0 : rand(-24, 24);
    const sally = {
      uid: `${g.id}_${Date.now()}_${Math.random()}`,
      generalId: g.id,
      general: g,
      slot,
      status: 'burst', // 'burst' | 'active' | 'retreat'
      phaseTimer: 0.42,
      stayMax,
      x: this.viewW / 2 + laneOffset,
      y: this.wallY + 8,
      vx: 0,
      vy: -g.speed * 0.95,
      facing: -Math.PI / 2,
      stridePhase: 0,
      dustTimer: 0,
      attackCd: 0.08,
      swingAnim: 0,
      swingSlowTimer: 0,
      speedSurge: 0,
      whirlCd: g.special === 'unmatched_whirl' ? 0.5 : 0.85,
      flameBuff: g.special === 'flame_trail' ? stayMax : 0,
      carriedChests: 0,
      tripKills: 0,
      cdRefundPct: 0,
      rallyOrder: null,
      retinue: [],
      trail: [],
    };

    const rCount = this.getRetinueCountFor(g);
    for (let i = 0; i < rCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const rank = Math.floor(i / 2) + 1;
      sally.retinue.push({
        x: sally.x + side * rank * 13,
        y: this.wallY + 14 + rank * 7,
        vx: 0,
        vy: -g.speed * 0.8,
        offsetX: side * (17 + rank * 14),
        offsetY: 15 + rank * 12,
        attackCd: rand(0.08, 0.3),
        swingAnim: 0,
        phase: rand(0, Math.PI * 2),
      });
    }

    st.activeSallies.push(sally);
    this.emit('sfx', { name: 'sallyCharge' });
    this.emit('heroBanner', { general: g, isDual: st.activeSallies.length >= 2 });

    // Gate Burst Shockwave (instant wall rescue + immediate Roar counter check for Zhang Fei!)
    const isRoar = g.special === 'roar_knockback';
    const burstRadius = isRoar ? 215 : 135;
    this.addShockwave(sally.x, this.wallY - 8, burstRadius, isRoar ? '#68b7ff' : '#ffd262', 6, 0.48);
    this.spawnParticles(sally.x, this.wallY - 10, '#cbb082', 18, 145, 5);

    for (const e of st.enemies) {
      if (e.dead) continue;
      const d = dist(e.x, e.y, sally.x, this.wallY - 8);
      if (d <= burstRadius) {
        if (
          e.isEnemyGeneral &&
          (e.castState === 'telegraph' || e.castState === 'charging') &&
          e.counterGeneralId === g.id
        ) {
          this.triggerCounterBreak(sally, e);
        } else {
          this.damageEnemy(e, g.baseDamage * (isRoar ? 1.45 : 0.85) * this.getSallyDamageMult(), {
            source: 'sally',
            sallyRef: sally,
            knockback: isRoar ? 90 : 52,
            stun: isRoar ? 2.1 : 0.85,
            color: '#ffe078',
          });
        }
      }
    }

    return true;
  }

  // ★ COUNTER-PLAY MIRACLE ("见招拆招 · 奇谋破招!")
  triggerCounterBreak(sally, enemyGen) {
    const st = this.state;
    const g = sally.general;

    enemyGen.castState = 'broken';
    enemyGen.castTimer = 0;
    enemyGen.castCd = enemyGen.castInterval + 2.5;
    enemyGen.stunTimer = Math.max(enemyGen.stunTimer, 3.6);
    enemyGen.armorBreak = Math.max(enemyGen.armorBreak, 5.2);

    st.parries += 1;
    st.metrics.parries += 1;
    st.hitstop = 0.13; // Crisp 130ms Sekiro-style impact freeze!
    st.shake = Math.max(st.shake, 13);

    const hasteStacks = this.getSallyStacks('sally_haste');
    sally.cdRefundPct = Math.max(sally.cdRefundPct, hasteStacks > 0 ? 0.6 : 0.45);
    sally.swingAnim = 0.26;

    const whirlBonus = 1 + this.getSallyStacks('sally_whirl') * 0.5;
    const counterDmg = g.baseDamage * 3.8 * this.getSallyDamageMult() * whirlBonus;

    this.emit('sfx', { name: 'parryCounter' });
    this.emit('counterBanner', {
      general: g,
      enemyName: enemyGen.name,
      castName: enemyGen.castName,
    });
    this.addShockwave(enemyGen.x, enemyGen.y, 155, '#ffe46b', 7, 0.5);
    this.addSlashArc(sally.x, sally.y, sally.facing, 88, '#fff080', Math.PI * 1.9, 11);
    this.spawnParticles(enemyGen.x, enemyGen.y, '#ffe470', 26, 175, 5);
    this.addFloatText(
      enemyGen.x,
      enemyGen.y - enemyGen.radius - 24,
      `⚡ 破招！${g.counterLabel}！`,
      '#ffe86b',
      17,
      -62
    );

    // Signature Counter Miracle Effects per General!
    if (g.id === 'zhangfei') {
      // Knock charging Vanguard far back + stun nearby foes
      enemyGen.y = Math.max(58, enemyGen.y - 110);
      for (const other of st.enemies) {
        if (!other.dead && other !== enemyGen && dist(other.x, other.y, enemyGen.x, enemyGen.y) <= 130) {
          this.damageEnemy(other, g.baseDamage * 1.3 * this.getSallyDamageMult(), {
            source: 'sally',
            sallyRef: sally,
            knockback: 75,
            stun: 2.0,
          });
        }
      }
    } else if (g.id === 'zhangliao') {
      // Spell backlash blasts ALL enemies on screen & slows them!
      for (const other of st.enemies) {
        if (!other.dead && other !== enemyGen) {
          this.damageEnemy(other, 58 * this.getSallyDamageMult(), {
            source: 'sally',
            sallyRef: sally,
            slow: 2.5,
            color: '#e0b8ff',
          });
        }
      }
    } else if (g.id === 'zhouyu') {
      // Shatter ALL enemy blue shields across the entire battlefield in fiery blasts!
      sally.flameBuff = Math.max(sally.flameBuff, 4.5);
      for (const other of st.enemies) {
        if (!other.dead && (other.shieldHp > 0 || other.shielded)) {
          other.shieldHp = 0;
          other.armorBreak = 5.0;
          this.addShockwave(other.x, other.y, 52, '#ff8024', 4, 0.3);
          this.damageEnemy(other, 88 * this.getSallyDamageMult(), {
            source: 'burn',
            crit: true,
            color: '#ff9638',
          });
        }
      }
    } else if (g.id === 'lvbu') {
      // Colossal crimson Fangtian Huaji whirlwind clearing surrounding horde!
      this.addShockwave(enemyGen.x, enemyGen.y, 175, '#ff4d75', 6, 0.45);
      for (const other of st.enemies) {
        if (!other.dead && other !== enemyGen && dist(other.x, other.y, enemyGen.x, enemyGen.y) <= 170) {
          this.damageEnemy(other, g.baseDamage * 2.2 * this.getSallyDamageMult(), {
            source: 'sally',
            sallyRef: sally,
            knockback: 45,
            crit: true,
            color: '#ff7092',
          });
        }
      }
    }

    // Massive counter damage + instant bonus Golden Chest drop!
    this.damageEnemy(enemyGen, counterDmg * 1.25, {
      source: 'sally',
      sallyRef: sally,
      isCounterBreak: true,
      forceStun: true,
      stun: 3.6,
      armorBreak: true,
      crit: true,
      color: '#ffe873',
      tag: '奇谋破招!',
    });

    this.dropChest(enemyGen.x + rand(-18, 18), enemyGen.y + 16, '破招金箱');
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

  updateAllSallies(dt) {
    const st = this.state;
    const anyBurstOrRetreat = st.activeSallies.some(
      (s) => s.status === 'burst' || s.status === 'retreat'
    );
    const anyActive = st.activeSallies.length > 0;
    const wantOpen = anyBurstOrRetreat ? 1 : anyActive ? 0.35 : 0;
    st.gateOpen += (wantOpen - st.gateOpen) * Math.min(1, dt * 8);

    const dmgMult = this.getSallyDamageMult();

    for (let idx = st.activeSallies.length - 1; idx >= 0; idx--) {
      const s = st.activeSallies[idx];
      const g = s.general;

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

      // Scoop chests along path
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
        this.updateRetinuePositions(s, dt, dmgMult, false);
        if (s.phaseTimer <= 0) {
          s.status = 'active';
          s.phaseTimer = s.stayMax;
        }
        continue;
      }

      if (s.status === 'active') {
        s.phaseTimer -= dt;

        // Priority 1: Manual Rally Order -> Priority 2: Counterable Telegraphing Enemy General -> Priority 3: Chest -> Priority 4: Supply/EnemyGeneral/Nearest
        let tx = this.viewW / 2;
        let ty = this.viewH * 0.46;
        let intercepting = false;

        const counterTarget = st.enemies.find(
          (e) =>
            !e.dead &&
            e.isEnemyGeneral &&
            (e.castState === 'telegraph' || e.castState === 'charging') &&
            e.counterGeneralId === g.id
        );

        if (s.rallyOrder) {
          tx = s.rallyOrder.x;
          ty = s.rallyOrder.y;
        } else if (counterTarget) {
          tx = counterTarget.x;
          ty = counterTarget.y;
          intercepting = true;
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
            if (e.isSupply) d *= 0.42;
            else if (e.isEnemyGeneral) d *= 0.55;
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
        const rushFactor = intercepting ? 1.58 : st.chests.length > 0 || s.rallyOrder ? 1.08 : 1;
        const surgeFactor = s.speedSurge > 0 ? 1.2 : 1;
        const arriveFactor = intercepting ? 1 : clamp(d / 32, 0.24, 1);
        const maxSpd = g.speed * rushFactor * swingFactor * surgeFactor * arriveFactor;

        const desiredVx = d > 6 ? (dx / d) * maxSpd : 0;
        const desiredVy = d > 6 ? (dy / d) * maxSpd : 0;
        const accel = Math.min(1, dt * (intercepting ? 8.2 : 5.8));
        s.vx += (desiredVx - s.vx) * accel;
        s.vy += (desiredVy - s.vy) * accel;

        s.x = clamp(s.x + s.vx * dt, 26, this.viewW - 26);
        s.y = clamp(s.y + s.vy * dt, 48, this.wallY - 24);
        if (Math.hypot(s.vx, s.vy) > 8) s.facing = Math.atan2(s.vy, s.vx);

        // Counter-Break Check right on proximity!
        if (
          counterTarget &&
          !counterTarget.dead &&
          dist(s.x, s.y, counterTarget.x, counterTarget.y) <= g.cleaveRadius + counterTarget.radius + 26
        ) {
          this.triggerCounterBreak(s, counterTarget);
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
                sallyRef: s,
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

        // Whirlwind Slash (Innate Lu Bu + 破招绝技 stacks)
        const innateWhirl = g.special === 'unmatched_whirl' ? 1 : 0;
        const whirlLv = this.getSallyStacks('sally_whirl') + innateWhirl;
        if (whirlLv > 0) {
          s.whirlCd -= dt;
          if (s.whirlCd <= 0) {
            s.whirlCd = Math.max(0.88, 1.55 - whirlLv * 0.16);
            const wRad = 84 + whirlLv * 16;
            s.swingAnim = 0.24;
            const col = g.id === 'lvbu' ? '#ff5478' : '#ffcf54';
            this.addSlashArc(s.x, s.y, s.facing, wRad * 0.85, col, Math.PI * 1.85, 10);
            this.addShockwave(s.x, s.y, wRad, col, 4, 0.28);
            this.emit('sfx', { name: 'slash' });
            for (const e of st.enemies) {
              if (!e.dead && dist(s.x, s.y, e.x, e.y) <= wRad + e.radius) {
                this.damageEnemy(e, g.baseDamage * (0.85 + whirlLv * 0.4) * dmgMult, {
                  source: 'sally',
                  sallyRef: s,
                  knockback: 26,
                  crit: true,
                  color: '#ffe26a',
                });
              }
            }
          }
        }

        this.updateRetinuePositions(s, dt, dmgMult, false);

        if (s.phaseTimer <= 0) {
          s.status = 'retreat';
          s.rallyOrder = null;
          this.emit('sfx', { name: 'retreatGong' });
          this.addFloatText(s.x, s.y - 26, `🎺 ${g.name}鸣金回城`, '#ffe078', 14, -40);
        }
        continue;
      }

      if (s.status === 'retreat') {
        const gx = this.viewW / 2;
        const gy = this.wallY + 12;
        const dx = gx - s.x;
        const dy = gy - s.y;
        const d = Math.hypot(dx, dy);
        const retreatSpd = g.speed * 1.35;

        if (d <= 18) {
          this.completeSallyTriumph(idx);
        } else {
          const steer = Math.min(1, dt * 6.5);
          s.vx += ((dx / d) * retreatSpd - s.vx) * steer;
          s.vy += ((dy / d) * retreatSpd - s.vy) * steer;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.facing = Math.atan2(s.vy, s.vx);
          this.updateRetinuePositions(s, dt, dmgMult, true);
        }
      }
    }
  }

  updateRetinuePositions(s, dt, dmgMult, retreating = false) {
    const st = this.state;
    const maxSpd = s.general.speed * (retreating ? 1.4 : 1.04);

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
                sallyRef: s,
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

  completeSallyTriumph(sallyIdx) {
    const st = this.state;
    const s = st.activeSallies.splice(sallyIdx, 1)[0];
    if (!s) return;

    const slot = s.slot;
    const maxCd = this.getGeneralMaxCd(s.general);
    const refundedCd = Math.max(2.5, maxCd * (1 - s.cdRefundPct));
    slot.sallyStatus = 'cooling';
    slot.maxSallyCd = maxCd;
    slot.sallyCd = refundedCd;

    this.emit('sfx', { name: 'triumph' });
    this.addShockwave(this.viewW / 2, this.wallY, 85, '#ffd86b', 4, 0.35);

    let healed = 0;
    let bonusChests = 0;
    const greedStacks = this.getSallyStacks('sally_greed');
    if (greedStacks > 0) {
      healed = st.maxWallHp * 0.08 * greedStacks;
      st.wallHp = Math.min(st.maxWallHp, st.wallHp + healed);
      for (let i = 0; i < s.carriedChests; i++) {
        if (Math.random() < 0.35 * greedStacks) bonusChests += 1;
      }
    }

    const totalChests = s.carriedChests + bonusChests;
    st.chestsCollected += totalChests;

    this.emit('triumph', {
      generalName: s.general.name,
      kills: s.tripKills,
      chests: totalChests,
      healed,
      refundPct: Math.round(s.cdRefundPct * 100),
    });

    for (let i = 0; i < totalChests; i++) {
      const label =
        bonusChests > 0 && i >= s.carriedChests
          ? '凯旋修城 · 额外锦囊！'
          : `${s.general.name}凯旋 · 战利品锦囊`;
      this.queueUpgrade(label, true);
    }
  }

  // ================= Enemy General Telegraphing & Cast Execution =================

  updateEnemyGeneralCast(e, dt) {
    const st = this.state;
    if (!e.isEnemyGeneral || !e.castType) return;

    if (e.castState === 'broken') {
      if (e.stunTimer <= 0) e.castState = 'idle';
      return;
    }

    if (e.castState === 'charging') {
      // Vanguard high-speed ramming charge straight down to gate!
      e.y += 195 * dt;
      if (Math.random() < dt * 18) {
        this.spawnParticles(e.x, e.y - 8, '#ff6b42', 2, 45, 3.2);
      }
      if (e.y >= this.wallY - e.radius - 16) {
        e.castState = 'idle';
        e.castCd = e.castInterval;
        e.y = Math.max(80, this.wallY - 105); // Bounce back after impact
        this.damageWall(255, true, e.x);
      }
      return;
    }

    if (e.castState === 'telegraph') {
      e.castTimer -= dt;
      if (e.castTimer <= 0) {
        this.executeEnemyGeneralSkill(e);
      }
      return;
    }

    // Idle state: start telegraphing once on battlefield
    if (e.y >= 88) {
      e.castCd -= dt;
      if (e.castCd <= 0) {
        e.castState = 'telegraph';
        e.castTimer = e.castTelegraphMax;
        this.emit('sfx', { name: 'enemyCastWarn' });
        const counterGen = GENERALS.find((g) => g.id === e.counterGeneralId);
        this.emit('alert', {
          text: `⚠ ${e.name}蓄力【${e.castName}】！拍【${counterGen ? counterGen.name : '主将'}】破招！`,
          urgent: true,
          duration: 3.3,
        });
      }
    }
  }

  executeEnemyGeneralSkill(e) {
    const st = this.state;
    e.castTimer = 0;

    if (e.castType === 'charge') {
      e.castState = 'charging';
      this.addFloatText(e.x, e.y - 26, '🔥 裂门冲锋！', '#ff5242', 15, -40);
      return;
    }

    e.castState = 'idle';
    e.castCd = e.castInterval;

    if (e.castType === 'ritual') {
      this.addShockwave(e.x, e.y, 210, '#c084fc', 5, 0.55);
      this.addFloatText(e.x, e.y - 24, '💜 妖风回春！', '#d8b4fe', 15, -45);
      for (const ally of st.enemies) {
        if (!ally.dead) {
          ally.hp = Math.min(ally.maxHp, ally.hp + ally.maxHp * 0.35);
          ally.hasteTimer = 6.0;
        }
      }
      this.damageWall(125, true, e.x);
    } else if (e.castType === 'shield') {
      this.addShockwave(e.x, e.y, 200, '#60a5fa', 5, 0.5);
      this.addFloatText(e.x, e.y - 24, '🛡 八门金锁盾！', '#93c5fd', 15, -45);
      for (const ally of st.enemies) {
        if (!ally.dead && dist(ally.x, ally.y, e.x, e.y) <= 225) {
          const bonus = ally.isEnemyGeneral
            ? Math.round(ally.maxHp * 0.3)
            : Math.round(ally.maxHp * 0.58);
          ally.shieldHp = Math.min(bonus * 1.4, ally.shieldHp + bonus);
          ally.maxShieldHp = Math.max(ally.maxShieldHp, ally.shieldHp);
          ally.hasteTimer = Math.max(ally.hasteTimer, 4.5);
        }
      }
    } else if (e.castType === 'horde') {
      this.addShockwave(e.x, e.y, 175, '#f59e0b', 5, 0.5);
      this.addFloatText(e.x, e.y - 28, '📯 死士总攻！', '#ffd25a', 16, -48);
      for (let i = 0; i < 4; i++) {
        const mob = this.spawnEnemy('footman', clamp(e.x + rand(-95, 95), 32, this.viewW - 32), e.y + rand(8, 28));
        if (mob) mob.hasteTimer = 5.5;
      }
      for (let i = 0; i < 4; i++) {
        const mob = this.spawnEnemy('climber', clamp(e.x + rand(-105, 105), 32, this.viewW - 32), e.y + rand(4, 22));
        if (mob) mob.hasteTimer = 5.5;
      }
      for (let i = 0; i < 2; i++) {
        const mob = this.spawnEnemy('shield', clamp(e.x + rand(-65, 65), 32, this.viewW - 32), e.y + rand(12, 30));
        if (mob) mob.hasteTimer = 5.0;
      }
      this.damageWall(145, true, e.x);
    }
  }

  // ================= Roguelike Choices ("请将登城" + Upgrades + Lv.3 Branches) =================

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

    for (const slot of st.roster) {
      const g = slot.general;
      const def = SIEGE_SKILLS[slot.skillId];

      if (!slot.unlocked) {
        // Recruit new General onto the wall ("请将登城") — immediately unlocks garrison skill + Ready Sally!
        const synCallout = this.getPotentialSynergyLabel(slot.skillId);
        pool.push({
          kind: 'recruit_general',
          generalId: g.id,
          id: slot.skillId,
          icon: g.icon,
          title: `请将登城【${g.name}】`,
          tag: `破招:${g.counterLabel}`,
          tagClass: 'evo',
          desc: def.levelDesc[0],
          syn: synCallout || `独立CD出征 · ${g.roleTag}`,
          weight: st.level <= 4 ? 3.2 : 2.6,
        });
      } else if (slot.skillLevel === 2 && def.branches) {
        for (const br of Object.values(def.branches)) {
          pool.push({
            kind: 'siege_branch',
            generalId: g.id,
            id: slot.skillId,
            branchId: br.id,
            icon: br.icon,
            title: `${g.name}·${br.name} (Lv.3)`,
            tag: '分支进化',
            tagClass: 'evo',
            desc: br.desc,
            syn: def.synergyDesc,
            weight: 2.0,
          });
        }
      } else if (slot.skillLevel < def.maxLevel) {
        const nextLv = slot.skillLevel + 1;
        const isEvo = nextLv === def.maxLevel;
        const earlyArrowBoost = slot.skillId === 'arrows' && slot.skillLevel === 1 ? 3.0 : 1.65;
        pool.push({
          kind: 'siege_up',
          generalId: g.id,
          id: slot.skillId,
          icon: def.icon,
          title: isEvo ? `${g.name}超武【${def.evoName}】` : `${g.name}·${def.name} Lv.${nextLv}`,
          tag: isEvo ? '超武进化' : '驻城强化',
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
          tag: '四将共享',
          tagClass: 'sally',
          desc: su.desc,
          syn: su.synergyDesc,
          weight: isChest ? 1.75 : 1.05,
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
          desc: '恢复 25% 城墙耐久，并立即重置全体主将出征冷却！',
          syn: '全军再战！',
          weight: 1,
        },
        {
          kind: 'instant_sally',
          id: 'refresh',
          icon: '⚔️',
          title: '三军振奋',
          tag: '战术补给',
          tagClass: 'sally',
          desc: '立即重置全体主将冷却，四将攻击力永久 +18%！',
          syn: '全军齐出！',
          weight: 1,
        }
      );
    }

    const chosen = [];
    const temp = [...pool];

    // First level-up (Lv.2): guarantee at least 1 recruit option + Lv.2 arrows option for crisp flow!
    if (st.level === 2) {
      const arrowUp = temp.findIndex((i) => i.kind === 'siege_up' && i.id === 'arrows');
      if (arrowUp !== -1) chosen.push(temp.splice(arrowUp, 1)[0]);
      // Prefer recruiting the stage's early counter general (e.g. Zhang Fei in Stage 1, Zhou Yu in Stage 2)
      const preferId = st.stage.index === 2 ? 'zhouyu' : 'zhangfei';
      const recIdx = temp.findIndex((i) => i.kind === 'recruit_general' && i.generalId === preferId);
      if (recIdx !== -1) chosen.push(temp.splice(recIdx, 1)[0]);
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

    if (opt.kind === 'recruit_general') {
      const slot = this.getSlot(opt.generalId);
      if (slot && !slot.unlocked) {
        slot.unlocked = true;
        slot.skillLevel = 1;
        slot.garrisonCd = 0.35;
        slot.sallyStatus = 'ready'; // Immediately ready to sally & parry!
        slot.sallyCd = 0;
        slot.maxSallyCd = this.getGeneralMaxCd(slot.general);
        this.emit('alert', {
          text: `⚑ ${slot.general.name}登城就位！点击令旗即可独立出征【${slot.general.counterLabel}】！`,
          urgent: false,
          duration: 3.6,
        });
        this.recomputeSynergies();
      }
    } else if (opt.kind === 'siege_branch') {
      const slot = this.getSlot(opt.generalId);
      if (slot) {
        slot.skillLevel = 3;
        slot.branch = opt.branchId;
        slot.garrisonCd = Math.min(slot.garrisonCd, 0.25);
      }
    } else if (opt.kind === 'siege_up') {
      const slot = this.getSlot(opt.generalId);
      if (slot) {
        slot.skillLevel = Math.min(SIEGE_SKILLS[slot.skillId].maxLevel, slot.skillLevel + 1);
        slot.garrisonCd = Math.min(slot.garrisonCd, 0.25);
      }
    } else if (opt.kind === 'sally_up') {
      st.sallyUpgrades[opt.id] = (st.sallyUpgrades[opt.id] || 0) + 1;
      for (const slot of st.roster) {
        if (slot.unlocked) {
          slot.maxSallyCd = this.getGeneralMaxCd(slot.general);
          if (slot.sallyStatus === 'cooling') {
            slot.sallyCd = Math.min(slot.sallyCd, slot.maxSallyCd);
          }
        }
      }
    } else if (opt.kind === 'wall_heal') {
      st.wallHp = Math.min(st.maxWallHp, st.wallHp + st.maxWallHp * 0.25);
      for (const slot of st.roster) {
        if (slot.unlocked && slot.sallyStatus === 'cooling') {
          slot.sallyCd = 0;
          slot.sallyStatus = 'ready';
        }
      }
    } else if (opt.kind === 'instant_sally') {
      for (const slot of st.roster) {
        slot.general.baseDamage = Math.round(slot.general.baseDamage * 1.18);
        if (slot.unlocked && slot.sallyStatus === 'cooling') {
          slot.sallyCd = 0;
          slot.sallyStatus = 'ready';
        }
      }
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

    // Brief tactile hitstop freeze-frame on counter-parry!
    if (st.hitstop > 0) {
      st.hitstop = Math.max(0, st.hitstop - dt);
      if (st.shake > 0) st.shake = Math.max(0, st.shake - dt * 20);
      return;
    }

    st.time += dt;
    if (st.shake > 0) st.shake = Math.max(0, st.shake - dt * 28);
    if (st.wallFlash > 0) st.wallFlash = Math.max(0, st.wallFlash - dt * 3);

    const wantDusk = st.bossSpawned || st.stage.theme === 'ember' ? (st.bossSpawned ? 1 : 0.32) : 0;
    st.duskAlpha += (wantDusk - st.duskAlpha) * Math.min(1, dt * 1.2);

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

    st.spawnTimer -= dt;
    if (st.spawnTimer <= 0) {
      const progress = clamp(st.time / STAGE_DURATION, 0, 1);
      if (st.time < 22) {
        st.spawnTimer = 1.9;
        this.spawnEnemy(st.stage.id === 'stage_3' && Math.random() < 0.35 ? 'climber' : 'footman');
      } else {
        st.spawnTimer = Math.max(0.52, 1.5 - progress * 0.94);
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

    this.updateGarrisonWeapons(dt);
    this.updateAllSallies(dt);
    this.updateProjectiles(dt);
    this.updateEnemies(dt);
    this.updateChests(dt);
    this.updateEffects(dt);

    // Hold-the-city victory fallback if survived full duration and boss is down
    if (st.mode === 'playing' && st.time >= STAGE_DURATION + 45 && (!st.bossRef || st.bossRef.dead)) {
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
      if (e.hasteTimer > 0) e.hasteTimer = Math.max(0, e.hasteTimer - dt);
      if (e.slowTimer > 0) {
        e.slowTimer = Math.max(0, e.slowTimer - dt);
        if (e.slowTimer <= 0) e.slowStrength = 0.52;
      }
      if (e.armorBreak > 0) e.armorBreak = Math.max(0, e.armorBreak - dt);
      if (e.ramSlamRecoil > 0) e.ramSlamRecoil = Math.max(0, e.ramSlamRecoil - dt * 4);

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

      // Enemy General Cast Logic
      if (e.isEnemyGeneral) {
        this.updateEnemyGeneralCast(e, dt);
        if (st.mode !== 'playing') return;
        if (e.castState === 'telegraph' || e.castState === 'charging') continue;
      }

      const spdFactor = (e.slowTimer > 0 ? e.slowStrength : 1) * (e.hasteTimer > 0 ? 1.38 : 1);

      if (e.isSupply) {
        e.x += e.vx * spdFactor * dt;
        e.y += e.vy * spdFactor * dt;
        if (e.x < -44 || e.x > this.viewW + 44) {
          if (st.focusTarget === e) st.focusTarget = null;
          st.enemies.splice(i, 1);
        }
        continue;
      }

      // Backline Strategist stops in upper third to cast rituals
      if (e.castType === 'ritual' && e.stopY && e.y >= e.stopY) {
        continue;
      }

      const stopLine = this.wallY - e.radius - 16;
      if (e.y < stopLine) {
        e.y = Math.min(stopLine, e.y + e.baseSpeed * spdFactor * dt);
        const gatePull = (this.viewW / 2 - e.x) * 0.07 * dt;
        e.x = clamp(e.x + gatePull, 24, this.viewW - 24);
      } else {
        if (e.isClimber) {
          e.climbing = true;
          if (e.climbProgress < 1) {
            e.climbProgress = Math.min(1, e.climbProgress + dt * 0.34 * spdFactor);
          } else {
            this.damageWall(e.wallDps * dt, false, e.x);
          }
        } else if (e.ramSlamDmg > 0) {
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
    if (st.activeSallies.some((s) => s.status === 'burst' || s.status === 'active')) return 'sally';
    if (st.bossSpawned || st.wallHp / st.maxWallHp < 0.4) return 'crisis';
    if (this.getCounterOpportunities().size > 0) return 'crisis';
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
