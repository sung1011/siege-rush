import {
  GENERALS,
  MAX_ACTIVE_SALLIES,
  META_UPGRADES,
  SIEGE_SKILLS,
  STAGES,
  SYNERGIES,
} from './config.js';
import { sfx } from './audio.js';
import { BattleRenderer } from './renderer.js';
import { clamp, SiegeEngine } from './engine.js';
import { buyMetaUpgrade, loadMeta, recordRunReward } from './meta.js';

const dom = {
  canvas: document.getElementById('battle-canvas'),
  hudStageTag: document.getElementById('hud-stage-tag'),
  hudTimer: document.getElementById('hud-timer'),
  hudPhase: document.getElementById('hud-phase'),
  hudWallText: document.getElementById('hud-wall-text'),
  hudWallFill: document.getElementById('hud-wall-fill'),
  hudLevel: document.getElementById('hud-level'),
  hudXpFill: document.getElementById('hud-xp-fill'),
  hudKills: document.getElementById('hud-kills'),
  hudParries: document.getElementById('hud-parries'),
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
  heroBanner: document.getElementById('hero-banner'),
  heroBannerIcon: document.getElementById('hero-banner-icon'),
  heroBannerName: document.getElementById('hero-banner-name'),
  heroBannerCry: document.getElementById('hero-banner-cry'),
  counterBanner: document.getElementById('counter-banner'),
  counterBannerTitle: document.getElementById('counter-banner-title'),
  counterBannerDetail: document.getElementById('counter-banner-detail'),
  streakBadge: document.getElementById('streak-badge'),
  streakLabel: document.getElementById('streak-label'),
  streakCount: document.getElementById('streak-count'),
  triumphToast: document.getElementById('triumph-toast'),
  triumphTitle: document.getElementById('triumph-title'),
  triumphDetail: document.getElementById('triumph-detail'),
  synergyBar: document.getElementById('synergy-bar'),
  fieldSlotsPill: document.getElementById('field-slots-pill'),
  sallyGuide: document.getElementById('sally-guide'),
  generalDock: document.getElementById('general-dock'),
  modalStart: document.getElementById('modal-start'),
  metaMeritDisplay: document.getElementById('meta-merit-display'),
  tabCampaign: document.getElementById('tab-campaign'),
  tabCamp: document.getElementById('tab-camp'),
  panelCampaign: document.getElementById('panel-campaign'),
  panelCamp: document.getElementById('panel-camp'),
  stageGrid: document.getElementById('stage-grid'),
  stageIntelText: document.getElementById('stage-intel-text'),
  rosterMatrix: document.getElementById('roster-matrix'),
  metaUpgradeList: document.getElementById('meta-upgrade-list'),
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
  resultMeritGain: document.getElementById('result-merit-gain'),
  resultUnlockNote: document.getElementById('result-unlock-note'),
  resultStats: document.getElementById('result-stats'),
  resultSparkline: document.getElementById('result-sparkline'),
  btnCopyDiag: document.getElementById('btn-copy-diag'),
  resultBuild: document.getElementById('result-build'),
  btnPlayAgain: document.getElementById('btn-play-again'),
  btnChangeGeneral: document.getElementById('btn-change-general'),
};

const renderer = new BattleRenderer(dom.canvas);
let meta = loadMeta();
let selectedStageId = STAGES[0].id;
let engine = null;
let viewW = 420;
let viewH = 640;
let wallY = 566;
let lastFrameTime = 0;

// Transient UI timers
let alertTimer = 0;
let heroBannerTimer = 0;
let counterBannerTimer = 0;
let triumphTimer = 0;
let upgradeOpenAt = 0;
let lastDiagString = '';
let dockCardEls = [];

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
  if (engine) engine.setViewport(viewW, viewH, wallY);
}

// ================= Start Menu: Stages, 4-General Counter Matrix & Meta Camp =================

function renderStartMenu() {
  dom.metaMeritDisplay.textContent = String(meta.merit);
  renderStagePicker();
  renderRosterMatrix();
  renderMetaCamp();
}

