/* =============================================
   Wumpus World — game.js
   Full inference agent + interactive gameplay
   ============================================= */

"use strict";

// ── State ──────────────────────────────────────
let N, grid, agent, wumpusAlive, goldGrabbed, arrows, score, steps, gameOver, aiOn, revealAll, aiTimer;

const DIRS = [
  { dx:  1, dy:  0 },
  { dx: -1, dy:  0 },
  { dx:  0, dy:  1 },
  { dx:  0, dy: -1 },
];

// ── Utilities ──────────────────────────────────
function rnd(n) { return Math.floor(Math.random() * n); }

function inBounds(x, y) { return x >= 0 && x < N && y >= 0 && y < N; }

function neighbors(x, y) {
  return DIRS.map(d => ({ x: x + d.dx, y: y + d.dy })).filter(p => inBounds(p.x, p.y));
}

// ── Game Initialisation ────────────────────────
function startGame() {
  N = Math.max(3, Math.min(8, parseInt(document.getElementById("sz").value) || 4));

  wumpusAlive = true;
  goldGrabbed = false;
  arrows      = 1;
  score       = 0;
  steps       = 0;
  gameOver    = false;
  aiOn        = false;
  revealAll   = false;

  document.getElementById("ai-label").textContent      = "OFF";
  document.getElementById("reveal-label").textContent  = "OFF";
  document.getElementById("ai-btn").classList.remove("active");
  document.getElementById("reveal-btn").classList.remove("active");

  if (aiTimer) { clearInterval(aiTimer); aiTimer = null; }

  // Build empty grid
  grid = Array.from({ length: N }, (_, x) =>
    Array.from({ length: N }, (_, y) => ({
      x, y,
      visited:  false,
      hasPit:   false,
      hasWumpus:false,
      hasGold:  false,
      percepts: { breeze: false, stench: false, glitter: false },
      known:    { safe: false, pit: false, wumpus: false },
    }))
  );

  // Place pits (~15% of cells, not at origin)
  const pitCount = Math.max(2, Math.floor(N * N * 0.15));
  let placed = 0;
  while (placed < pitCount) {
    const x = rnd(N), y = rnd(N);
    if ((x === 0 && y === 0) || grid[x][y].hasPit) continue;
    grid[x][y].hasPit = true;
    placed++;
  }

  // Place Wumpus (not at origin, not on pit)
  let wx, wy;
  do { wx = rnd(N); wy = rnd(N); }
  while ((wx === 0 && wy === 0) || grid[wx][wy].hasPit);
  grid[wx][wy].hasWumpus = true;

  // Place Gold (not at origin, not on Wumpus)
  let gx, gy;
  do { gx = rnd(N); gy = rnd(N); }
  while ((gx === 0 && gy === 0) || (gx === wx && gy === wy));
  grid[gx][gy].hasGold = true;

  // Compute percepts for every cell
  for (let x = 0; x < N; x++) {
    for (let y = 0; y < N; y++) {
      for (const nb of neighbors(x, y)) {
        if (grid[nb.x][nb.y].hasPit)    grid[x][y].percepts.breeze  = true;
        if (grid[nb.x][nb.y].hasWumpus) grid[x][y].percepts.stench  = true;
      }
      if (grid[x][y].hasGold) grid[x][y].percepts.glitter = true;
    }
  }

  // Place agent at origin, facing East
  agent = { x: 0, y: 0, dir: "E" };
  grid[0][0].visited    = true;
  grid[0][0].known.safe = true;

  clearLog();
  document.getElementById("overlay").classList.remove("show");

  log(`New game started — ${N}×${N} cave | Pits: ${pitCount}`, "info");
  log("Find the gold, grab it, and escape via (0,0).", "info");

  updateUI();
  applyPercepts();
}

// ── Percept Application ────────────────────────
function applyPercepts() {
  const c = grid[agent.x][agent.y];
  if (c.percepts.breeze)  log("You feel a breeze — a pit is nearby!");
  if (c.percepts.stench)  log("You smell a stench — Wumpus is close!");
  if (c.percepts.glitter) log("You see a glitter — gold is here! Press G to grab.", "good");
  if (!c.percepts.breeze && !c.percepts.stench && !c.percepts.glitter)
    log("The cave is silent here.");
  inferKnowledge();
}

// ── Knowledge Base / Inference ─────────────────
function inferKnowledge() {
  // If a visited cell has no breeze and no stench, all adjacent cells are safe
  for (let x = 0; x < N; x++) {
    for (let y = 0; y < N; y++) {
      const c = grid[x][y];
      if (!c.visited) continue;
      if (!c.percepts.breeze && !c.percepts.stench) {
        for (const nb of neighbors(x, y)) {
          grid[nb.x][nb.y].known.safe = true;
        }
      }
    }
  }
  renderGrid();
}

