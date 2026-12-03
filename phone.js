// The phone: a big four-arrow pad. Pressing an arrow sends it to the stage; holding it keeps it voted (re-sent every
// ~1 s, so a lost message can't leave it stuck); letting go sends a release. Shows the team, what the team just did,
// a bar that fills each move tick (on the stage's clock), and buzzes on the key, getting caught, being frozen, winning.
(function () {
  "use strict";
  if (!document.documentElement.classList.contains("is-phone")) return;
  const $ = (id) => document.getElementById(id);
  const CFG = window.CONFIG, ARROW = window.Maze.ARROW, VERSION = CFG.VERSION;
  $("pVer").textContent = "Collab Maze " + VERSION;

  const link = new window.PhoneLink();
  const team = link.team, them = team === "A" ? "B" : "A", solo = !link.room;
  document.body.classList.add(team);
  $("pTeamName").textContent = team === "A" ? CFG.nameA : CFG.nameB;
  const P = window.__phone = { link, held: [], sent: 0, presses: 0 };

  // ---------- the pad ----------
  const btns = [...document.querySelectorAll(".pb")], btnOf = {};
  btns.forEach((b) => (btnOf[+b.dataset.d] = b));
  const current = () => (P.held.length ? P.held[P.held.length - 1] : null);
  function sendState(refresh) {
    if (solo) return;
    const d = current();
    if (link.send(d == null ? { t: "release" } : refresh ? { t: "press", d, re: 1 } : { t: "press", d })) P.sent++;
  }
  function paint() { const d = current(); btns.forEach((b) => b.classList.toggle("on", +b.dataset.d === d)); }
  function down(d) {
    P.held = P.held.filter((x) => x !== d); P.held.push(d); P.presses++;
    if (navigator.vibrate) try { navigator.vibrate(12); } catch {}
    paint(); sendState(false); keepAwake();
  }
  function up(d) { if (!P.held.includes(d)) return; P.held = P.held.filter((x) => x !== d); paint(); sendState(false); }
  function releaseAll() { if (!P.held.length) return; P.held = []; paint(); sendState(false); }
  btns.forEach((b) => {
    const d = +b.dataset.d;
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch {} down(d); });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(ev, () => up(d));
    b.addEventListener("contextmenu", (e) => e.preventDefault());
  });
  document.addEventListener("touchmove", (e) => { if (e.target.closest(".pad")) e.preventDefault(); }, { passive: false });
  setInterval(() => { if (P.held.length) sendState(true); }, CFG.holdRefreshMs);
  const KEYD = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3, w: 0, d: 1, s: 2, a: 3 };
  document.addEventListener("keydown", (e) => { if (e.key in KEYD && !e.repeat) { e.preventDefault(); down(KEYD[e.key]); } });
  document.addEventListener("keyup", (e) => { if (e.key in KEYD) up(KEYD[e.key]); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "visible") releaseAll(); else keepAwake(); });

  let wake = null;
  async function keepAwake() {
    try { if ("wakeLock" in navigator && !wake && document.visibilityState === "visible") { wake = await navigator.wakeLock.request("screen"); wake.addEventListener("release", () => (wake = null)); } } catch {}
  }
  keepAwake();

  // ---------- what the stage says ----------
  let prev = null, hbAt = 0;
  function buzz(p) { if (navigator.vibrate) try { navigator.vibrate(p); } catch {} }
  function bodyFlash(cls) { document.body.classList.remove("flash", "ice"); void document.body.offsetWidth; document.body.classList.add(cls); }
  link.onstage = (m) => {
    if (m.t !== "hb" || !m[team]) return;
    hbAt = performance.now();
    const me = m[team];
    if (me.nm) $("pTeamName").textContent = me.nm;
    if (prev && prev[team]) {
      const pm = prev[team];
      if (me.k && !pm.k) { bodyFlash("flash"); buzz([100, 50, 100]); }
      if (me.s > 0 && !(pm.s > 0)) buzz([350]);
      if (me.f > 0 && !(pm.f > 0)) { bodyFlash("ice"); buzz([60, 40, 60, 40, 60]); }
      if (m.ph === "countdown" && prev.ph !== "countdown") buzz([40]);
      if (m.ph === "play" && prev.ph === "countdown") buzz([120]);
      if (m.ph === "over" && prev.ph !== "over" && m.w === team) { bodyFlash("flash"); buzz([200, 80, 200, 80, 500]); }
      if (me.tk !== pm.tk && me.r === "move" && btnOf[me.d]) { const b = btnOf[me.d]; b.classList.remove("went"); void b.offsetWidth; b.classList.add("went"); }
    }
    prev = m;
  };

  function statusText(hb, now) {
    if (solo) return "Practice: scan a code on the big screen to join a team";
    if (!hb) return "Waiting for the big screen…";
    const me = hb[team], themName = hb[them] ? hb[them].nm : "the other team";
    switch (hb.ph) {
      case "lobby": return `Get ready! ${me.a} on your team. Try the arrows`;
      case "countdown": { const s = Math.max(1, Math.ceil(((hb.cd || 0) - (now - hbAt)) / 1000)); return `Starting in ${s}…`; }
      case "paused": return "Paused";
      case "over": return hb.w === team ? "🏆 YOU WIN!" : hb.w === "draw" ? "It's a draw!" : `${themName} won this round`;
    }
    if (me.fin) return "🏆 Through the door!";
    if (me.s > 0) return "💫 Caught! Wait a moment…";
    if (me.f > 0) return `❄️ Frozen by ${themName}!`;
    return me.k ? "🔑 Got the key! Now the door 🚪" : "Find the 🔑 key first";
  }
  function resultText(hb) {
    if (!hb || hb.ph !== "play") return "&nbsp;";
    const l = hb[team];
    if (l.tk < 0) return "Agree on an arrow!";
    switch (l.r) {
      case "move": return `<b>${ARROW[l.d]}</b> moved · ${l.top} of ${l.n} agreed`;
      case "bump": return `<b>${ARROW[l.d]}</b> bumped a wall`;
      case "stun": case "frozen": return "Votes don't count right now";
      default: return !l.n ? "&nbsp;" : !l.top ? "No move: nobody pressed" : `No move: need ${l.nd} of ${l.n} on one arrow`;
    }
  }
  function centreIcon(hb) {
    if (!hb) return "·";
    const me = hb[team];
    if (hb.ph === "over") return hb.w === team ? "🏆" : "·";
    if (me.s > 0) return "💫"; if (me.f > 0) return "❄️";
    if (hb.ph === "play" && me.r === "move" && me.d >= 0) return ARROW[me.d];
    return me.k ? "🔑" : "·";
  }
  let lastRes = "";
  function frame() {
    requestAnimationFrame(frame);
    const now = performance.now(), hb = link.hb, st = link.status();
    $("pLink").className = "link " + st.state; $("pLinkText").textContent = st.text;
    const s = statusText(st.state === "ok" || st.state === "solo" ? hb : null, now);
    if ($("pStatus").textContent !== s) $("pStatus").textContent = s;
    const r = resultText(hb);
    if (r !== lastRes) { $("pResult").innerHTML = r; lastRes = r; }
    const ci = centreIcon(hb); if ($("pCenter").textContent !== ci) $("pCenter").textContent = ci;
    let w = 0;
    if (hb && hb.ph === "play" && hb.ep != null && link.offset != null) { const stNow = now + link.offset; w = (((stNow - hb.ep) / hb.per) % 1 + 1) % 1; }
    $("pTick").style.width = (w * 100).toFixed(1) + "%";
  }
  requestAnimationFrame(frame);
})();