function renderStagePicker() {
  dom.stageGrid.innerHTML = '';
  const activeStage = STAGES.find((s) => s.id === selectedStageId) || STAGES[0];
  dom.stageIntelText.textContent = activeStage.intel;
  renderer.setStageTheme(activeStage.theme);

  for (const st of STAGES) {
    const unlocked = st.index <= meta.unlockedStages;
    const best = meta.bestByStage[st.id];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `stage-btn ${st.id === selectedStageId ? 'selected' : ''} ${unlocked ? '' : 'locked'}`;
    btn.disabled = !unlocked;
    btn.innerHTML = `
      <span class="stage-num">第 ${st.index} 战</span>
      <span class="stage-name">${st.shortName}</span>
      <span class="stage-status">${
        !unlocked ? '🔒 通关前序' : best && best.cleared ? '✓ 已破关' : `战功×${st.meritMult}`
      }</span>
    `;
    btn.addEventListener('click', () => {
      sfx.unlock();
      selectedStageId = st.id;
      renderStagePicker();
    });
    dom.stageGrid.appendChild(btn);
  }
}

function renderRosterMatrix() {
  dom.rosterMatrix.innerHTML = '';
  for (const g of GENERALS) {
    const skill = SIEGE_SKILLS[g.skillId];
    const isStarter = g.slotIndex === 0;
    const card = document.createElement('div');
    card.className = `roster-item ${isStarter ? 'is-starter' : ''}`;
    card.innerHTML = `
      <div class="roster-avatar" style="background:${g.color}">${g.icon}</div>
      <div class="roster-meta">
        <div class="roster-head">
          <strong>${g.name}</strong>
          <span class="roster-badge ${isStarter ? 'starter' : ''}">${isStarter ? '开局首发' : '局内请将'}</span>
        </div>
        <div class="roster-skill">${skill.icon} ${skill.name}</div>
        <div class="roster-counter">⚡ 破招：${g.counterLabel}</div>
      </div>
    `;
    dom.rosterMatrix.appendChild(card);
  }
}

function renderMetaCamp() {
  dom.metaUpgradeList.innerHTML = '';
  for (const m of META_UPGRADES) {
    const lv = meta.upgrades[m.id] || 0;
    const isMax = lv >= m.maxLevel;
    const cost = isMax ? 0 : m.costs[lv];
    const row = document.createElement('div');
    row.className = 'meta-item';
    row.innerHTML = `
      <div class="meta-icon">${m.icon}</div>
      <div class="meta-info">
        <div class="meta-title-row">
          <strong>${m.name}</strong>
          <span class="meta-lv">Lv.${lv}/${m.maxLevel}</span>
        </div>
        <div class="meta-desc">${isMax ? m.effectDesc(lv) : m.nextDesc(lv)}</div>
      </div>
      <button class="meta-buy-btn" type="button" ${isMax || meta.merit < cost ? 'disabled' : ''}>
        ${isMax ? '已满级' : `🏅 ${cost}`}
      </button>
    `;
    row.querySelector('.meta-buy-btn').addEventListener('click', () => {
      sfx.unlock();
      if (buyMetaUpgrade(meta, m.id)) {
        sfx.levelUp();
        renderStartMenu();
      }
    });
    dom.metaUpgradeList.appendChild(row);
  }
}

// ================= Battle Overlays =================

function showAlert(text, urgent = false, duration = 4.0) {
  dom.alertText.textContent = text;
  dom.alertIcon.textContent = urgent ? '⚠' : '⚑';
  dom.alertBanner.classList.toggle('urgent', urgent);
  dom.alertBanner.classList.remove('hidden');
  alertTimer = duration;
}

function showHeroBanner(general, isDual = false) {
  dom.heroBannerIcon.textContent = general.icon;
  dom.heroBannerName.textContent = isDual
    ? `${general.name} · 双将合击！`
    : `${general.name} · ${general.title}`;
  dom.heroBannerCry.textContent = isDual ? '双将同阵 · 攻击 +25%！' : general.battleCry;
  dom.heroBanner.classList.remove('hidden');
  heroBannerTimer = 1.05;
}

