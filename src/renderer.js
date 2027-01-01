// V0.5 Detailed 2.5D Miniature Tabletop Renderer for Siege Rush (孤城破阵)
// Includes 3 stage palettes, enemy encampment horizon, wall & ram battle damage,
// parabolic airborne tumbling, ladder scaling, ram charge telegraph, dusk Boss mood,
// Red Hare Lu Bu visuals, and Rally Redirect command beacon.

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

const STAGE_PALETTES = {
  loess: {
    grad: ['#bfa06f', '#d4b886', '#cbb07f', '#b69766'],
    flank: 'rgba(84, 102, 52, 0.44)',
    ridge: '#6e5c45',
    road: ['rgba(155, 118, 72, 0.22)', 'rgba(176, 138, 86, 0.28)', 'rgba(138, 104, 62, 0.32)'],
    water: ['#4f6d73', '#68898e', '#3c5559'],
    pine: ['#355233', '#486b42', '#678c59'],
    rock: ['#8b7b65', '#b4a38a'],
  },
  slate: {
    grad: ['#8f938a', '#adb0a4', '#9fa196', '#85887e'],
    flank: 'rgba(62, 74, 72, 0.48)',
    ridge: '#495057',
    road: ['rgba(116, 112, 100, 0.25)', 'rgba(136, 130, 116, 0.3)', 'rgba(100, 96, 86, 0.34)'],
    water: ['#3c5866', '#567585', '#2e4450'],
    pine: ['#2e463a', '#3d5c4c', '#577865'],
    rock: ['#6c7278', '#98a0a8'],
  },
  ember: {
    grad: ['#9e6f56', '#b88565', '#aa795b', '#8e6149'],
    flank: 'rgba(86, 46, 34, 0.5)',
    ridge: '#4f2c22',
    road: ['rgba(122, 74, 52, 0.28)', 'rgba(146, 92, 64, 0.32)', 'rgba(102, 60, 42, 0.36)'],
    water: ['#5b4c47', '#756058', '#3e332f'],
    pine: ['#4d402c', '#635136', '#7d6643'],
    rock: ['#6e564a', '#967969'],
  },
};

