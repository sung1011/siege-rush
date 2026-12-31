import { GENERALS, META_UPGRADES, SIEGE_SKILLS, STAGES, SYNERGIES } from './config.js';
import { sfx } from './audio.js';
import { BattleRenderer } from './renderer.js';
import { clamp, SiegeEngine } from './engine.js';
import {
  buyMetaUpgrade,
  loadMeta,
  recordRunReward,
  unlockGeneral,
} from './meta.js';

const RING_CIRCUMFERENCE = 2 * Math.PI * 45;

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
  streakBadge: document.getElementById('streak-badge'),
  streakLabel: document.getElementById('streak-label'),
  streakCount: document.getElementById('streak-count'),
  triumphToast: document.getElementById('triumph-toast'),
  triumphDetail: document.getElementById('triumph-detail'),
  synergyBar: document.getElementById('synergy-bar'),
  skillSlots: document.getElementById('skill-slots'),
  dockGeneralName: document.getElementById('dock-general-name'),
  dockRetinueCount: document.getElementById('dock-retinue-count'),
  dockSynergyHint: document.getElementById('dock-synergy-hint'),
  sallyGuide: document.getElementById('sally-guide'),
  btnSally: document.getElementById('btn-sally'),
  sallyRingProgress: document.getElementById('sally-ring-progress'),
  sallyBadge: document.getElementById('sally-badge'),
  sallyGlyph: document.getElementById('sally-glyph'),
  sallyLabel: document.getElementById('sally-label'),
  sallySub: document.getElementById('sally-sub'),
  modalStart: document.getElementById('modal-start'),
  metaMeritDisplay: document.getElementById('meta-merit-display'),
  tabCampaign: document.getElementById('tab-campaign'),
  tabCamp: document.getElementById('tab-camp'),
  panelCampaign: document.getElementById('panel-campaign'),
  panelCamp: document.getElementById('panel-camp'),
  stageGrid: document.getElementById('stage-grid'),
  stageIntelText: document.getElementById('stage-intel-text'),
  generalGrid: document.getElementById('general-grid'),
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
let selectedGeneralId = GENERALS[0].id;
let engine = null;
let viewW = 420;
let viewH = 640;
let wallY = 566;
let lastFrameTime = 0;

// Transient UI timers
let alertTimer = 0;
let heroBannerTimer = 0;
let triumphTimer = 0;
let upgradeOpenAt = 0;
let lastDiagString = '';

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

// ================= Start Menu: Stages, Generals & Meta Camp =================