// ── Movement ───────────────────────────────────
function move(dx, dy) {
  if (gameOver) return;

  const nx = agent.x + dx, ny = agent.y + dy;
  if (!inBounds(nx, ny)) { log("Bump! That's a wall."); return; }

  agent.x = nx;
  agent.y = ny;
  steps++;
  score--;

  // Update facing direction
  if      (dx ===  1) agent.dir = "E";
  else if (dx === -1) agent.dir = "W";
  else if (dy ===  1) agent.dir = "N";
  else                 agent.dir = "S";

  const c = grid[nx][ny];
  if (!c.visited) { c.visited = true; c.known.safe = true; }

  // Hazard checks
  if (c.hasPit)                    { endGame(false, "You fell into a bottomless pit!"); return; }
  if (c.hasWumpus && wumpusAlive)  { endGame(false, "The Wumpus devoured you!");       return; }

  updateUI();
  applyPercepts();
}

// ── Actions ────────────────────────────────────
function shootArrow() {
  if (gameOver) return;
  if (arrows <= 0) { log("No arrows remaining!"); return; }

  arrows--;
  score -= 10;

  const dirVec = { E:[1,0], W:[-1,0], N:[0,1], S:[0,-1] }[agent.dir];
  let ax = agent.x, ay = agent.y;
  let hit = false;

  while (true) {
    ax += dirVec[0];
    ay += dirVec[1];
    if (!inBounds(ax, ay)) break;
    if (grid[ax][ay].hasWumpus) { hit = true; break; }
  }

  if (hit) {
    wumpusAlive = false;
    grid[ax][ay].hasWumpus = false;
    score += 500;
    log("You hear a hideous scream — the Wumpus is dead!", "good");
  } else {
    log("Arrow missed. (facing " + agent.dir + ")");
  }

  updateUI();
}

function grabGold() {
  if (gameOver) return;
  const c = grid[agent.x][agent.y];
  if (c.hasGold && !goldGrabbed) {
    c.hasGold   = false;
    goldGrabbed = true;
    score += 1000;
    log("You grabbed the gold! Head back to (0,0) and climb out.", "good");
  } else {
    log("No gold here.");
  }
  updateUI();
}

function climbOut() {
  if (gameOver) return;
  if (agent.x === 0 && agent.y === 0) {
    endGame(true, goldGrabbed
      ? "You escaped with the gold!"
      : "You escaped safely — but without the gold.");
  } else {
    log("You can only climb out at cell (0,0).");
  }
}

// ── AI Agent ───────────────────────────────────
function toggleAI() {
  if (gameOver) return;
  aiOn = !aiOn;
  const btn = document.getElementById("ai-btn");
  document.getElementById("ai-label").textContent = aiOn ? "ON" : "OFF";
  btn.classList.toggle("active", aiOn);

  if (aiOn) {
    aiTimer = setInterval(aiStep, 420);
  } else if (aiTimer) {
    clearInterval(aiTimer);
    aiTimer = null;
  }
}

function aiStep() {
  if (gameOver) { clearInterval(aiTimer); return; }

  const c = grid[agent.x][agent.y];

  // Priority actions
  if (c.hasGold && !goldGrabbed) { grabGold(); return; }
  if (goldGrabbed && agent.x === 0 && agent.y === 0) { climbOut(); return; }

  // Prefer safe unvisited neighbours
  let candidates = neighbors(agent.x, agent.y)
    .filter(nb => grid[nb.x][nb.y].known.safe && !grid[nb.x][nb.y].visited);

  // Fall back to safe visited neighbours
  if (candidates.length === 0) {
    candidates = neighbors(agent.x, agent.y)
      .filter(nb => grid[nb.x][nb.y].known.safe);
  }

  if (candidates.length === 0) {
    // Shoot if stench detected, then try random
    if (c.percepts.stench && arrows > 0) { shootArrow(); return; }
    candidates = neighbors(agent.x, agent.y);
  }

  const target = candidates[rnd(candidates.length)];
  move(target.x - agent.x, target.y - agent.y);
}

// ── Reveal Toggle ──────────────────────────────
function toggleReveal() {
  revealAll = !revealAll;
  const btn = document.getElementById("reveal-btn");
  document.getElementById("reveal-label").textContent = revealAll ? "ON" : "OFF";
  btn.classList.toggle("active", revealAll);
  renderGrid();
}

