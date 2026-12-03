// The big screen: two halves, one maze each. Makes a room with one QR code per team, hears every phone's arrow
// presses over the relay, runs the game (game.js), draws it, and tells the phones what happened after every tick.
// Host panel on the right (H key). Bots and the WASD / arrow-key "push" are always there as manual ways out.
(function () {
  "use strict";
  if (!document.documentElement.classList.contains("is-stage")) return;
  const $ = (id) => document.getElementById(id);
  const R = window.Relay, CFG = window.CONFIG, M = window.Maze, VERSION = CFG.VERSION;
  const TEAMS = ["A", "B"], COL = { A: "#ffb547", B: "#4fd8ff" }, other = (id) => (id === "A" ? "B" : "A");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  $("sVer").textContent = "Collab Maze " + VERSION;

  // ---------- settings (remembered on this laptop) ----------
  const KEYS = ["nameA", "nameB", "tickSec", "agree", "countIdle", "tapTicks", "size", "loops", "sameMaze", "enemies", "enemyEvery",
    "onHit", "stunSec", "stars", "freezeSec", "timeLimit", "liveVotes", "preview", "sound", "tickSound"];
  const set = Object.assign({}, CFG, { liveVotes: true, preview: false, sound: true, tickSound: false });
  try { const saved = JSON.parse(localStorage.getItem("cm.settings") || "{}"); for (const k of KEYS) if (k in saved) set[k] = saved[k]; } catch {}
  const save = () => { try { const o = {}; for (const k of KEYS) o[k] = set[k]; localStorage.setItem("cm.settings", JSON.stringify(o)); } catch {} };

  const game = new window.Game(set);
  try { const w = JSON.parse(localStorage.getItem("cm.wins") || "null"); if (w) game.wins = { A: +w.A || 0, B: +w.B || 0 }; } catch {}
  const saveWins = () => { try { localStorage.setItem("cm.wins", JSON.stringify(game.wins)); } catch {} };
  const sfx = new window.Sfx();
  sfx.on = set.sound; sfx.tickOn = set.tickSound;
  const S = window.__stage = { game, set, sfx, room: null, broker: null, joinUrls: {}, lastHb: null, msgs: 0, rate: 0 };

  // ---------- the two halves ----------
  const VORDER = [3, 0, 2, 1];   // ← ↑ ↓ →
  $("halves").innerHTML = TEAMS.map((id) => `
    <section class="half ${id}" id="half${id}">
      <div class="th"><span class="tn" id="tn${id}"></span><span class="tk" id="tk${id}">🔑</span><span class="tp" id="tp${id}"></span><span class="ts" id="ts${id}"></span></div>
      <div class="mazebox"><canvas id="cv${id}"></canvas>
        <div class="mstate" id="ms${id}"></div>
        <div class="lobby" id="lb${id}"><div class="qr" id="qr${id}"></div><div class="lj">Scan to join <b id="lj${id}"></b></div>
          <div class="lc"><b id="lc${id}">0</b> joined</div><div class="lu" id="lu${id}"></div></div>
      </div>
      <div class="votes">
        ${VORDER.map((d) => `<div class="vb" id="vb${id}${d}"><div class="fill"></div><div class="need"></div><div class="ar">${M.ARROW[d]}</div><div class="nm">0</div></div>`).join("")}
        <div class="vside"><div class="res" id="res${id}">&nbsp;</div><div class="tickbar"><i id="tb${id}"></i></div><div class="why" id="why${id}"></div></div>
        <div class="miniqr hidden" id="mq${id}" title="Late? Scan to join"></div>
      </div>
    </section>`).join("");
  const view = {}, VB = {};
  for (const id of TEAMS) {
    view[id] = { cv: $("cv" + id), W: 0, H: 0, dpr: 1, cache: null, trail: [], msg: null };
    view[id].cx = view[id].cv.getContext("2d");
    VB[id] = {};
    for (const d of VORDER) { const el = $("vb" + id + d); VB[id][d] = { el, fill: el.children[0], need: el.children[1], nm: el.children[3] }; }
  }
  const txt = (el, s) => { if (el.textContent !== s) el.textContent = s; };
  const html = (el, s) => { if (el._h !== s) { el.innerHTML = s; el._h = s; } };

  // ---------- room, QR codes, relay ----------
  const q = new URLSearchParams(location.search);
  let room = R.cleanRoom(location.hash.slice(1));
  if (!room) { room = R.newRoom(); history.replaceState(null, "", "#" + room); }
  S.room = room;
  const T = R.topics(room);
  let client = null, brokerIx = clamp(+q.get("b") || 0, 0, R.BROKERS.length - 1);
  function showJoin() {
    // A big screen run from this laptop (localhost or a file) still sends phones to the live GitHub Pages copy: phones
    // can't open the laptop's localhost, and both sides meet on the public relay by room code anyway.
    // ?phones=here keeps them on this address (for tests on one machine).
    const local = q.get("phones") !== "here" && (location.protocol === "file:" || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname));
    for (const id of TEAMS) {
      const u = new URL(local ? "https://atharva-729.github.io/collab-maze/" : location.href);
      u.hash = ""; u.search = `?r=${room}&t=${id}&b=${brokerIx}&v=${encodeURIComponent(VERSION)}`;
      S.joinUrls[id] = u.href;
      $("lu" + id).textContent = u.href.replace(/^https?:\/\//, "");
      try {
        const qr = qrcode(0, "M"); qr.addData(u.href); qr.make();
        const svg = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
        $("qr" + id).innerHTML = svg; $("mq" + id).innerHTML = svg;
      } catch { $("qr" + id).textContent = "QR code didn't load: type the address below"; }
    }
  }
  showJoin();
  async function connect() {
    pill("relay: connecting…", "");
    try {
      const { client: c, index } = await R.connectAny(brokerIx, {}, (b) => pill("relay: trying " + b.name + "…", ""));
      client = c;
      if (index !== brokerIx) { brokerIx = index; showJoin(); }
      S.broker = R.BROKERS[brokerIx].name;
      c.subscribe(T.phones); c.onmessage = onMessage;
      c.onclose = () => { client = null; pill("relay lost: reconnecting…", "bad"); setTimeout(connect, 1000); };
      pill("relay: " + S.broker + " ✓", "on");
      heartbeat(true);
    } catch { pill("relay: none reachable, retrying (bots still work)", "bad"); setTimeout(connect, 3000); }
  }
  function pill(t, cls) { const p = $("relayPill"); p.textContent = t; p.className = "small pill " + cls; }
  const send = (topic, m) => (client && client.open ? client.publish(topic, m) : false);
  const prefixLen = (R.PREFIX + room + "/p/").length;
  function onMessage(topic, s) {
    const id = topic.slice(prefixLen); if (!id || id.includes("/")) return;
    let m; try { m = JSON.parse(s); } catch { return; }
    const now = performance.now();
    S.msgs++;
    if (m.t === "bye") { game.report("A", id, m, now); game.report("B", id, m, now); return; }
    const team = m.tm === "B" ? "B" : "A";
    game.players[other(team)].delete(id);   // scanned the other code: switches team
    if (m.t === "ping") { send(T.to(id), { t: "pong", ts: m.ts, st: now }); game.report(team, id, { t: "ping", n: m.n }, now); }
    else game.report(team, id, m, now);
  }
  connect();

  // ---------- state to phones ----------
  let lastHbAt = -1e9, hbTimer = null;
  function teamMsg(id, now) {
    const t = game.teams[id], l = t.last;
    return { p: t.pos, k: t.hasKey ? 1 : 0, s: t.stun, f: t.frozen, fin: t.finished ? 1 : 0, r: l.result, d: l.dir, c: l.counts, top: l.top,
      n: l.den, nd: l.need, tk: l.tick, a: game.tally(id, now).active, sy: Math.round(game.syncScore(id) * 100), rm: game.remaining(id),
      w: game.wins[id], nm: set["name" + id] };
  }
  function heartbeat(force) {
    const now = performance.now();
    if (!force && now - lastHbAt < set.hbMinMs) {
      if (!hbTimer) hbTimer = setTimeout(() => { hbTimer = null; heartbeat(true); }, set.hbMinMs - (now - lastHbAt));
      return;
    }
    lastHbAt = now;
    const per = game.periodMs(), left = game.timeLeft();
    const m = { t: "hb", st: Math.round(now), ph: game.phase, per: Math.round(per), ep: game.phase === "play" ? Math.round(game.nextTickAt - per) : null,
      k: game.tick, tl: left == null ? null : Math.round(left), cd: game.phase === "countdown" ? Math.round(game.countdownAt - now) : null,
      w: game.winner, why: game.endWhy, A: teamMsg("A", now), B: teamMsg("B", now), mz: game.opts, v: VERSION };
    S.lastHb = m;
    send(T.stage, m);
  }
  setInterval(() => { if (performance.now() - lastHbAt > 900) heartbeat(true); }, 250);

  // ---------- game loop ----------
  let seenTick = 0, resolveAt = 0;
  setInterval(() => {
    const now = performance.now();
    game.update(now);
    if (game.tick !== seenTick) { seenTick = game.tick; resolveAt = now; onTick(); }
    drainEvents(now);
  }, 15);
  setInterval(() => { S.rate = S.msgs; S.msgs = 0; }, 1000);

  function onTick() {
    let moved = false;
    for (const id of TEAMS) {
      const t = game.teams[id], v = view[id];
      if (t.last.result === "move") {
        moved = true; sfx.move(id);
        if (v.trail[v.trail.length - 1] !== t.pos) { v.trail.push(t.pos); if (v.trail.length > 60) v.trail.shift(); }
        const b = VB[id][t.last.dir]; if (b) { b.el.classList.remove("went"); void b.el.offsetWidth; b.el.classList.add("went"); }
      }
    }
    if (!moved) sfx.tick();
    heartbeat();
  }
  function flashMsg(id, text, color, ms) { view[id].msg = { text, color, until: performance.now() + ms }; }
  function drainEvents() {
    while (game.events.length) {
      const e = game.events.shift();
      switch (e.type) {
        case "round":
          for (const id of TEAMS) { view[id].trail = [game.teams[id].L.start]; view[id].msg = null; $("half" + id).classList.remove("win"); }
          $("over").classList.add("hidden"); seenTick = game.tick; heartbeat(true); break;
        case "countdown": heartbeat(true); break;
        case "go": showCount("GO!"); sfx.count(true); heartbeat(true); break;
        case "bump": sfx.bump(); break;
        case "key": sfx.key(e.team); flashMsg(e.team, "🔑 GOT THE KEY!", "#ffd84a", 1600); break;
        case "star": sfx.star(); flashMsg(e.team, "⚡ ZAP! " + set["name" + e.victim] + " frozen", "#ffe45a", 1600); break;
        case "hit": sfx.hit(); flashMsg(e.team, e.back ? "💥 BACK TO START!" : "💥 CAUGHT!", "#ff6b8a", 1300);
          if (e.back) view[e.team].trail = [game.teams[e.team].L.start]; break;
        case "locked": sfx.locked(); flashMsg(e.team, "🔒 Get the key first!", "#ffffff", 1600); break;
        case "over": sfx.win(); saveWins(); showOver(); heartbeat(true); break;
        case "paused": case "resumed": heartbeat(true); break;
      }
    }
  }

  // ---------- countdown, results ----------
  let lastCount = null;
  function showCount(s) { const c = $("countdown"); c.textContent = s; c.classList.remove("go"); void c.offsetWidth; c.classList.add("go"); }
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  function showOver() {
    const w = game.winner, wc = w === "A" || w === "B" ? COL[w] : "#ffffff";
    const name = (id) => esc(set["name" + id]);
    const title = w === "draw" ? "It's a draw!" : `${name(w)} win!`;
    let why = "First through the door with the key 🚪";
    if (game.endWhy === "time") {
      const ra = game.remaining("A"), rb = game.remaining("B");
      why = w === "draw" ? "Time's up: same distance, same sync" : ra !== rb ? `Time's up: ${name(w)} were closer to the door (${Math.min(ra, rb)} vs ${Math.max(ra, rb)} steps to go)`
        : `Time's up: same distance, so better team sync wins`;
    }
    if (w === "A" || w === "B") $("half" + w).classList.add("win");
    const st = (id) => game.teams[id].stats;
    const rows = [
      ["Time", (id) => (game.teams[id].finished ? mmss(game.teams[id].finishMs / 1000) : "–")],
      ["Moves", (id) => st(id).moves],
      ["Wall bumps", (id) => st(id).bumps],
      ["Caught by enemies", (id) => st(id).hits],
      ["Stars grabbed", (id) => st(id).stars],
      ["Team sync (average agreement)", (id) => Math.round(game.syncScore(id) * 100) + "%"],
      ["Steps still to go", (id) => game.remaining(id)],
    ];
    const o = $("over");
    o.style.setProperty("--wc", wc);
    o.innerHTML = `<h2>${title}</h2><div class="why">${why}</div><table><tr><th></th><th class="A">${name("A")}</th><th class="B">${name("B")}</th></tr>` +
      rows.map(([l, f]) => `<tr><td>${l}</td><td>${f("A")}</td><td>${f("B")}</td></tr>`).join("") + `</table>`;
    o.classList.remove("hidden");
  }
  $("over").onclick = () => $("over").classList.add("hidden");

  // ---------- drawing ----------
  const EMOJI = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
  function geom(id, L) {
    const v = view[id], cell = Math.floor(Math.min(v.W, v.H) / L.w);
    return { cell, ox: Math.round((v.W - cell * L.w) / 2), oy: Math.round((v.H - cell * L.h) / 2) };
  }
  function sizeCanvas(id) {
    const v = view[id], r = v.cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    if (r.width !== v.W || r.height !== v.H || dpr !== v.dpr) { v.W = r.width; v.H = r.height; v.dpr = dpr; v.cv.width = Math.round(r.width * dpr); v.cv.height = Math.round(r.height * dpr); v.cache = null; }
  }
  function wallsImage(id, L, g) {
    const v = view[id];
    if (v.cache && v.cache.L === L) return v.cache.img;
    const img = document.createElement("canvas"); img.width = v.cv.width; img.height = v.cv.height;
    const x = img.getContext("2d"); x.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    const { cell, ox, oy } = g, w = L.w, h = L.h, col = COL[id];
    x.fillStyle = "#0b0c14"; x.fillRect(ox, oy, cell * w, cell * h);
    x.fillStyle = "rgba(255,255,255,.05)";
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) { x.beginPath(); x.arc(ox + (xx + 0.5) * cell, oy + (yy + 0.5) * cell, Math.max(1, cell * 0.04), 0, 7); x.fill(); }
    x.beginPath();
    for (let c = 0; c < w * h; c++) {
      const cx = c % w, cy = Math.floor(c / w), X = ox + cx * cell, Y = oy + cy * cell, wl = L.maze.walls[c];
      if (wl & 1) { x.moveTo(X, Y); x.lineTo(X + cell, Y); }
      if (wl & 8) { x.moveTo(X, Y); x.lineTo(X, Y + cell); }
      if (cx === w - 1 && wl & 2) { x.moveTo(X + cell, Y); x.lineTo(X + cell, Y + cell); }
      if (cy === h - 1 && wl & 4) { x.moveTo(X, Y + cell); x.lineTo(X + cell, Y + cell); }
    }
    x.lineCap = "round"; x.strokeStyle = col; x.lineWidth = Math.max(2, cell * 0.11); x.shadowColor = col; x.shadowBlur = cell * 0.35; x.stroke();
    x.shadowBlur = 0; x.strokeStyle = "rgba(255,255,255,.6)"; x.lineWidth = Math.max(1, cell * 0.03); x.stroke();
    v.cache = { L, img };
    return img;
  }
  const centre = (L, g, c) => [g.ox + ((c % L.w) + 0.5) * g.cell, g.oy + (Math.floor(c / L.w) + 0.5) * g.cell];
  const adjacent = (L, a, b) => Math.abs((a % L.w) - (b % L.w)) + Math.abs(Math.floor(a / L.w) - Math.floor(b / L.w)) <= 1;
  function lerpPos(L, g, from, to, t) {
    const [ax, ay] = centre(L, g, from), [bx, by] = centre(L, g, to);
    if (!adjacent(L, from, to)) t = 1;
    return [ax + (bx - ax) * t, ay + (by - ay) * t];
  }
  function emoji(x, s, px, py, size) { x.font = `${Math.round(size)}px ${EMOJI}`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(s, px, py); }
  function glow(x, px, py, r, col, a) {
    const gr = x.createRadialGradient(px, py, 0, px, py, r);
    gr.addColorStop(0, col.replace(")", `,${a})`).replace("rgb", "rgba")); gr.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = gr; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
  }
  function drawPlayer(x, px, py, r, col, dir, t, now) {
    const grey = t.stun > 0;
    x.save();
    x.shadowColor = grey ? "#888" : col; x.shadowBlur = r * 1.4;
    x.fillStyle = grey ? "#8a8d99" : col; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
    x.shadowBlur = 0;
    const ex = dir >= 0 ? M.DX[dir] : 0, ey = dir >= 0 ? M.DY[dir] : 0.4;
    for (const s of [-1, 1]) {
      const exx = px + s * r * 0.36 + ex * r * 0.18, eyy = py - r * 0.12 + ey * r * 0.18;
      x.fillStyle = "#fff"; x.beginPath(); x.arc(exx, eyy, r * 0.25, 0, 7); x.fill();
      x.fillStyle = "#111"; x.beginPath(); x.arc(exx + ex * r * 0.1, eyy + ey * r * 0.1, r * 0.12, 0, 7); x.fill();
    }
    if (t.frozen > 0) { x.fillStyle = "rgba(160,215,255,.55)"; x.beginPath(); x.arc(px, py, r * 1.15, 0, 7); x.fill(); x.strokeStyle = "#e8f6ff"; x.lineWidth = 2; x.stroke(); }
    if (grey) for (let i = 0; i < 3; i++) { const a = now / 250 + (i * Math.PI * 2) / 3; emoji(x, "⭐", px + Math.cos(a) * r * 1.1, py - r * 0.9 + Math.sin(a) * r * 0.35, r * 0.6); }
    if (t.hasKey) emoji(x, "🔑", px + r * 0.95, py - r * 0.85, r * 0.85);
    x.restore();
  }
  function drawEnemy(x, px, py, r, now, i) {
    x.save();
    x.shadowColor = "#ff2d63"; x.shadowBlur = r; x.fillStyle = "#ff3d6e";
    const rot = now / 600 + i, n = 10;
    x.beginPath();
    for (let k = 0; k <= n * 2; k++) { const a = rot + (k * Math.PI) / n, rr = k % 2 ? r * 0.72 : r * (1 + 0.06 * Math.sin(now / 90 + k)); x.lineTo(px + Math.cos(a) * rr, py + Math.sin(a) * rr); }
    x.fill(); x.shadowBlur = 0;
    for (const s of [-1, 1]) {
      x.fillStyle = "#fff"; x.beginPath(); x.ellipse(px + s * r * 0.3, py - r * 0.05, r * 0.2, r * 0.24, 0, 0, 7); x.fill();
      x.fillStyle = "#111"; x.beginPath(); x.arc(px + s * r * 0.26, py, r * 0.1, 0, 7); x.fill();
      x.strokeStyle = "#5a0018"; x.lineWidth = Math.max(1.5, r * 0.1); x.beginPath(); x.moveTo(px + s * r * 0.55, py - r * 0.42); x.lineTo(px + s * r * 0.1, py - r * 0.22); x.stroke();
    }
    x.restore();
  }
  function drawMaze(id, now) {
    sizeCanvas(id);
    const v = view[id], x = v.cx, t = game.teams[id], L = t.L, g = geom(id, L), per = game.periodMs();
    x.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    x.clearRect(0, 0, v.W, v.H);
    if (g.cell < 4) return;
    const hidden = game.phase === "lobby" && !set.preview;
    if (hidden) { x.fillStyle = "#0b0c14"; x.fillRect(g.ox, g.oy, g.cell * L.w, g.cell * L.h); return; }
    x.drawImage(wallsImage(id, L, g), 0, 0, v.W, v.H);
    const c = g.cell, col = COL[id];
    // trail
    v.trail.forEach((cc, i) => { const [px, py] = centre(L, g, cc); x.globalAlpha = 0.08 + 0.25 * (i / v.trail.length); x.fillStyle = col; x.beginPath(); x.arc(px, py, c * 0.12, 0, 7); x.fill(); });
    x.globalAlpha = 1;
    // start, door, key, stars
    { const [px, py] = centre(L, g, L.start); x.strokeStyle = "rgba(255,255,255,.25)"; x.lineWidth = 2; x.beginPath(); x.arc(px, py, c * 0.3, 0, 7); x.stroke(); }
    { const [px, py] = centre(L, g, L.exit);
      if (t.hasKey) glow(x, px, py, c * (0.8 + 0.15 * Math.sin(now / 200)), "rgb(120,255,170)", 0.7);
      emoji(x, "🚪", px, py, c * 0.7); if (!t.hasKey) emoji(x, "🔒", px + c * 0.25, py + c * 0.22, c * 0.38); }
    if (!t.hasKey) { const [px, py] = centre(L, g, L.key), bob = Math.sin(now / 300) * c * 0.06; glow(x, px, py, c * 0.75, "rgb(255,215,80)", 0.55); emoji(x, "🔑", px, py + bob, c * 0.62); }
    L.stars.forEach((sc, i) => {
      if (t.starsTaken.has(i)) return;
      const [px, py] = centre(L, g, sc); glow(x, px, py, c * (0.65 + 0.12 * Math.sin(now / 150 + i)), "rgb(255,240,90)", 0.6); emoji(x, "⚡", px, py, c * 0.58);
    });
    // enemies
    const et = clamp((now - resolveAt) / (Math.min(per, 450) * 0.85), 0, 1);
    t.enemies.forEach((e, i) => { const [px, py] = lerpPos(L, g, e.prev, e.pos, et); drawEnemy(x, px, py, c * 0.33, now, i); });
    // the team's character
    const mt = clamp((now - t.movedAt) / (Math.min(per, 400) * 0.7), 0, 1), ease = 1 - (1 - mt) * (1 - mt);
    let [px, py] = t.last.result === "bump" ? centre(L, g, t.pos) : lerpPos(L, g, t.prev, t.pos, ease);
    const bdt = now - t.movedAt;
    if (t.last.result === "bump" && bdt < 220 && t.dirMoved >= 0) { const k = Math.sin((Math.PI * bdt) / 220) * c * 0.2; px += M.DX[t.dirMoved] * k; py += M.DY[t.dirMoved] * k; }
    drawPlayer(x, px, py, c * 0.34, col, t.dirMoved, t, now);
  }

  // ---------- per-frame text ----------
  const ARROW = M.ARROW;
  function resultText(id) {
    const t = game.teams[id], l = t.last;
    if (game.phase === "lobby") return "Practice: press the arrows on your phone";
    if (game.phase === "countdown") return "Get ready…";
    if (t.finished) return "Through the door! 🏆";
    if (l.tick < 0) return "Agree on an arrow!";
    switch (l.result) {
      case "move": return `<b>${ARROW[l.dir]}</b> moved · ${l.top} of ${l.den} agreed`;
      case "bump": return `<b>${ARROW[l.dir]}</b> bumped a wall`;
      case "stun": return "💫 Stunned";
      case "frozen": return "❄️ Frozen";
      default: return !l.den ? "Waiting for players" : !l.top ? "Nobody pressed" : `No move · best ${l.dir >= 0 ? ARROW[l.dir] : "(tie)"} ${l.top} of ${l.den}`;
    }
  }
  function stateText(id, now) {
    const t = game.teams[id], v = view[id];
    if (game.phase === "over") return game.winner === id ? ["🏆 WINNER!", COL[id]] : game.winner === "draw" ? ["DRAW", "#fff"] : ["", ""];
    if (v.msg && now < v.msg.until) return [v.msg.text, v.msg.color];
    if (game.phase === "paused") return ["PAUSED", "#fff"];
    if (t.stun > 0) return ["💫 CAUGHT!", "#ff6b8a"];
    if (t.frozen > 0) return ["❄️ FROZEN", "#9fd8ff"];
    return ["", ""];
  }
  function updateHalf(id, now) {
    const t = game.teams[id], name = set["name" + id];
    const live = game.phase !== "over" && (set.liveVotes || game.phase === "lobby");
    const tl = game.tally(id, now), v = live ? tl : t.last, den = v.den || 0;
    let bots = 0; for (const p of game.players[id].values()) if (p.bot) bots++;
    txt($("tn" + id), name); txt($("lj" + id), name);
    $("tk" + id).classList.toggle("on", t.hasKey);
    txt($("tp" + id), `${tl.active} player${tl.active === 1 ? "" : "s"}` + (bots ? ` (${bots} bots)` : ""));
    html($("ts" + id), game.phase === "lobby" ? "" : `sync <b>${Math.round(game.syncScore(id) * 100)}%</b>`);
    txt($("lc" + id), String(tl.active));
    for (const d of VORDER) {
      const b = VB[id][d], n = v.counts[d];
      b.fill.style.height = (den ? (100 * n) / den : 0).toFixed(1) + "%";
      b.need.style.bottom = (den ? (100 * v.need) / den : 100).toFixed(1) + "%";
      txt(b.nm, n ? String(n) : "");
      b.el.classList.toggle("pass", !!v.pass && v.dir === d && game.phase !== "over");
    }
    html($("res" + id), resultText(id));
    const per = game.periodMs();
    $("tb" + id).style.width = game.phase === "play" ? (100 * clamp(1 - (game.nextTickAt - now) / per, 0, 1)).toFixed(1) + "%" : "0";
    txt($("why" + id), tl.den ? `Need ${tl.need} of ${tl.den} on one arrow (${Math.round(set.agree * 100)}%)` : "");
    const lobbyShown = game.phase === "lobby" && !set.preview;
    $("lb" + id).classList.toggle("hidden", !lobbyShown);
    $("mq" + id).classList.toggle("hidden", lobbyShown);
    const [s, c] = stateText(id, now), ms = $("ms" + id);
    txt(ms, s); ms.style.color = c;
  }
  function frame() {
    requestAnimationFrame(frame);
    const now = performance.now();
    for (const id of TEAMS) { drawMaze(id, now); updateHalf(id, now); }
    // clock + countdown
    const left = game.timeLeft(), ck = $("clock");
    let clock;
    if (game.phase === "lobby") clock = `Lobby · scan your team's code`;
    else if (game.phase === "countdown") {
      clock = "Get ready…";
      const n = Math.ceil((game.countdownAt - now) / 1000);
      if (n !== lastCount && n > 0) { lastCount = n; showCount(String(n)); sfx.count(false); }
    } else if (game.phase === "paused") clock = "Paused";
    else if (game.phase === "over") clock = "Round over";
    else clock = left == null ? mmss(game.playMs / 1000) : mmss(left) + " left";
    if (game.phase !== "countdown") lastCount = null;
    txt(ck, clock); ck.classList.toggle("low", game.phase === "play" && left != null && left <= 30);
    for (const id of TEAMS) html($("wins" + id), `<span style="color:${COL[id]}">${esc(set["name" + id])}</span> · ${game.wins[id]} win${game.wins[id] === 1 ? "" : "s"}`);
    // buttons
    const bs = $("bStart");
    txt(bs, game.phase === "lobby" ? "Start round" : game.phase === "over" ? "Next round (new maze)" : "Running…");
    bs.disabled = !(game.phase === "lobby" || game.phase === "over");
    txt($("bPause"), game.phase === "paused" ? "Resume" : "Pause");
    $("bPause").disabled = !(game.phase === "play" || game.phase === "paused");
  }
  requestAnimationFrame(frame);

  // ---------- host panel ----------
  function newMaze() {
    if ((game.phase === "play" || game.phase === "paused" || game.phase === "countdown") && !confirm("Abandon this round and make a new maze?")) return;
    game.newRound((Math.random() * 2 ** 31) >>> 0);
  }
  function bindRange(id, key, fmt, after) {
    const el = $(id), lab = $("v" + id[0].toUpperCase() + id.slice(1));
    el.value = set[key];
    const show = () => (lab.textContent = fmt(+el.value));
    el.addEventListener("input", () => { set[key] = +el.value; show(); save(); if (after) after(); heartbeat(); refreshLabels(); });
    show();
    labels.push(() => { el.value = set[key]; show(); });
  }
  const labels = [], refreshLabels = () => labels.forEach((f) => f());
  const mazeChanged = () => { if (game.phase === "lobby") game.newRound((Math.random() * 2 ** 31) >>> 0); };
  bindRange("tick", "tickSec", (v) => `${v.toFixed(2)} s (${Math.round(60 / v)} moves a minute max)`);
  bindRange("agree", "agree", (v) => `${Math.round(v * 100)}% (of 12: ${Math.max(1, Math.ceil(v * 12 - 1e-9))})`);
  bindRange("tap", "tapTicks", (v) => (v === 1 ? "this move only" : `${v} moves (${(v * set.tickSec).toFixed(1)} s)`));
  bindRange("size", "size", (v) => `${v} × ${v}`, mazeChanged);
  bindRange("loops", "loops", (v) => (v === 0 ? "none (one true path)" : Math.round(v * 100) + "% of dead ends"), mazeChanged);
  bindRange("enemies", "enemies", (v) => String(v), mazeChanged);
  bindRange("enemyEvery", "enemyEvery", (v) => (v === 1 ? "every move (fast!)" : `${v} moves`));
  bindRange("stun", "stunSec", (v) => v + " s");
  bindRange("stars", "stars", (v) => String(v), mazeChanged);
  bindRange("freeze", "freezeSec", (v) => v + " s");
  bindRange("time", "timeLimit", (v) => (v ? mmss(v) : "none"));
  function bindCheck(id, key, after) {
    const el = $(id); el.checked = !!set[key];
    el.onchange = () => { set[key] = el.checked; save(); if (after) after(); heartbeat(); };
    labels.push(() => (el.checked = !!set[key]));
  }
  bindCheck("countIdle", "countIdle");
  bindCheck("sameMaze", "sameMaze", mazeChanged);
  bindCheck("liveVotes", "liveVotes");
  bindCheck("preview", "preview");
  bindCheck("sound", "sound", () => (sfx.on = set.sound));
  bindCheck("tickSound", "tickSound", () => (sfx.tickOn = set.tickSound));
  $("onHit").value = set.onHit; $("onHit").onchange = () => { set.onHit = $("onHit").value; save(); };
  for (const id of TEAMS) {
    const el = $("name" + id); el.value = set["name" + id];
    el.oninput = () => { set["name" + id] = el.value.trim() || (id === "A" ? CFG.nameA : CFG.nameB); save(); heartbeat(); };
  }
  const PRESETS = { easy: { tickSec: 0.8, agree: 0.55, tapTicks: 3 }, normal: { tickSec: 0.6, agree: 0.7, tapTicks: 2 }, hard: { tickSec: 0.4, agree: 0.85, tapTicks: 1 } };
  document.querySelectorAll(".h-preset button").forEach((b) => (b.onclick = () => { Object.assign(set, PRESETS[b.dataset.p]); save(); refreshLabels(); heartbeat(); }));
  function bots(id) {
    const n = +$("bots" + id).value, s = +$("skill" + id).value;
    $("vBots" + id).textContent = n; $("vSkill" + id).textContent = Math.round(s * 100) + "%";
    game.setBots(id, n, s);
  }
  for (const id of TEAMS) { $("bots" + id).oninput = () => bots(id); $("skill" + id).oninput = () => bots(id); bots(id); }

  document.addEventListener("pointerdown", () => sfx.init());
  $("bStart").onclick = () => { sfx.init(); const now = performance.now(); if (game.phase === "lobby") game.start(now); else if (game.phase === "over") game.newRound((Math.random() * 2 ** 31) >>> 0); };
  $("bPause").onclick = () => game.pause(performance.now());
  $("bNew").onclick = newMaze;
  $("bRestart").onclick = () => { if ((game.phase === "play" || game.phase === "paused") && !confirm("Restart this round on the same maze?")) return; game.restart(); };
  $("bWins").onclick = () => { game.wins = { A: 0, B: 0 }; saveWins(); heartbeat(); };
  $("gear").onclick = () => $("host").classList.toggle("open");
  const PUSH = { w: ["A", 0], d: ["A", 1], s: ["A", 2], a: ["A", 3], arrowup: ["B", 0], arrowright: ["B", 1], arrowdown: ["B", 2], arrowleft: ["B", 3] };
  document.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA") return;
    const k = e.key.toLowerCase();
    if (PUSH[k]) { e.preventDefault(); if (game.phase === "play") game.teams[PUSH[k][0]].force = PUSH[k][1]; return; }
    if (k === "h") $("host").classList.toggle("open");
    else if (k === " ") { e.preventDefault(); $("bStart").click(); }
    else if (k === "p") $("bPause").click();
    else if (k === "m") newMaze();
    else if (k === "f") { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); }
  });

  // ---------- host stats ----------
  setInterval(() => {
    const now = performance.now();
    const line = (id) => {
      const t = game.teams[id], tl = game.tally(id, now);
      let real = 0, b = 0; for (const p of game.players[id].values()) (p.bot ? b++ : real++);
      return `${id}: ${real} phones + ${b} bots · active ${tl.active} · ${t.hasKey ? "has key" : "no key"} · ${game.remaining(id)} steps to go`;
    };
    txt($("stats"), `${line("A")}\n${line("B")}\nphase ${game.phase} · tick ${game.tick} · route ${game.teams.A.L.difficulty} / ${game.teams.B.L.difficulty} steps\n` +
      `room ${room} · relay ${S.broker || "–"} · ${S.rate} msgs/s in`);
    txt($("winsTxt"), `Wins: ${set.nameA} ${game.wins.A} · ${set.nameB} ${game.wins.B}`);
  }, 500);
})();