function showCounterBanner(general, enemyName, castName) {
  dom.counterBannerTitle.textContent = `奇谋破招 · ${general.counterLabel}！`;
  dom.counterBannerDetail.textContent = `${general.name}打断 ${enemyName}【${castName}】· 爆金箱返冷却！`;
  dom.counterBanner.classList.remove('hidden');
  counterBannerTimer = 1.45;
}

function showTriumphToast(generalName, kills, chests, healed, refundPct) {
  dom.triumphTitle.textContent = `${generalName} 凯旋回城！`;
  const parts = [`斩敌 ${kills}`];
  if (chests > 0) parts.push(`夺宝 ×${chests}`);
  if (refundPct > 0) parts.push(`返CD ${refundPct}%`);
  if (healed > 0) parts.push(`修城 +${Math.round(healed)}`);
  dom.triumphDetail.textContent = parts.join(' · ');
  dom.triumphToast.classList.remove('hidden');
  triumphTimer = 2.4;
}

// ================= Unified 4-General Command Dock =================

function buildGeneralDockUI() {
  if (!engine) return;
  dom.generalDock.innerHTML = '';
  dockCardEls = [];

  engine.state.roster.forEach((slot, idx) => {
    const g = slot.general;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gen-cmd-card locked';
    btn.dataset.generalId = g.id;
    btn.innerHTML = `
      <div class="gen-cd-veil" style="height:0%"></div>
      <div class="gen-card-accent" style="background:${g.color}"></div>
      <span class="gen-counter-flag hidden">⚡ 破招!</span>
      <div class="gen-card-top">
        <span class="gen-key-hint">${idx + 1}</span>
        <span class="gen-lv-tag">未登城</span>
      </div>
      <div class="gen-avatar-badge" style="background:${g.color}">${g.icon}</div>
      <div class="gen-name-row">
        <span class="gen-name">${g.name}</span>
      </div>
      <div class="gen-skill-sub">${g.roleTag}</div>
      <div class="gen-action-pill state-locked">待请登城</div>
    `;
    btn.addEventListener('click', () => {
      if (!engine || engine.state.mode !== 'playing') return;
      sfx.unlock();
      engine.triggerGeneralSally(g.id);
    });
    dom.generalDock.appendChild(btn);
    dockCardEls.push(btn);
  });

  renderSynergyStrip();
}

function renderSynergyStrip() {
  if (!engine) return;
  const st = engine.state;
  if (st.activeSynergies.length > 0) {
    dom.synergyBar.innerHTML = st.activeSynergies
      .map((id) => {
        const syn = SYNERGIES.find((x) => x.id === id);
        return syn ? `<span class="syn-pill" title="${syn.desc}">${syn.icon} ${syn.name}</span>` : '';
      })
      .join('');
  } else {
    dom.synergyBar.innerHTML = '<span class="dock-tip-pill">点击亮牌出征破招 · 出征中点地转火</span>';
  }
}

