// A simulated phone on the real relay: its own MQTT connection, presence pings like phonelink.js, and arrow presses
// like phone.js. It rebuilds the round's maze from the seed in the stage's state messages (maze.js is seeded), so it
// knows the right way; `skill` is the chance it presses the right arrow on a tick (else a random one, or nothing).
// Used by tools/fake-players.html (fill a real stage's teams) and tests/relay-load.html (load test).
(function (root) {
  "use strict";
  const R = root.Relay, M = root.Maze;

  // opts: room, team ("A" | "B"), broker (index), skill (0..1), lagMs (max reaction delay), holdMs (how long it holds)
  function RelayPlayer(opts) {
    this.o = Object.assign({ broker: 0, skill: 0.8, lagMs: 250, holdMs: 0 }, opts);
    this.id = "f" + R.newId();
    this.T = R.topics(this.o.room);
    this.c = null; this.seq = 0; this.hb = null; this.layouts = null; this.seedKey = null; this.lastTick = -1;
    this.stats = { sent: 0, failed: 0, pongs: 0, rtt: null, hbs: 0 };
    this.closed = false;
  }
  RelayPlayer.prototype.start = function () {
    const c = new R.Mqtt(R.BROKERS[this.o.broker].url, { timeoutMs: 10000, will: { topic: this.T.phone(this.id), payload: JSON.stringify({ t: "bye" }) } });
    return c.connect().then(() => {
      if (this.closed) { c.close(); return; }
      this.c = c;
      c.subscribe(this.T.stage); c.subscribe(this.T.to(this.id));
      c.onmessage = (topic, s) => {
        let m; try { m = JSON.parse(s); } catch { return; }
        if (m.t === "pong") { this.stats.pongs++; this.stats.rtt = performance.now() - m.ts; }
        else if (m.t === "hb") { this.stats.hbs++; this._hb(m); }
      };
      c.onclose = () => { this.c = null; if (!this.closed) setTimeout(() => this.start().catch(() => {}), 2000); };
      const ping = () => { if (this.closed) return; this.send({ t: "ping", ts: performance.now() }); this.pt = setTimeout(ping, 3000); };
      clearTimeout(this.pt); ping();
    }).catch((e) => {
      this.stats.connectFails = (this.stats.connectFails || 0) + 1;
      if (!this.closed) return new Promise((r) => setTimeout(r, 1500 + Math.random() * 1500)).then(() => this.start());
      throw e;
    });
  };
  RelayPlayer.prototype._hb = function (m) {
    this.hb = m;
    if (m.ph !== "play" || !m.mz || m.k === this.lastTick) return;
    this.lastTick = m.k;
    const key = JSON.stringify(m.mz);
    if (key !== this.seedKey) { this.layouts = M.buildPair(m.mz); this.seedKey = key; }
    const me = m[this.o.team], L = this.layouts[this.o.team === "A" ? 0 : 1];
    if (!me || me.fin || me.s > 0 || me.f > 0) return;
    const best = M.towards(L.maze, me.k ? L.dE : L.dK, me.p);
    const roll = Math.random();
    let d = null;
    if (roll < this.o.skill && best >= 0) d = best;
    else if (roll < this.o.skill + (1 - this.o.skill) * 0.6) d = Math.floor(Math.random() * 4);
    if (d == null) return;
    setTimeout(() => {
      this.send({ t: "press", d });
      setTimeout(() => this.send({ t: "release" }), this.o.holdMs);
    }, Math.random() * this.o.lagMs);
  };
  RelayPlayer.prototype.send = function (m) {
    if (!this.c || !this.c.open) { this.stats.failed++; return false; }
    m.seq = ++this.seq; m.tm = this.o.team;
    const ok = this.c.publish(this.T.phone(this.id), m);
    ok ? this.stats.sent++ : this.stats.failed++;
    return ok;
  };
  RelayPlayer.prototype.stop = function () {
    this.closed = true; clearTimeout(this.pt);
    if (this.c) { try { this.c.publish(this.T.phone(this.id), { t: "bye" }); } catch {} this.c.close(); }
  };

  root.RelayPlayer = RelayPlayer;
})(typeof window !== "undefined" ? window : globalThis);
