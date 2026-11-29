/* The realistic 3D person, a man or a woman, shown in place of the drawing when one is chosen in Settings.

   figure.js works out each pose, as it does for the drawing (for this body's own hand, heel and thickness: see
   Figure.addBody), and keeps the clock; figure3d.js puts the pose on the 3D body and sets it down on what it rests on.
   This file loads three.js and the chosen model when they are first needed, keeps one renderer for every figure on
   screen, and draws each moving figure into its own canvas.

   Setting a pose down (Figure3D.pose) takes a few milliseconds, too long for every frame on a phone. So it is done for
   32 moments of each exercise's cycle, as each comes up the first time (at most a few per frame), and kept; every frame
   after that is the quick pose with those corrections, blended between the two nearest moments.

   The muscles view is the same person as a grey figure with the exercise's muscles coloured (Figure3D's Body.look).
   The drawing is still used if this phone cannot draw in 3D, and while the model is loading. */
(function (root) {
  "use strict";
  const F = root.Figure, F3 = root.Figure3D;
  if (!F || !F3 || !F.withBody) return;
  const src = (document.currentScript && document.currentScript.src) || "";
  const BASE = src.replace(/js\/[^\/?#]*([?#].*)?$/, "");
  const FILES = { man: "male", woman: "female" };
  const SLICES = 32, BUDGET = 7;

  // lost: iOS took the 3D surface away (it can when the app is put away); it comes back by itself. failed: the 3D person
  // did not load (the reason in failedWhy); Try again in Settings. Until 2026-11-27 either one turned the 3D figure off
  // for good and Settings blamed the phone.
  let want = "drawing", body = null, bodyFor = null, lost = false, failed = false, failedWhy = "", three = null, stage = null, loading = null, outfits = {};
  const info = {};                 // "man|pushup": { fit, pts, view, slices }
  const groups = {};               // the props of a moment, as meshes, by what they are
  let shownSig = "", frameAt = 0, spent = 0;

  const canGL = (function () {
    try { const c = document.createElement("canvas"); return !!(root.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl"))); }
    catch (err) { return false; }
  })();

  // three.js from the app's own copy (a preview build may point elsewhere with window.CAL_THREE = { three, loader })
  const THREE_AT = (root.CAL_THREE && root.CAL_THREE.three) || BASE + "vendor/three/three.module.min.js";
  const LOADER_AT = (root.CAL_THREE && root.CAL_THREE.loader) || BASE + "vendor/three/GLTFLoader.js";
  function loadThree() {
    if (three) return Promise.resolve(three);
    return Promise.all([import(THREE_AT), import(LOADER_AT)]).then(function (m) {
      three = m[0];
      F3.init(m[0], m[1].GLTFLoader);
      return three;
    });
  }
  // ---- Drawn lighter on a slow phone. The time to draw a moving figure and copy it to the screen (the copy waits for the
  // graphics chip) is watched, not the frame rate (Low Power Mode halves that on any phone). If it stays over 14 ms, most
  // of a frame at 60 a second, for about 40 frames, the figure is drawn lighter, one step at a time: fewer pixels (1.5 a
  // point), then cloth and skin without their sheen and a plainer shadow, then 1 pixel a point. The step reached is kept
  // for the next time the app opens; a week later it tries one step finer again (a phone that was only busy or hot).
  const QKEY = "calisthenics.3dq", WEEK = 7 * 864e5;
  let quality = 0, slowRun = 0;
  try {
    const got = String(root.localStorage.getItem(QKEY) || "0").split("|"), at = +got[1] || 0;
    quality = Math.max(0, Math.min(3, Math.floor(+got[0]) || 0));
    if (quality && Date.now() - at > WEEK) { quality--; root.localStorage.setItem(QKEY, quality + "|" + Date.now()); }
  } catch (err) { quality = 0; }
  function maxDpr() { return quality >= 3 ? 1 : quality >= 1 ? 1.5 : 2; }
  function watch(ms) {
    if (quality >= 3) return;
    slowRun = ms > 14 ? slowRun + 1 : Math.max(0, slowRun - 2);
    if (slowRun < 40) return;
    slowRun = 0;
    quality++;
    try { root.localStorage.setItem(QKEY, quality + "|" + Date.now()); } catch (err) { /* kept for this session only */ }
    lighten();
  }
  function lighten() { if (stage) stage.lighter(quality >= 2); if (body && body.lighter) body.lighter(quality >= 2); }
  function makeStage() {
    stage = new F3.Stage(64, 64);
    stage.lighter(quality >= 2);
    const c = stage.renderer.domElement;
    c.addEventListener("webglcontextlost", function (ev) {
      ev.preventDefault();      // (so that it can be given back)
      lost = true;
      F.refresh(document);
      // given back by the browser (webglcontextrestored), or else made anew once the app is in view
      setTimeout(function () { if (lost && document.visibilityState === "visible") rebuild(); }, 2000);
    });
    c.addEventListener("webglcontextrestored", function () { if (!lost) return; lost = false; shownSig = ""; heldShape = ""; F.refresh(document); });
  }
  /** A new 3D surface for the same person, when the old one was taken away and not given back. The person, the props
      and the moments already worked out are kept; the new surface takes them on as it draws them. */
  function rebuild() {
    if (!lost || !stage) return;
    const old = stage;
    try { old.renderer.dispose(); } catch (err) { /* the old surface is gone anyway */ }
    makeStage();
    if (body) stage.scene.add(body.root);
    lost = false; shownSig = ""; heldShape = ""; heldGroup = null;
    F.refresh(document);
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && lost) setTimeout(function () { if (lost) rebuild(); }, 600);
  });
  function dispose(b) {
    b.root.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) [].concat(o.material).forEach(function (m) { Object.keys(m).forEach(function (k) { if (m[k] && m[k].isTexture) m[k].dispose(); }); m.dispose(); });
    });
  }

  /** Ask for "man", "woman" or "drawing". The model is loaded if it is not already; until it is, figures are drawings.
      Resolves to true once the person asked for can be shown. */
  function choose(who) {
    want = FILES[who] ? who : "drawing";
    if (want === "drawing" || !canGL) { F.refresh(document); return Promise.resolve(false); }
    if (lost) rebuild();
    failed = false; failedWhy = "";
    if (bodyFor === want) { F.refresh(document); return Promise.resolve(true); }
    if (loading && loading.who === want) return loading.p;
    const asked = want;
    const own = root.CAL_THREE && root.CAL_THREE.models && root.CAL_THREE.models[asked];      // (a preview build's own copy)
    const p = loadThree().then(function () {
      return F3.load(own || BASE + "models/" + FILES[asked] + ".glb", BASE + "models/" + FILES[asked] + ".json", function (frac, bytes) {
        if (!loading || loading.who !== asked) return;
        loading.frac = frac; loading.bytes = bytes;
        // the line in Settings that says how far it has got, without drawing the page again
        const el = document.getElementById("figLoad");
        if (el) { const w = progressWords(); el.textContent = w ? ", " + w : ""; }
      });
    }).then(function (b) {
      if (want !== asked) { dispose(b); return false; }
      if (!stage) makeStage();
      if (body) { stage.scene.remove(body.root); dispose(body); }
      body = b; bodyFor = asked; readyAt = Date.now(); firstDrawn = false;
      dress();
      if (quality >= 2) body.lighter(true);
      F.addBody(asked, b.settings());
      stage.scene.add(b.root);
      shownSig = ""; heldShape = "";
      loading = null;
      F.refresh(document);
      return true;
    }).catch(function (err) {
      loading = null;
      failed = true;
      failedWhy = String((err && (err.message || err.type)) || err || "unknown").slice(0, 160);
      F.refresh(document);
      return false;
    });
    loading = { who: asked, p: p, frac: null, bytes: 0, since: Date.now() };
    setTimeout(function () { if (loading && loading.who === asked) F.refresh(document); }, WAIT_MS + 30);
    return p;
  }
  /** How far the download of the 3D person has got, in words ("" before it starts). */
  function progressWords() {
    if (!loading || !loading.bytes) return "";
    return loading.frac != null ? Math.round(loading.frac * 100) + "%" : (loading.bytes / 1048576).toFixed(1) + " MB so far";
  }

  // each person's own outfit, until another is chosen in Settings
  const OWN = { woman: "coral", man: "electric" };
  /** What each person wears: { woman: id, man: id } (Figure3D.outfits), as chosen in Settings. */
  function setOutfits(map) {
    outfits = map || {};
    dress();
    document.querySelectorAll("canvas[data-still]").forEach(function (cv) { cv.removeAttribute("data-painted"); });
    paint(document);
  }
  function dress() { if (body && bodyFor && body.wear) body.wear(outfitOf(bodyFor)); }
  /** The outfit a person wears now, and the list to choose from. */
  function outfitOf(who) {
    const ids = (F3.outfits || []).map(function (o) { return o.id; });
    return ids.indexOf(outfits[who]) >= 0 ? outfits[who] : OWN[who] || ids[0];
  }
  function outfitList() { return (F3.outfits || []).slice(); }
  // While the chosen person loads as the app opens (a second or two on a phone, the files being kept on it), figures
  // wait empty for up to WAIT_MS rather than show the drawing, a different-looking person, for a moment; the person
  // then fades in (mount, readyAt). Not there by then, or failed: the drawings, as before.
  const WAIT_MS = 5000;
  let readyAt = 0, firstDrawn = false;      // (the fade's window opens again once the first frame is out: that one is slow)
  function waiting() { return !!(loading && loading.who === want && want !== "drawing" && canGL && !failed && !lost && Date.now() - loading.since < WAIT_MS); }
  /** Whether a figure of this exercise, in this look, is drawn in 3D now. */
  function ok() { return canGL && !lost && !failed; }
  function wants(key, look) { return ok() && want !== "drawing" && bodyFor === want && F.has(key); }
  /** What figures are drawn with now, so that figure.js draws them again when it changes. */
  function kind() { return ready() ? "3d-" + bodyFor : waiting() ? "wait" : ""; }
  /** Whether the chosen person is loaded and can be drawn now. */
  function ready() { return ok() && want !== "drawing" && bodyFor === want; }

  /** The place for a figure in box: a canvas, and a name tag for the moments that have one (Y, T, W). */
  function mount(box, key) {
    const wrap = document.createElement("span");
    wrap.className = "fig3d" + (Date.now() - readyAt < 1500 ? " fadein" : "");
    wrap.setAttribute("aria-hidden", "true");
    const canvas = document.createElement("canvas"), chip = document.createElement("span");
    chip.className = "fig3d-chip";
    chip.hidden = true;
    wrap.appendChild(canvas);
    wrap.appendChild(chip);
    box.appendChild(wrap);
    wrap.fig3d = { canvas: canvas, chip: chip, ctx: canvas.getContext("2d"), key: key, label: null, az: 0, phase: 0, look: "" };
    // where the stage is not itself a button, a sideways drag turns the person round (an upward one scrolls the page)
    if (!box.closest("button")) {
      let x0 = null, az0 = 0;
      wrap.classList.add("turnable");
      wrap.addEventListener("pointerdown", function (ev) { x0 = ev.clientX; az0 = wrap.fig3d.az; try { wrap.setPointerCapture(ev.pointerId); } catch (err) { /* fine without */ } });
      wrap.addEventListener("pointermove", function (ev) {
        if (x0 == null) return;
        wrap.fig3d.az = az0 - (ev.clientX - x0) * 0.6;
        draw(wrap, key, wrap.fig3d.phase, wrap.fig3d.look);      // (at once: the figure may be paused or still)
      });
      const end = function () { x0 = null; };
      wrap.addEventListener("pointerup", end);
      wrap.addEventListener("pointercancel", end);
    }
    return wrap;
  }

  /** Turn a figure (from mount) to be seen from abs degrees round from the person's right side (90 the front, -90 the
      back), the short way round, eased over about half a second; it is drawn each step, paused or not. */
  function turnTo(wrap, abs) {
    const m = wrap && wrap.fig3d;
    if (!m || !body || !F.has(m.key)) return;
    const d = ((((abs - about(m.key).view[0] - m.az) % 360) + 540) % 360) - 180, from = m.az, t0 = performance.now(), T = 450;
    const turn = function (now) {
      const u = Math.min(1, (now - t0) / T), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(2 - 2 * u, 2) / 2;
      m.az = from + d * e;
      draw(wrap, m.key, m.phase, m.look);
      if (u < 1) root.requestAnimationFrame(turn);
    };
    root.requestAnimationFrame(turn);
  }
  /** What stays the same for one exercise on this body: where the props stand, what the picture must hold, from where. */
  function about(key) {
    const id = bodyFor + "|" + key;
    if (!info[id]) info[id] = { fit: body.fitOf(key), pts: F3.extent(key, 8, body), view: F3.viewOf(key), slices: [] };
    return info[id];
  }
  /** The settled corrections for moment u of 32 (halves too), worked out now if there is time left in this frame. */
  function slice(c, key, u) {
    if (c.slices[u]) return c.slices[u];
    const now = performance.now();
    if (now - frameAt > 12) { frameAt = now; spent = 0; }
    if (spent > BUDGET) return null;
    const got = F3.pose(body, key, u / SLICES);
    c.slices[u] = JSON.parse(JSON.stringify(got.L.fix || {}));
    spent += performance.now() - now;
    return c.slices[u];
  }
  function settledAt(c, key, phase) { return F3.blendFix(function (u) { return slice(c, key, u); }, phase, SLICES); }
  /** Put the props of a moment in the scene (the same ones are kept from frame to frame). What moves with the body
      (a dumbbell in the hands, a cable, a rolling ball: `held`) keeps its meshes and is only moved. */
  let heldGroup = null, heldShape = "";
  function showThings(things) {
    const still = things.filter(function (b) { return !b.held; }), moving = things.filter(function (b) { return b.held; });
    const sig = still.map(function (b) { return b.c.concat(b.h).map(function (v) { return Math.round(v * 2000); }).join(",") + ":" + (b.turn || 0).toFixed(3) + ":" + (b.tilt || 0).toFixed(3) + ":" + (b.shape || "") + ":" + b.colour; }).join("|");
    if (sig !== shownSig) {
      shownSig = sig;
      if (!groups[sig]) {
        const keys = Object.keys(groups);
        if (keys.length > 24) keys.slice(0, 8).forEach(function (k) { F3.dropThings(groups[k]); delete groups[k]; });
        groups[sig] = F3.thingMeshes(still);
      }
      while (stage.things.children.length) stage.things.remove(stage.things.children[0]);
      stage.things.add(groups[sig]);
      if (heldGroup) stage.things.add(heldGroup);
    }
    const shape = moving.map(function (b) { return (b.shape || "box") + ":" + (b.r || 0).toFixed(4) + ":" + (b.len || 0).toFixed(3) + ":" + b.h.map(function (v) { return v.toFixed(3); }).join(",") + ":" + b.colour; }).join("|");
    if (shape !== heldShape) {
      if (heldGroup) { stage.things.remove(heldGroup); F3.dropThings(heldGroup); }
      heldGroup = moving.length ? F3.thingMeshes(moving) : null;
      heldShape = shape;
      if (heldGroup) stage.things.add(heldGroup);
    } else if (heldGroup) moving.forEach(function (b, i) { F3.placeThing(heldGroup.children[i], b); });
  }
  /** Pose the body for one moment of an exercise. Returns the name of the moment, if it has one. */
  function place(key, phase) {
    const c = about(key), t = F._track(key), s = F._at(t, phase);
    const L = F3.lift(key, s, t, c.fit, body);
    L.fix = settledAt(c, key, phase);
    F3.apply(body, L);
    const props = s.props || t.props, things = F3.solids(props, t.mat, s.j, L);
    body.hairFor(things, props);
    showThings(things);
    return { label: F._label(key, s.label), c: c };
  }

  // ---- The ponytail answers the head's movement. Held up, the hair hangs as hairFor sets it; when the head drops (in the
  // air in a jump, over the top of a running stride) the weight comes off it and it lifts away behind the head, then
  // settles as the head is caught again: the head's up-and-down acceleration, from the frames drawn, drives a lightly
  // damped spring of about 1.3 swings a second. Each figure keeps its own (m.pony); stills hang still.
  const PONY = { lift: 55 * Math.PI / 180, w0: 2 * Math.PI * 1.3, z: 0.45, metres: 1.7, g: 9.81 };
  function ponyStep(m, key) {
    const y = body.ponyY();
    if (y == null) return;
    const now = performance.now() / 1000, s = m.pony;
    // a new exercise, a jump in the picture, or a figure that has not been drawn for a while starts from rest
    if (!s || s.key !== key || now - s.t > 0.25 || now <= s.t || Math.abs(y - s.y) > 0.15) { m.pony = { key: key, t: now, y: y, v: null, a: 0, lam: 0, dl: 0 }; return; }
    const dt = now - s.t, v = (y - s.y) * PONY.metres / dt;
    if (s.v != null) s.a += (Math.max(-30, Math.min(30, (v - s.v) / dt)) - s.a) * (1 - Math.exp(-dt / 0.04));
    s.v = v; s.y = y; s.t = now;
    const target = PONY.lift * Math.max(0, Math.min(1, -s.a / PONY.g));   // falling freely: all of it
    for (let n = Math.ceil(dt / 0.008), h = dt / n; n > 0; n--) {
      s.dl += (PONY.w0 * PONY.w0 * (target - s.lam) - 2 * PONY.z * PONY.w0 * s.dl) * h;
      s.lam += s.dl * h;
      if (s.lam < 0) { s.lam = 0; if (s.dl < 0) s.dl = 0; }
    }
    body.ponyLift(s.lam);
  }
  // 30 frames a second, not 60: the moves are slow and look the same, and the phone's graphics chip does half the work
  // through a whole workout with the screen kept on. A new exercise, look or turn is drawn at once.
  const FRAME_MS = 30;
  /** Draw the figure in wrap (from mount) at this moment of its cycle (0 to 1). */
  function draw(wrap, key, phase, look) {
    const m = wrap.fig3d;
    if (!m || !body || !stage) return;
    const now = performance.now(), sig = key + "|" + look + "|" + m.az + "|" + bodyFor;
    if (m.drawnAt && now - m.drawnAt < FRAME_MS && m.drawnSig === sig) return;
    m.drawnAt = now; m.drawnSig = sig; m.draws = (m.draws || 0) + 1;
    m.phase = phase; m.look = look;
    body.look(look, key);
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(maxDpr(), root.devicePixelRatio || 1), pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (m.canvas.width !== pw || m.canvas.height !== ph) { m.canvas.width = pw; m.canvas.height = ph; }
    // versions of one position (an easier and a harder one) are shown in turn, as the drawing shows them: each for most
    // of its turn, then fading into the next. They are not a movement, so the person does not move from one to the other.
    const t = F._track(key);
    let at = phase, next = -1, fade = 0;
    if (t.m.swap) {
      const n2 = t.stops.length, k = Math.floor(phase * n2) % n2, w2 = (phase * n2) % 1;
      fade = w2 > 0.85 ? (w2 - 0.85) / 0.15 : 0;
      at = (k + 0.3) / n2; next = (((k + 1) % n2) + 0.3) / n2;
    }
    const got = F.withBody(bodyFor, function () { return place(key, at); });
    if (look !== "muscles" && !t.m.swap) ponyStep(m, key);
    // one renderer, as large as the largest figure; each figure is drawn in its corner and copied to its own canvas
    const t0 = performance.now();
    renderInto(m.ctx, pw, ph, got.c.pts, [got.c.view[0] + m.az, got.c.view[1]]);
    watch(performance.now() - t0);
    let label = got.label || "";
    if (fade > 0) {
      const nextGot = F.withBody(bodyFor, function () { return place(key, next); });
      renderInto(m.ctx, pw, ph, nextGot.c.pts, [nextGot.c.view[0] + m.az, nextGot.c.view[1]], null, fade);
      if (fade > 0.5) label = nextGot.label || "";
    }
    if (label !== m.label) {
      m.label = label;
      m.chip.textContent = label;
      m.chip.hidden = !label;
      m.chip.classList.toggle("bad", /AVOID/.test(label));
    }
    if (!firstDrawn) { firstDrawn = true; readyAt = Date.now(); }
  }

  // ------------------------------------------------------------ stills: key positions and the pictures in lists
  // A canvas with data-still="key" is painted once with the chosen person in that exercise: data-i is the workbook
  // position (0 if missing); data-tight crops close round the body, without the mat (the small pictures in lists).
  // A few are painted per frame, so a long list does not hold the screen up.
  const phases = {}, queue = [];
  let painting = 0;
  /** The moment of the cycle that shows workbook position i of an exercise (the closest the animation comes to it). */
  function phaseOf(key, i) {
    const id = bodyFor + "|" + key + "|" + i;
    if (phases[id] != null) return phases[id];
    const t = F._track(key);
    let best = 0;
    if (t.m.swap) best = (i + 0.5) / t.stops.length;
    else if (t.m.still == null) {
      const stop = t.stops.filter(function (q) { return q.i === i && !q.mir; })[0] || t.stops[0], want = stop.j;
      let low = Infinity;
      for (let n = 0; n < 96; n++) {
        const j = F._at(t, n / 96).j;
        let d = 0;
        Object.keys(want).forEach(function (k) { if (j[k]) d += Math.pow(j[k][0] - want[k][0], 2) + Math.pow(j[k][1] - want[k][1], 2); });
        if (d < low) { low = d; best = n / 96; }
      }
    }
    return (phases[id] = best);
  }
  /** Paint one still. Returns false if the canvas has no size yet. */
  // what each muscle did this week, for stills with data-look="heat" (Progress): { levels: { muscle: 0 to 1 }, colours }
  let heat = null;
  function setHeat(levels, colours) {
    heat = levels ? { levels: levels, colours: colours } : null;
    document.querySelectorAll('canvas[data-still][data-look="heat"]').forEach(function (cv) { cv.removeAttribute("data-painted"); });
  }
  function paintStill(cv) {
    const key = cv.getAttribute("data-still"), i = +cv.getAttribute("data-i") || 0, tight = cv.hasAttribute("data-tight"), look = cv.getAttribute("data-look") || "";
    // (a still may be turned its own way: data-az, degrees round from the person's front, as the figure is dragged)
    const az = cv.hasAttribute("data-az") ? +cv.getAttribute("data-az") : null;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h || !F.has(key)) return false;
    const dpr = Math.min(maxDpr(), root.devicePixelRatio || 1), pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    let pts = null, view = null;
    if (look === "heat") body.look("heat", heat || { levels: {}, colours: [] });
    else body.look(look, key);
    F.withBody(bodyFor, function () {
      const c = about(key), got = F3.pose(body, key, phaseOf(key, i));
      const things = tight ? got.things.filter(function (b) { return !b.soft || b.towel; }) : got.things;
      body.hairFor(things, got.props);
      showThings(things);
      pts = tight ? F3.momentPts(key, got.s, got.t, got.L, [], false) : c.pts;
      view = az != null ? [c.view[0] + az, 10] : c.view;
    });
    // (the muscles of the week, front and back side by side: the key light's long shadow would run into the next
    //  picture and stop at its edge, so it is faint here; the soft one from above stays)
    const keep = stage.key.shadow.intensity;
    if (look === "heat") stage.key.shadow.intensity = 0.15;
    renderInto(cv.getContext("2d"), pw, ph, pts, view, tight ? 0.02 : 0.05);
    stage.key.shadow.intensity = keep;
    return true;
  }
  /** Draw the scene as it is now into a 2D canvas of pw by ph pixels (over what is there, at alpha, if alpha is given). */
  function renderInto(ctx, pw, ph, pts, view, pad, alpha) {
    const gl = stage.renderer, glc = gl.domElement;
    if (glc.width < pw || glc.height < ph) gl.setSize(Math.max(glc.width, pw), Math.max(glc.height, ph), false);
    stage.size = [pw, ph];
    stage.frame(pts, view[0], view[1], pad);
    gl.setViewport(0, 0, pw, ph);
    gl.setScissor(0, 0, pw, ph);
    gl.setScissorTest(true);
    gl.clear();
    stage.render();
    if (alpha == null) ctx.clearRect(0, 0, pw, ph);
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.drawImage(glc, 0, glc.height - ph, pw, ph, 0, 0, pw, ph);
    ctx.globalAlpha = 1;
  }
  // ------------------------------------------------------------ settling ahead of time
  // The moments of an exercise are otherwise settled the first time it plays, a few per frame; on a slow phone that
  // shows for a moment as a figure not quite down on the floor or a hand not yet out of a thigh. So the exercises on
  // the screen are settled ahead, while the phone is idle (Safari has no idle callback: short turns on a timer).
  const ahead = [];
  let aheadOn = 0;
  const idle = root.requestIdleCallback ? function (fn) { return root.requestIdleCallback(fn, { timeout: 1500 }); }
    : function (fn) { return root.setTimeout(function () { const t0 = performance.now(); fn({ timeRemaining: function () { return Math.max(0, t0 + 8 - performance.now()); } }); }, 50); };
  function warm(scope) {
    if (!ready()) return;
    (scope || document).querySelectorAll("[data-anim], canvas[data-still]").forEach(function (el) {
      const key = el.getAttribute("data-anim") || el.getAttribute("data-still");
      if (key && F.has(key) && ahead.indexOf(key) < 0 && !(info[bodyFor + "|" + key] && info[bodyFor + "|" + key].warm)) ahead.push(key);
    });
    if (!aheadOn && ahead.length) aheadOn = idle(warmStep);
  }
  function warmStep(dl) {
    aheadOn = 0;
    if (!ready()) { ahead.length = 0; return; }
    F.withBody(bodyFor, function () {
      while (ahead.length && dl.timeRemaining() > 5) {
        const key = ahead[0], c = about(key);
        const settle = function (u) { return c.slices[u] || (c.slices[u] = JSON.parse(JSON.stringify(F3.pose(body, key, u / SLICES).L.fix || {}))); };
        let u = 0;
        while (u < SLICES && c.slices[u]) u++;
        if (u < SLICES) { settle(u); continue; }
        // then the moments half way between two that differ (a foot landing): blendFix asks for them where it needs them
        c.half = c.half || 0;
        if (c.half < SLICES) { F3.blendFix(settle, (c.half + 0.5) / SLICES, SLICES); c.half++; continue; }
        c.warm = true;
        ahead.shift();
      }
    });
    if (ahead.length) aheadOn = idle(warmStep);
  }

  /** Paint every still under scope that is not painted with the person now chosen. */
  function paint(scope) {
    warm(scope);
    if (!ready()) return;
    (scope || document).querySelectorAll("canvas[data-still]").forEach(function (cv) {
      const mark = bodyFor + "|" + (cv.getAttribute("data-look") || "");
      if (cv.getAttribute("data-painted") === mark) return;
      cv.setAttribute("data-painted", mark);
      queue.push({ cv: cv, tries: 0 });
    });
    if (!painting && queue.length) painting = root.requestAnimationFrame(step);
  }
  function step() {
    painting = 0;
    const t0 = performance.now();
    while (queue.length && performance.now() - t0 < 14) {
      const q = queue.shift();
      if (!q.cv.isConnected || !ready()) continue;
      if (!paintStill(q.cv) && q.tries++ < 30) queue.push(q);       // (not laid out yet: try again next frame)
    }
    if (queue.length) painting = root.requestAnimationFrame(step);
  }

  root.Body3D = {
    choose: choose, wants: wants, kind: kind, ready: ready, waiting: waiting, waitMs: WAIT_MS, mount: mount, draw: draw, paint: paint, turnTo: turnTo, setOutfits: setOutfits, setHeat: setHeat, outfitOf: outfitOf, outfitList: outfitList,
    /** Whether this phone can show the 3D figures at all (it has WebGL; Lockdown Mode, for one, turns it off). */
    can: function () { return canGL; },
    /** Why the 3D person is not showing although it can be: "lost" (the surface was taken away, coming back),
        "failed" (it did not load: error() says why) or "". */
    why: function () { return !canGL ? "" : failed ? "failed" : lost ? "lost" : ""; },
    error: function () { return failedWhy; },
    /** Try again after a failure or a lost surface. Resolves as choose() does. */
    retry: function () { if (lost) rebuild(); failed = false; return want === "drawing" ? Promise.resolve(false) : choose(want); },
    /** What is asked for, and what is showing: "man", "woman" or "drawing". */
    asked: function () { return want; },
    showing: function () { return ready() ? bodyFor : "drawing"; },
    loading: function () { return !!loading; },
    progress: function () { return progressWords(); },
    lighter: function () { return quality; }, _watch: watch, _quality: function (n) { quality = n; slowRun = 0; lighten(); },
    _body: function () { return body; }, _stage: function () { return stage; }, _info: info, _ahead: ahead
  };
})(window);