function renderStartMenu() {
  dom.metaMeritDisplay.textContent = String(meta.merit);
  renderStagePicker();
  renderGeneralPicker();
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

function renderGeneralPicker() {
  dom.generalGrid.innerHTML = '';
  for (const g of GENERALS) {
    const unlocked = meta.unlockedGenerals.includes(g.id);
    const canBuy = !unlocked && meta.merit >= g.unlockCost;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `general-card ${g.id === selectedGeneralId ? 'selected' : ''} ${unlocked ? '' : 'locked-gen'}`;
    btn.dataset.generalId = g.id;
    btn.innerHTML = `
      <div class="general-avatar" style="background:${g.color}">${g.icon}</div>
      <div class="general-meta">
        <div class="general-head">
          <strong>${g.name} · ${g.title}</strong>
          <span class="general-role">${
            unlocked ? g.tag : canBuy ? `🔓 点此 ${g.unlockCost} 战功招募` : `🔒 ${g.unlockCost}战功 / 通第2战`
          }</span>
        </div>
        <div class="general-desc">${g.desc}</div>
      </div>
    `;
    btn.addEventListener('click', () => {
      sfx.unlock();
      if (unlocked) {
        selectedGeneralId = g.id;
        renderGeneralPicker();
      } else if (canBuy) {
        if (unlockGeneral(meta, g.id)) {
          sfx.triumph();
          selectedGeneralId = g.id;
          renderStartMenu();
        }
      }
    });
    dom.generalGrid.appendChild(btn);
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

// ================= Battle UI Updaters =================

function showAlert(text, urgent = false, duration = 4.0) {
  dom.alertText.textContent = text;
  dom.alertIcon.textContent = urgent ? '⚠' : '⚑';
  dom.alertBanner.classList.toggle('urgent', urgent);
  dom.alertBanner.classList.remove('hidden');
  alertTimer = duration;
}

function showHeroBanner(general) {
  dom.heroBannerIcon.textContent = general.icon;
  dom.heroBannerName.textContent = `${general.name} · ${general.title}`;
  dom.heroBannerCry.textContent = general.battleCry;
  dom.heroBanner.classList.remove('hidden');
  heroBannerTimer = 1.05;
}

function showTriumphToast(kills, chests, healed) {
  const parts = [`斩敌 ${kills}`];
  if (chests > 0) parts.push(`夺宝 ×${chests}`);
  if (healed > 0) parts.push(`修城 +${Math.round(healed)}`);
  dom.triumphDetail.textContent = parts.join(' · ');
  dom.triumphToast.classList.remove('hidden');
  triumphTimer = 2.4;
}

function renderSkillSlotsUI() {
  if (!engine) return;
  const st = engine.state;
  dom.skillSlots.innerHTML = '';

  st.slots.forEach((slot, idx) => {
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
      const br = slot.branch && def.branches ? def.branches[slot.branch] : null;
      const label = evolved ? def.evoName : br ? br.name : def.name;
      const pct = slot.maxCd > 0 ? clamp((1 - slot.cd / slot.maxCd) * 100, 0, 100) : 100;
      el.className = `skill-slot ${evolved ? 'evolved' : ''} ${slot.fireFlash > 0 ? 'firing' : ''}`;
      el.innerHTML = `
        <div class="slot-cd-veil" style="height:${pct}%"></div>
        <span class="slot-lvl">${evolved ? '超武' : `Lv.${slot.level}`}</span>
        <span class="slot-icon">${br && !evolved ? br.icon : def.icon}</span>
        <span class="slot-name">${label}</span>
      `;
    }
    dom.skillSlots.appendChild(el);
  });

  // Render active cross-slot synergies
  if (st.activeSynergies.length > 0) {
    dom.synergyBar.classList.remove('hidden');
    dom.synergyBar.innerHTML = st.activeSynergies
      .map((id) => {
        const syn = SYNERGIES.find((x) => x.id === id);
        return syn ? `<span class="syn-pill" title="${syn.desc}">${syn.icon} ${syn.name}</span>` : '';
      })
      .join('');
  } else {
    dom.synergyBar.classList.add('hidden');
    dom.synergyBar.innerHTML = '';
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

  // Sally Kill Streak Badge
  const s = st.sally;
  const sallyOut = s.status === 'burst' || s.status === 'active' || s.status === 'retreat';
  if (sallyOut && s.tripKills >= 3) {
    dom.streakBadge.classList.remove('hidden');
    dom.streakLabel.textContent = s.tripKills >= 14 ? '无双' : s.tripKills >= 8 ? '破阵' : '连斩';
    dom.streakCount.textContent = `×${s.tripKills}`;
  } else {
    dom.streakBadge.classList.add('hidden');
  }

  dom.dockGeneralName.textContent = `${st.general.name} · ${st.general.title}`;
  dom.dockRetinueCount.textContent = `精锐亲卫 ×${engine.getRetinueTargetCount()}`;
  dom.dockSynergyHint.textContent = st.general.synergyHint;

  // First-time Sally guide bubble when first chest drops & Sally is ready
  const showFirstGuide =
    !st.hasUsedSallyOnce && s.status === 'ready' && (st.chests.length > 0 || st.time >= 15);
  dom.sallyGuide.classList.toggle('hidden', !showFirstGuide);

  const hasChest = st.chests.length > 0;
  dom.btnSally.classList.remove('ready', 'cooling', 'active-sally', 'loot-alert');

  if (s.status === 'ready') {
    dom.btnSally.disabled = false;
    dom.btnSally.classList.add('ready');
    if (hasChest) dom.btnSally.classList.add('loot-alert');
    dom.sallyBadge.classList.toggle('hidden', !hasChest);
    dom.sallyBadge.textContent = `💎 抢宝×${st.chests.length}`;
    dom.sallyGlyph.textContent = st.general.icon;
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
    const slot = st.slots[i];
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
    time: st.time,
  });

  dom.modalUpgrade.classList.add('hidden');
  dom.modalPause.classList.add('hidden');

  dom.resultSeal.textContent = victory ? `${st.stage.shortName} · 告捷` : `${st.stage.shortName} · 城破`;
  dom.resultTitle.textContent = victory ? '大破敌军！' : '城防失守';
  dom.resultSubtitle.textContent = victory
    ? `${st.general.name}率精锐破阵凯旋，最低城防 ${Math.round(st.metrics.minWallPct)}%！`
    : `坚守至 ${formatTime(st.time)}，可用战功强化军营后再战！`;

  dom.resultMeritGain.textContent = `+${reward.earnedMerit}`;
  const notes = [];
  if (reward.unlockedNextStage) notes.push(`🎉 解锁第 ${meta.unlockedStages} 战！`);
  if (reward.autoUnlockedLvBu) notes.push('🔱 隐藏神将【吕布】已解锁！');
  if (notes.length > 0) {
    dom.resultUnlockNote.textContent = notes.join('  ');
    dom.resultUnlockNote.classList.remove('hidden');
  } else {
    dom.resultUnlockNote.classList.add('hidden');
  }

  dom.resultStats.innerHTML = `
    <div class="stat-box"><span>坚守时长</span><strong>${formatTime(st.time)}</strong></div>
    <div class="stat-box"><span>累计斩敌</span><strong>${st.kills}</strong></div>
    <div class="stat-box"><span>出军 / 最高连斩</span><strong>${st.salliesLaunched}次 · ×${st.metrics.maxStreak}</strong></div>
    <div class="stat-box"><span>夺宝 / 羁绊</span><strong>💎${st.chestsCollected} · ★${st.activeSynergies.length}</strong></div>
  `;

  renderFlowSparkline(st.telemetry);

  const hpTrace = st.telemetry.map((p) => `${p.t}s:${p.wallPct}%`).join(' → ');
  lastDiagString = `[孤城破阵 V0.5 战报] ${st.stage.shortName} | 主将:${st.general.name} | ${
    victory ? '胜' : '败'
  } ${formatTime(st.time)} | Lv.${st.level} | 斩敌:${st.kills} | 夺宝:${st.chestsCollected} | 首升:${
    st.metrics.firstLevelTime ?? '-'
  }s | 最低城防:${Math.round(st.metrics.minWallPct)}% | 曲线:${hpTrace}`;

  dom.btnCopyDiag.textContent = '复制战报诊断';
  dom.resultBuild.innerHTML = '';
  for (const slot of st.slots) {
    if (!slot) continue;
    const def = SIEGE_SKILLS[slot.id];
    const br = slot.branch && def.branches ? def.branches[slot.branch] : null;
    const pill = document.createElement('span');
    pill.className = 'build-pill';
    pill.textContent = `${def.icon} ${slot.level >= 5 ? def.evoName : br ? `${br.name} Lv.${slot.level}` : `${def.name} Lv.${slot.level}`}`;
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
    showHeroBanner(payload.general);
  } else if (type === 'triumph') {
    showTriumphToast(payload.kills, payload.chests, payload.healed);
  } else if (type === 'slotsChanged' || type === 'synergyActivated') {
    renderSkillSlotsUI();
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

// ================= Lifecycle & Events =================

function startBattle() {
  sfx.unlock();
  engine = new SiegeEngine({
    generalId: selectedGeneralId,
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
  dom.triumphToast.classList.add('hidden');
  dom.streakBadge.classList.add('hidden');
  dom.btnSpeed.textContent = '1x';
  dom.btnSpeed.classList.remove('active');

  alertTimer = 0;
  heroBannerTimer = 0;
  triumphTimer = 0;

  renderSkillSlotsUI();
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
  dom.btnSally.addEventListener('click', () => {
    if (!engine) return;
    sfx.unlock();
    engine.triggerSallyForth();
  });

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
    if (e.code === 'Space' && engine.state.mode === 'playing') {
      e.preventDefault();
      sfx.unlock();
      engine.triggerSallyForth();
    } else if (engine.state.mode === 'upgrade' && ['Digit1', 'Digit2', 'Digit3'].includes(e.code)) {
      if (performance.now() - upgradeOpenAt < 280) return;
      engine.applyUpgradeChoice(Number(e.code.slice(-1)) - 1);
    } else if (e.code === 'KeyP' && (engine.state.mode === 'playing' || engine.state.mode === 'paused')) {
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
