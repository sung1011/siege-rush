#!/usr/bin/env node
// Headless 100-run flow & balance simulator for Siege Rush (孤城破阵)
// Usage: node tools/sim.mjs [runsPerCombo]

import { GENERALS, STAGES } from '../src/config.js';
import { SiegeEngine } from '../src/engine.js';
import { getDefaultMeta } from '../src/meta.js';

const runsPerGeneral = Number(process.argv[2]) || 25;

function chooseSmartUpgrade(choices) {
  // Simulates an engaged human player prioritizing evolutions, synergies, and early arrow boost
  const score = (c) => {
    if (c.tagClass === 'evo') return 10;
    if (c.kind === 'siege_up' && c.id === 'arrows') return 8.5;
    if (c.kind === 'siege_new') return 7.5;
    if (c.kind === 'sally_up') return 6.2;
    return 5;
  };
  let bestIdx = 0;
  let bestScore = -1;
  choices.forEach((c, i) => {
    const s = score(c) + Math.random() * 1.5;
    if (s > bestScore) {
      bestScore = s;
      bestIdx = i;
    }
  });
  return bestIdx;
}

function runSingleSimulation(stageId, generalId, meta) {
  const engine = new SiegeEngine({
    stageId,
    generalId,
    meta,
    viewW: 420,
    viewH: 640,
    wallY: 566,
  });
  const dt = 0.05; // 20 Hz fast headless step
  let maxSteps = 230 / dt;

  while (maxSteps-- > 0 && engine.state.mode !== 'victory' && engine.state.mode !== 'defeat') {
    if (engine.state.mode === 'upgrade') {
      const idx = chooseSmartUpgrade(engine.state.currentChoices);
      engine.applyUpgradeChoice(idx);
      continue;
    }

    // Smart human-like Sally trigger: pop whenever chest is on field, supply wagon is present, or enemies press close
    const s = engine.state.sally;
    if (s.status === 'ready') {
      const hasChest = engine.state.chests.length > 0;
      const hasSupply = engine.state.enemies.some((e) => !e.dead && e.isSupply);
      const nearWall = engine.state.enemies.some((e) => !e.dead && e.y > engine.wallY - 120);
      if (hasChest || hasSupply || nearWall || engine.state.enemies.length >= 6) {
        engine.triggerSallyForth();
      }
    }

    engine.step(dt);
  }

  const st = engine.state;
  return {
    victory: st.mode === 'victory',
    time: st.time,
    wallPct: (st.wallHp / st.maxWallHp) * 100,
    minWallPct: st.metrics.minWallPct,
    firstLevelTime: st.metrics.firstLevelTime ?? 999,
    firstWallHitTime: st.metrics.firstWallHitTime ?? 999,
    upgradesIn60s: st.metrics.upgradesIn60s,
    kills: st.kills,
    chests: st.chestsCollected,
    sallies: st.salliesLaunched,
    synergies: st.activeSynergies.length,
  };
}

function avg(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

console.log(`\n⚔️  Siege Rush Headless Flow Simulator (${runsPerGeneral} runs / general)\n`);

for (const stage of STAGES) {
  console.log(`=== ${stage.name} (hpMult=${stage.hpMult}) ===`);
  // Simulate Stage 1 with fresh Lv.0 camp; Stage 2 with modest Lv.1-2 camp; Stage 3 with Lv.3 camp
  const meta = getDefaultMeta();
  if (stage.index === 2) {
    meta.upgrades = { wall_fortify: 1, siege_craft: 2, elite_camp: 1, war_drums: 1 };
  } else if (stage.index === 3) {
    meta.upgrades = { wall_fortify: 3, siege_craft: 3, elite_camp: 3, war_drums: 2 };
  }

  for (const g of GENERALS) {
    const results = [];
    for (let i = 0; i < runsPerGeneral; i++) {
      results.push(runSingleSimulation(stage.id, g.id, meta));
    }
    const wins = results.filter((r) => r.victory);
    const winRate = ((wins.length / results.length) * 100).toFixed(0);
    const avgEndWall = wins.length ? avg(wins.map((r) => r.wallPct)).toFixed(0) : '0';
    const avgMinWall = avg(results.map((r) => r.minWallPct)).toFixed(0);
    const avgFirstLv = avg(results.map((r) => r.firstLevelTime)).toFixed(1);
    const avgUp60 = avg(results.map((r) => r.upgradesIn60s)).toFixed(1);
    const hitTimes = results.filter((r) => r.firstWallHitTime < 900).map((r) => r.firstWallHitTime);
    const avgFirstHit = hitTimes.length ? avg(hitTimes).toFixed(1) : 'none';
    const avgKills = avg(results.map((r) => r.kills)).toFixed(0);
    const avgSyn = avg(results.map((r) => r.synergies)).toFixed(1);

    console.log(
      `  ${g.name.padEnd(3)} | Win: ${winRate.padStart(3)}% | MinHP: ${String(avgMinWall).padStart(3)}% | EndHP: ${String(avgEndWall).padStart(3)}% | 1stLv: ${avgFirstLv}s | Up60s: ${avgUp60} | 1stHit: ${String(avgFirstHit).padStart(4)}s | Kills: ${avgKills} | Syn: ${avgSyn}`
    );
  }
  console.log('');
}
