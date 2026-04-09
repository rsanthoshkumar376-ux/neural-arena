// =====================================================
//  NEURAL ARENA — AI Adaptive Strategy Game
//  Full game logic: A* pathfinding, Q-Learning AI,
//  Genetic wave evolution, Particle FX, Tower Defense
// =====================================================

// ---- TOWER DEFINITIONS ----
const TOWER_TYPES = [
  {
    id: 'pulse',    name: 'PULSE',    icon: '⚡', color: '#00f5ff',
    cost: 50,       dmg: 18,         range: 130,  rate: 0.8,  special: 'fast',
    desc: 'Fast multi-shot. Low dmg.',
    upgraded: { dmg: 35, range: 160, rate: 1.2 }
  },
  {
    id: 'inferno',  name: 'INFERNO',  icon: '🔥', color: '#ff6b35',
    cost: 80,       dmg: 30,         range: 110,  rate: 0.5,  special: 'burn',
    desc: 'Burns enemies, AoE slow.',
    upgraded: { dmg: 60, range: 140, rate: 0.7 }
  },
  {
    id: 'vortex',   name: 'VORTEX',   icon: '🌀', color: '#a855f7',
    cost: 100,      dmg: 20,         range: 120,  rate: 0.4,  special: 'pull',
    desc: 'Pulls enemies into range.',
    upgraded: { dmg: 40, range: 160, rate: 0.6 }
  },
  {
    id: 'tesla',    name: 'TESLA',    icon: '⚡⚡', color: '#22c55e',
    cost: 120,      dmg: 40,         range: 140,  rate: 0.45, special: 'chain',
    desc: 'Chains to 3 nearby enemies.',
    upgraded: { dmg: 80, range: 180, rate: 0.6 }
  },
  {
    id: 'sniper',   name: 'SNIPER',   icon: '🎯', color: '#f59e0b',
    cost: 90,       dmg: 80,         range: 260,  rate: 0.3,  special: 'pierce',
    desc: 'Extreme range, high dmg.',
    upgraded: { dmg: 160, range: 340, rate: 0.4 }
  },
];

// ---- ENEMY TYPES (base stats) ----
const ENEMY_BASE = [
  { type: 'scout',  color: '#00f5ff', hp: 80,  speed: 2.2, reward: 10, size: 10, armor: 0   },
  { type: 'tank',   color: '#f59e0b', hp: 300, speed: 1.0, reward: 25, size: 15, armor: 0.3 },
  { type: 'swarm',  color: '#22c55e', hp: 50,  speed: 3.0, reward: 8,  size: 7,  armor: 0   },
  { type: 'ghost',  color: '#a855f7', hp: 120, speed: 1.8, reward: 20, size: 11, armor: 0.2 },
  { type: 'boss',   color: '#ef4444', hp: 800, speed: 0.7, reward: 80, size: 20, armor: 0.5 },
];

// ---- GRID CONFIG ----
const COLS = 28, ROWS = 18, CELL = 36;
const PATH_START_COL = 0, PATH_END_COL = COLS - 1;
const PATH_ROW = Math.floor(ROWS / 2);

// ---- GAME STATE ----
let state = {};
let canvas, ctx;
let animId = null;
let lastTime = 0;

// ---- PARTICLES ----
let particles = [];
let floatTexts = [];

// ---- AI Q-TABLE ----
// States: [lowHealth, midHealth, highHealth] x enemy types
// Actions: prefer_first, prefer_last, prefer_strongest, prefer_weakest
let qTable = {};
const Q_ACTIONS = ['first','last','strongest','weakest'];
const ALPHA = 0.1, GAMMA = 0.9, EPSILON = 0.3;

function initQTable() {
  ['low','mid','high'].forEach(h => {
    ENEMY_BASE.forEach(e => {
      const key = `${h}_${e.type}`;
      qTable[key] = {};
      Q_ACTIONS.forEach(a => { qTable[key][a] = Math.random() * 0.1; });
    });
  });
}

function qState(enemy, wave) {
  const hp = enemy.hp / enemy.maxHp;
  const h = hp < 0.33 ? 'low' : hp < 0.66 ? 'mid' : 'high';
  return `${h}_${enemy.type}`;
}

function qBestAction(stateKey) {
  if (Math.random() < EPSILON) return Q_ACTIONS[Math.floor(Math.random() * Q_ACTIONS.length)];
  let best = Q_ACTIONS[0], bestV = -Infinity;
  Q_ACTIONS.forEach(a => { if (qTable[stateKey][a] > bestV) { bestV = qTable[stateKey][a]; best = a; } });
  return best;
}

