import { META_UPGRADES } from './config.js';

const STORAGE_KEY = 'siege_rush_meta_v2';

export function getDefaultMeta() {
  return {
    merit: 0,
    upgrades: {
      wall_fortify: 0,
      siege_craft: 0,
      elite_camp: 0,
      war_drums: 0,
    },
    unlockedStages: 1, // 1..3
    bestByStage: {}, // stageId -> { cleared, bestKills, bestParries, bestTime }
  };
}

export function loadMeta() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return getDefaultMeta();
    }
    const raw = window.localStorage.getItem(STORAGE_KEY) || window.localStorage.getItem('siege_rush_meta_v1');
    if (!raw) return getDefaultMeta();
    const parsed = JSON.parse(raw);
    const def = getDefaultMeta();
    return {
      merit: Math.max(0, Number(parsed.merit) || 0),
      upgrades: { ...def.upgrades, ...(parsed.upgrades || {}) },
      unlockedStages: Math.max(1, Math.min(3, Number(parsed.unlockedStages) || 1)),
      bestByStage: parsed.bestByStage && typeof parsed.bestByStage === 'object' ? parsed.bestByStage : {},
    };
  } catch {
    return getDefaultMeta();
  }
}

export function saveMeta(meta) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(meta));
    }
  } catch {
    // Ignore storage restriction cleanly
  }
}

export function getMetaBonuses(meta) {
  const u = (meta && meta.upgrades) || {};
  const wallBonus = (u.wall_fortify || 0) * 140;
  const siegeDmgMult = 1 + (u.siege_craft || 0) * 0.09;
  const sallyDmgMult = 1 + (u.elite_camp || 0) * 0.11;
  const bonusRetinue = (u.elite_camp || 0) >= 5 ? 2 : (u.elite_camp || 0) >= 3 ? 1 : 0;
  const sallyCdReduction = (u.war_drums || 0) * 1.1;
  return { wallBonus, siegeDmgMult, sallyDmgMult, bonusRetinue, sallyCdReduction };
}

export function buyMetaUpgrade(meta, upgradeId) {
  const def = META_UPGRADES.find((m) => m.id === upgradeId);
  if (!def) return false;
  const curLv = meta.upgrades[upgradeId] || 0;
  if (curLv >= def.maxLevel) return false;
  const cost = def.costs[curLv];
  if (meta.merit < cost) return false;
  meta.merit -= cost;
  meta.upgrades[upgradeId] = curLv + 1;
  saveMeta(meta);
  return true;
}

export function recordRunReward(meta, { stage, victory, kills, chests, parries = 0, time }) {
  const rawMerit = Math.round(
    (kills * 0.75 + chests * 12 + parries * 18 + time * 0.28 + (victory ? 65 : 10)) *
      (stage.meritMult || 1)
  );
  const earnedMerit = Math.max(15, rawMerit);
  meta.merit += earnedMerit;

  let unlockedNextStage = false;
  if (victory && stage.index >= meta.unlockedStages && stage.index < 3) {
    meta.unlockedStages = stage.index + 1;
    unlockedNextStage = true;
  }

  const prev = meta.bestByStage[stage.id] || { cleared: false, bestKills: 0, bestParries: 0, bestTime: 0 };
  meta.bestByStage[stage.id] = {
    cleared: prev.cleared || victory,
    bestKills: Math.max(prev.bestKills, kills),
    bestParries: Math.max(prev.bestParries || 0, parries),
    bestTime: Math.max(prev.bestTime, Math.floor(time)),
  };

  saveMeta(meta);
  return { earnedMerit, unlockedNextStage };
}