function updateHudUI() {
  if (!engine) return;
  const st = engine.state;

  dom.hudStageTag.textContent = st.stage.shortName.slice(0, 2);
  dom.hudTimer.textContent = formatTime(st.time);
  dom.hudPhase.textContent = st.phaseLabel;

  const hpPct = clamp((st.wallHp / st.maxWallHp) * 100, 0, 100);
  dom.hudWallText.textContent = `${Math.ceil(st.wallHp)} / ${st.maxWallHp}`;
  dom.hudWallFill.style.width = `${hpPct}%`;
  dom.hudWallFill.classList.toggle('danger', hpPct < 38);

  dom.hudLevel.textContent = `Lv.${st.level}`;
  dom.hudXpFill.style.width = `${clamp((st.xp / st.xpNeeded) * 100, 0, 100)}%`;
  dom.hudKills.textContent = `⚔ ${st.kills}`;
  dom.hudParries.textContent = `⚡ ${st.parries}`;
  dom.hudChests.textContent = `💎 ${st.chestsCollected}`;

  if (st.bossRef && !st.bossRef.dead) {
    const b = st.bossRef;
    const pct = clamp((b.hp / b.maxHp) * 100, 0, 100);
    dom.bossBar.classList.remove('hidden');
    dom.bossName.textContent = b.name;
    dom.bossHpText.textContent = `${Math.ceil(pct)}%`;
    dom.bossHpFill.style.width = `${pct}%`;
  } else {
    dom.bossBar.classList.add('hidden');
  }

  // Max trip kill streak across active generals
  let bestTrip = 0;
  for (const s of st.activeSallies) bestTrip = Math.max(bestTrip, s.tripKills);
  if (st.activeSallies.length > 0 && bestTrip >= 3) {
    dom.streakBadge.classList.remove('hidden');
    dom.streakLabel.textContent = bestTrip >= 14 ? '无双' : bestTrip >= 8 ? '破阵' : '连斩';
    dom.streakCount.textContent = `×${bestTrip}`;
  } else {
    dom.streakBadge.classList.add('hidden');
  }

  // Field occupancy badge (0/2, 1/2, or Dual-General Synergy 2/2!)
  const activeCount = st.activeSallies.length;
  dom.fieldSlotsPill.classList.toggle('dual-active', activeCount >= 2);
  dom.fieldSlotsPill.textContent =
    activeCount >= 2 ? '🔥 双将合击 +25%' : `阵前 ${activeCount}/${MAX_ACTIVE_SALLIES}`;

  // First-time guide bubble over Zhang Liao when first chest/supply arrives
  const zhangSlot = st.roster[0];
  const showFirstGuide =
    !st.hasUsedSallyOnce &&
    zhangSlot.sallyStatus === 'ready' &&
    (st.chests.length > 0 || st.time >= 16);
  dom.sallyGuide.classList.toggle('hidden', !showFirstGuide);

  // Update each of the 4 Unified General Command Cards
  const counterOpps = engine.getCounterOpportunities();
  const hasChest = st.chests.length > 0;
  const fieldFull = activeCount >= MAX_ACTIVE_SALLIES;

  st.roster.forEach((slot, idx) => {
    const el = dockCardEls[idx];
    if (!el) return;
    const g = slot.general;
    const def = SIEGE_SKILLS[slot.skillId];
    const veil = el.querySelector('.gen-cd-veil');
    const lvTag = el.querySelector('.gen-lv-tag');
    const subEl = el.querySelector('.gen-skill-sub');
    const pill = el.querySelector('.gen-action-pill');
    const flag = el.querySelector('.gen-counter-flag');

    el.classList.remove(
      'locked',
      'cooling',
      'ready',
      'loot-ready',
      'counter-alert',
      'has-counter-flag',
      'active-out',
      'field-full',
      'firing'
    );

    if (!slot.unlocked) {
      el.disabled = true;
      el.classList.add('locked');
      veil.style.height = '0%';
      lvTag.textContent = '未登城';
      lvTag.classList.remove('evo');
      subEl.textContent = g.roleTag;
      pill.className = 'gen-action-pill state-locked';
      pill.textContent = '待请登城';
      flag.classList.add('hidden');
      return;
    }

    const evolved = slot.skillLevel >= def.maxLevel;
    const br = slot.branch && def.branches ? def.branches[slot.branch] : null;
    lvTag.textContent = evolved ? '超武' : `Lv.${slot.skillLevel}`;
    lvTag.classList.toggle('evo', evolved);
    subEl.textContent = evolved ? def.evoName : br ? br.name : `${def.icon}${def.name}`;
    el.classList.toggle('firing', slot.fireFlash > 0);

    const hasCounterOpp = counterOpps.has(g.id);

    if (slot.sallyStatus === 'active') {
      const s = st.activeSallies.find((x) => x.generalId === g.id);
      el.disabled = true;
      el.classList.add('active-out');
      const ratio = s && s.status !== 'retreat' ? clamp(s.phaseTimer / s.stayMax, 0, 1) : 0;
      veil.style.height = `${ratio * 100}%`;
      flag.classList.add('hidden');
      pill.className = 'gen-action-pill state-active';
      if (s && s.status === 'retreat') {
        pill.textContent = s.carriedChests > 0 ? `凯旋 💎×${s.carriedChests}` : '凯旋回城';
      } else {
        const rem = s ? Math.max(0, s.phaseTimer).toFixed(1) : '0.0';
        pill.textContent = s && s.carriedChests > 0 ? `💎×${s.carriedChests} ${rem}s` : `破阵 ${rem}s`;
      }
    } else if (slot.sallyStatus === 'cooling') {
      el.disabled = true;
      el.classList.add('cooling');
      const readyPct = clamp((1 - slot.sallyCd / Math.max(0.1, slot.maxSallyCd)) * 100, 0, 100);
      veil.style.height = `${readyPct}%`;
      flag.classList.toggle('hidden', !hasCounterOpp);
      if (hasCounterOpp) {
        el.classList.add('has-counter-flag');
        flag.textContent = '破招冷却';
      }
      pill.className = 'gen-action-pill state-cool';
      pill.textContent = `⏳ ${Math.ceil(slot.sallyCd)}s`;
    } else if (fieldFull) {
      el.disabled = true;
      el.classList.add('ready', 'field-full');
      veil.style.height = '100%';
      flag.classList.add('hidden');
      pill.className = 'gen-action-pill state-full';
      pill.textContent = '阵前已满';
    } else {
      el.disabled = false;
      el.classList.add('ready');
      veil.style.height = '0%';
      if (hasCounterOpp) {
        el.classList.add('counter-alert', 'has-counter-flag');
        flag.classList.remove('hidden');
        flag.textContent = '⚡ 破招!';
        pill.className = 'gen-action-pill state-counter';
        pill.textContent = `⚡ ${g.counterLabel}`;
      } else if (hasChest && g.id === 'zhangliao') {
        el.classList.add('loot-ready');
        flag.classList.add('hidden');
        pill.className = 'gen-action-pill state-loot';
        pill.textContent = `💎 抢宝×${st.chests.length}`;
      } else {
        flag.classList.add('hidden');
        pill.className = 'gen-action-pill state-ready';
        pill.textContent = hasChest ? '⚔ 出征抢宝' : '⚔ 出征';
      }
    }
  });
}