function qUpdate(stateKey, action, reward, nextStateKey) {
  const oldQ = qTable[stateKey][action];
  const maxNext = Math.max(...Q_ACTIONS.map(a => (qTable[nextStateKey]||{})[a]||0));
  qTable[stateKey][action] = oldQ + ALPHA * (reward + GAMMA * maxNext - oldQ);
}

// ---- AI ADAPTATION MESSAGES ----
const AI_MESSAGES = [
  "Rerouting around dense tower clusters...",
  "Prioritizing low-HP targets to conserve movement energy.",
  "Deploying swarm wave to overwhelm multiple lanes.",
  "Ghost units exploiting gap in northern defense.",
  "Genetic mutation increased armor by 15%.",
  "Learned: avoid inferno towers — switching path to west flank.",
  "Evolved tank variant with regeneration active.",
  "Q-Learning updated: targeting weakest towers first.",
];

// ---- GRID WALKING A* ----
function astar(grid, start, end) {
  const key = (r, c) => `${r},${c}`;
  const h = (r, c) => Math.abs(r - end[0]) + Math.abs(c - end[1]);
  const open = [{ r: start[0], c: start[1], g: 0, f: h(start[0], start[1]), parent: null }];
  const closed = new Set();
  const gMap = {}; gMap[key(start[0], start[1])] = 0;

  while (open.length) {
    open.sort((a, b) => a.f - b.f);
    const cur = open.shift();
    const ck = key(cur.r, cur.c);
    if (cur.r === end[0] && cur.c === end[1]) {
      const path = [];
      let n = cur;
      while (n) { path.unshift([n.r, n.c]); n = n.parent; }
      return path;
    }
    if (closed.has(ck)) continue;
    closed.add(ck);
    const dirs = [[-1,0],[1,0],[0,-1],[0,1]];
    for (const [dr, dc] of dirs) {
      const nr = cur.r + dr, nc = cur.c + dc;
      if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) continue;
      if (grid[nr][nc] === 'tower') continue;
      const nk = key(nr, nc);
      if (closed.has(nk)) continue;
      const ng = cur.g + 1;
      if (gMap[nk] !== undefined && gMap[nk] <= ng) continue;
      gMap[nk] = ng;
      open.push({ r: nr, c: nc, g: ng, f: ng + h(nr, nc), parent: cur });
    }
  }
  return null;
}

// ---- INIT GRID ----
function makeGrid() {
  const g = Array.from({length: ROWS}, () => Array(COLS).fill('empty'));
  // Mark base path row as walkable (no restriction needed — A* handles it)
  return g;
}

// ---- INIT GAME ----
function initGame() {
  initQTable();
  state = {
    grid: makeGrid(),
    towers: [],
    enemies: [],
    bullets: [],
    particles: [],
    wave: 0,
    lives: 20,
    credits: 150,
    score: 0,
    kills: 0,
    waveActive: false,
    enemiesSpawned: 0,
    enemiesToSpawn: 0,
    spawnQueue: [],
    spawnTimer: 0,
    spawnInterval: 1,
    selectedTower: null,
    placingType: null,
    aiAdaptation: 0, // 0-100
    geneticLevel: 0,
    paused: false,
    gameOver: false,
    pathCache: null,
    waveEnemyTypes: [],
  };
  particles = [];
  floatTexts = [];
  rebuildPath();
  renderTowerSelect();
  updateHUD();
  showScreen('gameScreen');
  requestAnimationFrame(gameLoop);
}

function rebuildPath() {
  const path = astar(state.grid, [PATH_ROW, PATH_START_COL], [PATH_ROW, PATH_END_COL]);
  if (path) state.pathCache = path;
}

// ---- WAVE GENERATION (with AI evolution) ----
function buildWave(wave) {
  const q = [];
  const count = 8 + wave * 2 + Math.floor(wave / 3) * 3;
  const gen = state.geneticLevel;

  // Pick enemy mix based on wave
  const available = wave < 3
    ? [ENEMY_BASE[0], ENEMY_BASE[2]]
    : wave < 6
    ? [ENEMY_BASE[0], ENEMY_BASE[1], ENEMY_BASE[2]]
    : ENEMY_BASE;

  for (let i = 0; i < count; i++) {
    const base = available[Math.floor(Math.random() * available.length)];
    // Genetic mutation — scale stats each 3 waves
    const mutFactor = 1 + gen * 0.18;
    const isBoss = (wave % 5 === 0 && i === 0);
    const b = isBoss ? ENEMY_BASE[4] : base;
    q.push({
      ...b,
      hp: Math.round(b.hp * mutFactor),
      maxHp: Math.round(b.hp * mutFactor),
      speed: b.speed * (1 + gen * 0.08),
      reward: Math.round(b.reward * (1 + gen * 0.05)),
      armor: Math.min(b.armor + gen * 0.04, 0.7),
      x: -20,
      y: (PATH_ROW + 0.5) * CELL,
      path: state.pathCache ? [...state.pathCache] : [],
      pathIdx: 0,
      id: Math.random().toString(36).slice(2),
      burn: 0, burnTimer: 0,
      slow: 1, slowTimer: 0,
      pulled: false,
      qState: null, qAction: null,
    });
  }
  return q;
}

