// Mazes: generation (seeded, so the same seed gives the same maze on every screen), distances, and the round's layout
// (start, key, exit, stars, enemies). Pure logic, no page needed: used by the stage, the fake players and the tests.
// Cells are numbered c = y * w + x. Directions: 0 up, 1 right, 2 down, 3 left. walls[c] has a bit set per closed side.
(function (root) {
  "use strict";
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0], BIT = [1, 2, 4, 8], OPP = [2, 3, 0, 1];
  const ARROW = ["↑", "→", "↓", "←"], NAME = ["up", "right", "down", "left"];

  function rng(seed) {   // mulberry32: small, fast, good enough, and identical in every browser
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
  function shuffle(r, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // neighbour cell in direction d, or -1 off the edge
  function step(m, c, d) {
    const x = (c % m.w) + DX[d], y = Math.floor(c / m.w) + DY[d];
    return x < 0 || y < 0 || x >= m.w || y >= m.h ? -1 : y * m.w + x;
  }
  const open = (m, c, d) => !(m.walls[c] & BIT[d]) && step(m, c, d) >= 0;
  function carve(m, c, d) { const n = step(m, c, d); m.walls[c] &= ~BIT[d]; m.walls[n] &= ~BIT[OPP[d]]; }
  const wallCount = (m, c) => (m.walls[c] & 1) + ((m.walls[c] >> 1) & 1) + ((m.walls[c] >> 2) & 1) + ((m.walls[c] >> 3) & 1);

  // A perfect maze (recursive backtracker: long winding corridors), then `loops` of its dead ends opened up.
  function generate(w, h, seed, loops) {
    const r = rng(seed), m = { w, h, seed, walls: new Uint8Array(w * h).fill(15) };
    const seen = new Uint8Array(w * h), stack = [0];
    seen[0] = 1;
    while (stack.length) {
      const c = stack[stack.length - 1], ds = [];
      for (let d = 0; d < 4; d++) { const n = step(m, c, d); if (n >= 0 && !seen[n]) ds.push(d); }
      if (!ds.length) { stack.pop(); continue; }
      const d = pick(r, ds), n = step(m, c, d);
      carve(m, c, d); seen[n] = 1; stack.push(n);
    }
    if (loops > 0) {
      const dead = [];
      for (let c = 0; c < w * h; c++) if (wallCount(m, c) === 3) dead.push(c);
      for (const c of shuffle(r, dead)) {
        if (wallCount(m, c) !== 3 || r() >= loops) continue;
        const ds = [];
        for (let d = 0; d < 4; d++) if ((m.walls[c] & BIT[d]) && step(m, c, d) >= 0) ds.push(d);
        if (!ds.length) continue;
        const deadN = ds.filter((d) => wallCount(m, step(m, c, d)) === 3);   // joining two dead ends removes both
        carve(m, c, pick(r, deadN.length ? deadN : ds));
      }
    }
    return m;
  }

  function bfs(m, from) {
    const dist = new Int16Array(m.w * m.h).fill(-1), q = [from];
    dist[from] = 0;
    for (let i = 0; i < q.length; i++) {
      const c = q[i];
      for (let d = 0; d < 4; d++) if (open(m, c, d)) { const n = step(m, c, d); if (dist[n] < 0) { dist[n] = dist[c] + 1; q.push(n); } }
    }
    return dist;
  }
  // the direction from c that goes one step closer along a distance map (from bfs of the target), or -1
  function towards(m, dist, c) {
    for (let d = 0; d < 4; d++) if (open(m, c, d) && dist[step(m, c, d)] === dist[c] - 1) return d;
    return -1;
  }

  // One maze plus everything placed in it. opts: size, loops, enemies, stars, seed.
  function build(opts) {
    const w = opts.size, h = opts.size, m = generate(w, h, opts.seed, opts.loops);
    const r = rng(opts.seed ^ 0x9e3779b9);
    const start = 0, exit = w * h - 1;
    const dS = bfs(m, start), dE = bfs(m, exit), direct = dS[exit];
    // key: far off the direct route (a real detour), picked at random from the best few
    const cand = [];
    for (let c = 0; c < w * h; c++) if (c !== start && c !== exit && dS[c] >= direct * 0.3 && dE[c] >= 3) cand.push(c);
    cand.sort((a, b) => dS[b] + dE[b] - (dS[a] + dE[a]));
    const key = cand.length ? cand[Math.floor(r() * Math.max(1, Math.ceil(cand.length * 0.12)))] : exit - 1;
    const dK = bfs(m, key);
    const difficulty = dS[key] + dE[key];
    // stars: mid-maze, away from the start, the key, the exit and each other
    const stars = [], used = new Set([start, exit, key]);
    const far = (c, list, k) => list.every((o) => bfs1(m, o, c) >= k);
    const starCand = shuffle(r, [...Array(w * h).keys()].filter((c) => !used.has(c) && dS[c] >= 4 && dE[c] >= 3 && dK[c] >= 3));
    for (const c of starCand) { if (stars.length >= (opts.stars || 0)) break; if (far(c, stars, 5)) { stars.push(c); used.add(c); } }
    // enemies: well away from the start, spread out
    const enemies = [];
    const enCand = shuffle(r, [...Array(w * h).keys()].filter((c) => !used.has(c) && dS[c] >= Math.max(6, direct * 0.35) && dE[c] >= 2));
    for (const c of enCand) { if (enemies.length >= (opts.enemies || 0)) break; if (far(c, enemies, 4)) { enemies.push(c); used.add(c); } }
    return { maze: m, w, h, seed: opts.seed, start, exit, key, stars, enemies, dS, dE, dK, difficulty };
  }
  const bfs1 = (m, a, b) => bfs(m, a)[b];

  // Two layouts for a round: the same maze twice, or two different mazes whose start → key → exit route is as long.
  function buildPair(opts) {
    const a = build(opts);
    if (opts.sameMaze) return [a, build(opts)];
    let best = null;
    for (let i = 1; i <= 400; i++) {
      const b = build(Object.assign({}, opts, { seed: (opts.seed + i * 7919) >>> 0 }));
      const gap = Math.abs(b.difficulty - a.difficulty);
      if (!best || gap < best.gap) best = { b, gap };
      if (gap === 0) break;
    }
    return [a, best.b];
  }

  // An enemy wanders: never turns straight back unless it has to (a dead end). Its own seeded dice, so the same
  // maze's enemies move identically on both halves of the screen.
  function enemyStep(L, e) {
    const ds = [];
    for (let d = 0; d < 4; d++) if (open(L.maze, e.pos, d) && d !== OPP[e.dir]) ds.push(d);
    const d = ds.length ? ds[Math.floor(e.r() * ds.length)] : OPP[e.dir];
    if (!open(L.maze, e.pos, d)) return;   // boxed in (1×1 maze): stay
    e.dir = d; e.pos = step(L.maze, e.pos, d);
  }
  const makeEnemies = (L) => L.enemies.map((pos, i) => ({ pos, prev: pos, dir: -1, r: rng((L.seed + 1013 * (i + 1)) >>> 0) }));

  const api = { DX, DY, BIT, OPP, ARROW, NAME, rng, step, open, generate, bfs, towards, build, buildPair, enemyStep, makeEnemies };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Maze = api;
})(typeof window !== "undefined" ? window : globalThis);