// ── Game End ───────────────────────────────────
function endGame(won, msg) {
  gameOver = true;
  if (aiTimer) { clearInterval(aiTimer); aiTimer = null; }

  if (won) {
    score += 100;
    log("Victory! " + msg, "good");
  } else {
    score -= 1000;
    log("Game over. " + msg, "bad");
  }

  updateUI();

  document.getElementById("ov-icon").textContent  = won ? "🏆" : "💀";
  document.getElementById("ov-title").textContent  = won ? "You Win!" : "Game Over";
  document.getElementById("ov-msg").textContent    = msg + " Final score: " + score;

  setTimeout(() => document.getElementById("overlay").classList.add("show"), 600);
}

// ── Render Grid ────────────────────────────────
function renderGrid() {
  const el = document.getElementById("grid");
  el.style.gridTemplateColumns = `repeat(${N}, var(--cell-size, 68px))`;
  el.innerHTML = "";

  // Render top row first (y = N-1 → 0)
  for (let y = N - 1; y >= 0; y--) {
    for (let x = 0; x < N; x++) {
      const c   = grid[x][y];
      const isAgent = (agent.x === x && agent.y === y);

      const div = document.createElement("div");
      div.className = "cell";

      if (isAgent)     div.classList.add("current");
      else if (c.visited) div.classList.add("visited");
      else             div.classList.add("unvisited");

      if (!isAgent && !c.visited && c.known.safe) div.classList.add("safe-mark");

      // Icons
      let icons = "";
      if (isAgent) icons += "🧍";
      if (c.hasGold || (goldGrabbed && isAgent)) icons += "🏆";
      if (revealAll) {
        if (c.hasPit)     icons += "⚫";
        if (c.hasWumpus)  icons += wumpusAlive ? "👹" : "💀";
      }

      const iconDiv = document.createElement("div");
      iconDiv.className   = "cell-icons";
      iconDiv.textContent = icons;
      div.appendChild(iconDiv);

      // Coordinate label
      const coord = document.createElement("div");
      coord.className   = "cell-coord";
      coord.textContent = `${x},${y}`;
      div.appendChild(coord);

      // Percept dots (only on visited or revealed cells)
      if (c.visited || revealAll) {
        const pr = document.createElement("div");
        pr.className = "percept-row";
        if (c.percepts.breeze) {
          const d = document.createElement("div");
          d.className = "percept-dot pd-breeze";
          d.title = "Breeze";
          pr.appendChild(d);
        }
        if (c.percepts.stench) {
          const d = document.createElement("div");
          d.className = "percept-dot pd-stench";
          d.title = "Stench";
          pr.appendChild(d);
        }
        if (c.percepts.glitter && c.hasGold) {
          const d = document.createElement("div");
          d.className = "percept-dot pd-glitter";
          d.title = "Glitter";
          pr.appendChild(d);
        }
        div.appendChild(pr);
      }

      // Click to move to adjacent cell
      div.addEventListener("click", () => {
        const dx = x - agent.x, dy = y - agent.y;
        if (Math.abs(dx) + Math.abs(dy) === 1) move(dx, dy);
      });

      el.appendChild(div);
    }
  }
}

// ── Update HUD ─────────────────────────────────
function updateUI() {
  document.getElementById("score").textContent  = score;
  document.getElementById("arrows").textContent = arrows;
  document.getElementById("steps").textContent  = steps;
  document.getElementById("status").textContent = gameOver
    ? (goldGrabbed ? "Won!" : "Dead")
    : (goldGrabbed ? "Has Gold" : "Alive");
  renderGrid();
}

// ── Log ────────────────────────────────────────
function log(msg, type = "") {
  const el = document.getElementById("log");
  const p  = document.createElement("p");
  const prefix = type === "good" ? "✓ " : type === "bad" ? "✗ " : type === "info" ? "ℹ " : "• ";
  p.textContent = prefix + msg;
  if (type) p.className = "log-" + type;
  el.appendChild(p);
  el.scrollTop = el.scrollHeight;
}

function clearLog() {
  document.getElementById("log").innerHTML = "";
}

// ── Keyboard Controls ──────────────────────────
document.addEventListener("keydown", e => {
  if (gameOver) return;
  switch (e.key) {
    case "ArrowUp":    case "w": case "W": e.preventDefault(); move( 0,  1); break;
    case "ArrowDown":  case "s": case "S": e.preventDefault(); move( 0, -1); break;
    case "ArrowLeft":  case "a": case "A": e.preventDefault(); move(-1,  0); break;
    case "ArrowRight": case "d": case "D": e.preventDefault(); move( 1,  0); break;
    case "g": case "G": grabGold();   break;
    case "c": case "C": climbOut();   break;
    case "f": case "F": shootArrow(); break;
  }
});

// ── Boot ───────────────────────────────────────
startGame();