// ---- SPAWN ----
function startNextWave() {
  if (state.waveActive) return;
  state.wave++;
  if (state.wave % 3 === 0) {
    state.geneticLevel++;
    flashAI("🧬 GENETIC EVOLUTION — Wave " + state.wave + " variants are stronger!");
  }
  rebuildPath();
  const queue = buildWave(state.wave);
  state.spawnQueue = queue;
  state.enemiesToSpawn = queue.length;
  state.enemiesSpawned = 0;
  state.spawnTimer = 0;
  state.spawnInterval = Math.max(0.3, 1.2 - state.wave * 0.04);
  state.waveActive = true;
  document.getElementById('btnWave').disabled = true;
  updateHUD();
  // Update AI bar
  state.aiAdaptation = Math.min(100, state.wave * 6 + state.geneticLevel * 8);
  updateAIBar();
}

// ---- GAME LOOP ----
function gameLoop(ts) {
  const dt = Math.min((ts - lastTime) / 1000, 0.05);
  lastTime = ts;
  if (!state.gameOver && !state.paused) {
    update(dt);
  }
  draw();
  if (!state.gameOver) animId = requestAnimationFrame(gameLoop);
}

// ---- UPDATE ----
function update(dt) {
  // Spawn enemies
  if (state.waveActive && state.spawnQueue.length > 0) {
    state.spawnTimer += dt;
    if (state.spawnTimer >= state.spawnInterval) {
      state.spawnTimer = 0;
      const e = state.spawnQueue.shift();
      e.path = state.pathCache ? [...state.pathCache] : [];
      e.pathIdx = 0;
      e.x = -20;
      e.y = (PATH_ROW + 0.5) * CELL;
      state.enemies.push(e);
    }
  }

  // Check wave end
  if (state.waveActive && state.spawnQueue.length === 0 && state.enemies.length === 0) {
    state.waveActive = false;
    state.credits += 20 + state.wave * 5;
    document.getElementById('btnWave').disabled = false;
    floatMessage("WAVE CLEARED! +" + (20 + state.wave * 5) + " CREDITS");
    updateHUD();
    // Random AI adaptation message
    if (Math.random() < 0.6) {
      const msg = AI_MESSAGES[Math.floor(Math.random() * AI_MESSAGES.length)];
      flashAI("🧠 " + msg);
    }
  }

  // Move enemies
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    const e = state.enemies[i];

    // Burn
    if (e.burn > 0) {
      e.burn -= dt;
      e.burnTimer = (e.burnTimer || 0) + dt;
      if (e.burnTimer > 0.5) { e.hp -= 8; e.burnTimer = 0; spawnParticle(e.x, e.y, '#ff4400', 3); }
    }
    // Slow
    if (e.slowTimer > 0) { e.slowTimer -= dt; if (e.slowTimer <= 0) e.slow = 1; }

    // Move along path
    const spd = e.speed * e.slow * CELL * dt;
    if (e.path && e.pathIdx < e.path.length) {
      const target = e.path[e.pathIdx];
      const tx = (target[1] + 0.5) * CELL;
      const ty = (target[0] + 0.5) * CELL;
      const dx = tx - e.x, dy = ty - e.y;
      const dist = Math.sqrt(dx*dx + dy*dy);
      if (dist <= spd) {
        e.x = tx; e.y = ty; e.pathIdx++;
      } else {
        e.x += (dx/dist)*spd; e.y += (dy/dist)*spd;
      }
    } else {
      // Reached end
      state.lives = Math.max(0, state.lives - 1);
      addFloatText('-1 ❤️', e.x, e.y, '#ef4444');
      state.enemies.splice(i, 1);
      updateHUD();
      if (state.lives <= 0) { endGame(false); return; }
      continue;
    }

    // Die
    if (e.hp <= 0) {
      state.kills++;
      state.credits += e.reward;
      state.score += e.reward * state.wave;
      addFloatText('+' + e.reward + '💎', e.x, e.y, '#f59e0b');
      spawnExplosion(e.x, e.y, e.color);
      // Q-Learning reward for whoever killed it
      state.enemies.splice(i, 1);
      updateHUD();
    }
  }

  // VORTEX pull
  state.towers.forEach(t => {
    if (t.type === 'vortex') {
      state.enemies.forEach(e => {
        const dx = t.x - e.x, dy = t.y - e.y;
        const dist = Math.sqrt(dx*dx+dy*dy);
        if (dist < t.range && dist > 5) {
          e.x += (dx/dist) * 30 * dt;
          e.y += (dy/dist) * 30 * dt;
        }
      });
    }
  });

  // Tower shooting
  state.towers.forEach(t => {
    t.cooldown = Math.max(0, (t.cooldown||0) - dt);
    if (t.cooldown > 0) return;
    const rateTimer = 1 / t.rate;

    // Pick target using Q-learning action
    const inRange = state.enemies.filter(e => {
      const dx = e.x - t.x, dy = e.y - t.y;
      return Math.sqrt(dx*dx+dy*dy) <= t.range;
    });
    if (!inRange.length) return;

    let target;
    const qs = inRange[0] ? qState(inRange[0], state.wave) : 'high_scout';
    const action = qBestAction(qs);
    if (action === 'first') target = inRange.reduce((a,b) => b.pathIdx > a.pathIdx ? b : a, inRange[0]);
    else if (action === 'last') target = inRange.reduce((a,b) => b.pathIdx < a.pathIdx ? b : a, inRange[0]);
    else if (action === 'strongest') target = inRange.reduce((a,b) => b.hp > a.hp ? b : a, inRange[0]);
    else target = inRange.reduce((a,b) => b.hp < a.hp ? b : a, inRange[0]);

    if (!target) return;

    // Fire
    if (t.type === 'tesla') {
      // Chain lightning — hit up to 3
      const chain = inRange.slice(0, 3);
      chain.forEach(en => {
        const dmg = Math.round(t.dmg * (1 - en.armor));
        en.hp -= dmg;
        addFloatText('-'+dmg, en.x, en.y, '#22c55e');
        spawnParticle(en.x, en.y, '#22c55e', 5);
        fireBullet(t, en, '#22c55e', 'chain', dmg);
      });
    } else {
      const dmg = Math.round(t.dmg * (1 - target.armor));
      target.hp -= dmg;
      if (t.type === 'inferno') {
        target.burn = 3; target.slow = 0.5; target.slowTimer = 2;
        spawnParticle(target.x, target.y, '#ff6b35', 6);
        addFloatText('🔥'+dmg, target.x, target.y, '#ff6b35');
      } else {
        addFloatText('-'+dmg, target.x, target.y, '#00f5ff');
      }
      fireBullet(t, target, TOWER_TYPES.find(x=>x.id===t.type)?.color || '#fff', t.type, dmg);
    }

    // Q-learning update — reward = dmg dealt normalized
    const reward = Math.min(1, target ? (t.dmg / 100) : 0);
    const nextState = target ? qState(target, state.wave) : qs;
    qUpdate(qs, action, reward, nextState);

    t.cooldown = rateTimer;
  });

  // Move bullets
  for (let i = state.bullets.length - 1; i >= 0; i--) {
    const b = state.bullets[i];
    b.life -= dt;
    const spd = 350;
    const dx = b.tx - b.x, dy = b.ty - b.y;
    const dist = Math.sqrt(dx*dx+dy*dy);
    if (dist < spd*dt || b.life <= 0) {
      state.bullets.splice(i, 1);
      continue;
    }
    b.x += (dx/dist)*spd*dt;
    b.y += (dy/dist)*spd*dt;
  }

  // Update particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 40 * dt; // gravity
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }

  // Float texts
  for (let i = floatTexts.length - 1; i >= 0; i--) {
    const f = floatTexts[i];
    f.y -= 40 * dt;
    f.life -= dt;
    if (f.life <= 0) floatTexts.splice(i, 1);
  }
}