export class BattleRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.viewW = 420;
    this.viewH = 640;
    this.wallY = 566;
    this.dpr = 1;
    this.theme = 'loess';
    this.terrainCache = null;
    this.dustMotes = [];
  }

  setStageTheme(theme) {
    if (this.theme !== theme) {
      this.theme = STAGE_PALETTES[theme] ? theme : 'loess';
      this.bakeTerrain();
    }
  }

  resize(width, height) {
    this.viewW = Math.max(300, Math.floor(width));
    this.viewH = Math.max(360, Math.floor(height));
    this.wallY = this.viewH - 74;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.bakeTerrain();
    this.initDustMotes();
    return { viewW: this.viewW, viewH: this.viewH, wallY: this.wallY };
  }

  initDustMotes() {
    this.dustMotes = [];
    for (let i = 0; i < 28; i++) {
      this.dustMotes.push({
        x: Math.random() * this.viewW,
        y: 40 + Math.random() * (this.wallY - 40),
        r: 1 + Math.random() * 1.9,
        vx: 6 + Math.random() * 11,
        vy: -4 + Math.random() * 6,
        alpha: 0.14 + Math.random() * 0.22,
      });
    }
  }

  seededRand(seed) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  bakeTerrain() {
    const off = document.createElement('canvas');
    off.width = Math.floor(this.viewW * this.dpr);
    off.height = Math.floor(this.viewH * this.dpr);
    const c = off.getContext('2d');
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const W = this.viewW;
    const H = this.viewH;
    const wallY = this.wallY;
    const pal = STAGE_PALETTES[this.theme] || STAGE_PALETTES.loess;
    const rnd = this.seededRand(this.theme === 'slate' ? 2027 : this.theme === 'ember' ? 3099 : 1337);

    // 1. Stage-themed battlefield base
    const baseGrad = c.createLinearGradient(0, 0, 0, wallY);
    baseGrad.addColorStop(0, pal.grad[0]);
    baseGrad.addColorStop(0.28, pal.grad[1]);
    baseGrad.addColorStop(0.75, pal.grad[2]);
    baseGrad.addColorStop(1, pal.grad[3]);
    c.fillStyle = baseGrad;
    c.fillRect(0, 0, W, H);

    // 2. Organic ground patches
    for (let i = 0; i < 36; i++) {
      const px = rnd() * W;
      const py = 46 + rnd() * (wallY - 76);
      const rx = 22 + rnd() * 55;
      const ry = 12 + rnd() * 28;
      const nearEdge = px < W * 0.22 || px > W * 0.78;
      c.fillStyle = nearEdge
        ? `rgba(74, 88, 52, ${0.14 + rnd() * 0.12})`
        : `rgba(128, 96, 62, ${0.07 + rnd() * 0.08})`;
      c.beginPath();
      c.ellipse(px, py, rx, ry, rnd() * Math.PI, 0, Math.PI * 2);
      c.fill();
    }

    // 3. Flank valley shadow gradients
    const leftGrad = c.createLinearGradient(0, 0, W * 0.22, 0);
    leftGrad.addColorStop(0, pal.flank);
    leftGrad.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = leftGrad;
    c.fillRect(0, 0, W * 0.22, wallY);

    const rightGrad = c.createLinearGradient(W, 0, W * 0.78, 0);
    rightGrad.addColorStop(0, pal.flank);
    rightGrad.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = rightGrad;
    c.fillRect(W * 0.78, 0, W * 0.22, wallY);

    // 4. Worn central dirt battle road tapering toward gate
    c.save();
    c.beginPath();
    c.moveTo(W * 0.29, 36);
    c.quadraticCurveTo(W * 0.26, wallY * 0.5, W * 0.34, wallY);
    c.lineTo(W * 0.66, wallY);
    c.quadraticCurveTo(W * 0.74, wallY * 0.5, W * 0.71, 36);
    c.closePath();
    const roadGrad = c.createLinearGradient(0, 36, 0, wallY);
    roadGrad.addColorStop(0, pal.road[0]);
    roadGrad.addColorStop(0.5, pal.road[1]);
    roadGrad.addColorStop(1, pal.road[2]);
    c.fillStyle = roadGrad;
    c.fill();
    c.restore();

    // Subtle wagon ruts
    c.strokeStyle = 'rgba(92, 66, 38, 0.16)';
    c.lineWidth = 4;
    for (const side of [-1, 1]) {
      c.beginPath();
      c.moveTo(W * 0.5 + side * W * 0.11, 38);
      c.bezierCurveTo(
        W * 0.5 + side * W * 0.13,
        wallY * 0.35,
        W * 0.5 + side * W * 0.08,
        wallY * 0.68,
        W * 0.5 + side * W * 0.075,
        wallY - 18
      );
      c.stroke();
    }

    // 5. Top Enemy Encampment Horizon (Distant Ridge + Palisade + War Tents)
    this.drawEnemyEncampmentBase(c, W, pal);

    // 6. Pebbles & soil grain
    for (let i = 0; i < 105; i++) {
      const gx = rnd() * W;
      const gy = 48 + rnd() * (wallY - 72);
      const r = 1 + rnd() * 2.1;
      c.fillStyle = rnd() < 0.5 ? 'rgba(82, 62, 38, 0.22)' : 'rgba(246, 228, 190, 0.22)';
      c.beginPath();
      c.arc(gx, gy, r, 0, Math.PI * 2);
      c.fill();
    }

    // 7. Defensive Moat (护城沟) + Timber Drawbridge + Stakes
    const moatY = wallY - 19;
    const gateW = 78;
    const gateLeft = W / 2 - gateW / 2;

    c.fillStyle = 'rgba(48, 34, 22, 0.45)';
    c.fillRect(0, moatY - 3, W, 16);
    const waterGrad = c.createLinearGradient(0, moatY, 0, moatY + 12);
    waterGrad.addColorStop(0, pal.water[0]);
    waterGrad.addColorStop(0.5, pal.water[1]);
    waterGrad.addColorStop(1, pal.water[2]);
    c.fillStyle = waterGrad;
    c.fillRect(0, moatY, W, 11);

    c.strokeStyle = 'rgba(218, 240, 240, 0.28)';
    c.lineWidth = 1.2;
    for (let wx = 12; wx < W - 12; wx += 36) {
      if (wx > gateLeft - 14 && wx < gateLeft + gateW + 14) continue;
      c.beginPath();
      c.moveTo(wx, moatY + 4);
      c.lineTo(wx + 16, moatY + 4);
      c.stroke();
    }

    // Timber Drawbridge
    c.fillStyle = '#734a26';
    c.fillRect(gateLeft - 2, moatY - 4, gateW + 4, 20);
    c.strokeStyle = '#3d2410';
    c.lineWidth = 1.5;
    c.strokeRect(gateLeft - 2, moatY - 4, gateW + 4, 20);
    for (let py = moatY; py < moatY + 16; py += 4) {
      c.strokeStyle = 'rgba(42, 24, 10, 0.45)';
      c.beginPath();
      c.moveTo(gateLeft - 1, py);
      c.lineTo(gateLeft + gateW + 1, py);
      c.stroke();
    }

    for (const sx of [26, 56, 86, W - 86, W - 56, W - 26]) {
      if (sx > gateLeft - 18 && sx < gateLeft + gateW + 18) continue;
      this.drawStakes(c, sx, moatY - 9);
    }

    // 8. Flank Pines & Weathered Rocks
    const decorSpots = [];
    for (let i = 0; i < 14; i++) {
      const left = i % 2 === 0;
      const x = left ? 10 + rnd() * (W * 0.14) : W - 10 - rnd() * (W * 0.14);
      const y = 64 + (i / 14) * (wallY - 125) + (rnd() - 0.5) * 20;
      decorSpots.push({ x, y, kind: rnd() < 0.65 ? 'pine' : 'rock', s: 9 + rnd() * 7 });
    }
    decorSpots.sort((a, b) => a.y - b.y);
    for (const d of decorSpots) {
      if (d.kind === 'pine') this.drawLayeredPine(c, d.x, d.y, d.s, pal.pine);
      else this.drawWeatheredRock(c, d.x, d.y, d.s, pal.rock);
    }

    this.terrainCache = off;
  }

  drawEnemyEncampmentBase(c, W, pal) {
    // Distant hillside ridge silhouette framing the northern enemy camp
    c.fillStyle = pal.ridge;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(W, 0);
    c.lineTo(W, 34);
    c.quadraticCurveTo(W * 0.82, 22, W * 0.65, 32);
    c.quadraticCurveTo(W * 0.5, 40, W * 0.35, 32);
    c.quadraticCurveTo(W * 0.18, 22, 0, 34);
    c.closePath();
    c.fill();

    // Soft shadow under ridge
    const ridgeShadow = c.createLinearGradient(0, 26, 0, 56);
    ridgeShadow.addColorStop(0, 'rgba(32, 22, 14, 0.38)');
    ridgeShadow.addColorStop(1, 'rgba(32, 22, 14, 0)');
    c.fillStyle = ridgeShadow;
    c.fillRect(0, 26, W, 30);

    // Enemy Canvas War Tents perched on left & right of camp
    const tentSpots = [W * 0.14, W * 0.27, W * 0.73, W * 0.86];
    for (const tx of tentSpots) {
      c.fillStyle = '#332924';
      c.beginPath();
      c.ellipse(tx, 26, 17, 6, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#c8b89b';
      c.beginPath();
      c.moveTo(tx - 16, 25);
      c.lineTo(tx, 8);
      c.lineTo(tx + 16, 25);
      c.closePath();
      c.fill();
      c.fillStyle = '#475569';
      c.beginPath();
      c.moveTo(tx - 16, 25);
      c.lineTo(tx, 8);
      c.lineTo(tx + 2, 25);
      c.closePath();
      c.fill();
      c.strokeStyle = '#291f1a';
      c.lineWidth = 1.2;
      c.stroke();
    }

    // Timber Palisade Fence with open center vanguard road
    c.fillStyle = '#4a301a';
    for (let px = 6; px < W - 6; px += 9) {
      if (px > W * 0.36 && px < W * 0.64) continue;
      c.fillRect(px, 24, 5, 14);
      c.fillStyle = '#734b28';
      c.fillRect(px + 1, 24, 2, 12);
      c.fillStyle = '#4a301a';
    }
    // Horizontal palisade crossbeams
    c.fillStyle = '#362111';
    c.fillRect(4, 29, W * 0.35 - 4, 3);
    c.fillRect(W * 0.65, 29, W * 0.35 - 4, 3);
  }

  drawEnemyCampAnimated(ctx, now) {
    const W = this.viewW;
    // Animated dark enemy war banners & flickering camp braziers at north gate
    for (const side of [-1, 1]) {
      const fx = W * 0.5 + side * W * 0.16;
      const flutter = Math.sin(now * 5 + side) * 3;
      ctx.strokeStyle = '#b9a68a';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(fx, 10);
      ctx.lineTo(fx, 36);
      ctx.stroke();

      ctx.fillStyle = '#2b3952';
      ctx.beginPath();
      ctx.moveTo(fx, 11);
      ctx.lineTo(fx + side * 14, 15 + flutter);
      ctx.lineTo(fx, 21);
      ctx.closePath();
      ctx.fill();

      // Flickering camp fire brazier
      const bx = W * 0.5 + side * W * 0.13;
      ctx.fillStyle = '#2c221d';
      ctx.beginPath();
      ctx.arc(bx, 35, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff9833';
      ctx.beginPath();
      ctx.arc(bx, 34, 3 + Math.sin(now * 16 + bx) * 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawStakes(c, x, y) {
    c.strokeStyle = '#4e331a';
    c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(x - 8, y + 6);
    c.lineTo(x + 8, y - 4);
    c.moveTo(x + 8, y + 6);
    c.lineTo(x - 8, y - 4);
    c.stroke();
    c.fillStyle = '#e5cfa3';
    c.fillRect(x - 8, y - 5, 2, 2);
    c.fillRect(x + 6, y - 5, 2, 2);
  }

  drawLayeredPine(c, x, y, s, cols) {
    c.fillStyle = 'rgba(38, 28, 16, 0.28)';
    c.beginPath();
    c.ellipse(x + 4, y + 6, s * 1.05, s * 0.62, 0, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = '#5a3a1e';
    c.fillRect(x - 2, y + 1, 4, 6);

    const layers = [
      { dy: 0, r: s * 1.0, col: cols[0] },
      { dy: -s * 0.32, r: s * 0.78, col: cols[1] },
      { dy: -s * 0.58, r: s * 0.5, col: cols[2] },
    ];
    for (const l of layers) {
      c.fillStyle = l.col;
      c.beginPath();
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const rad = l.r * (i % 2 === 0 ? 1.05 : 0.78);
        const px = x + Math.cos(a) * rad;
        const py = y + l.dy + Math.sin(a) * rad * 0.85;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();
      c.fill();
    }
  }

  drawWeatheredRock(c, x, y, s, cols) {
    c.fillStyle = 'rgba(38, 28, 16, 0.24)';
    c.beginPath();
    c.ellipse(x + 3, y + 4, s * 1.0, s * 0.58, 0.2, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = cols[0];
    c.beginPath();
    c.moveTo(x - s, y + 2);
    c.lineTo(x - s * 0.55, y - s * 0.55);
    c.lineTo(x + s * 0.35, y - s * 0.65);
    c.lineTo(x + s * 0.95, y);
    c.lineTo(x + s * 0.4, y + s * 0.45);
    c.lineTo(x - s * 0.6, y + s * 0.4);
    c.closePath();
    c.fill();

    c.fillStyle = cols[1];
    c.beginPath();
    c.moveTo(x - s * 0.55, y - s * 0.55);
    c.lineTo(x + s * 0.35, y - s * 0.65);
    c.lineTo(x + s * 0.15, y - s * 0.05);
    c.lineTo(x - s * 0.6, y - s * 0.08);
    c.closePath();
    c.fill();
  }

  // ================= Main Frame Render =================

  render(state, dt = 0.016) {
    const ctx = this.ctx;
    const W = this.viewW;
    const H = this.viewH;
    const now = performance.now() / 1000;

    if (state && state.stage && state.stage.theme !== this.theme) {
      this.setStageTheme(state.stage.theme);
    }

    ctx.save();
    if (state && state.shake > 0.2) {
      ctx.translate(
        (Math.random() - 0.5) * state.shake * 2,
        (Math.random() - 0.5) * state.shake * 2
      );
    }

    // 1. Baked Sunlit / Rocky / Ember Terrain + Enemy Encampment
    if (this.terrainCache) {
      ctx.drawImage(this.terrainCache, 0, 0, W, H);
    }
    this.drawEnemyCampAnimated(ctx, now);

    if (!state) {
      this.drawCityWall(ctx, null, 0, 0, now);
      ctx.restore();
      return;
    }

    // 2. Danger Proximity Glow near moat
    let closeThreat = 0;
    for (const e of state.enemies) {
      if (!e.dead && !e.isSupply && e.y > this.wallY - 115) {
        closeThreat = Math.max(closeThreat, clamp((e.y - (this.wallY - 115)) / 95, 0, 1));
      }
    }
    if (closeThreat > 0.15) {
      const pulse = 0.55 + Math.sin(now * 9) * 0.45;
      const dangerGrad = ctx.createLinearGradient(0, this.wallY - 90, 0, this.wallY);
      dangerGrad.addColorStop(0, 'rgba(200, 38, 28, 0)');
      dangerGrad.addColorStop(1, `rgba(200, 38, 28, ${closeThreat * 0.3 * pulse})`);
      ctx.fillStyle = dangerGrad;
      ctx.fillRect(0, this.wallY - 90, W, 90);
    }

    // 3. Optional Tap-to-Focus Target Reticle
    if (state.focusTarget && !state.focusTarget.dead) {
      const ft = state.focusTarget;
      ctx.save();
      ctx.translate(ft.x, ft.y);
      ctx.rotate(now * 2.4);
      ctx.strokeStyle = 'rgba(255, 224, 96, 0.92)';
      ctx.lineWidth = 2;
      const r = ft.radius + 9 + Math.sin(now * 8) * 2;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.arc(0, 0, r, a + 0.2, a + 1.15);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Rally Redirect Command Beacons for all active Generals
    for (const s of state.activeSallies) {
      if (s.status === 'active' && s.rallyOrder) {
        this.drawRallyBeacon(ctx, s, s.rallyOrder, now);
      }
    }

    // 4b. Enemy General Cast Telegraphs (ground lanes, rune circles, aegis domes, warhorn waves)
    for (const e of state.enemies) {
      if (!e.dead && e.isEnemyGeneral && (e.castState === 'telegraph' || e.castState === 'charging')) {
        this.drawEnemyTelegraph(ctx, e, now);
      }
    }

    // 5. Craters & Oil Pools
    for (const cr of state.craters) {
      const alpha = clamp(cr.life / 4.5, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = cr.molten ? '#3c1b10' : '#4a3622';
      ctx.beginPath();
      ctx.ellipse(cr.x, cr.y, cr.r, cr.r * 0.68, 0, 0, Math.PI * 2);
      ctx.fill();
      if (cr.molten) {
        const g = ctx.createRadialGradient(cr.x, cr.y, 2, cr.x, cr.y, cr.r * 0.85);
        g.addColorStop(0, 'rgba(255, 178, 56, 0.85)');
        g.addColorStop(0.6, 'rgba(220, 68, 20, 0.5)');
        g.addColorStop(1, 'rgba(180, 32, 10, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(cr.x, cr.y, cr.r * 0.85, cr.r * 0.58, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (const p of state.oilPools) {
      this.drawOilPool(ctx, p, now);
    }

    // 6. Catapult Telegraphs
    for (const b of state.boulders) {
      const ratio = clamp(b.t / b.flight, 0, 1);
      ctx.save();
      ctx.strokeStyle = `rgba(196, 40, 28, ${0.35 + ratio * 0.55})`;
      ctx.fillStyle = `rgba(196, 40, 28, ${0.08 + ratio * 0.14})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(b.tx, b.ty, b.radius, b.radius * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(b.tx, b.ty, b.radius * ratio, b.radius * 0.72 * ratio, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 7. Embedded Spent Arrows
    for (const sa of state.stuckArrows) {
      const a = clamp(sa.life / 1.5, 0, 1);
      ctx.save();
      ctx.globalAlpha = a * 0.75;
      ctx.translate(sa.x, sa.y);
      ctx.rotate(sa.ang);
      ctx.strokeStyle = '#6c4d2d';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-9, 0);
      ctx.lineTo(1, 0);
      ctx.stroke();
      ctx.fillStyle = '#eee3cc';
      ctx.fillRect(-10, -1.5, 3, 3);
      ctx.restore();
    }

    // 8. Treasure Chests & Rolling Logs
    for (const ch of state.chests) this.drawChest(ctx, ch, now);
    for (const lg of state.logs) this.drawRollingLog(ctx, lg);

    // 9. Grounded Hoofbeat Dust Puffs behind all active Generals
    for (const s of state.activeSallies) {
      for (const pt of s.trail) {
        const a = clamp(pt.life / pt.maxLife, 0, 1);
        const expand = 1 + (1 - a) * 0.9;
        ctx.fillStyle = pt.flame
          ? `rgba(235, 108, 30, ${a * 0.42})`
          : `rgba(146, 114, 72, ${a * 0.34})`;
        ctx.beginPath();
        ctx.ellipse(pt.x, pt.y + 11, pt.size * expand, pt.size * 0.58 * expand, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 9b. Dual-General Resonance Arc when 2 Generals fight outside simultaneously!
    if (state.activeSallies.length >= 2) {
      this.drawDualGeneralLink(ctx, state.activeSallies[0], state.activeSallies[1], now);
    }

    // 10. Depth-Sorted Enemies & Cavalry Forces (Non-climbing units behind wall)
    const drawables = [];
    const climbingUnits = [];
    for (const e of state.enemies) {
      if (e.dead) continue;
      if (e.climbing) climbingUnits.push(e);
      else drawables.push({ y: e.y, kind: 'enemy', ref: e });
    }
    for (const s of state.activeSallies) {
      for (const r of s.retinue) {
        drawables.push({ y: r.y, kind: 'retinue', ref: r, general: s.general });
      }
      drawables.push({ y: s.y, kind: 'general', ref: s, general: s.general });
    }
    drawables.sort((a, b) => a.y - b.y);

    for (const item of drawables) {
      if (item.kind === 'enemy') this.drawEnemy(ctx, item.ref, now);
      else if (item.kind === 'retinue') this.drawRetinueRider(ctx, item.ref, item.general, now);
      else this.drawGeneralHero(ctx, item.ref, item.general, now);
    }

    // 11. Slash Arcs
    for (const sl of state.slashes) this.drawSlashArc(ctx, sl);

    // 12. Architectural 2.5D City Wall + Battle Damage + Mounted Siege Weapons
    this.drawCityWall(ctx, state, state.gateOpen, state.wallFlash, now);

    // 12b. Climbing Ladder Troopers rendered scaling ON TOP of the wall edge!
    for (const cl of climbingUnits) {
      this.drawClimbingUnit(ctx, cl, now);
    }

    // 13. Airborne Projectiles
    for (const a of state.arrows) this.drawArrow(ctx, a);
    for (const j of state.oilJars) this.drawOilJar(ctx, j, now);
    for (const b of state.boulders) this.drawBoulder(ctx, b);

    // 14. Shockwaves & Particles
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
      if (p.shape === 'rect') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot || 0);
        ctx.fillRect(-p.size, -p.size * 0.45, p.size * 2, p.size * 0.9);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 15. Boss Dusk Warfire Atmosphere & Drifting Dust / Embers
    if (state.duskAlpha > 0.02) {
      const duskGrad = ctx.createLinearGradient(0, 0, 0, H);
      duskGrad.addColorStop(0, `rgba(98, 24, 14, ${state.duskAlpha * 0.34})`);
      duskGrad.addColorStop(0.6, `rgba(145, 52, 18, ${state.duskAlpha * 0.16})`);
      duskGrad.addColorStop(1, `rgba(42, 12, 8, ${state.duskAlpha * 0.22})`);
      ctx.fillStyle = duskGrad;
      ctx.fillRect(0, 0, W, H);
    }

    const isEmberMood = state.duskAlpha > 0.25 || this.theme === 'ember';
    for (const m of this.dustMotes) {
      m.x += m.vx * dt;
      m.y += (isEmberMood ? -18 : m.vy) * dt;
      if (m.x > W + 4) m.x = -4;
      if (m.y < 36) m.y = this.wallY;
      if (m.y > this.wallY) m.y = 36;
      ctx.fillStyle = isEmberMood
        ? `rgba(255, 166, 62, ${m.alpha * 1.6})`
        : `rgba(255, 240, 200, ${m.alpha})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 15b. Parry Counter Hitstop Flash Vignette!
    if (state.hitstop > 0) {
      const flashA = clamp(state.hitstop / 0.13, 0, 1) * 0.28;
      const g = ctx.createRadialGradient(W / 2, H * 0.45, 40, W / 2, H * 0.45, W * 0.85);
      g.addColorStop(0, `rgba(255, 244, 188, ${flashA * 0.85})`);
      g.addColorStop(1, `rgba(255, 185, 62, ${flashA * 1.2})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // 16. Floating Combat Numbers
    for (const ft of state.floatTexts) {
      const alpha = clamp(ft.life / (ft.maxLife * 0.6), 0, 1);
      const scale = ft.life > ft.maxLife * 0.82 ? 1.18 : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(ft.x, ft.y);
      ctx.scale(scale, scale);
      ctx.font = `900 ${ft.size}px "Noto Sans SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.2;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(24, 13, 6, 0.92)';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  drawDualGeneralLink(ctx, s1, s2, now) {
    const mx = (s1.x + s2.x) / 2;
    const my = (s1.y + s2.y) / 2 - 10;
    const pulse = 0.55 + Math.sin(now * 10) * 0.35;
    ctx.save();
    ctx.strokeStyle = `rgba(255, 224, 102, ${0.42 + pulse * 0.35})`;
    ctx.lineWidth = 2.6;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -now * 42;
    ctx.beginPath();
    ctx.moveTo(s1.x, s1.y + 6);
    ctx.quadraticCurveTo(mx, my, s2.x, s2.y + 6);
    ctx.stroke();
    ctx.setLineDash([]);

    // Compact midpoint emblem only when generals have clear separation
    if (Math.hypot(s2.x - s1.x, s2.y - s1.y) >= 76) {
      ctx.fillStyle = 'rgba(54, 24, 10, 0.86)';
      ctx.strokeStyle = '#ffe375';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(mx - 28, my - 10, 56, 15, 7);
      ctx.fill();
      ctx.stroke();
      ctx.font = '900 9px "Noto Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe885';
      ctx.fillText('双将合击', mx, my + 1);
    }
    ctx.restore();
  }

  drawEnemyTelegraph(ctx, e, now) {
    const prog =
      e.castState === 'charging'
        ? 1
        : clamp(1 - e.castTimer / Math.max(0.1, e.castTelegraphMax), 0, 1);
    const pulse = 0.5 + Math.sin(now * 18) * 0.5;

    ctx.save();
    if (e.castType === 'charge') {
      // Crimson straight-down ramming corridor to the city wall!
      const laneW = 46;
      const laneTop = e.y;
      const laneH = Math.max(20, this.wallY - 12 - laneTop);
      const grad = ctx.createLinearGradient(0, laneTop, 0, this.wallY - 12);
      grad.addColorStop(0, `rgba(225, 42, 32, ${0.18 + prog * 0.25})`);
      grad.addColorStop(1, `rgba(255, 58, 38, ${0.32 + prog * 0.35})`);
      ctx.fillStyle = grad;
      ctx.fillRect(e.x - laneW / 2, laneTop, laneW, laneH);

      // Growing inner fill showing exact launch timing
      ctx.fillStyle = `rgba(255, 96, 56, ${0.22 + pulse * 0.16})`;
      ctx.fillRect(e.x - laneW / 2, laneTop, laneW, laneH * prog);

      ctx.strokeStyle = `rgba(255, 118, 92, ${0.7 + pulse * 0.3})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.strokeRect(e.x - laneW / 2, laneTop, laneW, laneH);
      ctx.setLineDash([]);

      // Scrolling crimson chevrons pointing toward gate
      ctx.strokeStyle = 'rgba(255, 224, 150, 0.85)';
      ctx.lineWidth = 2.4;
      const scroll = (now * 95) % 36;
      for (let cy = laneTop + scroll; cy < this.wallY - 22; cy += 36) {
        ctx.beginPath();
        ctx.moveTo(e.x - 11, cy - 6);
        ctx.lineTo(e.x, cy + 5);
        ctx.lineTo(e.x + 11, cy - 6);
        ctx.stroke();
      }
    } else if (e.castType === 'ritual') {
      // Rotating violet spell circle around Strategist
      const r = 46 + prog * 28;
      ctx.translate(e.x, e.y + 4);
      ctx.fillStyle = `rgba(168, 85, 247, ${0.16 + prog * 0.18})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, r, r * 0.68, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(216, 180, 254, ${0.65 + pulse * 0.35})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, r, r * 0.68, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.rotate(now * 2.8);
      ctx.strokeStyle = 'rgba(233, 213, 255, 0.72)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (r * 0.45), Math.sin(a) * (r * 0.32));
        ctx.lineTo(Math.cos(a) * (r * 0.92), Math.sin(a) * (r * 0.62));
        ctx.stroke();
      }
    } else if (e.castType === 'shield') {
      // Expanding cobalt hexagonal aegis zone around Bulwark
      const r = 56 + prog * 115;
      ctx.translate(e.x, e.y + 4);
      ctx.fillStyle = `rgba(59, 130, 246, ${0.12 + prog * 0.14})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, r, r * 0.68, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(147, 197, 253, ${0.7 + pulse * 0.3})`;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + now * 0.6;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r * 0.68;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    } else if (e.castType === 'horde') {
      // Expanding golden-crimson warhorn sound rings from Warlord
      for (let k = 0; k < 2; k++) {
        const ringT = (now * 1.4 + k * 0.5) % 1;
        const r = 42 + ringT * 115;
        ctx.strokeStyle = `rgba(255, 196, 68, ${(1 - ringT) * 0.85})`;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.ellipse(e.x, e.y + 6, r, r * 0.65, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawRallyBeacon(ctx, sally, order, now) {
    // Dotted tactical charge path from General to Rally point
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 224, 108, 0.65)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(sally.x, sally.y);
    ctx.lineTo(order.x, order.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Pulsing ground target ring + golden war pennant
    const pulse = 1 + Math.sin(now * 12) * 0.14;
    ctx.strokeStyle = '#ffe375';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(order.x, order.y, 18 * pulse, 11 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#fff0b3';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(order.x, order.y);
    ctx.lineTo(order.x, order.y - 26);
    ctx.stroke();

    ctx.fillStyle = '#d63327';
    ctx.beginPath();
    ctx.moveTo(order.x, order.y - 26);
    ctx.lineTo(order.x + 16, order.y - 21 + Math.sin(now * 14) * 2);
    ctx.lineTo(order.x, order.y - 14);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawClimbingUnit(ctx, e, now) {
    const wallY = this.wallY;
    // Wooden siege ladder propped against stone parapet
    const lx = e.x;
    const baseY = wallY - 14;
    const topY = wallY + 8;

    ctx.save();
    ctx.strokeStyle = '#d6ac62';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(lx - 6, baseY);
    ctx.lineTo(lx - 5, topY + 6);
    ctx.moveTo(lx + 6, baseY);
    ctx.lineTo(lx + 5, topY + 6);
    for (let ry = baseY + 3; ry <= topY + 4; ry += 5) {
      ctx.moveTo(lx - 6, ry);
      ctx.lineTo(lx + 6, ry);
    }
    ctx.stroke();

    // Climber ascending ladder rungs!
    const climbY = baseY + e.climbProgress * 18;
    const wiggle = Math.sin(now * 16 + e.x) * 1.5;
    ctx.translate(lx + wiggle, climbY);
    this.drawInfantryUnit(ctx, { ...e, weakToArrows: false }, e.hitFlash > 0, Math.sin(now * 14));

    // Urgent warning icon above climbing enemy
    ctx.font = '900 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff5242';
    ctx.fillText('!', 0, -16);
    ctx.restore();
  }

  // ================= Architectural City Wall + Battle Damage =================

  drawCityWall(ctx, state, gateOpen, wallFlash, now) {
    const W = this.viewW;
    const H = this.viewH;
    const wallY = this.wallY;
    const wallH = H - wallY;
    const gateW = 78;
    const gateLeft = W / 2 - gateW / 2;
    const hpRatio = state ? state.wallHp / state.maxWallHp : 1;

    // 1. Stone Wall Front Masonry Face
    const frontGrad = ctx.createLinearGradient(0, wallY, 0, H);
    frontGrad.addColorStop(0, wallFlash > 0 ? '#b55b46' : '#8d7f6d');
    frontGrad.addColorStop(0.28, '#736555');
    frontGrad.addColorStop(1, '#473c30');
    ctx.fillStyle = frontGrad;
    ctx.fillRect(0, wallY, W, wallH);

    // Stone masonry bricks
    ctx.strokeStyle = 'rgba(42, 33, 24, 0.36)';
    ctx.lineWidth = 1;
    const brickH = 12;
    const brickW = 28;
    for (let row = 0; row < Math.ceil(wallH / brickH); row++) {
      const y = wallY + 8 + row * brickH;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
      const offset = (row % 2) * (brickW / 2);
      for (let x = offset; x < W; x += brickW) {
        if (x > gateLeft - 4 && x < gateLeft + gateW + 4) continue;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + brickH);
        ctx.stroke();
      }
    }

    // Wall Battle Damage Cracks (< 70%) & Smoke Wisps (< 38%)
    if (hpRatio < 0.72) {
      const crackSpots = [W * 0.24, W * 0.76, W * 0.34, W * 0.66];
      const count = hpRatio < 0.4 ? 4 : 2;
      ctx.strokeStyle = 'rgba(26, 17, 11, 0.78)';
      ctx.lineWidth = hpRatio < 0.4 ? 2.2 : 1.5;
      for (let i = 0; i < count; i++) {
        const cx = crackSpots[i];
        ctx.beginPath();
        ctx.moveTo(cx, wallY + 6);
        ctx.lineTo(cx - 6, wallY + 20);
        ctx.lineTo(cx + 5, wallY + 34);
        ctx.lineTo(cx - 3, wallY + 50);
        ctx.stroke();

        if (hpRatio < 0.4) {
          // Rising dark smoke puffs from damaged wall
          const rise = ((now * 24 + i * 19) % 28);
          ctx.fillStyle = `rgba(48, 38, 32, ${(1 - rise / 28) * 0.45})`;
          ctx.beginPath();
          ctx.arc(cx + Math.sin(now * 3 + i) * 4, wallY - rise, 5 + rise * 0.22, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Top parapet stone walkway
    ctx.fillStyle = '#a49580';
    ctx.fillRect(0, wallY - 3, W, 9);
    ctx.fillStyle = '#c2b39b';
    ctx.fillRect(0, wallY - 3, W, 2.5);

    // Crenellations
    const merlonW = 20;
    const gapW = 10;
    for (let x = 36; x < W - 36; x += merlonW + gapW) {
      if (x + merlonW > gateLeft - 10 && x < gateLeft + gateW + 10) continue;
      ctx.fillStyle = '#5a4e41';
      ctx.fillRect(x, wallY - 2, merlonW, 5);
      ctx.fillStyle = '#b4a58f';
      ctx.fillRect(x, wallY - 9, merlonW, 8);
      ctx.fillStyle = '#d3c5ad';
      ctx.fillRect(x, wallY - 9, merlonW, 2);
    }

    // 2. Dynamic Mounted Siege Equipment & Garrisoned General Crests on Parapet
    if (state && state.roster) {
      const roster = state.roster;
      const hasArrows = roster.find((r) => r.unlocked && r.skillId === 'arrows');
      const hasLogs = roster.find((r) => r.unlocked && r.skillId === 'logs');
      const hasOil = roster.find((r) => r.unlocked && r.skillId === 'oil');
      const hasCatapult = roster.find((r) => r.unlocked && r.skillId === 'catapult');

      if (hasArrows) {
        const archerCount = hasArrows.skillLevel >= 4 ? 4 : hasArrows.skillLevel >= 2 ? 2 : 1;
        const positions =
          archerCount === 1
            ? [gateLeft - 22]
            : archerCount === 2
              ? [gateLeft - 22, gateLeft + gateW + 22]
              : [gateLeft - 42, gateLeft - 20, gateLeft + gateW + 20, gateLeft + gateW + 42];
        for (const ax of positions) {
          this.drawWallArcher(ctx, ax, wallY - 6, hasArrows.fireFlash > 0, hasArrows.skillLevel >= 5);
        }
      }

      if (hasLogs) {
        const lx = gateLeft - 56;
        ctx.fillStyle = '#543518';
        ctx.fillRect(lx - 15, wallY - 6, 30, 8);
        ctx.fillStyle = hasLogs.skillLevel >= 5 ? '#c4521c' : '#8d5b2d';
        ctx.beginPath();
        ctx.roundRect(lx - 13, wallY - 12, 26, 7, 3);
        ctx.fill();
      }

      if (hasOil) {
        const ox = gateLeft + gateW + 56;
        ctx.fillStyle = '#332924';
        ctx.beginPath();
        ctx.arc(ox, wallY - 5, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff8a24';
        ctx.beginPath();
        ctx.arc(ox, wallY - 6, 5.5 + Math.sin(now * 12) * 1.2, 0, Math.PI * 2);
        ctx.fill();
      }

      if (hasCatapult) {
        const cx = 64;
        ctx.fillStyle = '#633c1b';
        ctx.fillRect(cx - 12, wallY - 4, 24, 12);
        ctx.strokeStyle = '#9c6734';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx, wallY + 4);
        ctx.lineTo(cx, wallY - (hasCatapult.fireFlash > 0 ? 18 : 10));
        ctx.stroke();
        ctx.fillStyle = hasCatapult.skillLevel >= 5 ? '#ff7c2b' : '#8d8071';
        ctx.beginPath();
        ctx.arc(cx, wallY - (hasCatapult.fireFlash > 0 ? 18 : 10), 4.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Small garrison crest medallions along the lower wall stone face for each recruited General
      const crestX = [gateLeft - 74, gateLeft - 38, gateLeft + gateW + 38, gateLeft + gateW + 74];
      roster.forEach((slot, idx) => {
        if (!slot.unlocked) return;
        const cx = crestX[idx];
        const cy = wallY + 34;
        const out = slot.sallyStatus === 'active';
        ctx.save();
        ctx.globalAlpha = out ? 0.35 : 0.94;
        ctx.fillStyle = slot.general.color;
        ctx.strokeStyle = slot.sallyStatus === 'ready' ? '#ffe57f' : '#a88c62';
        ctx.lineWidth = slot.sallyStatus === 'ready' ? 2 : 1.2;
        ctx.beginPath();
        ctx.arc(cx, cy, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = '900 10px "Noto Serif SC", serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fff6de';
        ctx.fillText(slot.general.name[1] || slot.general.name[0], cx, cy + 3.5);
        ctx.restore();
      });
    }

    // 3. Corner Watchtowers with Pagoda Roofs & Fluttering Banners
    for (const side of [-1, 1]) {
      const tx = side === -1 ? 22 : W - 22;
      ctx.fillStyle = '#5e5042';
      ctx.fillRect(tx - 19, wallY - 12, 38, 48);
      ctx.fillStyle = '#7e6d5b';
      ctx.fillRect(tx - 21, wallY - 15, 42, 7);

      ctx.fillStyle = '#3c4957';
      ctx.beginPath();
      ctx.moveTo(tx - 24, wallY - 14);
      ctx.lineTo(tx, wallY - 27);
      ctx.lineTo(tx + 24, wallY - 14);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#d6ab56';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const flutter = Math.sin(now * 5.2 + tx) * 3;
      ctx.strokeStyle = '#e5bd67';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tx, wallY - 46);
      ctx.lineTo(tx, wallY - 24);
      ctx.stroke();

      ctx.fillStyle = '#c42921';
      ctx.beginPath();
      ctx.moveTo(tx, wallY - 44);
      ctx.lineTo(tx + 18 * -side, wallY - 40 + flutter);
      ctx.lineTo(tx + 13 * -side, wallY - 35 + flutter * 0.6);
      ctx.lineTo(tx + 18 * -side, wallY - 30 + flutter);
      ctx.lineTo(tx, wallY - 31);
      ctx.closePath();
      ctx.fill();
    }

    // 4. Central Gatehouse Arch & Swinging Timber Doors
    ctx.fillStyle = '#1b110a';
    ctx.beginPath();
    ctx.roundRect(gateLeft, wallY + 4, gateW, 48, [14, 14, 0, 0]);
    ctx.fill();

    if (gateOpen > 0.08) {
      const glow = ctx.createRadialGradient(W / 2, wallY + 26, 6, W / 2, wallY + 20, 54);
      glow.addColorStop(0, `rgba(255, 212, 102, ${gateOpen * 0.72})`);
      glow.addColorStop(1, 'rgba(255, 160, 48, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(gateLeft - 14, wallY - 24, gateW + 28, 72);
    }

    ctx.strokeStyle = '#b9a78e';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(gateLeft - 2, wallY + 3, gateW + 4, 49, [16, 16, 0, 0]);
    ctx.stroke();

    const doorW = (gateW / 2) * (1 - gateOpen * 0.88);
    if (doorW > 2) {
      const doorGrad = ctx.createLinearGradient(gateLeft, wallY + 6, gateLeft, wallY + 50);
      doorGrad.addColorStop(0, '#7c4522');
      doorGrad.addColorStop(1, '#4f2912');
      ctx.fillStyle = doorGrad;
      ctx.fillRect(gateLeft + 2, wallY + 9, doorW - 2, 42);
      ctx.fillRect(gateLeft + gateW - doorW, wallY + 9, doorW - 2, 42);

      ctx.fillStyle = '#332820';
      ctx.fillRect(gateLeft + 2, wallY + 20, doorW - 2, 3);
      ctx.fillRect(gateLeft + gateW - doorW, wallY + 20, doorW - 2, 3);
      ctx.fillRect(gateLeft + 2, wallY + 37, doorW - 2, 3);
      ctx.fillRect(gateLeft + gateW - doorW, wallY + 37, doorW - 2, 3);

      if (doorW > 13) {
        ctx.fillStyle = '#e8ba58';
        for (const dy of [15, 29, 44]) {
          ctx.beginPath();
          ctx.arc(gateLeft + doorW * 0.55, wallY + dy, 2.2, 0, Math.PI * 2);
          ctx.arc(gateLeft + gateW - doorW * 0.55, wallY + dy, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Mini Gatehouse Signboard Plaque
    ctx.fillStyle = '#3a1b10';
    ctx.strokeStyle = '#e2b254';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(W / 2 - 22, wallY - 12, 44, 15, 3);
    ctx.fill();
    ctx.stroke();
    ctx.font = '900 10px "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe399';
    ctx.fillText('孤 城', W / 2, wallY - 1);
  }

  drawWallArcher(ctx, x, y, firing, evolved) {
    ctx.save();
    ctx.translate(x, y + (firing ? 2 : 0));
    ctx.fillStyle = evolved ? '#d49a2a' : '#b83227';
    ctx.beginPath();
    ctx.roundRect(-5.5, -2, 11, 9, 3);
    ctx.fill();
    ctx.fillStyle = evolved ? '#ffe278' : '#d5c7b2';
    ctx.beginPath();
    ctx.arc(0, -5, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = evolved ? '#ffdf6b' : '#7c4c22';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -6, 8, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.restore();
  }

  // ================= Multi-Part Q-Style Miniatures (with Parabolic Tumble!) =================

  drawEnemy(ctx, e, now) {
    const airborne = e.airZ > 0;
    const stride = e.stunTimer > 0 || airborne ? 0 : Math.sin(e.wobblePhase);
    const bob = airborne ? 0 : Math.abs(stride) * 2.2;
    const hit = e.hitFlash > 0;
    // Ram pulls back while winding up, jolts forward on slam recoil!
    const ramShift = e.ramSlamDmg > 0 ? -e.ramCharge * 8 + e.ramSlamRecoil * 10 : 0;

    ctx.save();
    ctx.translate(e.x, e.y + ramShift);

    // Anchored Ground Shadow (shrinks while knocked airborne!)
    const shScale = clamp(1 - e.airZ / 110, 0.48, 1);
    ctx.fillStyle = 'rgba(32, 20, 10, 0.32)';
    ctx.beginPath();
    ctx.ellipse(0, e.radius * 0.78, e.radius * 0.98 * shScale, e.radius * 0.46 * shScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Violet Haste Aura from Strategist Ritual
    if (e.hasteTimer > 0) {
      ctx.strokeStyle = `rgba(192, 132, 252, ${0.55 + Math.sin(now * 14) * 0.25})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(0, e.radius * 0.65, e.radius * 1.15, e.radius * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Airborne elevation + tumble rotation!
    ctx.save();
    ctx.translate(0, -bob - e.airZ);
    if (airborne) ctx.rotate(e.rot);

    if (e.isSupply) this.drawSupplyWagon(ctx, e, hit, now);
    else if (e.isWoodSiege) this.drawSiegeVehicle(ctx, e, hit, now);
    else if (e.isEnemyGeneral) this.drawEnemyGeneral(ctx, e, hit, stride, now);
    else this.drawInfantryUnit(ctx, e, hit, stride);

    ctx.restore();

    // Radiant Cobalt Shield Dome (granted by Enemy Bulwark!)
    if (e.shieldHp > 0) {
      ctx.save();
      const pulse = 0.7 + Math.sin(now * 10 + e.x) * 0.2;
      ctx.fillStyle = `rgba(59, 130, 246, ${0.18 * pulse})`;
      ctx.strokeStyle = `rgba(147, 197, 253, ${0.85 * pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -e.airZ - 2, e.radius + 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Ram Charge Slam Telegraph Bar
    if (e.ramCharge > 0.04) {
      const bw = e.radius * 2.1;
      ctx.fillStyle = 'rgba(22, 10, 6, 0.85)';
      ctx.fillRect(-bw / 2, e.radius + 7, bw, 5);
      ctx.fillStyle = e.ramCharge > 0.75 ? '#ff3c28' : '#ffb838';
      ctx.fillRect(-bw / 2, e.radius + 7, bw * clamp(e.ramCharge, 0, 1), 5);
    }

    // Enemy General Overhead Telegraph Callout + Progress Bar!
    if (e.isEnemyGeneral && (e.castState === 'telegraph' || e.castState === 'charging')) {
      const prog =
        e.castState === 'charging'
          ? 1
          : clamp(1 - e.castTimer / Math.max(0.1, e.castTelegraphMax), 0, 1);
      const counterNameMap = {
        zhangliao: '张辽破!',
        zhangfei: '张飞破!',
        zhouyu: '周瑜破!',
        lvbu: '吕布破!',
      };
      const tagColor =
        e.castType === 'charge'
          ? '#ff4d3d'
          : e.castType === 'ritual'
            ? '#c084fc'
            : e.castType === 'shield'
              ? '#60a5fa'
              : '#fbbf24';
      const label = `⚡${e.castName.slice(0, 4)}·${counterNameMap[e.counterGeneralId] || '破招'}`;
      const py = -e.radius - 30 - e.airZ;
      ctx.save();
      ctx.fillStyle = 'rgba(22, 10, 8, 0.9)';
      ctx.strokeStyle = tagColor;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(-48, py - 11, 96, 17, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = tagColor;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(-46, py - 9, 92 * prog, 13);
      ctx.globalAlpha = 1;

      ctx.font = '900 9.5px "Noto Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff7e0';
      ctx.fillText(label, 0, py + 1);
      ctx.restore();
    }

    // Status marks above unit
    if (e.arrowMark > 0 && !e.isEnemyGeneral) {
      ctx.fillStyle = '#ffe15c';
      ctx.strokeStyle = '#5c2808';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, -e.radius - 15 - e.airZ);
      ctx.lineTo(4.5, -e.radius - 10 - e.airZ);
      ctx.lineTo(0, -e.radius - 5 - e.airZ);
      ctx.lineTo(-4.5, -e.radius - 10 - e.airZ);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    if (e.stunTimer > 0) {
      const a = now * 7;
      for (let k = 0; k < 2; k++) {
        const sx = Math.cos(a + k * Math.PI) * (e.isEnemyGeneral ? 14 : 9);
        const sy = -e.radius - 13 - e.airZ + Math.sin(a + k * Math.PI) * 3;
        ctx.fillStyle = '#fff078';
        ctx.beginPath();
        ctx.arc(sx, sy, e.isEnemyGeneral ? 3.2 : 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (!e.isBoss && (e.hp < e.maxHp || e.shieldHp > 0 || e.isSupply || e.isWoodSiege || e.isEnemyGeneral)) {
      const bw = e.isEnemyGeneral ? Math.max(46, e.radius * 2.3) : Math.max(22, e.radius * 1.9);
      const bh = e.isEnemyGeneral ? 6 : 4;
      const by = -e.radius - (e.isEnemyGeneral ? 14 : 10) - e.airZ;
      ctx.fillStyle = 'rgba(20, 12, 8, 0.85)';
      ctx.beginPath();
      ctx.roundRect(-bw / 2 - 1, by - 1, bw + 2, bh + 2, 2.5);
      ctx.fill();
      ctx.fillStyle = e.isSupply ? '#ffd24d' : e.isEnemyGeneral ? '#f04438' : '#e44234';
      ctx.fillRect(-bw / 2, by, bw * clamp(e.hp / e.maxHp, 0, 1), bh);
      if (e.shieldHp > 0) {
        const sRatio = clamp(e.shieldHp / Math.max(1, e.maxShieldHp || e.maxHp * 0.5), 0, 1);
        ctx.fillStyle = '#60a5fa';
        ctx.fillRect(-bw / 2, by - 2.5, bw * sRatio, 2.5);
      }
    }

    ctx.restore();
  }

  drawEnemyGeneral(ctx, e, hit, stride, now) {
    const r = e.radius;
    const flutter = Math.sin(now * 8 + e.x) * 3;

    // Grounded dark command halo
    ctx.strokeStyle =
      e.castState === 'telegraph' || e.castState === 'charging'
        ? '#ffe066'
        : e.helmet;
    ctx.lineWidth = e.castState === 'telegraph' ? 2.8 : 1.8;
    ctx.beginPath();
    ctx.ellipse(0, r * 0.55, r * 1.05, r * 0.5, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Fluttering enemy general war-flag on back
    ctx.strokeStyle = '#d4b483';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.72, r * 0.2);
    ctx.lineTo(-r * 0.72, -r * 1.35);
    ctx.stroke();
    ctx.fillStyle = e.color;
    ctx.beginPath();
    ctx.moveTo(-r * 0.72, -r * 1.35);
    ctx.lineTo(-r * 0.72 - 15, -r * 1.15 + flutter);
    ctx.lineTo(-r * 0.72, -r * 0.8);
    ctx.closePath();
    ctx.fill();

    // Heavy armored cloak & torso
    ctx.fillStyle = hit ? '#ffffff' : e.color;
    ctx.strokeStyle = e.helmet;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(-r * 0.86, -r * 0.42, r * 1.72, r * 1.18, 8);
    ctx.fill();
    ctx.stroke();

    // Pauldrons
    ctx.fillStyle = hit ? '#ffffff' : '#2a2224';
    ctx.strokeStyle = e.helmet;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(-r * 0.78, -r * 0.08, r * 0.36, 0, Math.PI * 2);
    ctx.arc(r * 0.78, -r * 0.08, r * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Helmeted head with horned crown
    ctx.fillStyle = hit ? '#ffffff' : '#261d1c';
    ctx.strokeStyle = e.helmet;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -r * 0.38, r * 0.54, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Crown horns
    ctx.strokeStyle = e.helmet;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.25, -r * 0.86);
    ctx.lineTo(-r * 0.58, -r * 1.18);
    ctx.moveTo(r * 0.25, -r * 0.86);
    ctx.lineTo(r * 0.58, -r * 1.18);
    ctx.stroke();

    // Signature enemy weapon silhouette
    if (e.castType === 'charge') {
      // Heavy crimson charging spear
      ctx.strokeStyle = '#ffd275';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(r * 0.78, -r * 0.9);
      ctx.lineTo(r * 0.78, r * 1.15 + stride * 2);
      ctx.stroke();
      ctx.fillStyle = '#ff6044';
      ctx.beginPath();
      ctx.moveTo(r * 0.78, r * 1.5 + stride * 2);
      ctx.lineTo(r * 0.52, r * 0.95 + stride * 2);
      ctx.lineTo(r * 1.04, r * 0.95 + stride * 2);
      ctx.closePath();
      ctx.fill();
    } else if (e.castType === 'ritual') {
      // Glowing violet strategist staff
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(r * 0.8, r * 0.7);
      ctx.lineTo(r * 0.8, -r * 1.05);
      ctx.stroke();
      ctx.fillStyle = '#f3e8ff';
      ctx.beginPath();
      ctx.arc(r * 0.8, -r * 1.12, 4.5 + Math.sin(now * 10) * 1, 0, Math.PI * 2);
      ctx.fill();
    } else if (e.castType === 'shield') {
      // Colossal cobalt tower shield in front
      ctx.fillStyle = hit ? '#ffffff' : '#254a78';
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-r * 0.92, r * 0.25, r * 1.84, 12, 4);
      ctx.fill();
      ctx.stroke();
    }

    // Center calligraphic general sigil (锋 / 谋 / 壁)
    ctx.font = '900 12px "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff5dc';
    ctx.fillText(e.shortChar || '将', 0, -r * 0.22 + 5);
  }

  drawInfantryUnit(ctx, e, hit, stride) {
    const r = e.radius;
    ctx.fillStyle = '#261e19';
    ctx.beginPath();
    ctx.ellipse(-r * 0.35, r * 0.55 + stride * 2, 3, 2.2, 0, 0, Math.PI * 2);
    ctx.ellipse(r * 0.35, r * 0.55 - stride * 2, 3, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    if (e.weakToArrows) {
      ctx.strokeStyle = '#d4aa62';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(r * 0.55, -13);
      ctx.lineTo(r * 0.55, 11);
      ctx.moveTo(r * 1.15, -13);
      ctx.lineTo(r * 1.15, 11);
      for (let ly = -10; ly <= 8; ly += 4.5) {
        ctx.moveTo(r * 0.55, ly);
        ctx.lineTo(r * 1.15, ly);
      }
      ctx.stroke();
    } else if (!e.shielded) {
      ctx.strokeStyle = '#6f4c2b';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(r * 0.8, -r * 0.9);
      ctx.lineTo(r * 0.8, r * 1.25 + stride * 1.5);
      ctx.stroke();
      ctx.fillStyle = '#dce5ef';
      ctx.beginPath();
      ctx.moveTo(r * 0.8, r * 1.55 + stride * 1.5);
      ctx.lineTo(r * 0.55, r * 1.05 + stride * 1.5);
      ctx.lineTo(r * 1.05, r * 1.05 + stride * 1.5);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = hit ? '#ffffff' : e.color;
    ctx.strokeStyle = '#1e252e';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-r * 0.82, -r * 0.35, r * 1.64, r * 1.05, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = hit ? '#ffffff' : e.helmet;
    ctx.beginPath();
    ctx.arc(-r * 0.72, -r * 0.1, r * 0.35, 0, Math.PI * 2);
    ctx.arc(r * 0.72, -r * 0.1, r * 0.35, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = hit ? '#ffffff' : '#f2cfb0';
    ctx.beginPath();
    ctx.arc(0, -r * 0.25, r * 0.56, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = hit ? '#ffffff' : e.helmet;
    ctx.strokeStyle = '#253140';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(0, -r * 0.42, r * 0.62, Math.PI * 0.95, Math.PI * 2.05);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = e.weakToArrows ? '#a962d6' : '#c93a32';
    ctx.beginPath();
    ctx.arc(0, -r * 1.02, 2.3, 0, Math.PI * 2);
    ctx.fill();

    if (e.shielded) {
      ctx.save();
      if (e.stunTimer > 0) ctx.rotate(0.45);
      const sw = r * 1.85;
      const sh = 10;
      ctx.fillStyle = hit ? '#ffffff' : e.armorBreak > 0 ? '#7c8794' : '#4a5a6e';
      ctx.strokeStyle = '#dce7f2';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(-sw / 2, r * 0.22, sw, sh, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#d9a441';
      ctx.beginPath();
      ctx.arc(0, r * 0.22 + sh / 2, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  drawSupplyWagon(ctx, e, hit, now) {
    const dir = e.vx >= 0 ? 1 : -1;
    ctx.fillStyle = hit ? '#ffffff' : '#7b481b';
    ctx.strokeStyle = '#361d09';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-21, -12, 42, 24, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = hit ? '#ffffff' : '#e8be59';
    ctx.beginPath();
    ctx.ellipse(-7, -3, 8, 6, 0, 0, Math.PI * 2);
    ctx.ellipse(6, -3, 8, 6, 0, 0, Math.PI * 2);
    ctx.ellipse(0, 3, 9, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#996c1b';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#2d1a0b';
    ctx.fillRect(-16, 10, 9, 5);
    ctx.fillRect(7, 10, 9, 5);
    ctx.fillRect(-16, -15, 9, 4);
    ctx.fillRect(7, -15, 9, 4);

    ctx.strokeStyle = '#f5dc93';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(0, -25);
    ctx.stroke();
    ctx.fillStyle = '#e5a41e';
    ctx.fillRect(0, -25, 13 * -dir, 9);
    ctx.font = '900 9px "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#381e06';
    ctx.fillText('粮', 6.5 * -dir, -17.5);

    const g = 0.5 + Math.sin(now * 8) * 0.5;
    ctx.strokeStyle = `rgba(255, 228, 110, ${0.4 + g * 0.5})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 23 + g * 3, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawDrumCart(ctx, e, hit, now) {
    const beat = Math.sin(now * 10) > 0.65 ? 1.07 : 1;
    ctx.save();
    ctx.scale(beat, beat);
    ctx.fillStyle = hit ? '#ffffff' : '#59291d';
    ctx.strokeStyle = '#29100a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-20, -16, 40, 32, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = hit ? '#ffffff' : '#a8221b';
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f7e5be';
    ctx.strokeStyle = '#d99f38';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.font = '900 11px "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7d1812';
    ctx.fillText('鼓', 0, 4);
    ctx.restore();
  }

  drawSiegeVehicle(ctx, e, hit, now) {
    const w = e.radius * 1.65;
    const h = e.radius * 1.85;

    ctx.fillStyle = '#28180d';
    for (const wx of [-w / 2 - 4, w / 2 - 2]) {
      ctx.fillRect(wx, -h * 0.35, 6, 12);
      ctx.fillRect(wx, h * 0.12, 6, 12);
    }

    ctx.fillStyle = hit ? '#ffffff' : e.color;
    ctx.strokeStyle = e.helmet;
    ctx.lineWidth = e.isBoss ? 3.2 : 2.2;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 7);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 224, 168, 0.3)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -h / 2 + 3);
    ctx.lineTo(0, h / 2 - 3);
    ctx.stroke();

    ctx.fillStyle = e.isBoss ? '#f7c348' : '#b7c2cc';
    ctx.strokeStyle = '#2c221b';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-10, h / 2 - 3);
    ctx.lineTo(10, h / 2 - 3);
    ctx.lineTo(0, h / 2 + (e.isBoss ? 18 : 13));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Visible battle-damage burn flicker when < 55% HP
    if (e.hp / e.maxHp < 0.55) {
      ctx.fillStyle = 'rgba(255, 134, 38, 0.78)';
      ctx.beginPath();
      ctx.arc(-w * 0.2, -h * 0.15, 5 + Math.sin(now * 18) * 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (e.isBoss) {
      const wave = Math.sin(now * 6) * 4;
      for (const side of [-1, 1]) {
        const fx = side * (w * 0.38);
        ctx.strokeStyle = '#ffd96b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(fx, -h / 2 + 2);
        ctx.lineTo(fx, -h / 2 - 22);
        ctx.stroke();
        ctx.fillStyle = '#c41e1e';
        ctx.beginPath();
        ctx.moveTo(fx, -h / 2 - 22);
        ctx.lineTo(fx + side * 14, -h / 2 - 16 + wave);
        ctx.lineTo(fx, -h / 2 - 10);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#8f1713';
      ctx.strokeStyle = '#ffd666';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = '900 14px "Noto Serif SC", serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe58c';
      ctx.fillText('帅', 0, 5);
    } else {
      ctx.font = '900 12px "Noto Serif SC", serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff0cc';
      ctx.fillText('冲', 0, 4);
    }
  }

  // ================= Grounded Cavalry Heroes (incl. Red Hare Lu Bu!) =================

  drawRetinueRider(ctx, r, general, now) {
    const spd = Math.hypot(r.vx || 0, r.vy || 0);
    const moveFactor = clamp(spd / 95, 0, 1);
    const strideSin = Math.sin(r.phase);
    const gallopHop = Math.max(0, strideSin) * 2.4 * moveFactor;
    const lean = clamp((r.vx || 0) * 0.0022, -0.22, 0.22);

    ctx.save();
    ctx.translate(r.x, r.y);

    const shScale = 1 - gallopHop * 0.05;
    ctx.fillStyle = 'rgba(26, 15, 8, 0.36)';
    ctx.beginPath();
    ctx.ellipse(0, 9, 9.5 * shScale, 4.8 * shScale, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, -gallopHop);
    ctx.rotate(lean);

    const legSwing = strideSin * 3.8 * moveFactor;
    ctx.strokeStyle = '#3d2414';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4, 4);
    ctx.lineTo(-4.5, 9.5 + legSwing);
    ctx.moveTo(4, 4);
    ctx.lineTo(4.5, 9.5 - legSwing);
    ctx.moveTo(-3.5, -2);
    ctx.lineTo(-4.5, 3 - legSwing);
    ctx.moveTo(3.5, -2);
    ctx.lineTo(4.5, 3 + legSwing);
    ctx.stroke();

    ctx.fillStyle = '#633f26';
    ctx.strokeStyle = '#2b190d';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 1.5, 6.8, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const flutter = Math.sin(now * 12 + r.phase) * 2 * moveFactor;
    ctx.fillStyle = general.color;
    ctx.beginPath();
    ctx.moveTo(-5.5, 0);
    ctx.lineTo(5.5, 0);
    ctx.lineTo(4 + flutter, 11);
    ctx.lineTo(-4 + flutter, 11);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = general.color;
    ctx.strokeStyle = '#ffe79c';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, -2.5, 5.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fff5d6';
    ctx.beginPath();
    ctx.arc(0, -4.2, 2.8, 0, Math.PI * 2);
    ctx.fill();

    const thrust = r.swingAnim > 0 ? -5 : 0;
    ctx.strokeStyle = '#f6df9d';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(5.5, 4);
    ctx.lineTo(6.5, -13 + thrust);
    ctx.stroke();

    ctx.restore();
  }

  drawGeneralHero(ctx, s, g, now) {
    const spd = Math.hypot(s.vx || 0, s.vy || 0);
    const moveFactor = clamp(spd / 110, 0, 1);
    const strideSin = Math.sin(s.stridePhase || now * 11);
    const gallopHop = Math.max(0, strideSin) * 3.4 * moveFactor;
    const lean = clamp((s.vx || 0) * 0.0024, -0.26, 0.26);
    const swingKick = s.swingAnim > 0 ? Math.sin((s.swingAnim / 0.22) * Math.PI) : 0;

    ctx.save();
    ctx.translate(s.x, s.y);

    const shScale = 1 - gallopHop * 0.04;
    ctx.fillStyle = 'rgba(26, 15, 8, 0.42)';
    ctx.beginPath();
    ctx.ellipse(0, 14, 17 * shScale, 8.5 * shScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Grounded Command Halo
    ctx.strokeStyle =
      s.flameBuff > 0
        ? 'rgba(255, 125, 28, 0.85)'
        : g.id === 'lvbu'
          ? 'rgba(255, 82, 118, 0.88)'
          : 'rgba(255, 224, 114, 0.72)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, 12, 23 + Math.sin(now * 8) * 1.5, 12, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.translate(0, -gallopHop);
    ctx.rotate(lean);

    // Distinct legendary warhorses (Red Hare for Lu Bu!)
    const horseCol =
      g.id === 'lvbu'
        ? '#a6221c'
        : g.id === 'zhouyu'
          ? '#ede4d5'
          : g.id === 'zhangfei'
            ? '#2c292b'
            : '#7a3f22';
    const horseLegCol =
      g.id === 'lvbu'
        ? '#691310'
        : g.id === 'zhouyu'
          ? '#b8ac99'
          : g.id === 'zhangfei'
            ? '#1c191b'
            : '#4a2412';

    const legSwing = strideSin * 5.2 * moveFactor;
    ctx.strokeStyle = horseLegCol;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-6, 7);
    ctx.lineTo(-7, 15 + legSwing);
    ctx.moveTo(6, 7);
    ctx.lineTo(7, 15 - legSwing);
    ctx.moveTo(-6.5, -3);
    ctx.lineTo(-8, 5 - legSwing);
    ctx.moveTo(6.5, -3);
    ctx.lineTo(8, 5 + legSwing);
    ctx.stroke();

    ctx.fillStyle = horseCol;
    ctx.strokeStyle = '#24140b';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(0, 2, 11, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const headNod = -strideSin * 1.6 * moveFactor;
    ctx.fillStyle = horseCol;
    ctx.beginPath();
    ctx.ellipse(0, -14 + headNod, 4.8, 6.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = g.color;
    ctx.fillRect(-9.5, -2, 19, 9.5);
    ctx.strokeStyle = '#ffd966';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(-9.5, -2, 19, 9.5);

    const capeSway = Math.sin(now * 12) * 3.5 * (0.35 + moveFactor * 0.65);
    ctx.fillStyle = g.color;
    ctx.beginPath();
    ctx.moveTo(-9.5, -4);
    ctx.lineTo(9.5, -4);
    ctx.lineTo(7.5 + capeSway, 15);
    ctx.lineTo(-7.5 + capeSway, 15);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = g.color;
    ctx.strokeStyle = '#fff0b3';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, -5, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Twin Hero Plumes (Extra long pheasant plumes for Lu Bu!)
    const plumeScale = g.id === 'lvbu' ? 1.45 : 1;
    ctx.strokeStyle = g.id === 'lvbu' ? '#ffcf48' : '#ffe275';
    ctx.lineWidth = g.id === 'lvbu' ? 2.3 : 1.9;
    ctx.beginPath();
    ctx.moveTo(-3, -15);
    ctx.quadraticCurveTo(-12 * plumeScale, -24 * plumeScale, -15 * plumeScale + capeSway * 0.5, -17);
    ctx.moveTo(3, -15);
    ctx.quadraticCurveTo(12 * plumeScale, -24 * plumeScale, 15 * plumeScale + capeSway * 0.5, -17);
    ctx.stroke();

    ctx.font = '900 12px "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff9e6';
    ctx.fillText(g.name[1] || g.name[0], 0, -1);

    // Signature Weapon with Swing Recoil
    ctx.save();
    ctx.translate(10, 2);
    ctx.rotate(-0.15 - swingKick * 1.15);
    ctx.strokeStyle = s.flameBuff > 0 ? '#ff942e' : '#f7e5b0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 8);
    ctx.lineTo(3, g.id === 'lvbu' ? -28 : -24);
    ctx.stroke();

    ctx.fillStyle = s.flameBuff > 0 ? '#ffae3d' : g.id === 'lvbu' ? '#ff6987' : '#fff4d4';
    if (g.id === 'lvbu') {
      // Fangtian Huaji twin-crescent halberd head
      ctx.beginPath();
      ctx.arc(-1, -24, 5.5, Math.PI * 0.6, Math.PI * 1.4);
      ctx.arc(7, -24, 5.5, -Math.PI * 0.4, Math.PI * 0.4);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(3, -24, 5.5, -Math.PI * 0.7, Math.PI * 0.4);
      ctx.fill();
    }
    ctx.restore();

    if (s.carriedChests > 0) {
      ctx.save();
      ctx.rotate(-lean);
      ctx.fillStyle = 'rgba(38, 18, 8, 0.9)';
      ctx.strokeStyle = '#ffe170';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(-24, -46, 48, 16, 8);
      ctx.fill();
      ctx.stroke();
      ctx.font = '900 10px "Noto Sans SC", sans-serif';
      ctx.fillStyle = '#ffe46e';
      ctx.fillText(`💎 ×${s.carriedChests}`, 0, -34.5);
      ctx.restore();
    }

    if (s.status === 'active') {
      ctx.save();
      ctx.rotate(-lean);
      const bw = 38;
      ctx.fillStyle = 'rgba(20, 12, 8, 0.8)';
      ctx.beginPath();
      ctx.roundRect(-bw / 2 - 1, 21, bw + 2, 6, 3);
      ctx.fill();
      ctx.fillStyle = '#ffd95e';
      ctx.fillRect(-bw / 2, 22, bw * clamp(s.phaseTimer / s.stayMax, 0, 1), 4);
      ctx.restore();
    }

    ctx.restore();
  }

  // ================= Weapons, Loot & VFX =================

  drawSlashArc(ctx, sl) {
    const a = clamp(sl.life / sl.maxLife, 0, 1);
    ctx.save();
    ctx.translate(sl.x, sl.y);
    ctx.rotate(sl.angle);
    ctx.globalAlpha = a;
    ctx.strokeStyle = sl.color;
    ctx.lineWidth = sl.width * a;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, sl.radius, -sl.sweep / 2, sl.sweep / 2);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.5, sl.width * 0.35 * a);
    ctx.beginPath();
    ctx.arc(0, 0, sl.radius, -sl.sweep * 0.38, sl.sweep * 0.38);
    ctx.stroke();
    ctx.restore();
  }

  drawOilPool(ctx, p, now) {
    const alpha = clamp(p.life / 1.1, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(34, 20, 12, 0.72)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.radius, p.radius * 0.72, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(p.x + p.radius * 0.32, p.y + 4, p.radius * 0.55, p.radius * 0.42, -0.2, 0, Math.PI * 2);
    ctx.fill();

    const grad = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, p.radius);
    grad.addColorStop(0, 'rgba(255, 215, 84, 0.78)');
    grad.addColorStop(0.55, 'rgba(235, 92, 22, 0.58)');
    grad.addColorStop(1, 'rgba(180, 32, 10, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.radius, p.radius * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + p.x * 0.1;
      const fx = p.x + Math.cos(ang) * p.radius * 0.48;
      const fy = p.y + Math.sin(ang) * p.radius * 0.34;
      const fh = 10 + Math.sin(now * 16 + i * 2.1) * 5;
      ctx.fillStyle = i % 2 === 0 ? '#ff9124' : '#ffd24d';
      ctx.beginPath();
      ctx.moveTo(fx - 5, fy);
      ctx.quadraticCurveTo(fx, fy - fh * 1.4, fx + 5, fy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  drawChest(ctx, ch, now) {
    const bob = Math.sin(ch.bob) * 3.5;
    ctx.save();
    ctx.translate(ch.x, ch.y + bob);

    ctx.save();
    ctx.rotate(now * 1.4);
    ctx.fillStyle = 'rgba(255, 226, 106, 0.28)';
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-4, -26);
      ctx.lineTo(4, -26);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    ctx.fillStyle = 'rgba(36, 18, 8, 0.32)';
    ctx.beginPath();
    ctx.ellipse(0, 12 - bob * 0.5, 14, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#a82b18';
    ctx.strokeStyle = '#ffe06b';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(-13, -10, 26, 20, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#c83c24';
    ctx.fillRect(-11, -8, 22, 6);
    ctx.fillStyle = '#ffe77a';
    ctx.fillRect(-13, -2, 26, 3.5);
    ctx.fillRect(-3.5, -5, 7, 9);

    const frac = clamp(ch.life / ch.maxLife, 0, 1);
    ctx.strokeStyle = frac < 0.3 ? '#ff4a38' : '#fff0a8';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, 19, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
    ctx.stroke();
    ctx.restore();
  }

  drawArrow(ctx, a) {
    const ang = Math.atan2(a.vy, a.vx);
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(ang);

    const trailGrad = ctx.createLinearGradient(-26, 0, 2, 0);
    trailGrad.addColorStop(0, 'rgba(255, 240, 190, 0)');
    trailGrad.addColorStop(
      1,
      a.flaming
        ? 'rgba(255, 132, 34, 0.85)'
        : a.evolved
          ? 'rgba(255, 212, 72, 0.7)'
          : 'rgba(255, 248, 224, 0.45)'
    );
    ctx.strokeStyle = trailGrad;
    ctx.lineWidth = a.evolved || a.flaming ? 4 : 2.2;
    ctx.beginPath();
    ctx.moveTo(-26, 0);
    ctx.lineTo(2, 0);
    ctx.stroke();

    ctx.strokeStyle = a.evolved ? '#ffe266' : '#85582e';
    ctx.lineWidth = a.evolved ? 2.6 : 2;
    ctx.beginPath();
    ctx.moveTo(-13, 0);
    ctx.lineTo(7, 0);
    ctx.stroke();

    ctx.strokeStyle = a.evolved ? '#fff4b8' : '#f7f1e3';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-13, 0);
    ctx.lineTo(-16, -3.5);
    ctx.moveTo(-13, 0);
    ctx.lineTo(-16, 3.5);
    ctx.stroke();

    ctx.fillStyle = a.flaming ? '#ff7c1c' : a.evolved ? '#ff9922' : '#dfe7ef';
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(3, -3.5);
    ctx.lineTo(4.5, 0);
    ctx.lineTo(3, 3.5);
    ctx.closePath();
    ctx.fill();

    if (a.flaming) {
      ctx.fillStyle = '#ffe052';
      ctx.beginPath();
      ctx.arc(8, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawRollingLog(ctx, lg) {
    ctx.save();
    ctx.translate(lg.x, lg.y);
    ctx.fillStyle = 'rgba(30, 18, 9, 0.34)';
    ctx.beginPath();
    ctx.roundRect(-lg.width / 2, -2, lg.width, 18, 7);
    ctx.fill();

    const grad = ctx.createLinearGradient(0, -11, 0, 11);
    grad.addColorStop(0, lg.evolved ? '#e06422' : '#b27a45');
    grad.addColorStop(0.45, lg.evolved ? '#8e3413' : '#7b4f26');
    grad.addColorStop(1, '#432710');
    ctx.fillStyle = grad;
    ctx.strokeStyle = lg.evolved ? '#ffb64d' : '#38200d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-lg.width / 2, -10, lg.width, 20, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#d8b482';
    ctx.beginPath();
    ctx.ellipse(-lg.width / 2 + 4, 0, 3.5, 8, 0, 0, Math.PI * 2);
    ctx.ellipse(lg.width / 2 - 4, 0, 3.5, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    const phase = ((lg.rot * 5) % 16) - 8;
    ctx.strokeStyle = '#332b26';
    ctx.lineWidth = 2.6;
    for (const bx of [-lg.width * 0.24, lg.width * 0.24]) {
      ctx.beginPath();
      ctx.moveTo(bx, -10);
      ctx.lineTo(bx, 10);
      ctx.stroke();
    }

    ctx.fillStyle = lg.evolved ? '#ffd666' : '#cfd8e3';
    for (let sx = -lg.width * 0.36; sx <= lg.width * 0.36; sx += 16) {
      ctx.beginPath();
      ctx.arc(sx, phase * 0.85, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawOilJar(ctx, j, now) {
    const t = clamp(j.t / j.flight, 0, 1);
    const arc = Math.sin(t * Math.PI) * 64;
    const x = j.sx + (j.tx - j.sx) * t;
    const y = j.sy + (j.ty - j.sy) * t - arc;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * 9);
    ctx.fillStyle = '#6b3319';
    ctx.strokeStyle = '#2d1408';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ff9d2e';
    ctx.beginPath();
    ctx.arc(0, -7, 3.8 + Math.sin(now * 25), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawBoulder(ctx, b) {
    const t = clamp(b.t / b.flight, 0, 1);
    const arc = Math.sin(t * Math.PI) * 125;
    const x = b.sx + (b.tx - b.sx) * t;
    const y = b.sy + (b.ty - b.sy) * t - arc;
    const sz = 10 + Math.sin(t * Math.PI) * 8;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * 6);
    ctx.fillStyle = b.evolved ? '#b33215' : '#65594c';
    ctx.strokeStyle = '#2d251d';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const r = sz * (i % 2 === 0 ? 1.05 : 0.82);
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = b.evolved ? '#ffad38' : '#9c8e7d';
    ctx.beginPath();
    ctx.arc(-sz * 0.25, -sz * 0.25, sz * 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
