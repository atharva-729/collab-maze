// Little synthesised sounds for the big screen (no audio files). Needs one click first (browsers block sound until then).
(function (root) {
  "use strict";
  function Sfx() { this.ctx = null; this.vol = 0.5; this.on = true; this.tickOn = true; }
  Sfx.prototype.init = function () {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
      this.out = this.ctx.createGain(); this.out.gain.value = this.vol; this.out.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
  };
  // one note: freq (Hz, or [from, to] for a slide), dur (s), type, gain, delay (s)
  Sfx.prototype.tone = function (freq, dur, type, gain, delay) {
    if (!this.ctx || !this.on) return;
    const t = this.ctx.currentTime + (delay || 0), o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type || "sine";
    if (Array.isArray(freq)) { o.frequency.setValueAtTime(freq[0], t); o.frequency.exponentialRampToValueAtTime(freq[1], t + dur); }
    else o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain || 0.3, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.out); o.start(t); o.stop(t + dur + 0.05);
  };
  Sfx.prototype.noise = function (dur, gain, delay, hp) {
    if (!this.ctx || !this.on) return;
    const t = this.ctx.currentTime + (delay || 0), n = Math.floor(this.ctx.sampleRate * dur), b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
    f.type = "highpass"; f.frequency.value = hp || 800; s.buffer = b; g.gain.value = gain || 0.2;
    s.connect(f); f.connect(g); g.connect(this.out); s.start(t);
  };
  const A = { A: 1, B: 1.335 };   // team B a fourth higher, so the two sides sound different
  Sfx.prototype.tick = function () { if (this.tickOn) this.tone(1800, 0.03, "sine", 0.05); };
  Sfx.prototype.move = function (team) { this.tone(440 * A[team], 0.07, "triangle", 0.18); };
  Sfx.prototype.bump = function () { this.tone([160, 70], 0.14, "square", 0.12); };
  Sfx.prototype.key = function (team) { [0, 4, 7, 12].forEach((s, i) => this.tone(660 * A[team] * Math.pow(2, s / 12), 0.18, "triangle", 0.22, i * 0.07)); };
  Sfx.prototype.star = function () { this.tone([1500, 200], 0.5, "sawtooth", 0.15); this.noise(0.4, 0.15, 0, 2000); };
  Sfx.prototype.hit = function () { this.tone([300, 60], 0.4, "sawtooth", 0.22); this.noise(0.25, 0.25, 0, 300); };
  Sfx.prototype.locked = function () { this.tone(220, 0.12, "square", 0.12); this.tone(185, 0.18, "square", 0.12, 0.13); };
  Sfx.prototype.count = function (last) { this.tone(last ? 880 : 440, last ? 0.5 : 0.18, "square", 0.18); };
  Sfx.prototype.win = function () {
    [0, 4, 7, 12, 7, 12, 16, 19].forEach((s, i) => this.tone(523 * Math.pow(2, s / 12), i === 7 ? 0.9 : 0.16, "square", 0.16, i * 0.11));
    this.noise(1.2, 0.08, 0.8, 4000);
  };
  root.Sfx = Sfx;
})(typeof window !== "undefined" ? window : globalThis);
