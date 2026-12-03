// The game, with no page attached: two teams, each one character in a maze, moved by its players' votes.
// Every tick (CONFIG.tickSec) each team's votes are counted; if enough of the team (CONFIG.agree) pressed the same
// arrow, its character steps that way. Grab the key, then reach the door. Enemies wander and stun you; a star freezes
// the other team. The stage calls update(now) many times a second and drains `events` for sounds and banners.
(function (root) {
  "use strict";
  const M = root.Maze;

  function Game(cfg) {
    this.cfg = cfg;
    this.phase = "lobby";        // lobby → countdown → play (⇄ paused) → over
    this.round = 0; this.wins = { A: 0, B: 0 };
    this.events = [];
    this.players = { A: new Map(), B: new Map() };
    this.bots = { A: { n: 0, skill: 0.8 }, B: { n: 0, skill: 0.8 } };
    this.newRound((Math.random() * 2 ** 31) >>> 0);
  }

  Game.prototype.periodMs = function () { return Math.max(100, this.cfg.tickSec * 1000); };
  Game.prototype.ticksFor = function (sec) { return Math.max(1, Math.round((sec * 1000) / this.periodMs())); };

  // A new maze (or pair), everyone back to the start, lobby. Players stay connected.
  Game.prototype.newRound = function (seed) {
    const c = this.cfg;
    this.seed = seed >>> 0;
    this.opts = { size: c.size, loops: c.loops, enemies: c.enemies, stars: c.stars, seed: this.seed, sameMaze: !!c.sameMaze };
    const [LA, LB] = M.buildPair(this.opts);
    this.teams = { A: this._team("A", LA), B: this._team("B", LB) };
    this.phase = "lobby"; this.tick = 0; this.playMs = 0; this.winner = null; this.endWhy = "";
    this.countdownAt = 0; this.nextTickAt = 0; this.lastNow = null; this.botsDue = null;
    this.events.push({ type: "round" });
  };
  Game.prototype._team = function (id, L) {
    return { id, L, pos: L.start, prev: L.start, movedAt: 0, dirMoved: -1, hasKey: false, stun: 0, frozen: 0, immune: 0,
      starsTaken: new Set(), enemies: M.makeEnemies(L), finished: false, force: null, atDoorNoKey: false,
      stats: { ticks: 0, moves: 0, bumps: 0, agreeSum: 0, agreeN: 0, hits: 0, stars: 0 },
      last: { counts: [0, 0, 0, 0], voters: 0, den: 0, active: 0, dir: -1, share: 0, result: "none", tick: -1 } };
  };
  // Resets positions and stats on the same maze (the "Restart round" button).
  Game.prototype.restart = function () { this.newRound(this.seed); };

  Game.prototype.start = function (now) {
    if (this.phase !== "lobby") return;
    this.phase = "countdown"; this.countdownAt = now + 3000;
    this.events.push({ type: "countdown" });
  };
  Game.prototype.pause = function (now) {
    if (this.phase === "play") { this.phase = "paused"; this.events.push({ type: "paused" }); }
    else if (this.phase === "paused") { this.phase = "play"; this.nextTickAt = now + this.periodMs(); this.lastNow = now; this.events.push({ type: "resumed" }); }
  };
  Game.prototype.timeLeft = function () {
    return this.cfg.timeLimit > 0 ? Math.max(0, this.cfg.timeLimit - this.playMs / 1000) : null;
  };

  // ---------- players ----------
  // m: { t: "hi" | "ping" | "press" | "release" | "bye", d: 0..3, n: name }
  Game.prototype.report = function (teamId, id, m, now) {
    const map = this.players[teamId];
    if (!map) return;
    if (m.t === "bye") { map.delete(id); return; }
    let p = map.get(id);
    if (!p) { p = { id, seen: now, held: null, heldAt: 0, tap: null, tapAt: 0, name: "" }; map.set(id, p); }
    p.seen = now;
    if (m.n) p.name = String(m.n).slice(0, 24);
    if (m.t === "press" && m.d >= 0 && m.d <= 3) {
      if (!m.re) { p.tap = m.d; p.tapAt = now; }   // m.re: the phone re-sending a button that's still held, not a new tap
      p.held = m.d; p.heldAt = now;
    } else if (m.t === "release") p.held = null;
  };
  // A player's vote right now (0..3) or null: a held button, else a recent tap.
  Game.prototype.voteOf = function (p, now) {
    if (p.held != null && now - p.heldAt < this.cfg.holdStaleMs) return p.held;
    if (p.tap != null && now - p.tapAt < this.cfg.tapTicks * this.periodMs()) return p.tap;
    return null;
  };
  // Counts the team's votes as of `now` (also used for the live bars on screen between ticks).
  Game.prototype.tally = function (teamId, now) {
    const counts = [0, 0, 0, 0];
    let active = 0, voters = 0;
    for (const p of this.players[teamId].values()) {
      if (now - p.seen > this.cfg.aliveMs) continue;
      active++;
      const v = this.voteOf(p, now);
      if (v != null) { counts[v]++; voters++; }
    }
    const den = this.cfg.countIdle ? active : voters;
    let dir = -1, top = 0, tie = false;
    for (let d = 0; d < 4; d++) { if (counts[d] > top) { top = counts[d]; dir = d; tie = false; } else if (counts[d] === top && top > 0) tie = true; }
    const need = den ? Math.max(1, Math.ceil(this.cfg.agree * den - 1e-9)) : 1;
    return { counts, active, voters, den, need, dir: tie ? -1 : dir, top, share: den ? top / den : 0, pass: !tie && top > 0 && top >= need };
  };

  // ---------- bots (in-page fake players: testing, demos, or filling a thin team) ----------
  Game.prototype.setBots = function (teamId, n, skill) {
    const b = this.bots[teamId]; b.n = n; b.skill = skill;
    const map = this.players[teamId];
    for (const id of [...map.keys()]) if (id.startsWith("bot") && +id.slice(4) >= n) map.delete(id);
    for (let i = 0; i < n; i++) if (!map.has("bot" + teamId + i)) map.set("bot" + teamId + i, { id: "bot" + teamId + i, bot: true, seen: 0, held: null, heldAt: 0, tap: null, tapAt: 0, name: "" });
  };
  // the arrow that goes the right way for this team (key first, then door)
  Game.prototype.bestDir = function (teamId) {
    const T = this.teams[teamId], L = T.L;
    return M.towards(L.maze, T.hasKey ? L.dE : L.dK, T.pos);
  };
  Game.prototype._botsVote = function (now) {
    for (const id of ["A", "B"]) {
      const b = this.bots[id], best = this.bestDir(id);
      for (const p of this.players[id].values()) {
        if (!p.bot) continue;
        p.seen = now;
        const roll = Math.random();
        if (roll < b.skill && best >= 0) { p.tap = best; p.tapAt = now; }
        else if (roll < b.skill + (1 - b.skill) * 0.6) { p.tap = Math.floor(Math.random() * 4); p.tapAt = now; }
        else p.tap = null;
      }
    }
  };

  // ---------- time ----------
  Game.prototype.update = function (now) {
    if (this.lastNow == null) this.lastNow = now;
    if (this.phase === "countdown" && now >= this.countdownAt) {
      this.phase = "play"; this.nextTickAt = now + this.periodMs(); this.lastNow = now;
      this.events.push({ type: "go" });
    }
    if (this.phase === "play") {
      this.playMs += now - this.lastNow;
      // bots press once per tick, a little before it ends (so their votes show in the live bars too)
      if (this.botsDue == null || now >= this.botsDue) { this._botsVote(now); this.botsDue = this.nextTickAt + this.periodMs() * 0.7; }
      if (now >= this.nextTickAt) {
        this.resolve(now);
        this.nextTickAt = Math.max(this.nextTickAt + this.periodMs(), now + this.periodMs() * 0.5);
      }
      const left = this.timeLeft();
      if (left === 0 && this.phase === "play") this._timeUp();
    } else if (this.phase === "lobby") {
      for (const id of ["A", "B"]) for (const p of this.players[id].values()) if (p.bot) p.seen = now;
    }
    this.lastNow = now;
  };

  // One tick: count, move, pick up, enemies, collisions, win.
  Game.prototype.resolve = function (now) {
    const c = this.cfg, k = this.tick;
    this.pendingFreeze = {};
    for (const id of ["A", "B"]) {
      const T = this.teams[id], v = this.tally(id, now);
      T.prev = T.pos;
      Object.assign(T.last, v, { result: "none", tick: k });
      if (T.finished) continue;
      if (T.stun > 0) { T.stun--; T.last.result = "stun"; }
      else if (T.frozen > 0) { T.frozen--; T.last.result = "frozen"; }
      else {
        T.stats.ticks++;
        if (v.den > 0) { T.stats.agreeSum += Math.min(1, v.share); T.stats.agreeN++; }
        let dir = v.pass ? v.dir : -1;
        if (T.force != null) { dir = T.force; T.force = null; }
        if (dir >= 0) {
          if (M.open(T.L.maze, T.pos, dir)) { T.pos = M.step(T.L.maze, T.pos, dir); T.movedAt = now; T.dirMoved = dir; T.stats.moves++; T.last.result = "move"; }
          else { T.stats.bumps++; T.last.result = "bump"; T.dirMoved = dir; T.movedAt = now; this.events.push({ type: "bump", team: id }); }
          T.last.dir = dir;
          for (const p of this.players[id].values()) p.tap = null;   // a decision was made: taps are used up
          if (T.last.result === "move") this._arrive(T, now);
        }
      }
    }
    // freezes from stars land after both teams have moved, so who grabbed first in this tick doesn't matter
    for (const id in this.pendingFreeze) if (!this.teams[id].finished) this.teams[id].frozen = Math.max(this.teams[id].frozen, this.pendingFreeze[id]);
    // enemies
    if ((k + 1) % Math.max(1, c.enemyEvery) === 0) {
      for (const id of ["A", "B"]) for (const e of this.teams[id].enemies) { e.prev = e.pos; M.enemyStep(this.teams[id].L, e); }
    } else for (const id of ["A", "B"]) for (const e of this.teams[id].enemies) e.prev = e.pos;
    for (const id of ["A", "B"]) {
      const T = this.teams[id];
      if (T.finished) continue;
      if (T.immune > 0) { T.immune--; continue; }
      const hit = T.enemies.some((e) => e.pos === T.pos || (e.prev === T.pos && e.pos === T.prev));
      if (!hit) continue;
      T.stats.hits++;
      if (c.onHit === "start") { T.prev = T.pos; T.pos = T.L.start; T.movedAt = now; T.immune = 4; T.stun = 1; }
      else { T.stun = this.ticksFor(c.stunSec); T.immune = T.stun + 4; }
      this.events.push({ type: "hit", team: id, back: c.onHit === "start" });
    }
    this.tick++;
    // win
    const fa = this.teams.A.finished, fb = this.teams.B.finished;
    if (fa || fb) this._over(fa && fb ? "draw" : fa ? "A" : "B", "door");
  };
  Game.prototype._arrive = function (T, now) {
    const L = T.L, other = this.teams[T.id === "A" ? "B" : "A"];
    if (!T.hasKey && T.pos === L.key) { T.hasKey = true; this.events.push({ type: "key", team: T.id }); }
    const si = L.stars.indexOf(T.pos);
    if (si >= 0 && !T.starsTaken.has(si)) {
      T.starsTaken.add(si); T.stats.stars++;
      this.pendingFreeze[other.id] = this.ticksFor(this.cfg.freezeSec);
      this.events.push({ type: "star", team: T.id, victim: other.id });
    }
    if (T.pos === L.exit) {
      if (T.hasKey) { T.finished = true; T.finishedAt = now; T.finishMs = this.playMs; }
      else if (!T.atDoorNoKey) this.events.push({ type: "locked", team: T.id });
    }
    T.atDoorNoKey = T.pos === L.exit && !T.hasKey;
  };
  // steps still to go: to the key and on to the door, or straight to the door
  Game.prototype.remaining = function (id) {
    const T = this.teams[id], L = T.L;
    if (T.finished) return 0;
    return T.hasKey ? L.dE[T.pos] : L.dK[T.pos] + L.dE[L.key];
  };
  Game.prototype.syncScore = function (id) { const s = this.teams[id].stats; return s.agreeN ? s.agreeSum / s.agreeN : 0; };
  Game.prototype._timeUp = function () {
    const ra = this.remaining("A"), rb = this.remaining("B");
    let w = ra < rb ? "A" : rb < ra ? "B" : null;
    if (!w) { const sa = this.syncScore("A"), sb = this.syncScore("B"); w = Math.abs(sa - sb) < 0.005 ? "draw" : sa > sb ? "A" : "B"; }
    this._over(w, "time");
  };
  Game.prototype._over = function (w, why) {
    if (this.phase === "over") return;
    this.phase = "over"; this.winner = w; this.endWhy = why;
    if (w === "A" || w === "B") this.wins[w]++;
    this.events.push({ type: "over", winner: w, why });
  };

  root.Game = Game;
})(typeof window !== "undefined" ? window : globalThis);