function fireBullet(tower, target, color, type, dmg) {
  state.bullets.push({
    x: tower.x, y: tower.y,
    tx: target.x, ty: target.y,
    color, type, dmg, life: 0.5
  });
}

// ---- DRAW ----
function draw() {
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // BG
  ctx.fillStyle = '#050a18';
  ctx.fillRect(0, 0, W, H);

  // Grid
  drawGrid();

  // Path highlight
  drawPath();

  // Towers
  state.towers.forEach(t => drawTower(t));

  // Enemies
  state.enemies.forEach(e => drawEnemy(e));

  // Bullets
  state.bullets.forEach(b => drawBullet(b));

  // Particles
  particles.forEach(p => drawParticle(p));

  // Float texts (canvas)
  floatTexts.forEach(f => {
    ctx.save();
    ctx.globalAlpha = Math.max(0, f.life / f.maxLife);
    ctx.font = 'bold 13px Orbitron, monospace';
    ctx.fillStyle = f.color;
    ctx.textAlign = 'center';
    ctx.fillText(f.text, f.x, f.y);
    ctx.restore();
  });

  // Hover highlight
  if (state.placingType !== null && state.hoverCell) {
    const [hr, hc] = state.hoverCell;
    const px = hc * CELL, py = hr * CELL;
    const canPlace = state.grid[hr][hc] === 'empty' && !(hr === PATH_ROW);
    ctx.fillStyle = canPlace ? '#00f5ff22' : '#ef444422';
    ctx.strokeStyle = canPlace ? '#00f5ff88' : '#ef444488';
    ctx.lineWidth = 2;
    ctx.fillRect(px, py, CELL, CELL);
    ctx.strokeRect(px, py, CELL, CELL);
    // Range preview
    if (canPlace) {
      const tDef = TOWER_TYPES.find(t => t.id === state.placingType);
      if (tDef) {
        ctx.beginPath();
        ctx.arc(hc*CELL+CELL/2, hr*CELL+CELL/2, tDef.range, 0, Math.PI*2);
        ctx.strokeStyle = '#00f5ff33';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  // Selected tower range
  if (state.selectedTower) {
    const t = state.selectedTower;
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.range, 0, Math.PI*2);
    ctx.strokeStyle = t.color + '66';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // End marker
  ctx.save();
  ctx.font = '20px sans-serif';
  ctx.fillText('🏰', (COLS - 0.6) * CELL - 16, (PATH_ROW + 0.7) * CELL);
  ctx.font = '18px sans-serif';
  ctx.fillText('⚔️', -4, (PATH_ROW + 0.7) * CELL);
  ctx.restore();
}

function drawGrid() {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const x = c * CELL, y = r * CELL;
      const isPath = (r === PATH_ROW);
      ctx.fillStyle = isPath ? '#0a1830' : '#07111f';
      ctx.fillRect(x, y, CELL, CELL);
      ctx.strokeStyle = '#0f1e35';
      ctx.lineWidth = 0.5;
      ctx.strokeRect(x, y, CELL, CELL);
    }
  }
}

function drawPath() {
  if (!state.pathCache) return;
  ctx.beginPath();
  state.pathCache.forEach(([r, c], i) => {
    const x = c * CELL + CELL / 2, y = r * CELL + CELL / 2;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#1a2f50';
  ctx.lineWidth = CELL - 4;
  ctx.lineCap = 'round';
  ctx.stroke();
  // Arrow dashes
  ctx.strokeStyle = '#1e3a66';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 8]);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawTower(t) {
  const r = CELL / 2 - 3;
  ctx.save();
  ctx.translate(t.x, t.y);

  // Base glow
  const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, r + 8);
  grad.addColorStop(0, t.color + '44');
  grad.addColorStop(1, 'transparent');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, r + 8, 0, Math.PI * 2);
  ctx.fill();

  // Body
  ctx.fillStyle = '#0a1428';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = t.color;
  ctx.lineWidth = state.selectedTower === t ? 3 : 2;
  ctx.stroke();

  // Icon (emoji shorthand via font)
  const def = TOWER_TYPES.find(x => x.id === t.type);
  ctx.font = `${CELL * 0.5}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(def?.icon || '?', 0, 1);

  // Upgrade indicator
  if (t.upgrades > 0) {
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(r - 2, -r + 2, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawEnemy(e) {
  ctx.save();
  ctx.translate(e.x, e.y);

  // Shadow
  ctx.fillStyle = '#00000055';
  ctx.beginPath();
  ctx.ellipse(0, e.size + 2, e.size * 0.7, e.size * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Body
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, e.size);
  grad.addColorStop(0, e.color + 'cc');
  grad.addColorStop(1, e.color + '55');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, e.size, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = e.color;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Burn overlay
  if (e.burn > 0) {
    ctx.fillStyle = '#ff440055';
    ctx.beginPath();
    ctx.arc(0, 0, e.size + 2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // HP bar
  const bw = e.size * 2.5;
  const bx = e.x - bw / 2, by = e.y - e.size - 8;
  ctx.fillStyle = '#1a1a2e';
  ctx.fillRect(bx, by, bw, 4);
  const hpPct = Math.max(0, e.hp / e.maxHp);
  const hpColor = hpPct > 0.6 ? '#22c55e' : hpPct > 0.3 ? '#f59e0b' : '#ef4444';
  ctx.fillStyle = hpColor;
  ctx.fillRect(bx, by, bw * hpPct, 4);
}

function drawBullet(b) {
  ctx.save();
  if (b.type === 'chain' || b.type === 'tesla') {
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 2;
    ctx.shadowColor = b.color;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.tx, b.ty);
    ctx.stroke();
  } else {
    ctx.shadowColor = b.color;
    ctx.shadowBlur = 12;
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawParticle(p) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
  ctx.fillStyle = p.color;
  ctx.shadowColor = p.color;
  ctx.shadowBlur = 6;
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.size * (p.life / p.maxLife), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ---- PARTICLES ----
function spawnParticle(x, y, color, n = 4) {
  for (let i = 0; i < n; i++) {
    const angle = Math.random() * Math.PI * 2;
    const spd = 30 + Math.random() * 80;
    particles.push({
      x, y, color,
      vx: Math.cos(angle) * spd, vy: Math.sin(angle) * spd - 60,
      size: 3 + Math.random() * 3,
      life: 0.4 + Math.random() * 0.4,
      maxLife: 0.8,
    });
  }
}

function spawnExplosion(x, y, color) {
  spawnParticle(x, y, color, 12);
  spawnParticle(x, y, '#ffffff', 4);
}

function addFloatText(text, x, y, color) {
  floatTexts.push({ text, x, y, color, life: 1.0, maxLife: 1.0 });
}

// ---- PLACE TOWER ----
function placeTower(row, col) {
  if (!state.placingType) return;
  if (state.grid[row][col] !== 'empty') { flashMsg('OCCUPIED!'); return; }
  if (row === PATH_ROW) { flashMsg('PATH BLOCKED!'); return; }
  const def = TOWER_TYPES.find(t => t.id === state.placingType);
  if (state.credits < def.cost) { flashMsg('NOT ENOUGH CREDITS!'); return; }

  state.grid[row][col] = 'tower';
  state.credits -= def.cost;
  const t = {
    row, col,
    x: col * CELL + CELL / 2,
    y: row * CELL + CELL / 2,
    type: def.id, color: def.color,
    dmg: def.dmg, range: def.range, rate: def.rate,
    special: def.special, upgrades: 0,
    cooldown: 0,
  };
  state.towers.push(t);
  updateHUD();
  rebuildPath();
  selectTower(t);
}

function selectTower(tower) {
  state.selectedTower = tower;
  state.placingType = null;
  document.querySelectorAll('.tower-card').forEach(c => c.classList.remove('selected'));
  renderSelectedInfo(tower);
}

function sellTower() {
  if (!state.selectedTower) { flashMsg('SELECT A TOWER FIRST'); return; }
  const t = state.selectedTower;
  const def = TOWER_TYPES.find(x => x.id === t.type);
  const refund = Math.round(def.cost * 0.6 * (1 + t.upgrades * 0.2));
  state.credits += refund;
  state.grid[t.row][t.col] = 'empty';
  state.towers = state.towers.filter(x => x !== t);
  state.selectedTower = null;
  addFloatText('+' + refund + '💎 SOLD', t.x, t.y, '#f59e0b');
  renderSelectedInfo(null);
  rebuildPath();
  updateHUD();
}

function upgradeTower() {
  if (!state.selectedTower) { flashMsg('SELECT A TOWER FIRST'); return; }
  const t = state.selectedTower;
  if (t.upgrades >= 1) { flashMsg('MAX UPGRADE REACHED'); return; }
  const def = TOWER_TYPES.find(x => x.id === t.type);
  const cost = Math.round(def.cost * 0.8);
  if (state.credits < cost) { flashMsg('NOT ENOUGH CREDITS!'); return; }
  state.credits -= cost;
  const up = def.upgraded;
  t.dmg = up.dmg; t.range = up.range; t.rate = up.rate; t.upgrades = 1;
  addFloatText('UPGRADED!', t.x, t.y - 20, '#22c55e');
  spawnParticle(t.x, t.y, '#22c55e', 8);
  renderSelectedInfo(t);
  updateHUD();
}

// ---- HUD ----
function updateHUD() {
  document.getElementById('livesVal').textContent = state.lives;
  document.getElementById('creditsVal').textContent = state.credits;
  document.getElementById('waveNum').textContent = state.wave || '-';
  document.getElementById('killsVal').textContent = state.kills;
  document.getElementById('scoreVal').textContent = state.score;
  updateTowerAffordability();
}

function updateAIBar() {
  const bar = document.getElementById('aiBar');
  const txt = document.getElementById('aiLevelText');
  bar.style.width = state.aiAdaptation + '%';
  const lvl = state.aiAdaptation < 25 ? 'LEARNING...' :
              state.aiAdaptation < 50 ? 'ADAPTING' :
              state.aiAdaptation < 75 ? 'EVOLVED' : 'TRANSCENDENT';
  txt.textContent = lvl;
}

function updateTowerAffordability() {
  document.querySelectorAll('.tower-card').forEach(card => {
    const id = card.dataset.type;
    const def = TOWER_TYPES.find(t => t.id === id);
    if (def) {
      card.classList.toggle('unaffordable', state.credits < def.cost);
    }
  });
}

function renderTowerSelect() {
  const ts = document.getElementById('towerSelect');
  ts.innerHTML = '';
  TOWER_TYPES.forEach(def => {
    const div = document.createElement('div');
    div.className = 'tower-card';
    div.dataset.type = def.id;
    div.innerHTML = `
      <div class="tc-icon">${def.icon}</div>
      <div class="tc-name">${def.name}</div>
      <div class="tc-cost">💎 ${def.cost}</div>
    `;
    div.addEventListener('click', () => {
      if (state.credits < def.cost) { flashMsg('NOT ENOUGH CREDITS'); return; }
      state.placingType = def.id;
      state.selectedTower = null;
      document.querySelectorAll('.tower-card').forEach(c => c.classList.remove('selected'));
      div.classList.add('selected');
      renderSelectedInfo(null, def);
    });
    ts.appendChild(div);
  });
}

function renderSelectedInfo(tower, def) {
  const si = document.getElementById('selectedInfo');
  if (!tower && !def) {
    si.innerHTML = '<div class="si-placeholder">Click a tower tile to select or place</div>';
    return;
  }
  if (def && !tower) {
    si.innerHTML = `
      <div class="si-name" style="color:${def.color}">${def.icon} ${def.name}</div>
      <div class="si-stats">
        <div class="si-stat">DMG: <span>${def.dmg}</span></div>
        <div class="si-stat">RANGE: <span>${def.range}</span></div>
        <div class="si-stat">RATE: <span>${def.rate}/s</span></div>
        <div class="si-stat">COST: <span>💎${def.cost}</span></div>
      </div>
      <div style="font-size:0.75rem;color:#64748b;margin-top:6px">${def.desc}</div>
    `;
    return;
  }
  if (tower) {
    const d = TOWER_TYPES.find(x => x.id === tower.type);
    si.innerHTML = `
      <div class="si-name" style="color:${tower.color}">${d?.icon||''} ${d?.name||''} ${tower.upgrades?'⭐':''}</div>
      <div class="si-stats">
        <div class="si-stat">DMG: <span>${tower.dmg}</span></div>
        <div class="si-stat">RANGE: <span>${tower.range}</span></div>
        <div class="si-stat">RATE: <span>${tower.rate.toFixed(1)}/s</span></div>
      </div>
    `;
  }
}

// ---- MESSAGES ----
function flashMsg(msg) {
  const el = document.getElementById('floatMsg');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(flashMsg._t);
  flashMsg._t = setTimeout(() => el.classList.remove('show'), 2000);
}

function floatMessage(msg) {
  const el = document.getElementById('floatMsg');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(floatMessage._t);
  floatMessage._t = setTimeout(() => el.classList.remove('show'), 3000);
}

function flashAI(msg) {
  const ov = document.getElementById('aiBrainOverlay');
  document.getElementById('brainMsg').textContent = msg;
  ov.classList.remove('hidden');
  clearTimeout(flashAI._t);
  flashAI._t = setTimeout(() => ov.classList.add('hidden'), 4000);
}

// ---- GAME OVER ----
function endGame(win) {
  state.gameOver = true;
  cancelAnimationFrame(animId);
  document.getElementById('goWaves').textContent = state.wave;
  document.getElementById('goKills').textContent = state.kills;
  document.getElementById('goScore').textContent = state.score;
  const ai = state.aiAdaptation < 25 ? 'Novice' :
             state.aiAdaptation < 50 ? 'Adaptable' :
             state.aiAdaptation < 75 ? 'Evolved' : 'Transcendent';
  document.getElementById('goAi').textContent = ai;
  if (win) {
    document.getElementById('goIcon').textContent = '🏆';
    document.getElementById('goTitle').textContent = 'ARENA CONQUERED';
    document.getElementById('goSub').textContent = 'You outsmarted the adaptive AI!';
  }
  showScreen('gameOver');
}

// ---- CANVAS RESIZE ----
function resizeCanvas() {
  const wrap = document.querySelector('.canvas-wrap');
  if (!wrap) return;
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;
  const scaleX = w / (COLS * CELL);
  const scaleY = h / (ROWS * CELL);
  const scale = Math.min(scaleX, scaleY, 1.2);
  canvas.width = COLS * CELL;
  canvas.height = ROWS * CELL;
  canvas.style.transform = `scale(${scale})`;
  canvas.style.transformOrigin = 'top left';
  canvas.style.marginLeft = ((w - COLS * CELL * scale) / 2) + 'px';
  canvas.style.marginTop = ((h - ROWS * CELL * scale) / 2) + 'px';
}

function canvasToGrid(evtX, evtY) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const cx = (evtX - rect.left) * scaleX;
  const cy = (evtY - rect.top) * scaleY;
  return [Math.floor(cy / CELL), Math.floor(cx / CELL)];
}

// ---- NEURAL NET SPLASH ----
function buildSplashNeuralNet() {
  const container = document.getElementById('neuralNetBg');
  const c = document.createElement('canvas');
  container.appendChild(c);
  function resize() {
    c.width = window.innerWidth;
    c.height = window.innerHeight;
    redraw();
  }
  const nodes = [];
  function genNodes() {
    nodes.length = 0;
    const cols = 6, rows = 8;
    for (let ci = 0; ci < cols; ci++) {
      for (let ri = 0; ri < rows; ri++) {
        nodes.push({
          x: (ci / (cols - 1)) * c.width,
          y: (ri / (rows - 1)) * c.height,
          vx: (Math.random() - 0.5) * 15,
          vy: (Math.random() - 0.5) * 15,
          r: 2 + Math.random() * 2,
          pulse: Math.random() * Math.PI * 2,
        });
      }
    }
  }
  function redraw() { genNodes(); }
  resize();
  let t = 0;
  function animate() {
    if (!document.getElementById('splash').classList.contains('active')) return;
    requestAnimationFrame(animate);
    const ctx2 = c.getContext('2d');
    ctx2.clearRect(0, 0, c.width, c.height);
    t += 0.01;
    nodes.forEach(n => {
      n.x += n.vx * 0.01;
      n.y += n.vy * 0.01;
      if (n.x < 0 || n.x > c.width) n.vx *= -1;
      if (n.y < 0 || n.y > c.height) n.vy *= -1;
    });
    // Lines
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const dx = nodes[j].x - nodes[i].x, dy = nodes[j].y - nodes[i].y;
        const d = Math.sqrt(dx*dx+dy*dy);
        if (d > 160) continue;
        const alpha = (1 - d / 160) * 0.15;
        ctx2.strokeStyle = `rgba(0,245,255,${alpha})`;
        ctx2.lineWidth = 0.5;
        ctx2.beginPath();
        ctx2.moveTo(nodes[i].x, nodes[i].y);
        ctx2.lineTo(nodes[j].x, nodes[j].y);
        ctx2.stroke();
      }
    }
    // Nodes
    nodes.forEach(n => {
      const pulse = 0.5 + 0.5 * Math.sin(t * 2 + n.pulse);
      ctx2.fillStyle = `rgba(0,245,255,${0.1 + 0.2 * pulse})`;
      ctx2.beginPath();
      ctx2.arc(n.x, n.y, n.r * (0.8 + 0.4 * pulse), 0, Math.PI * 2);
      ctx2.fill();
    });
  }
  animate();
  window.addEventListener('resize', resize);
}

// ---- SCREEN MANAGEMENT ----
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

// ---- SETUP ----
window.addEventListener('DOMContentLoaded', () => {
  buildSplashNeuralNet();

  document.getElementById('btnStart').addEventListener('click', () => {
    showScreen('gameScreen');
    setupCanvas();
    initGame();
  });

  document.getElementById('btnHowTo').addEventListener('click', () => {
    showScreen('howTo');
  });

  document.getElementById('btnBack').addEventListener('click', () => {
    showScreen('splash');
  });

  document.getElementById('btnWave').addEventListener('click', () => {
    startNextWave();
  });

  document.getElementById('btnSell').addEventListener('click', sellTower);
  document.getElementById('btnUpgrade').addEventListener('click', upgradeTower);

  document.getElementById('btnRestart').addEventListener('click', () => {
    cancelAnimationFrame(animId);
    showScreen('gameScreen');
    initGame();
  });

  document.getElementById('btnMenu').addEventListener('click', () => {
    cancelAnimationFrame(animId);
    showScreen('splash');
  });
});

function setupCanvas() {
  canvas = document.getElementById('gameCanvas');
  ctx = canvas.getContext('2d');
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

  canvas.addEventListener('click', e => {
    const [r, c] = canvasToGrid(e.clientX, e.clientY);
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return;
    if (state.placingType) {
      placeTower(r, c);
    } else {
      // Select existing tower
      const t = state.towers.find(t => t.row === r && t.col === c);
      if (t) selectTower(t);
      else { state.selectedTower = null; renderSelectedInfo(null); }
    }
  });

  canvas.addEventListener('mousemove', e => {
    const [r, c] = canvasToGrid(e.clientX, e.clientY);
    state.hoverCell = (r >= 0 && r < ROWS && c >= 0 && c < COLS) ? [r, c] : null;
  });

  canvas.addEventListener('mouseleave', () => { state.hoverCell = null; });

  // Touch support
  canvas.addEventListener('touchend', e => {
    e.preventDefault();
    const touch = e.changedTouches[0];
    const [r, c] = canvasToGrid(touch.clientX, touch.clientY);
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return;
    if (state.placingType) placeTower(r, c);
    else {
      const t = state.towers.find(t => t.row === r && t.col === c);
      if (t) selectTower(t);
    }
  }, { passive: false });
}
