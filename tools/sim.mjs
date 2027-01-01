#!/usr/bin/env node
// Headless V1.0 Flow & Counter-Play Simulator for Siege Rush (四将守城 · 见招拆招)
// Usage: node tools/sim.mjs [runsPerStage]

import { MAX_ACTIVE_SALLIES, STAGES } from '../src/config.js';
import { SiegeEngine } from '../src/engine.js';
import { getDefaultMeta } from '../src/meta.js';

const runsPerStage = Number(process.argv[2]) || 30;

function chooseSmartUpgrade(choices) {
  const score = (c) => {
    if (c.kind === 'recruit_general') return 11; // Recruit all 4 generals quickly!
    if (c.tagClass === 'evo') return 9.8;
    if (c.kind === 'siege_up' && c.id === 'arrows') return 8.6;
    if (c.kind === 'sally_up') return 6.4;
    return 5.5;
  };
  let bestIdx = 0;
  let bestScore = -1;
  choices.forEach((c, i) => {
    const s = score(c) + Math.random() * 1.4;
    if (s > bestScore) {
      bestScore = s;
      bestIdx = i;
    }
  });
  return bestIdx;
}

function runSingleSimulation(stageId, meta, smartCounter = true) {
  const engine = new SiegeEngine({
    stageId,
    meta,
    viewW: 420,
    viewH: 640,
    wallY: 566,
  });
  const dt = 0.05;
  let maxSteps = 230 / dt;

  while (maxSteps-- > 0 && engine.state.mode !== 'victory' && engine.state.mode !== 'defeat') {
    if (engine.state.mode === 'upgrade') {
      engine.applyUpgradeChoice(chooseSmartUpgrade(engine.state.currentChoices));
      continue;
    }

    const st = engine.state;
    if (st.activeSallies.length < MAX_ACTIVE_SALLIES) {
      // 1. Highest priority for smart counter-play: immediately counter any telegraphing Enemy General!
      const opps = engine.getCounterOpportunities();
      if (smartCounter && opps.size > 0) {
        for (const [genId] of opps) {
          const slot = engine.getSlot(genId);
          if (slot && slot.unlocked && slot.sallyStatus === 'ready') {
            engine.triggerGeneralSally(genId);
            break;
          }
        }
      }

      // 2. General deployment policy
      if (st.activeSallies.length < MAX_ACTIVE_SALLIES) {
        const hasChest = st.chests.length > 0;
        const hasSupply = st.enemies.some((e) => !e.dead && e.isSupply);
        const nearWall = st.enemies.filter((e) => !e.dead && e.y > engine.wallY - 125).length >= 3;
        const activeEnemyCounters = new Set(
          st.enemies
            .filter((e) => !e.dead && e.isEnemyGeneral && e.counterGeneralId)
            .map((e) => e.counterGeneralId)
        );

        if (smartCounter) {
          // Smart player holds the specific Counter General while its matching Enemy General is alive,
          // and freely uses all OTHER ready generals for chests/supply/wall defense!
          if (hasChest || hasSupply || nearWall) {
            const candidate = st.roster.find(
              (r) =>
                r.unlocked &&
                r.sallyStatus === 'ready' &&
                !activeEnemyCounters.has(r.general.id)
            );
            if (candidate) engine.triggerGeneralSally(candidate.general.id);
          }
        } else {
          // Blind spammer: presses whichever general is off CD as soon as enemies are in mid-field,
          // wasting counter cooldowns before Enemy Generals telegraph!
          const anyEnemyMid = st.enemies.some((e) => !e.dead && e.y > 110);
          if (hasChest || hasSupply || anyEnemyMid) {
            const candidate = st.roster.find(
              (r) =>
                r.unlocked &&
                r.sallyStatus === 'ready' &&
                !opps.has(r.general.id)
            );
            if (candidate) engine.triggerGeneralSally(candidate.general.id);
          }
        }
      }
    }

    engine.step(dt);
  }

  const st = engine.state;
  return {
    victory: st.mode === 'victory',
    wallPct: (st.wallHp / st.maxWallHp) * 100,
    minWallPct: st.metrics.minWallPct,
    firstLevelTime: st.metrics.firstLevelTime,
    firstWallHitTime: st.metrics.firstWallHitTime ?? 999,
    upgradesIn60s: st.metrics.upgradesIn60s,
    kills: st.kills,
    parries: st.parries,
    recruited: st.roster.filter((r) => r.unlocked).length,
    synergies: st.activeSynergies.length,
  };
}

function avg(arr) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

console.log(`\n⚔️  Siege Rush V1.0 (四将守城·见招拆招) Flow Simulator (${runsPerStage} runs/stage)\n`);

for (const stage of STAGES) {
  const meta = getDefaultMeta();
  if (stage.index === 2) {
    meta.upgrades = { wall_fortify: 1, siege_craft: 2, elite_camp: 1, war_drums: 1 };
  } else if (stage.index === 3) {
    meta.upgrades = { wall_fortify: 3, siege_craft: 3, elite_camp: 3, war_drums: 2 };
  }

  for (const mode of [
    { label: '会破招玩家', smart: true },
    { label: '瞎按不破招', smart: false },
  ]) {
    const results = [];
    for (let i = 0; i < runsPerStage; i++) {
      results.push(runSingleSimulation(stage.id, meta, mode.smart));
    }
    const wins = results.filter((r) => r.victory);
    const winRate = ((wins.length / results.length) * 100).toFixed(0);
    const avgMin = avg(results.map((r) => r.minWallPct)).toFixed(0);
    const avgEnd = wins.length ? avg(wins.map((r) => r.wallPct)).toFixed(0) : '0';
    const lvTimes = results.map((r) => r.firstLevelTime).filter((v) => v !== null);
    const avg1stLv = lvTimes.length ? avg(lvTimes).toFixed(1) : 'N/A';
    const avgUp60 = avg(results.map((r) => r.upgradesIn60s)).toFixed(1);
    const avgParry = avg(results.map((r) => r.parries)).toFixed(1);
    const avgRec = avg(results.map((r) => r.recruited)).toFixed(1);

    console.log(
      `${stage.shortName} [${mode.label}] | Win:${winRate.padStart(3)}% | MinHP:${avgMin.padStart(3)}% | EndHP:${avgEnd.padStart(3)}% | 破招:${avgParry}次 | 1stLv:${avg1stLv}s | Up60s:${avgUp60} | 四将:${avgRec}/4`
    );
  }
  console.log('');
}