// ================= Upgrade Modal & Result Modal =================

function renderUpgradeCards(choices) {
  dom.upgradeCards.innerHTML = '';
  choices.forEach((opt, idx) => {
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
      if (performance.now() - upgradeOpenAt < 280) return;
      engine.applyUpgradeChoice(idx);
    });
    dom.upgradeCards.appendChild(btn);
  });
}

function renderFlowSparkline(telemetry) {
  if (!telemetry || telemetry.length < 2) {
    dom.resultSparkline.innerHTML = '';
    return;
  }
  const W = 280;
  const H = 54;
  const maxT = Math.max(15, telemetry[telemetry.length - 1].t);
  const pts = telemetry
    .map((pt) => {
      const x = (pt.t / maxT) * (W - 10) + 5;
      const y = H - 6 - (pt.wallPct / 100) * (H - 14);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const fillPts = `5,${H - 6} ${pts} ${W - 5},${H - 6}`;

  dom.resultSparkline.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="城防耐久变化曲线">
      <line x1="5" y1="${H - 6}" x2="${W - 5}" y2="${H - 6}" stroke="rgba(90,64,36,0.3)" stroke-width="1" />
      <line x1="5" y1="${H / 2}" x2="${W - 5}" y2="${H / 2}" stroke="rgba(90,64,36,0.18)" stroke-dasharray="3 3" stroke-width="1" />
      <polygon points="${fillPts}" fill="rgba(43, 138, 87, 0.22)" />
      <polyline points="${pts}" fill="none" stroke="#2b8a57" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  `;
}

function showResultModal(victory) {
  sfx.stopBgm();
  const st = engine.state;
  const reward = recordRunReward(meta, {
    stage: st.stage,
    victory,
    kills: st.kills,
    chests: st.chestsCollected,
    parries: st.parries,
    time: st.time,
  });

  dom.modalUpgrade.classList.add('hidden');
  dom.modalPause.classList.add('hidden');

  const recruited = st.roster.filter((r) => r.unlocked).length;
  dom.resultSeal.textContent = victory ? `${st.stage.shortName} · 守城告捷` : `${st.stage.shortName} · 城防失守`;
  dom.resultTitle.textContent = victory ? '孤城大捷！' : '城防失守';
  dom.resultSubtitle.textContent = victory
    ? `成功守住孤城！共触发 ${st.parries} 次奇谋破招，最低城防 ${Math.round(st.metrics.minWallPct)}%！`
    : `坚守至 ${formatTime(st.time)}（奇谋破招 ${st.parries} 次），用战功整备军营后再战！`;

  dom.resultMeritGain.textContent = `+${reward.earnedMerit}`;
  if (reward.unlockedNextStage) {
    dom.resultUnlockNote.textContent = `🎉 解锁第 ${meta.unlockedStages} 战！`;
    dom.resultUnlockNote.classList.remove('hidden');
  } else {
    dom.resultUnlockNote.classList.add('hidden');
  }

  dom.resultStats.innerHTML = `
    <div class="stat-box"><span>坚守时长</span><strong>${formatTime(st.time)}</strong></div>
    <div class="stat-box"><span>奇谋破招 / 出征</span><strong>⚡${st.parries} · ${st.salliesLaunched}次</strong></div>
    <div class="stat-box"><span>累计斩敌 / 连斩</span><strong>${st.kills} · ×${st.metrics.maxStreak}</strong></div>
    <div class="stat-box"><span>请将 / 夺宝 / 羁绊</span><strong>${recruited}/4 · 💎${st.chestsCollected} · ★${st.activeSynergies.length}</strong></div>
  `;

  renderFlowSparkline(st.telemetry);

  const hpTrace = st.telemetry.map((p) => `${p.t}s:${p.wallPct}%`).join(' → ');
  lastDiagString = `[孤城破阵 V1.0 战报] ${st.stage.shortName} | ${
    victory ? '胜' : '败'
  } ${formatTime(st.time)} | 请将:${recruited}/4 | 破招:${st.parries}次 | Lv.${st.level} | 斩敌:${
    st.kills
  } | 夺宝:${st.chestsCollected} | 首升:${st.metrics.firstLevelTime ?? '-'}s | 最低城防:${Math.round(
    st.metrics.minWallPct
  )}% | 曲线:${hpTrace}`;

  dom.btnCopyDiag.textContent = '复制战报诊断';
  dom.resultBuild.innerHTML = '';
  for (const slot of st.roster) {
    if (!slot.unlocked) continue;
    const def = SIEGE_SKILLS[slot.skillId];
    const br = slot.branch && def.branches ? def.branches[slot.branch] : null;
    const pill = document.createElement('span');
    pill.className = 'build-pill';
    pill.textContent = `${slot.general.icon}${slot.general.name}·${
      slot.skillLevel >= 5 ? def.evoName : br ? `${br.name} Lv.${slot.skillLevel}` : `${def.name} Lv.${slot.skillLevel}`
    }`;
    dom.resultBuild.appendChild(pill);
  }

  dom.modalResult.classList.remove('hidden');
}

// ================= Engine Event Bridge =================

function handleEngineEvent(type, payload) {
  if (type === 'sfx') {
    if (typeof sfx[payload.name] === 'function') sfx[payload.name]();
  } else if (type === 'alert') {
    showAlert(payload.text, payload.urgent, payload.duration);
  } else if (type === 'heroBanner') {
    showHeroBanner(payload.general, payload.isDual);
  } else if (type === 'counterBanner') {
    showCounterBanner(payload.general, payload.enemyName, payload.castName);
  } else if (type === 'triumph') {
    showTriumphToast(
      payload.generalName,
      payload.kills,
      payload.chests,
      payload.healed,
      payload.refundPct
    );
  } else if (type === 'slotsChanged' || type === 'synergyActivated') {
    renderSynergyStrip();
    updateHudUI();
  } else if (type === 'upgradeOpened') {
    upgradeOpenAt = performance.now();
    dom.upgradeSourceTag.textContent = payload.sourceLabel;
    dom.upgradeTitle.textContent = payload.isChest ? '开启战利品锦囊' : '军功晋升 · 择一军策';
    dom.rerollCount.textContent = String(engine.state.rerollsLeft);
    dom.btnReroll.disabled = engine.state.rerollsLeft <= 0;
    if (payload.remaining > 0) {
      dom.upgradeQueueNote.textContent = `还有 ${payload.remaining} 份晋升/锦囊待开启`;
      dom.upgradeQueueNote.classList.remove('hidden');
    } else {
      dom.upgradeQueueNote.classList.add('hidden');
    }
    renderUpgradeCards(payload.choices);
    dom.modalUpgrade.classList.remove('hidden');
  } else if (type === 'upgradeRerolled') {
    dom.rerollCount.textContent = String(payload.rerollsLeft);
    dom.btnReroll.disabled = payload.rerollsLeft <= 0;
    renderUpgradeCards(payload.choices);
  } else if (type === 'upgradeClosed') {
    dom.modalUpgrade.classList.add('hidden');
  } else if (type === 'end') {
    showResultModal(payload.victory);
  }
}

// ================= Lifecycle & Controls =================

function smartTriggerSpace() {
  if (!engine || engine.state.mode !== 'playing') return;
  const opps = engine.getCounterOpportunities();
  for (const [genId] of opps) {
    const slot = engine.getSlot(genId);
    if (slot && slot.unlocked && slot.sallyStatus === 'ready') {
      engine.triggerGeneralSally(genId);
      return;
    }
  }
  const firstReady = engine.state.roster.find((r) => r.unlocked && r.sallyStatus === 'ready');
  if (firstReady) engine.triggerGeneralSally(firstReady.general.id);
}

function startBattle() {
  sfx.unlock();
  engine = new SiegeEngine({
    stageId: selectedStageId,
    meta,
    viewW,
    viewH,
    wallY,
    onEvent: handleEngineEvent,
  });
  renderer.setStageTheme(engine.state.stage.theme);

  dom.modalStart.classList.add('hidden');
  dom.modalPause.classList.add('hidden');
  dom.modalResult.classList.add('hidden');
  dom.modalUpgrade.classList.add('hidden');
  dom.alertBanner.classList.add('hidden');
  dom.heroBanner.classList.add('hidden');
  dom.counterBanner.classList.add('hidden');
  dom.triumphToast.classList.add('hidden');
  dom.streakBadge.classList.add('hidden');
  dom.btnSpeed.textContent = '1x';
  dom.btnSpeed.classList.remove('active');

  alertTimer = 0;
  heroBannerTimer = 0;
  counterBannerTimer = 0;
  triumphTimer = 0;

  buildGeneralDockUI();
  updateHudUI();
  sfx.setTension('ambient');
  sfx.startBgm();
}

function showStartMenu() {
  sfx.stopBgm();
  if (engine) engine.state.mode = 'paused';
  renderStartMenu();
  dom.modalPause.classList.add('hidden');
  dom.modalResult.classList.add('hidden');
  dom.modalUpgrade.classList.add('hidden');
  dom.modalStart.classList.remove('hidden');
}

function bindEvents() {
  window.addEventListener('resize', resizeCanvas);

  dom.canvas.addEventListener('pointerdown', (ev) => {
    if (!engine || engine.state.mode !== 'playing') return;
    sfx.unlock();
    const rect = dom.canvas.getBoundingClientRect();
    engine.handleTap(ev.clientX - rect.left, ev.clientY - rect.top);
  });

  dom.tabCampaign.addEventListener('click', () => {
    dom.tabCampaign.classList.add('active');
    dom.tabCamp.classList.remove('active');
    dom.panelCampaign.classList.remove('hidden');
    dom.panelCamp.classList.add('hidden');
  });

  dom.tabCamp.addEventListener('click', () => {
    dom.tabCamp.classList.add('active');
    dom.tabCampaign.classList.remove('active');
    dom.panelCamp.classList.remove('hidden');
    dom.panelCampaign.classList.add('hidden');
    renderMetaCamp();
  });

  dom.btnStartBattle.addEventListener('click', startBattle);

  dom.btnSpeed.addEventListener('click', () => {
    if (!engine) return;
    sfx.unlock();
    engine.state.speedMult = engine.state.speedMult === 1 ? 2 : 1;
    dom.btnSpeed.textContent = `${engine.state.speedMult}x`;
    dom.btnSpeed.classList.toggle('active', engine.state.speedMult === 2);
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
    if (!engine) return;
    if (engine.state.mode === 'playing') {
      engine.state.mode = 'paused';
      sfx.stopBgm();
      dom.modalPause.classList.remove('hidden');
    } else if (engine.state.mode === 'paused') {
      engine.state.mode = 'playing';
      sfx.startBgm();
      dom.modalPause.classList.add('hidden');
    }
  });

  dom.btnResume.addEventListener('click', () => {
    if (!engine) return;
    engine.state.mode = 'playing';
    sfx.startBgm();
    dom.modalPause.classList.add('hidden');
  });

  dom.btnRestartFromPause.addEventListener('click', showStartMenu);
  dom.btnPlayAgain.addEventListener('click', startBattle);
  dom.btnChangeGeneral.addEventListener('click', showStartMenu);

  dom.btnReroll.addEventListener('click', () => {
    if (engine) engine.rerollUpgrade();
  });

  dom.btnCopyDiag.addEventListener('click', async () => {
    if (!lastDiagString) return;
    try {
      await navigator.clipboard.writeText(lastDiagString);
      dom.btnCopyDiag.textContent = '已复制 ✓';
    } catch {
      dom.btnCopyDiag.textContent = '已生成';
    }
  });

  window.addEventListener('keydown', (e) => {
    if (!engine) return;
    if (engine.state.mode === 'playing') {
      if (e.code === 'Space') {
        e.preventDefault();
        sfx.unlock();
        smartTriggerSpace();
      } else if (['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(e.code)) {
        const idx = Number(e.code.slice(-1)) - 1;
        const slot = engine.state.roster[idx];
        if (slot && slot.unlocked) {
          sfx.unlock();
          engine.triggerGeneralSally(slot.general.id);
        }
      } else if (e.code === 'KeyP') {
        dom.btnPause.click();
      }
    } else if (engine.state.mode === 'upgrade' && ['Digit1', 'Digit2', 'Digit3'].includes(e.code)) {
      if (performance.now() - upgradeOpenAt < 280) return;
      engine.applyUpgradeChoice(Number(e.code.slice(-1)) - 1);
    } else if (engine.state.mode === 'paused' && e.code === 'KeyP') {
      dom.btnPause.click();
    }
  });
}

function gameLoop(ts) {
  if (!lastFrameTime) lastFrameTime = ts;
  const rawDt = Math.min(0.05, (ts - lastFrameTime) / 1000);
  lastFrameTime = ts;

  if (alertTimer > 0) {
    alertTimer -= rawDt;
    if (alertTimer <= 0) dom.alertBanner.classList.add('hidden');
  }
  if (heroBannerTimer > 0) {
    heroBannerTimer -= rawDt;
    if (heroBannerTimer <= 0) dom.heroBanner.classList.add('hidden');
  }
  if (counterBannerTimer > 0) {
    counterBannerTimer -= rawDt;
    if (counterBannerTimer <= 0) dom.counterBanner.classList.add('hidden');
  }
  if (triumphTimer > 0) {
    triumphTimer -= rawDt;
    if (triumphTimer <= 0) dom.triumphToast.classList.add('hidden');
  }

  if (engine && engine.state.mode === 'playing') {
    const stepDt = rawDt * engine.state.speedMult;
    const steps = engine.state.speedMult > 1 ? 2 : 1;
    for (let i = 0; i < steps; i++) {
      engine.step(stepDt / steps);
      if (engine.state.mode !== 'playing') break;
    }
    sfx.setTension(engine.getTensionLevel());
    updateHudUI();
  }

  const st = engine ? engine.state : null;
  renderer.render(st, st && st.mode === 'playing' ? rawDt * st.speedMult : rawDt * 0.4);
  requestAnimationFrame(gameLoop);
}

resizeCanvas();
renderStartMenu();
bindEvents();
requestAnimationFrame(gameLoop);
