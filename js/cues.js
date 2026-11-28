/* Beeps, the voice, and keeping the screen on during a workout. iPhones do not let web apps vibrate. */
(function (root) {
  "use strict";
  let ctx = null, lock = null, wantLock = false, settings = { voice: true, beeps: true };

  function setSettings(s) { settings = s; }

  // Must run from a tap: iPhones keep sound blocked until then.
  function unlock() {
    try {
      const AC = root.AudioContext || root.webkitAudioContext;
      if (AC && !ctx) ctx = new AC();
      if (ctx && ctx.state === "suspended") ctx.resume();
      if (root.speechSynthesis) {
        const u = new SpeechSynthesisUtterance(" ");
        u.volume = 0;
        root.speechSynthesis.speak(u);
      }
    } catch (e) { console.warn("Sound could not start", e); }
  }

  /** A soft bell: the note, with a quieter overtone that dies away sooner, a gentle start and a long fade. */
  function tone(freq, ms, when, gainValue) {
    if (!ctx || !settings.beeps) return;
    try {
      if (ctx.state === "suspended") ctx.resume();
      const t = ctx.currentTime + (when || 0), end = t + ms / 1000;
      [[1, gainValue || 0.32, 1], [2, (gainValue || 0.32) * 0.18, 0.55], [3, (gainValue || 0.32) * 0.06, 0.35]].forEach(function (h) {
        const o = ctx.createOscillator(), g = ctx.createGain(), stop = t + (end - t) * h[2];
        o.type = "sine";
        o.frequency.value = freq * h[0];
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(h[1], t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, stop);
        o.connect(g); g.connect(ctx.destination);
        o.start(t); o.stop(stop + 0.03);
      });
    } catch (e) { /* sound is a nicety; the timer carries on */ }
  }
  // G5 for a count, C6 to start, A5 then D6 to end a set; the rep goal a rising C-E-G; a finished workout or a new tier
  // the same with the octave on top
  function tick() { tone(784, 110, 0, 0.26); }
  function go() { tone(1047, 340); }
  function done() { tone(880, 200); tone(1175, 360, 0.16); }
  function goal() { tone(1047, 220, 0, 0.28); tone(1319, 220, 0.11, 0.28); tone(1568, 480, 0.22, 0.3); }
  function cheer() { tone(1047, 220, 0, 0.26); tone(1319, 220, 0.12, 0.26); tone(1568, 260, 0.24, 0.28); tone(2093, 620, 0.38, 0.26); }

  // ---- the voice: the phone's English voices, best first, and the one chosen in Settings (settings.voiceURI), at the
  // chosen speed (settings.voiceRate). The list fills in a moment after the page opens (voiceschanged).
  let voices = [];
  function loadVoices() {
    try { voices = (root.speechSynthesis && root.speechSynthesis.getVoices()) || []; } catch (e) { voices = []; }
    return voices;
  }
  if (root.speechSynthesis) {
    loadVoices();
    try { root.speechSynthesis.addEventListener("voiceschanged", loadVoices); } catch (e) { /* an older phone: read again when asked */ }
  }
  // the joke voices (Bubbles, Zarvox and so on) are left out
  const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Deranged|Good News|Hysterical|Jester|Organ|Pipe Organ|Princess|Superstar|Trinoids|Whisper|Wobble|Zarvox)$/i;
  const ACCENT = { US: "American", GB: "British", AU: "Australian", IE: "Irish", IN: "Indian", ZA: "South African", NZ: "New Zealand", SC: "Scottish", CA: "Canadian" };
  const RATES = { slow: 0.9, normal: 1.03, fast: 1.16 };
  function qualityOf(v) { const s = (v.voiceURI || "") + " " + v.name; return /premium/i.test(s) ? 3 : /enhanced|neural|natural/i.test(s) ? 2 : /eloquence/i.test(s) ? 0 : 1; }
  /** The English voices, Premium first, then Enhanced, then the rest; the fun voices of an old speech set (Eddy,
      Grandma...) last. Each: { uri, name, accent, quality: "Premium" | "Enhanced" | "", more: true for the last group }. */
  function voiceList() {
    const list = (voices.length ? voices : loadVoices()).filter(function (v) {
      return /^en([-_]|$)/i.test(v.lang || "") && !NOVELTY.test(String(v.name).replace(/\s*\(.*\)\s*$/, ""));
    }).map(function (v) {
      const q = qualityOf(v), cc = String(v.lang).split(/[-_]/)[1];
      return { uri: v.voiceURI, name: String(v.name).replace(/\s*\((Premium|Enhanced|English.*)\)\s*$/i, ""), accent: ACCENT[(cc || "").toUpperCase()] || "English",
        quality: q === 3 ? "Premium" : q === 2 ? "Enhanced" : "", q: q, us: /US$/i.test(v.lang || "") ? 0 : 1, more: q === 0, isDefault: !!v.default };
    });
    list.sort(function (a, b) { return b.q - a.q || a.us - b.us || a.accent.localeCompare(b.accent) || a.name.localeCompare(b.name); });
    return list;
  }
  function voiceFor(uri) {
    if (!uri) return null;
    const list = voices.length ? voices : loadVoices();
    for (let i = 0; i < list.length; i++) if (list[i].voiceURI === uri) return list[i];
    return null;
  }
  function speak(text, uri, rate) {
    if (!root.speechSynthesis || !text) return;
    try {
      root.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text), v = voiceFor(uri);
      u.rate = RATES[rate] || RATES.normal;
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "en-US";
      root.speechSynthesis.speak(u);
    } catch (e) { /* carry on without the voice */ }
  }
  function say(text) { if (settings.voice) speak(text, settings.voiceURI, settings.voiceRate); }
  /** A line in a given voice and speed, to hear before choosing (Settings), whatever is chosen now. */
  function sample(uri, rate) { speak("Run, 2 minutes, easy. Round 3 of 6. Then rest 60 seconds. Next, push-up.", uri, rate); }
  /** The chosen voice's name as listed, or "" for the phone's own default (or a chosen one this phone does not have). */
  function voiceName() { const v = voiceFor(settings.voiceURI); return v ? String(v.name).replace(/\s*\((English.*)\)\s*$/i, "") : ""; }
  function hush() { try { if (root.speechSynthesis) root.speechSynthesis.cancel(); } catch (e) { /* nothing to stop */ } }

  async function requestLock() {
    if (!navigator.wakeLock || lock) return !!lock;
    try {
      lock = await navigator.wakeLock.request("screen");
      lock.addEventListener("release", function () { lock = null; });
      return true;
    } catch (e) { return false; }
  }
  async function keepAwake() { wantLock = true; return requestLock(); }
  function letSleep() {
    wantLock = false;
    if (lock) { try { lock.release(); } catch (e) { /* already released */ } lock = null; }
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && wantLock) requestLock();
  });

  root.Cues = { setSettings: setSettings, unlock: unlock, tick: tick, go: go, done: done, goal: goal, cheer: cheer, say: say, hush: hush, keepAwake: keepAwake, letSleep: letSleep,
    voiceList: voiceList, voiceName: voiceName, sample: sample, RATES: RATES,
    /** The sound system's state, for Settings' phone details: "running", "suspended", "not started" (no tap yet). */
    audioState: function () { return ctx ? ctx.state : "not started"; } };
})(window);
