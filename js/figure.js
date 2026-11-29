/* Draws the exercise figure from the workbook's poses, and animates it between them.
   Poses come from js/poses.js (made by tools/export_workbook.py). No screen logic here: app.js decides where figures go. */
(function (root) {
  "use strict";
  const DATA = root.POSES;
  if (!DATA) { root.Figure = null; return; }
  const SEG = DATA.seg, EX = DATA.ex;
  const RAD = Math.PI / 180;
  const U = 1000; // SVG units per body unit (a standing person is about 1 unit tall)

  // ------------------------------------------------------------ geometry
  function add(p, a, l) { return [p[0] + Math.cos(a * RAD) * l, p[1] + Math.sin(a * RAD) * l]; }
  function ang(a, b) { return Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD; }
  function dist(a, b) { return Math.hypot(b[0] - a[0], b[1] - a[1]); }
  function wrap(d) { return ((d + 180) % 360 + 360) % 360 - 180; }
  function lerp(a, b, u) { return a + (b - a) * u; }
  function lerpP(a, b, u) { return [lerp(a[0], b[0], u), lerp(a[1], b[1], u)]; }

  /** Joints for a pose, placed the same way as the workbook's Pose._solve, starting from the hip point. */
  function solve(f, view) {
    const j = {}, H = f.root;
    const S = add(H, f.t, SEG.torso), N = add(S, f.h, SEG.neck), C = add(N, f.h, SEG.head);
    j.H = H; j.S = S; j.N = N; j.C = C;
    if (view !== "side") {
      j.S1 = add(S, f.t + 90, SEG.sw); j.S2 = add(S, f.t - 90, SEG.sw);
      j.H1 = add(H, f.t + 90, SEG.hw); j.H2 = add(H, f.t - 90, SEG.hw);
    } else {
      // seen from the side the two shoulders are one point, unless the trunk turns (sx: how far each is ahead of the spine)
      j.S1 = f.sx ? add(S, f.t - 90, f.sx[0]) : S; j.S2 = f.sx ? add(S, f.t - 90, f.sx[1]) : S; j.H1 = j.H2 = H;
    }
    for (let i = 1; i <= 2; i++) {
      const a = f["a" + i], k = armScale(f, i), l = f["l" + i];
      const E = add(j["S" + i], a[0], SEG.ua * k[0]);
      j["E" + i] = E; j["W" + i] = add(E, a[1], SEG.fa * k[1]);
      // th1, sh1, th2, sh2: how much of each thigh's and lower leg's length shows (see legScale)
      const ls = legScale(f, i), K = add(j["H" + i], l[0], SEG.th * ls[0]), A = add(K, l[1], SEG.sh * ls[1]);
      j["K" + i] = K; j["A" + i] = A; j["T" + i] = add(A, l[2], view === "side" ? SEG.ft : 0.04);
      j["B" + i] = ballOf(A, l[2], view, j["T" + i]);
      j["L" + i] = view === "side" ? heelOf(A, l[2]) : A;
    }
    return j;
  }

  /** How much of an arm's length shows, [upper arm, forearm]: 1 unless that part points towards or away from the viewer. */
  function armScale(f, i) { const k = f["a" + i + "s"]; return k == null ? [1, 1] : typeof k === "number" ? [k, k] : k; }
  /** How much of a leg's length shows, [thigh, lower leg]: 1 unless that part points towards or away from the viewer in a
      view from the front. A lower leg at 0 points straight away, behind its own knee, and is not drawn. */
  function legScale(f, i) { const a = f["th" + i], b = f["sh" + i]; return [a == null ? 1 : a, b == null ? 1 : b]; }
  // The foot, seen from the side, in its own frame (x from the ankle towards the toes, y towards its upper side):
  // the sole is SOLE below the ankle, the ball of the foot is BALL along it, and the heel HEEL behind.
  // Measured on people: the back of the heel is only about a fifth of the foot's length behind the ankle joint, a
  // couple of centimetres behind the back of the leg, and the rest of the foot is ahead of it. A shoe is about 0.16 of
  // body height long.
  const SOLE = 0.046, BALL = 0.075, TOES = 0.047;   // TOES: from the ball of the foot to the tip of the shoe
  let HEEL = 0.036;      // (a real shoe's heel is rounded: the three-dimensional figure sets where its corner would be, see setBody)
  // How far a wrist is above what its flat hand lies on. The drawn hand hangs well below its wrist; a real hand's heel is
  // only a couple of centimetres under the joint, so the three-dimensional figure sets this from its model (setBody).
  let PALM = 0.0395;
  /** Where the ball of the foot meets the ground: the point a foot turns about when the heel lifts. */
  function ballOf(A, ft, view, T) { return view === "side" ? add(add(A, ft, BALL), ft - 90, SOLE) : T; }
  function heelOf(A, ft) { return add(add(A, ft, -HEEL), ft - 90, SOLE); }

  // ------------------------------------------------------------ body shapes
  // Half-widths (u along the segment, front, back) in body units, "front" being the side the person faces.
  const PROFILE = {
    torso: [[-0.16, 0.036, 0.046], [-0.06, 0.049, 0.067], [0.05, 0.054, 0.069], [0.2, 0.054, 0.056],
      [0.42, 0.052, 0.05], [0.62, 0.067, 0.057], [0.8, 0.072, 0.063], [0.93, 0.063, 0.063],
      [1.03, 0.051, 0.057], [1.1, 0.038, 0.046], [1.16, 0.027, 0.035]],
    // Sizes follow measured adults, as shares of height: head 0.088 wide and 0.13 tall, 0.29 across the shoulders, chest
  // 0.21 wide and 0.135 deep, waist 0.17, hips 0.195, upper arm 0.06 at the biceps (sources in DESIGN_NOTES.md).
  // seen from the front: hips as wide as the tops of the thighs, and shoulders that slope from the neck to the shoulder joints
    torsoF: [[-0.12, 0.08, 0.08], [-0.02, 0.098, 0.098], [0.08, 0.097, 0.097], [0.2, 0.091, 0.091], [0.42, 0.086, 0.086], [0.66, 0.096, 0.096],
      [0.84, 0.104, 0.104], [0.95, 0.105, 0.105], [1.0, 0.1, 0.1], [1.05, 0.082, 0.082], [1.1, 0.058, 0.058], [1.15, 0.036, 0.036]],
    thigh: [[-0.16, 0.026, 0.03], [-0.06, 0.05, 0.06], [0.0, 0.056, 0.066], [0.15, 0.058, 0.058], [0.4, 0.053, 0.045],
      [0.72, 0.044, 0.036], [0.92, 0.036, 0.031], [1.04, 0.033, 0.03], [1.1, 0.024, 0.024]],
    // seen from the front a thigh is not the same on both sides: the outside runs straight down from the hip,
    // the inside is fuller at the top. Leg 1's inside is its "front" edge here, leg 2's its "back" edge.
    thighF1: [[-0.02, 0.05, 0.03], [0.05, 0.056, 0.039], [0.15, 0.056, 0.045], [0.4, 0.05, 0.046], [0.75, 0.039, 0.038], [0.95, 0.033, 0.032], [1.06, 0.03, 0.029]],
    thighF2: [[-0.02, 0.03, 0.05], [0.05, 0.039, 0.056], [0.15, 0.045, 0.056], [0.4, 0.046, 0.05], [0.75, 0.038, 0.039], [0.95, 0.032, 0.033], [1.06, 0.029, 0.03]],
    shin: [[-0.06, 0.03, 0.03], [0.05, 0.031, 0.035], [0.24, 0.028, 0.05], [0.42, 0.026, 0.046],
      [0.7, 0.021, 0.03], [0.9, 0.018, 0.022], [1.04, 0.018, 0.023]],
    shinF1: [[-0.06, 0.03, 0.03], [0.22, 0.04, 0.034], [0.5, 0.034, 0.03], [0.85, 0.022, 0.021], [1.04, 0.02, 0.02]],
    shinF2: [[-0.06, 0.03, 0.03], [0.22, 0.034, 0.04], [0.5, 0.03, 0.034], [0.85, 0.021, 0.022], [1.04, 0.02, 0.02]],
    ua: [[-0.17, 0.018, 0.02], [-0.09, 0.036, 0.039], [-0.02, 0.041, 0.043], [0.15, 0.037, 0.037], [0.5, 0.031, 0.029],
      [0.86, 0.023, 0.022], [1.05, 0.021, 0.021], [1.1, 0.016, 0.016]],
    uaF: [[-0.15, 0.012, 0.012], [-0.08, 0.028, 0.028], [0.0, 0.038, 0.038], [0.15, 0.037, 0.035], [0.5, 0.03, 0.028],
      [0.86, 0.024, 0.023], [1.05, 0.021, 0.021], [1.1, 0.016, 0.016]],
    fa: [[-0.05, 0.021, 0.021], [0.18, 0.027, 0.025], [0.55, 0.021, 0.019], [0.95, 0.015, 0.014], [1.03, 0.014, 0.013]],
    neck: [[-0.4, 0.032, 0.038], [0.5, 0.028, 0.031], [3.4, 0.027, 0.03]],
    // from the front the neck widens into the shoulders at its base, as the trapezius does
    neckF: [[-0.4, 0.034, 0.034], [0.9, 0.0375, 0.0375], [1.5, 0.033, 0.033], [2.0, 0.0305, 0.0305], [3.4, 0.03, 0.03]],
  };
  const PROFILE0 = Object.assign({}, PROFILE);      // the drawn figure's own
  function profileAt(prof, u) {
    if (u <= prof[0][0]) return [prof[0][1], prof[0][2]];
    for (let i = 0; i < prof.length - 1; i++) {
      const a = prof[i], b = prof[i + 1];
      if (u >= a[0] && u <= b[0]) {
        const f = 0.5 - 0.5 * Math.cos(Math.PI * (u - a[0]) / (b[0] - a[0]));
        return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
      }
    }
    const z = prof[prof.length - 1];
    return [z[1], z[2]];
  }
  function straight(P0, P1) {
    const dx = P1[0] - P0[0], dy = P1[1] - P0[1];
    return { pos: function (u) { return [P0[0] + dx * u, P0[1] + dy * u]; }, tan: function () { return [dx, dy]; } };
  }
  function bezier(P0, C, P1) {
    function tan(u) {
      u = Math.min(1, Math.max(0, u));
      return [2 * (1 - u) * (C[0] - P0[0]) + 2 * u * (P1[0] - C[0]), 2 * (1 - u) * (C[1] - P0[1]) + 2 * u * (P1[1] - C[1])];
    }
    function pos(u) {
      if (u < 0) { const t = tan(0); return [P0[0] + t[0] * u, P0[1] + t[1] * u]; }
      if (u > 1) { const t = tan(1); return [P1[0] + t[0] * (u - 1), P1[1] + t[1] * (u - 1)]; }
      return [(1 - u) * (1 - u) * P0[0] + 2 * u * (1 - u) * C[0] + u * u * P1[0], (1 - u) * (1 - u) * P0[1] + 2 * u * (1 - u) * C[1] + u * u * P1[1]];
    }
    return { pos: pos, tan: tan };
  }
  function ellipse(c, a0, a, b, n, shift) {
    n = n || 28; shift = shift || [0, 0];
    const ca = Math.cos(a0 * RAD), sa = Math.sin(a0 * RAD), out = [];
    for (let k = 0; k < n; k++) {
      const t = 2 * Math.PI * k / n, x = a * Math.cos(t) + shift[0], y = b * Math.sin(t) + shift[1];
      out.push([c[0] + x * ca - y * sa, c[1] + x * sa + y * ca]);
    }
    return out;
  }
  function torsoPath(j, f) {
    if (!f.bend) return straight(j.H, j.S);
    const m = [(j.H[0] + j.S[0]) / 2, (j.H[1] + j.S[1]) / 2];
    return bezier(j.H, add(m, f.t + 90, 2 * f.bend), j.S);
  }
  /** A smooth closed curve through the points (Catmull-Rom), as a denser polygon. */
  function smooth(pts, k) {
    k = k || 4;
    const out = [], N = pts.length;
    for (let i = 0; i < N; i++) {
      const p0 = pts[(i - 1 + N) % N], p1 = pts[i], p2 = pts[(i + 1) % N], p3 = pts[(i + 2) % N];
      for (let s = 0; s < k; s++) {
        const t = s / k, t2 = t * t, t3 = t2 * t;
        out.push([0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
          0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)]);
      }
    }
    return out;
  }
  /** A smooth open line through the points. */
  function curve(pts, k) {
    const ext = [pts[0]].concat(pts, [pts[pts.length - 1]]), out = [];
    k = k || 4;
    for (let i = 1; i < ext.length - 2; i++) {
      const p0 = ext[i - 1], p1 = ext[i], p2 = ext[i + 1], p3 = ext[i + 2];
      for (let q = 0; q < k; q++) {
        const t = q / k, t2 = t * t, t3 = t2 * t;
        out.push([0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
          0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)]);
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
  /** The smallest outline without hollows that holds all the points. */
  function hull(pts) {
    const p = pts.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }), out = [];
    function turn(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
    for (let pass = 0; pass < 2; pass++) {
      const start = out.length;
      for (let n = 0; n < p.length; n++) {
        const q = pass ? p[p.length - 1 - n] : p[n];
        while (out.length >= start + 2 && turn(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
        out.push(q);
      }
      out.pop();
    }
    return out;
  }
  /** A shape that is the same on both sides: give the right half from the top centre down to the bottom centre. */
  function sym(half) { return half.concat(half.slice(1, -1).reverse().map(function (q) { return [-q[0], q[1]]; })); }
  function disc(c, r, n) {
    const out = [];
    n = n || 12;
    for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); }
    return out;
  }
  function roundRect(x0, y0, x1, y1, r) {
    const out = [];
    r = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
    [[x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180], [x1 - r, y0 + r, 270]].forEach(function (c) {
      for (let i = 0; i <= 4; i++) { const a = (c[2] + i * 22.5) * RAD; out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); }
    });
    return out;
  }
  /** Part of a limb or the torso: the strip between two lines along a path.
      o.from/o.to: how far along (default the whole profile). o.lo/o.hi: across, -1 = back edge, +1 = front edge.
      o.pad: loose clothing. o.round: rounded ends, a number or [start, end]. o.taper: narrower towards the ends, as a muscle is. */
  function band(path, prof, frontRot, o) {
    o = o || {};
    const n = o.n || 12, u0 = o.from == null ? prof[0][0] : o.from, u1 = o.to == null ? prof[prof.length - 1][0] : o.to;
    const pad = o.pad || 0, lo = o.lo == null ? -1 : o.lo, hi = o.hi == null ? 1 : o.hi, taper = o.taper || 0;
    const c = Math.cos(frontRot * RAD), s = Math.sin(frontRot * RAD), top = [], bot = [], ends = [];
    for (let k = 0; k <= n; k++) {
      const u = u0 + (u1 - u0) * k / n, p = path.pos(u), t = path.tan(u), L = Math.hypot(t[0], t[1]) || 1;
      const tx = t[0] / L, ty = t[1] / L, nx = tx * c - ty * s, ny = tx * s + ty * c, w = profileAt(prof, u);
      let a = hi * ((hi >= 0 ? w[0] : w[1]) + pad), b = lo * ((lo >= 0 ? w[0] : w[1]) + pad);
      if (taper) { const e = 1 - taper * (1 - Math.pow(Math.sin(Math.PI * k / n), 0.7)), m = (a + b) / 2, h = (a - b) / 2 * e; a = m + h; b = m - h; }
      top.push([p[0] + nx * a, p[1] + ny * a]);
      bot.push([p[0] + nx * b, p[1] + ny * b]);
      if (k === 0 || k === n) ends.push({ p: p, tx: tx, ty: ty, nx: nx, ny: ny, m: (a + b) / 2, h: (a - b) / 2 });
    }
    const r = o.round == null ? [0, 0] : typeof o.round === "number" ? [o.round, o.round] : o.round, out = top;
    function cap(e, dir, k) {
      for (let i = 1; i < 5; i++) {
        const th = Math.PI * i / 5, lat = e.m + dir * e.h * Math.cos(th), al = dir * e.h * k * Math.sin(th);
        out.push([e.p[0] + e.nx * lat + e.tx * al, e.p[1] + e.ny * lat + e.ty * al]);
      }
    }
    if (r[1]) cap(ends[1], 1, r[1]);
    for (let k = n; k >= 0; k--) out.push(bot[k]);
    if (r[0]) cap(ends[0], -1, r[0]);
    return out;
  }

  /** A muscle's outline on a limb or the torso. pts: [u, v] with u along the path and v across it, -1 = back edge and
      +1 = front edge (frontRot as for band). flip: -1 draws its mirror image across the part. */
  function patch(path, prof, frontRot, pts, flip, raw) {
    const c = Math.cos(frontRot * RAD), s = Math.sin(frontRot * RAD), out = [];
    for (let i = 0; i < pts.length; i++) {
      const u = pts[i][0], v = pts[i][1] * flip, p = path.pos(u), t = path.tan(u), L = Math.hypot(t[0], t[1]) || 1;
      const tx = t[0] / L, ty = t[1] / L, w = profileAt(prof, u), d = v * (v >= 0 ? w[0] : w[1]);
      out.push([p[0] + (tx * c - ty * s) * d, p[1] + (tx * s + ty * c) * d]);
    }
    return raw ? out : smooth(out, 3);
  }

  // Shapes in a part's own frame. Hand and shoe: x along the forearm or foot, y towards its upper side.
  // Head: x forward (side view) or across (front and back views), y up.
  // An open hand seen from its broad side (its back, or its palm), in the forearm's frame: x from the wrist to the
  // fingertips, y across the hand with the thumb on the positive side. A palm, four fingers each with its own tip, and
  // a thumb that stands apart from them. `lines` part the fingers back to the knuckles and mark the base of the thumb.
  const HAND_OPEN = (function () {
    const fingers = [[-0.0155, 0.086], [-0.0052, 0.0965], [0.0052, 0.1], [0.0155, 0.094]];     // little, ring, middle, index: [across, tip]
    const hw = 0.0049, out = [[-0.008, -0.0145], [0.012, -0.0185], [0.04, -0.0206]], lines = [];
    fingers.forEach(function (fg, n) {
      for (let k = 0; k <= 6; k++) { const a = (-90 + 30 * k) * RAD; out.push([fg[1] - hw + hw * Math.cos(a), fg[0] + hw * Math.sin(a)]); }
      if (n < 3) { const x = Math.min(fg[1], fingers[n + 1][1]) - 0.012, y = (fg[0] + fingers[n + 1][0]) / 2; out.push([x, y]); lines.push([[x, y], [0.053, y]]); }
    });
    // back along the index finger to the web of the thumb, out round the thumb, and back to the wrist
    out.push([0.057, 0.0206], [0.04, 0.0215], [0.031, 0.0238]);
    for (let k = 0; k <= 6; k++) { const a = (-60 + 30 * k) * RAD; out.push([0.05 + 0.0058 * Math.cos(a), 0.039 + 0.0058 * Math.sin(a)]); }
    out.push([0.0091, 0.022], [-0.008, 0.0145]);
    lines.push([[0.031, 0.0238], [0.021, 0.013]]);
    return { shape: out, lines: lines };
  })();
  // The same hand seen edge-on, as it is when it lies flat on the floor or presses on a wall: thick at the heel of the
  // hand, thin at the fingertips, flat underneath.
  const HAND_EDGE = { shape: smooth([[-0.008, 0.012], [0.02, 0.0125], [0.052, 0.0098], [0.08, 0.0048], [0.098, 0.001], [0.101, -0.0035],
    [0.097, -0.008], [0.07, -0.0118], [0.04, -0.0132], [0.006, -0.0135], [-0.008, -0.0125]], 3), lines: [[[0.056, -0.0015], [0.097, -0.0042]]] };
  // A trainer seen from the side, in the foot's frame (ankle joint at 0, 0; x towards the toes). The heel counter stands
  // just behind the back of the leg and ends in a padded tab; the collar dips under the ankle bone and rises to the
  // tongue in front of the ankle; the laced top slopes down to a toe box that is rounded and blunt, as a real one is,
  // not pointed. The sole is thick under the heel, thinner under the toes, and turns up a little at the front.
  const SHOE_UPPER = smooth([[-0.0355, -0.031], [-0.0368, -0.02], [-0.036, -0.008], [-0.0335, 0.004], [-0.0295, 0.0105], [-0.0235, 0.0085],
    [-0.014, 0.001], [-0.003, -0.004], [0.008, -0.0015], [0.018, 0.006], [0.0265, 0.0125], [0.033, 0.011], [0.042, 0.004], [0.058, -0.004],
    [0.076, -0.011], [0.094, -0.016], [0.108, -0.0192], [0.1168, -0.0232], [0.1208, -0.0285], [0.1205, -0.0328], [0.1, -0.0338], [0.0, -0.0338]], 3);
  const SHOE_SOLE = [[-0.0325, -0.046], [0.098, -0.046], [0.111, -0.0442], [0.1185, -0.0412], [0.122, -0.0365], [0.1218, -0.0318], [0.119, -0.0305], [0.09, -0.0325],
    [0.04, -0.0325], [0.0, -0.0315], [-0.036, -0.0295], [-0.036, -0.036], [-0.0355, -0.0415]];
  const SHOE_TOE = smooth([[0.097, -0.018], [0.108, -0.0202], [0.1162, -0.024], [0.1202, -0.0288], [0.12, -0.0322], [0.1, -0.0332], [0.092, -0.0325], [0.0925, -0.025]], 3);
  const SHOE_STRIPES = [[[0.022, -0.0285], [0.034, -0.003]], [[0.038, -0.0285], [0.049, -0.008]], [[0.054, -0.0285], [0.064, -0.013]]];
  const HEAD_SIDE = smooth([[0.0, 0.07], [0.03, 0.064], [0.05, 0.046], [0.058, 0.024], [0.057, 0.01], [0.064, -0.004], [0.073, -0.015],
    [0.064, -0.022], [0.061, -0.03], [0.062, -0.036], [0.058, -0.043], [0.058, -0.052], [0.05, -0.064], [0.034, -0.069],
    [0.012, -0.062], [-0.012, -0.05], [-0.036, -0.046], [-0.056, -0.024], [-0.064, 0.01], [-0.055, 0.044], [-0.03, 0.064]], 3);
  const HAIR_SIDE = smooth([[0.047, 0.047], [0.058, 0.06], [0.046, 0.076], [0.02, 0.084], [-0.012, 0.082], [-0.042, 0.068], [-0.063, 0.042],
    [-0.071, 0.008], [-0.066, -0.024], [-0.052, -0.044], [-0.04, -0.036], [-0.034, -0.014], [-0.024, 0.002], [-0.008, 0.012],
    [0.006, 0.006], [0.011, -0.012], [0.02, 0.012], [0.03, 0.032]], 3);
  const EAR_SIDE = smooth([[-0.013, 0.01], [-0.002, 0.008], [0.002, -0.004], [-0.004, -0.018], [-0.012, -0.02], [-0.018, -0.006]], 3);
  const HEAD_FRONT = smooth(sym([[0, 0.07], [0.03, 0.064], [0.047, 0.042], [0.051, 0.012], [0.049, -0.014], [0.043, -0.038], [0.028, -0.058],
    [0.012, -0.068], [0, -0.07]]), 3);
  const HAIR_FRONT = smooth([[0, 0.084], [0.034, 0.076], [0.053, 0.052], [0.058, 0.022], [0.054, 0.0], [0.047, 0.014], [0.044, 0.032],
    [0.03, 0.046], [0.008, 0.036], [-0.014, 0.047], [-0.034, 0.04], [-0.045, 0.028], [-0.047, 0.014], [-0.054, 0.0], [-0.058, 0.022],
    [-0.053, 0.052], [-0.034, 0.076]], 3);
  const HAIR_BACK = smooth(sym([[0, 0.084], [0.036, 0.074], [0.055, 0.044], [0.057, 0.008], [0.05, -0.024], [0.034, -0.046], [0.014, -0.055], [0, -0.057]]), 3);
  const BROW_F = curve([[0.0095, 0.0185], [0.02, 0.0212], [0.0315, 0.0183]]), BROW_S = curve([[0.031, 0.0215], [0.043, 0.0245], [0.054, 0.0225]]);
  const NOSE_F = curve([[0.0015, -0.005], [0.0055, -0.018], [0.0, -0.0225]]);
  const SMILE_F = curve([[-0.0145, -0.036], [-0.008, -0.0408], [0, -0.0425], [0.008, -0.0408], [0.0145, -0.036]]);
  const SMILE_S = curve([[0.045, -0.0375], [0.051, -0.0372], [0.0575, -0.0338]]);
  const HEART = (function () {
    const out = [];
    for (let k = 0; k < 24; k++) {
      const t = 2 * Math.PI * k / 24;
      out.push([Math.pow(Math.sin(t), 3) * 0.022, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16 * 0.022]);
    }
    return out;
  })();

  /** Shape in a part's frame (x along `xAng`), placed at o, optionally mirrored and scaled. */
  function place(o, xAng, pts, flip, k) {
    const ca = Math.cos(xAng * RAD), sa = Math.sin(xAng * RAD), f = flip ? -1 : 1;
    k = k || 1;
    return pts.map(function (q) { const x = q[0] * k, y = q[1] * f * k; return [o[0] + x * ca - y * sa, o[1] + x * sa + y * ca]; });
  }
  const HEAD = 0.93; // head size against the workbook's: 0.13 of height from chin to crown, as on an adult
  const FACE = 0.93; // and narrower from the front than the workbook's round head: 0.088 of height across

  // Where each muscle shows on the figure comes from anatomy.js (Anatomy.limbs): for each view a list of pieces, each
  // riding on one part (torso, neck, ua = upper arm, fa = forearm, th = thigh, sh = shin) and outlined along and across it.
  // A side-lying figure drawn from above and in front also shows the side of the body that faces up (Anatomy.limbs.upside).
  function musclePieces(view, upside) {
    const A = root.Anatomy;
    if (!A || !A.limbs) return [];
    return upside && view === "front" ? A.limbs.front.concat(A.limbs.upside) : A.limbs[view] || A.limbs.side;
  }
  // Exercises drawn from the front whose main muscles are on the back: the muscles view shows the back instead.
  const MUSCLE_VIEW = { wall_angel: "back" };

  // A closed hand, in the forearm's frame (thumb side positive): the fingers curled under, their knuckles in a row at
  // the front, and the thumb lying across them.
  const FIST = { shape: smooth([[-0.012, 0.0185], [0.008, 0.024], [0.03, 0.0235], [0.043, 0.017], [0.049, 0.004], [0.047, -0.012],
    [0.036, -0.022], [0.016, -0.0245], [-0.002, -0.021], [-0.012, -0.016]], 3),
    lines: [[[0.0465, 0.008], [0.034, 0.006]], [[0.048, -0.002], [0.035, -0.003]], [[0.0455, -0.012], [0.034, -0.011]], [[0.004, 0.0135], [0.022, 0.0165], [0.037, 0.0115]]] };

  /** The part of an outline behind the line x = x0 in its own frame, or (fore) ahead of it. */
  function cutAt(pts, x0, fore) {
    const out = [], s = fore ? -1 : 1;
    pts.forEach(function (a, i) {
      const b = pts[(i + 1) % pts.length], ia = s * (x0 - a[0]) >= 0, ib = s * (x0 - b[0]) >= 0;
      if (ia) out.push(a);
      if (ia !== ib) out.push([x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]);
    });
    return out;
  }
  // A shoe bends where a foot does, under the ball. It is drawn as two stiff pieces that overlap there: the back of the
  // shoe, which turns with the ankle, and the toes, which turn about the ball. Nothing is stretched or folded.
  const SHOE_REAR = cutAt(SHOE_UPPER, BALL, false), SHOE_FORE = cutAt(SHOE_UPPER, BALL - 0.006, true);
  const SOLE_FORE = cutAt(SHOE_SOLE, BALL - 0.006, true);
  /** The back of the sole, with its bottom corner `heel` behind the ankle (the drawn shoe's is square; a rounded heel's is further in). */
  function soleRear(heel) {
    const shape = heel >= 0.0325 ? SHOE_SOLE : [[-heel, -SOLE]].concat(SHOE_SOLE.slice(1, -1));
    return cutAt(shape, BALL, false);
  }
  let SOLE_REAR = soleRear(HEEL);
  // More of the shoe seen from the side (same frame as SHOE_UPPER): the stiff panel round the heel, and the rim of the opening.
  const SHOE_HEEL = smooth([[-0.0355, -0.03], [-0.0368, -0.02], [-0.036, -0.008], [-0.0335, 0.004], [-0.0295, 0.0105], [-0.022, 0.0065], [-0.0165, -0.008], [-0.0165, -0.03]], 3);
  const SHOE_COLLAR = curve([[-0.028, 0.0095], [-0.0195, 0.0058], [-0.01, -0.0005], [-0.003, -0.0035], [0.008, -0.001], [0.018, 0.0062], [0.0255, 0.011]]);
  // A shoe with its toes towards the viewer. Frame: x towards the sole, y across the foot.
  function downAcross(pts) { return pts.map(function (q) { return [q[1], q[0]]; }); }
  const SHOE_F_UPPER = downAcross(smooth(sym([[0, -0.008], [0.017, -0.005], [0.025, 0.008], [0.0295, 0.022], [0.031, 0.032], [0.026, 0.0395], [0, 0.041]]), 3));
  const SHOE_F_SOLE = downAcross(roundRect(-0.033, 0.0335, 0.033, 0.046, 0.006));
  const SHOE_F_TOE = downAcross([0, 1, 2, 3, 4, 5, 6, 7, 8].map(function (k) { const a = Math.PI * k / 8; return [0.024 * Math.cos(a), 0.0345 - 0.014 * Math.sin(a)]; }));
  const SHOE_F_LACES = [[[-0.009, 0.001], [0.009, 0.001]], [[-0.011, 0.009], [0.011, 0.009]], [[-0.013, 0.017], [0.013, 0.017]]].map(downAcross);
  // A shoe seen from the sole, as when lying face down with the toes pointed. Frame: x from heel to toe, y across.
  const SHOE_B_RIM = downAcross(smooth(sym([[0, -0.024], [0.019, -0.019], [0.027, 0.008], [0.03, 0.05], [0.026, 0.086], [0.014, 0.102], [0, 0.106]]), 3));
  const SHOE_B_SOLE = downAcross(smooth(sym([[0, -0.016], [0.013, -0.012], [0.02, 0.012], [0.023, 0.05], [0.02, 0.082], [0.01, 0.095], [0, 0.098]]), 3));
  const SHOE_B_TREAD = [[[-0.015, 0.018], [0.015, 0.018]], [[-0.017, 0.044], [0.017, 0.044]], [[-0.015, 0.07], [0.015, 0.07]]].map(downAcross);
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function smoothstep(v) { v = clamp01(v); return v * v * (3 - 2 * v); }

  /** The top of whatever a point here would rest on: a chair seat or a block under it, or the floor. */
  function groundOf(props, x, y) {
    let top = 0;
    for (let n = 0; n < props.length; n++) {
      const p = props[n];
      if (p.k !== "chair" && p.k !== "block") continue;
      const r = propRects(p)[0];
      if (x > r[0] - 0.012 && x < r[2] + 0.012 && r[3] > y - 0.05 && r[3] < y + 0.04 && r[3] > top) top = r[3];
    }
    return top;
  }

  /** The figure as groups of shapes in painting order. Each group is one material: {m, far, shapes, line, w}.
      opt.look: "person" (clothed) or "muscles" (a plain model with opt.prim and opt.sec muscles lit). opt.props: what the hands
      and feet may rest on. opt.plant: the pose is being measured to set it down (see hand()). The body is built to read as one piece: where a limb meets the trunk its end is painted without an
      edge, so shoulders and hips merge into the trunk, and seen from the front the thighs are narrower on the outside than the
      inside, as they are, so the legs flow out of the hips. */
  function parts(j, f, view, opt) {
    opt = opt || {};
    const side = view === "side", props = opt.props || [], G = [], bare = opt.look === "muscles", eye = opt.eye == null ? 1 : opt.eye;
    const above = opt.above != null ? opt.above : view === "back";      // drawn from above: there is no floor line in the picture
    const P = side ? { torso: PROFILE.torso, neck: PROFILE.neck, ua: PROFILE.ua } : { torso: PROFILE.torsoF, neck: PROFILE.neckF, ua: PROFILE.uaF };
    function thOf(i) { return side ? PROFILE.thigh : PROFILE["thighF" + i]; }
    function shOf(i) { return side ? PROFILE.shin : PROFILE["shinF" + i]; }
    // the head sits above the workbook's head point: its "shoulder" is the joint, and a real neck rises from the top of the shoulder
    const tp = torsoPath(j, f), C = add(j.C, f.h, 0.034), fwd = f.h - 90, where = bare ? musclePieces(opt.mview || view, opt.upside) : [];
    function push(m, shapes, far, extra) { const g = { m: m, far: !!far, shapes: shapes }; if (extra) Object.assign(g, extra); G.push(g); }
    function head(pts) { return place(C, fwd, side ? pts : pts.map(function (q) { return [q[0] * FACE, q[1]]; }), false, HEAD); }
    function partOf(name, i) {
      switch (name) {
        case "torso": return [tp, P.torso, -90];
        case "neck": return [straight(j.S, j.N), P.neck, -90];
        case "ua": return [straight(j["S" + i], j["E" + i]), P.ua, 90];
        case "fa": return [straight(j["E" + i], j["W" + i]), PROFILE.fa, 90];
        case "th": return [straight(j["H" + i], j["K" + i]), thOf(i), 90];
        default: return [straight(j["K" + i], j["A" + i]), shOf(i), 90];
      }
    }
    /** The muscles that lie on these parts of limb i: all of them drawn at rest, the ones this exercise works lit. */
    function lit(names, i, far) {
      const rest = [], m2 = [], m1 = [], prim = opt.prim || [], sec = opt.sec || [];
      for (let n = 0; n < where.length; n++) {
        const pc = where[n];
        if (names.indexOf(pc.part) < 0) continue;
        if (side && pc.far != null && !pc.far !== !far) continue;      // the inside of a limb shows on the far one only, its outside on the near one
        let lv = 0;
        for (let q = 0; q < pc.keys.length && lv < 2; q++) lv = prim.indexOf(pc.keys[q]) >= 0 ? 2 : sec.indexOf(pc.keys[q]) >= 0 ? 1 : lv;
        if (pc.deep && !lv) continue;                                   // a muscle that lies under another shows only when it works
        const p = partOf(pc.part, i), limb = pc.part !== "torso" && pc.part !== "neck";
        // on limbs seen from the front or back, "across" runs from the outer edge (-1) to the inner edge (+1)
        const flip = !side && limb && i === 2 ? -1 : 1, to = lv === 2 ? m1 : lv === 1 ? m2 : rest;
        if (pc.also) {
          // a muscle that crosses a joint: one shape round its points on both parts, so it stretches as the joint bends
          const q = partOf(pc.also.part, i);
          to.push(smooth(hull(patch(p[0], p[1], p[2], pc.pts, flip, true).concat(patch(q[0], q[1], q[2], pc.also.pts, 1, true))), 3));
          continue;
        }
        to.push(patch(p[0], p[1], p[2], pc.pts, flip));
        if (pc.sym) to.push(patch(p[0], p[1], p[2], pc.pts, -flip));
      }
      push("rest", rest, far);
      push("m2", m2, far);
      push("m1", m1, far);
    }
    function flatHand(W, a, S) {
      // a hand under an arm that props the body up lies flat on the floor even when the forearm leans well over (a
      // burpee on its way to a plank); an arm that lies along the floor keeps its hand in line with it
      const sn = Math.sin(a * RAD), propped = S && S[1] - W[1] > 0.15;
      if (sn > (W[1] < 0.075 ? (propped ? -0.06 : -0.34) : -0.5)) return false;
      if (W[1] < 0.075) return true;
      return side && props.some(function (p) { return propRects(p).some(function (r) { return W[1] > r[3] - 0.01 && toRect(W, r) < 0.06; }); });
    }
    /** What a hand at W is holding or leaning on, if anything: a wall it presses, or a table edge it grips. */
    function heldBy(W, a) {
      if (!side) return null;
      for (let n = 0; n < props.length; n++) {
        const p = props[n];
        if (p.k === "wall" && Math.abs(W[0] - p.x) < 0.07 && Math.abs(Math.cos(a * RAD)) > 0.5) return p;
        if (p.k === "table" && propRects(p).some(function (r) { return toRect(W, r) < 0.045; })) return p;
      }
      return null;
    }
    /** The top of what a hand at W could be put down on: the floor, or (seen from the side) a seat, step, table or
        worktop under it. Null in a view from above, which has no floor in the picture. */
    function restTop(W) {
      if (above) return null;
      let top = 0;
      if (side) props.forEach(function (p) {
        if (!/^(chair|block|table|counter)$/.test(p.k)) return;
        const r = propRects(p)[0];
        if (W[0] > r[0] - 0.05 && W[0] < r[2] + 0.05 && W[1] > r[3] - 0.01 && r[3] > top) top = r[3];
      });
      return top;
    }
    /** The hand for what it is doing. A hand continues its forearm, unless the floor or a seat is in the way: then it
        bends back at the wrist as far as it must, until it lies flat with the wrist over the heel of the hand. So a hand
        coming down to the floor meets it with the fingertips and then lies flat, and a hand lifting off peels away;
        it is never flat in mid-air, and never through the floor. It may also press flat on a wall or grip a table edge.
        Returns its outline, the lines that part its fingers, and (where the wrist is bent) the heel of the hand that
        joins it to the forearm: { p, l, join }. */
    function hand(W, a, S, i) {
      let use = HAND_OPEN, put, k = 0;
      const back = !side && j.S[0] < j.H[0], top = restTop(W);      // lying, the fingers point towards the head end of the body
      // Which side the thumb is on. Seen from the side: the side the body faces when the arm hangs (palm to the thigh),
      // and it stays on that side of the arm as the arm swings. From the front, the back or above the two hands are a
      // pair, each the mirror of the other, thumbs towards the head when the arms are raised.
      const inLine = function (pts) { return place(W, a, pts, !side && i === 1); };
      /** The hand seen edge-on, q of the way from continuing its forearm (0) to lying flat under its wrist (1). */
      function lay(q) {
        const th = a + wrap((back ? 180 : 0) - a) * q, at = [W[0] - (back ? -0.012 : 0.012) * q, W[1] - (PALM - 0.0135) * q], thick = 1.5 - 0.5 * q;
        return function (pts) { return place(at, th, pts.map(function (v) { return [v[0], v[1] * thick]; }), back); };
      }
      const lowOf = function (pts) { let v = Infinity; pts.forEach(function (pt) { if (pt[1] < v) v = pt[1]; }); return v - top; };
      if (opt.plant) k = top != null && flatHand(W, a, S) ? 1 : 0;      // measuring a pose to set it down: a supporting hand counts as flat
      else if (top != null && W[1] - top < 0.115 && Math.sin(a * RAD) <= (S[1] - W[1] > 0.15 ? -0.06 : -0.34) && lowOf(inLine(HAND_OPEN.shape)) < 0) {
        // the forearm points down at something within a hand's length: bend the wrist only as far as keeps the hand out of it
        k = 1;
        if (lowOf(lay(1)(HAND_EDGE.shape)) > 0) { let lo = 0; for (let n = 0; n < 12; n++) { const mid = (lo + k) / 2; if (lowOf(lay(mid)(HAND_EDGE.shape)) >= 0) k = mid; else lo = mid; } }
      }
      const p = k ? null : heldBy(W, a);
      if (k) { use = HAND_EDGE; put = lay(k); }
      else if (p && p.k === "wall") {
        // pressed flat on the wall, fingers up, the palm on the wall's face
        const dir = p.x > W[0] ? 1 : -1;
        use = HAND_EDGE;
        put = function (pts) { return place([p.x - dir * 0.0135, W[1] - 0.03], 90, pts.map(function (q) { return [q[0] * 0.92, q[1] * dir]; })); };
      } else if (p || opt.fist) { use = FIST; put = function (pts) { return place(add(W, a, 0.008), a, pts); }; }
      else put = inLine;
      // Where the wrist is bent the hand is not in line with the forearm, so the two are joined the way they are on a
      // person: by the heel of the hand, which runs from the wrist into the palm. The hand cannot come off its wrist.
      const bent = k || (p && p.k === "wall");
      return { p: put(use.shape), l: use.lines.map(put), join: bent ? hull(disc(W, 0.0135, 12).concat(put(use.shape.filter(function (q) { return q[0] <= 0.026; })))) : null };
    }
    /** A strip of shade down the back of a limb, which gives it some roundness. */
    function shade(path, prof, from, to) { return band(path, prof, 90, { from: from, to: to, lo: -1, hi: -0.5, round: 0.8, n: 8 }); }
    // The shoulder is a round cap that starts a little way down the arm, so its top sits just above the joint, where
    // the top of a real shoulder is, and the line from the neck runs straight onto it.
    function sleeve(i) { return band(straight(j["S" + i], j["E" + i]), P.ua, 90, { from: 0.12, to: 0.38, pad: 0.006, round: [1, 0] }); }
    /** A whole sleeve seen from the side, from over the top of the shoulder to its hem. */
    function sleeveSide(i) { return band(straight(j["S" + i], j["E" + i]), P.ua, 90, { to: 0.38, pad: 0.007, round: [0.7, 0] }); }
    function arm(i, far) {
      const S = j["S" + i], E = j["E" + i], W = j["W" + i], up = straight(S, E), low = straight(E, W), a = ang(E, W), h = hand(W, a, S, i);
      // under a shirt the arm starts where the sleeve does, so no skin shows at the shoulder
      push(bare ? "body" : "skin", [band(up, P.ua, 90, bare ? (side ? { round: 0.7 } : { from: 0.12, round: [1, 0.7] }) : { from: 0.14, round: [0, 0.7] }), disc(E, 0.0215),
        band(low, PROFILE.fa, 90, { round: 0.8 }), h.p].concat(h.join ? [h.join] : []), far,
        { tags: ["arm" + i, "arm" + i, "arm" + i + "+fore" + i, "arm" + i + "+fore" + i, "arm" + i + "+fore" + i] });
      push(bare ? "bodyEdge" : "skinEdge", h.l, far, { line: 1, w: 0.003 });
      if (bare) {
        // the model's shoulder is one piece with its trunk too: no line runs over the top of the arm
        if (side && !far) push("bodyFlat", [band(up, P.ua, 90, { to: 0.2, round: [0.7, 0] })], far);
        lit(["ua", "fa"], i, far);
        return;
      }
      push("skinSoft", [shade(up, P.ua, 0.44, 0.97), shade(low, PROFILE.fa, 0.04, 0.96)], far);
      push("skinShade", [band(up, P.ua, 90, { from: 0.37, to: 0.46 })], far);
      if (side && far) push("shirt", [sleeveSide(i)], far, { tag: "arm" + i });      // the far sleeve shows only where the arm swings clear of the trunk
      else if (side) {
        // The near sleeve is one piece with the shirt. It is drawn with the trunk in body(), under one outline, so no
        // line runs round the arm where it lies over the chest: the shoulder is part of the body, not a piece laid on
        // it. This covers the arm's skin under the sleeve, and a soft shade down the back of the sleeve rounds the arm.
        push("shirtFlat", [sleeveSide(i)], far, { tag: "arm" + i });
        push("shirtShade", [band(up, P.ua, 90, { from: 0.15, to: 0.372, pad: 0.007, lo: -1, hi: -0.42, round: [0.9, 0], n: 8 })], far);
      } else push("shirtFlat", [sleeve(i)], far);   // seen from the front the sleeves are drawn with the shirt in body(); this covers the arm
      push("trim", [band(up, P.ua, 90, { from: 0.352, to: 0.38, pad: side ? 0.0072 : 0.0062 })], far);
    }
    /** The shoulder as part of the trunk: the outline without hollows that holds the top of the chest and the round top
        of the arm. Wherever the arm points, the line from the neck runs straight onto the arm, and the shoulder runs
        down into the chest, as a deltoid does, instead of a cap that sits on the corner of the chest. Seen from the
        side the arm hangs from the middle of the trunk's top, so the shape then spans its front and back. */
    function shoulder(i, padT, padA) {
      const S = j["S" + i], E = j["E" + i], sgn = i === 1 ? 1 : -1;
      const pts = disc(add(S, ang(S, E), 0.12 * dist(S, E)), profileAt(P.ua, 0.12)[0] + padA, 20);
      (side ? [0.8, 0.93, 1.03, 1.16] : [0.7, 0.84, 0.95, 1.15]).forEach(function (u) {
        const t = tp.tan(u), a = Math.atan2(t[1], t[0]) / RAD, w = profileAt(P.torso, u);
        if (side) pts.push(add(tp.pos(u), a - 90, w[0] + padT), add(tp.pos(u), a + 90, w[1] + padT));
        else pts.push(add(tp.pos(u), a + 90 * sgn, w[0] + padT));
      });
      if (!side) pts.push(tp.pos(0.7), tp.pos(1.15));
      return hull(pts);
    }
    /** The fold of the armpit, seen from the front or back: joins the underside of a raised arm to the side of the chest,
        as the muscles of the chest and back do. With the arm down it lies inside the body and shows nothing. */
    function web(i, padT, padA) {
      const S = j["S" + i], E = j["E" + i], aa = ang(S, E), L = dist(S, E), sgn = i === 1 ? 1 : -1;
      function armPt(u) { return add(add(S, aa, u * L), aa + 90 * sgn, profileAt(P.ua, u)[0] + padA); }
      function chestPt(u) { const t = tp.tan(u); return add(tp.pos(u), Math.atan2(t[1], t[0]) / RAD + 90 * sgn, profileAt(P.torso, u)[0] + padT); }
      const A0 = armPt(0.3), B0 = chestPt(0.66), pit = chestPt(0.93), out = [S, armPt(0.12), armPt(0.2), A0];
      [0.25, 0.5, 0.75].forEach(function (t) {
        const a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t;
        out.push([a * A0[0] + b * pit[0] + c * B0[0], a * A0[1] + b * pit[1] + c * B0[1]]);
      });
      out.push(B0, chestPt(0.8), pit);
      return out;
    }
    /** The shoe from the side. When the foot points down at the ground the toes bend as far as the ground pushes them:
        flat once the ball of the foot is down, less while it is still coming down, not at all in the air. */
    function shoeSide(A, ft, B, shin) {
      const a = -wrap(ft), h = B[1] - groundOf(props, B[0], B[1]), most = a <= 0 ? 0 : a < 110 ? Math.min(a, 85) : 85 * clamp01((150 - a) / 40);
      const flex = h >= TOES * Math.sin(Math.min(a, 90) * RAD) ? 0 : Math.max(0, Math.min(most, a - Math.asin(clamp01(h / TOES)) / RAD));
      const c = Math.cos(flex * RAD), s = Math.sin(flex * RAD);
      // The collar is soft. As the toes point, the back of the leg comes down onto the tab behind the heel and presses
      // it flat, so the leg always rises out of the shoe's opening and the shoe never cuts across it.
      const squash = smoothstep((-wrap(ft - shin - 90) - 10) / 40);
      function soft(pts) {
        return !squash ? pts : pts.map(function (q) {
          const over = q[1] + 0.007;
          return over <= 0 || q[0] > 0.004 ? q : [q[0], q[1] - squash * over * smoothstep((0.004 - q[0]) / 0.014)];
        });
      }
      function rear(pts) { return place(A, ft, soft(pts)); }
      function fore(pts) {
        return place(A, ft, flex ? pts.map(function (q) { const dx = q[0] - BALL, dy = q[1] + SOLE; return [BALL + dx * c - dy * s, -SOLE + dx * s + dy * c]; }) : pts);
      }
      return { upper: [rear(SHOE_REAR), fore(SHOE_FORE)], sole: [rear(SOLE_REAR), fore(SOLE_FORE)], heel: rear(SHOE_HEEL), toe: fore(SHOE_TOE),
        stripes: SHOE_STRIPES.map(rear), collar: rear(SHOE_COLLAR) };
    }
    /** The shoe with its toes towards the viewer. Standing, the sole lies flat on the floor and the toes turn out, more
        the wider the legs are apart, as feet do: the shin then meets the foot the way an ankle allows. */
    function shoeFront(i, K, A) {
      const sd = ang(K, A), standing = clamp01((Math.sin(-sd * RAD) - 0.6) / 0.25) * clamp01((0.11 - A[1]) / 0.04), dirn = sd + wrap(-90 - sd) * standing;
      const out = i === 1 ? -1 : 1, apart = out * wrap(ang(j["H" + i], K) + 90);
      const d = 0.105 * Math.sin(Math.max(4, Math.min(32, 8 + 0.9 * apart)) * RAD) * standing;
      function put(pts, slide) {
        return place(A, dirn, pts.map(function (q) {
          const s0 = out * q[1];
          const s1 = slide != null ? s0 + d * slide : s0 + d * smoothstep((q[0] + 0.008) / 0.036) * smoothstep((s0 + 0.012) / 0.03);
          return [q[0], out * s1];
        }));
      }
      return { upper: put(SHOE_F_UPPER), sole: put(SHOE_F_SOLE), toe: put(SHOE_F_TOE, 0.85), laces: SHOE_F_LACES.map(function (l, n) { return put(l, 0.2 + 0.18 * n); }) };
    }
    function shortsLeg(i) { return band(straight(j["H" + i], j["K" + i]), thOf(i), 90, { from: -0.02, to: 0.57, pad: 0.008, round: [0.5, 0] }); }
    function hem(i) { return band(straight(j["H" + i], j["K" + i]), thOf(i), 90, { from: 0.545, to: 0.57, pad: 0.0082 }); }
    function leg(i, far) {
      const H = j["H" + i], K = j["K" + i], A = j["A" + i], T = j["T" + i], th = straight(H, K), sh = straight(K, A), ft = ang(A, T);
      // A knee only bends back. Seen from the front, a lower leg bent straight back points away from the viewer and is
      // hidden behind its own knee: the leg is drawn as far as the knee, and nothing is shown folding to the side.
      const hidden = f["sh" + i] === 0;
      push(bare ? "body" : "skin", [band(th, thOf(i), 90, bare ? { round: 0.7 } : { from: 0.1, round: [0, 0.7] }), disc(K, hidden ? 0.034 : 0.031)]
        .concat(hidden ? [] : [band(sh, shOf(i), 90, { round: 0.8 })]), far, { tag: "leg" + i });
      if (!bare) {
        push("skinSoft", [shade(th, thOf(i), 0.62, 0.97)].concat(hidden ? [] : [shade(sh, shOf(i), 0.04, 0.86)]), far);
        push("skinShade", [band(th, thOf(i), 90, { from: 0.57, to: 0.65 })], far);
      }
      push(bare ? "bodyEdge" : "skinEdge", [kneeLine(H, K, hidden ? add(K, ang(H, K), 0.1) : A)], far, { line: 1, w: 0.0032 });
      if (!bare && !hidden) push("sock", [band(sh, shOf(i), 90, side ? { from: 0.92, pad: 0.0018, round: [0, 0.8] } : { from: 0.87, to: 1.03, pad: 0.0018 })], far);      // a low sock: a finger's width shows above the shoe
      if (hidden) { /* the foot is behind the knee as well */ } else if (side) {
        const s = shoeSide(A, ft, j["B" + i], ang(K, A));
        // only the stiff back of the shoe, heel to ball, counts as what the foot stands on: the toes give way
        push(bare ? "body" : "shoe", s.upper, far, { tags: ["shoe" + i, "toes" + i] });
        push(bare ? "bodyEdge" : "sole", s.sole, far, { tags: ["shoe" + i, "toes" + i] });
        if (!bare) {
          push("heel", [s.heel], far);
          push("toe", [s.toe], far, { tag: "toes" + i });
          push("stripe", s.stripes, far, { line: 1, w: 0.0055 });
          push("heel", [s.collar], far, { line: 1, w: 0.0045 });
        }
      } else if (view === "front") {
        const s = shoeFront(i, K, A);
        push(bare ? "body" : "shoe", [s.upper], far, { tag: "shoe" + i });
        if (!bare) {
          push("sole", [s.sole], far, { tag: "shoe" + i });
          push("toe", [s.toe], far);
          push("stripe", s.laces, far, { line: 1, w: 0.0042 });
        }
      } else {
        push(bare ? "body" : "shoe", [place(A, ft, SHOE_B_RIM)], far, { tag: "shoe" + i });
        if (!bare) {
          push("sole", [place(A, ft, SHOE_B_SOLE)], far);
          push("tread", SHOE_B_TREAD.map(function (l) { return place(A, ft, l); }), far, { line: 1, w: 0.005 });
        }
      }
      if (bare) { lit(["th", "sh"], i, far); return; }
      if (side) {
        // the shorts' edge is drawn only below the hip: at the hip the leg is one piece with the seat
        push("shorts", [band(th, thOf(i), 90, { from: 0.14, to: 0.57, pad: 0.008 })], far, { tag: "leg" + i });
        push("shortsFlat", [band(th, thOf(i), 90, { to: 0.2, pad: 0.008, round: [0.7, 0] })], far, { tag: "leg" + i });
        push("waist", [hem(i)], far);
      }
    }
    /** A hint of the kneecap: an arc on the outside of the bend seen from the side, under the cap from the front, a crease from behind. */
    function kneeLine(H, K, A) {
      if (view === "back") { const d = ang(K, A) + 90; return [add(K, d, 0.015), add(K, d, -0.015)]; }
      let dir = ang(K, A), c = K, r = 0.017, half = 52;
      if (side) {
        const d1 = (ang(H, K) + 90) * RAD, d2 = (ang(K, A) + 90) * RAD;
        dir = Math.atan2(Math.sin(d1) + Math.sin(d2), Math.cos(d1) + Math.cos(d2)) / RAD;
        c = add(K, dir, 0.005); r = 0.021; half = 40;
      }
      return [-1, -0.5, 0, 0.5, 1].map(function (q) { return add(c, dir + q * half, r); });
    }
    function body() {
      const top = P.torso[P.torso.length - 1][0], nb = add(j.S, f.h, side ? 0.034 : 0.038), nk = straight(j.S, j.N);
      if (bare) {
        // trunk, shoulders, neck and head are one shape under one outline
        push("body", [band(tp, P.torso, -90, { round: 0.6, n: 18 })].concat(side ? [shoulder(1, 0, 0)] : [shoulder(1, 0, 0), shoulder(2, 0, 0)],
          [band(nk, P.neck, -90, { round: [0.6, 0] }), head(side ? HEAD_SIDE : HEAD_FRONT)]), false,
          { tags: side ? ["trunk", "trunk", "neck", "head"] : ["trunk", "trunk", "trunk", "neck", "head"] });
        if (!side) push("bodyFlat", [web(1, 0, 0), web(2, 0, 0)]);
        if (side) push("bodyEdge", [head(EAR_SIDE)]);
        lit(["torso", "neck"], 0, false);
        const heart = (opt.prim || []).indexOf("heart") >= 0 || (opt.sec || []).indexOf("heart") >= 0;
        if (heart) { const q = tp.pos(0.76), w = profileAt(P.torso, 0.76); push("m1", [place(add(q, f.t - 90, w[0] * (side ? 0.42 : 0.3)), f.t - 90, HEART)]); }
        return;
      }
      push("shorts", [band(tp, P.torso, -90, { to: 0.12, pad: 0.004, round: [side ? 0.6 : 0.35, 0] })].concat(side ? [] : [shortsLeg(1), shortsLeg(2)]), false, { tags: ["trunk+pelvis", "leg1", "leg2"] });
      if (!side) push("waist", [hem(1), hem(2)]);
      push("waist", [band(tp, P.torso, -90, { from: 0.066, to: 0.12, pad: 0.0046 })]);
      push("shirt", [band(tp, P.torso, -90, { from: 0.092, to: top, pad: 0.004, round: [0, side ? 0.6 : 0.2], n: 20 })].concat(side ? [shoulder(1, 0.004, 0.007), sleeveSide(1)] : [shoulder(1, 0.004, 0.006), shoulder(2, 0.004, 0.006), sleeve(1), sleeve(2)]), false,
        { tags: side ? ["trunk", "trunk+chest", "arm1"] : ["trunk", "trunk+chest", "trunk+chest", "trunk", "trunk"] });
      if (!side) push("shirtFlat", [web(1, 0.004, 0.006), web(2, 0.004, 0.006)]);
      push("shirtShade", [band(tp, P.torso, -90, side ? { from: 0.092, to: 0.98, pad: 0.004, lo: -1, hi: -0.52, n: 14 } : { from: 0.092, to: 0.76, pad: 0.004, lo: -1, hi: -0.7, n: 14, round: [0, 0.9] })]);
      push("trim", [ellipse(nb, fwd, side ? 0.035 : 0.041, side ? 0.012 : 0.018, 16)]);
      // The neck rises out of the round opening of the collar and runs up into the head: one piece of skin with the
      // head, so the two can never come apart, with a little shade under the jaw.
      if (side) {
        // (it starts inside the collar, whose front rim is then drawn over its base: no skin shows below the collar)
        push("skin", [band(nk, P.neck, -90, { from: 0.95, round: [0.4, 0] }), head(HEAD_SIDE)], false, { tags: ["neck", "head"] });
        push("skinShade", [band(nk, P.neck, -90, { from: 1.3, to: 2.0, lo: -0.25, hi: 1, round: [0.9, 0], n: 6 })]);
        push("hair", [head(HAIR_SIDE)]);
        push("ear", [head(EAR_SIDE)]);
        push("ink", [head(ellipse([0.043, 0.006], 0, 0.0055, 0.0075 * eye, 10))]);
        push("hair", [head(BROW_S)], false, { line: 1, w: 0.0052 });
        push("mouth", [head(SMILE_S)], false, { line: 1, w: 0.0042 });
        push("trim", [[0, 1, 2, 3, 4, 5, 6, 7, 8].map(function (k) { const a = Math.PI * (1 + k / 8); return add(add(nb, fwd, 0.035 * Math.cos(a)), f.h, 0.012 * Math.sin(a)); })],
          false, { line: 1, w: 0.0065 });
      } else {
        push("ear", [head(ellipse([0.053, -0.004], 90, 0.016, 0.008, 12)), head(ellipse([-0.053, -0.004], 90, 0.016, 0.008, 12))]);
        push("skin", [band(nk, P.neck, -90, { from: 0.9, n: 16 }), ellipse(nb, fwd, 0.034, 0.013, 16), head(HEAD_FRONT)], false, { tags: ["neck", "neck", "head"] });
        push("skinShade", [ellipse(add(j.S, f.h, 0.06), fwd, 0.025, 0.0085, 14)]);
        push("hair", [head(view === "front" ? HAIR_FRONT : HAIR_BACK)]);
        if (view === "front") {
          push("ink", [head(ellipse([0.02, 0.001], 0, 0.0062, 0.0082 * eye, 10)), head(ellipse([-0.02, 0.001], 0, 0.0062, 0.0082 * eye, 10))]);
          push("hair", [head(BROW_F), head(BROW_F.map(function (q) { return [-q[0], q[1]]; }))], false, { line: 1, w: 0.005 });
          push("skinEdge", [head(NOSE_F)], false, { line: 1, w: 0.0034 });
          push("mouth", [head(SMILE_F)], false, { line: 1, w: 0.0045 });
        }
      }
    }
    if (side) { arm(2, true); leg(2, true); body(); leg(1, false); arm(1, false); }
    else {
      // lying on one side the top leg is painted over the bottom one: it is the one that crosses in front, or lies on top
      const top = Math.abs(Math.sin(f.t * RAD)) < 0.5 && j.H1[1] > j.H2[1] ? 1 : 2;
      leg(3 - top, false); leg(top, false); body(); arm(1, false); arm(2, false);
    }
    return G;
  }

  // ------------------------------------------------------------ colours
  // Each material: fill for near parts, fill for far parts, and (for parts with an edge) a slightly darker edge, near and far.
  // No black outline: the figure is shaped by colour, as in the user's reference picture.
  const EDGE = 0.0032;
  const PAINT = {
    skin: ["#f4c7a3", "#e0aa85", "#d99f79", "#c9906b"], skinShade: ["#e6ad87", "#d39b76"], skinSoft: ["#edbb96", "#d9a37e"], skinEdge: ["#d1946d", "#d1946d"],
    ear: ["#e9b28c", "#e9b28c", "#d1946d", "#d1946d"],
    shirt: ["#7b9bd3", "#6381b8", "#5d7dba", "#4f6ca3"], shirtFlat: ["#7b9bd3", "#6381b8"], shirtShade: ["#6b8bc6", "#6381b8"], trim: ["#4a6cb0", "#4a6cb0"],
    shorts: ["#2c4a84", "#233c6d", "#1f3767", "#192d56"], shortsLight: ["#3a5ea2", "#2c4a84"], waist: ["#1d3462", "#1d3462"],
    shortsFlat: ["#2c4a84", "#233c6d"], bodyFlat: ["#dde2ea", "#c6ccd6"],
    sock: ["#f3f5f8", "#dde1e8", "#b9c0cc", "#a9b1bd"], heel: ["#3a4d80", "#2c3b65"], tread: ["#9aa3b2", "#8a93a2"],
    shoe: ["#27365c", "#1f2b4b", "#18223e", "#141c33"], sole: ["#f6f7f9", "#dfe2e8", "#aab2c0", "#9aa2b0"], toe: ["#ffffff", "#e6e8ec"],
    stripe: ["#ffffff", "#d9dce2"],
    hair: ["#5a2f2e", "#5a2f2e"], ink: ["#2b1f1f", "#2b1f1f"], mouth: ["#b7624d", "#b7624d"],
    body: ["#dde2ea", "#c6ccd6", "#aeb6c3", "#9ea7b5"], bodyEdge: ["#c3cad5", "#b2bac6"], rest: ["#cbd2dc", "#b5bcc8"],
    m1: ["#d93a40", "#b83036"], m2: ["#e2857f", "#cb746f"], // checked against the model's grey: both clear it, and each other
  };
  // Choices for the person's look. The first of each is the default, taken from the user's reference picture.
  const STYLES = {
    skin: ["#f4c7a3", "#e9b68c", "#cf9567", "#a66f46", "#74492f"],
    hair: ["#5a2f2e", "#2a2220", "#8b5a2b", "#d8b46a", "#b3472d", "#a4a4a8"],
    shirt: ["#7b9bd3", "#b9df45", "#ef7d6a", "#eef1f5", "#3d4656", "#9d7bd8", "#3fb68b"],
  };
  function tone(hex, k) {
    const v = [1, 3, 5].map(function (i) { return Math.max(0, Math.min(255, Math.round(parseInt(hex.substr(i, 2), 16) * k))); });
    return "#" + v.map(function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join("");
  }
  /** Set the person's skin, hair and shirt: { skin, hair, shirt } as places in STYLES. Shades and edges follow from each colour. */
  function setStyle(pick) {
    pick = pick || {};
    const skin = STYLES.skin[pick.skin] || STYLES.skin[0], hair = STYLES.hair[pick.hair] || STYLES.hair[0], shirt = STYLES.shirt[pick.shirt] || STYLES.shirt[0];
    PAINT.skin = [skin, tone(skin, 0.91), tone(skin, 0.87), tone(skin, 0.8)];
    PAINT.skinShade = [tone(skin, 0.93), tone(skin, 0.85)];
    PAINT.skinSoft = [tone(skin, 0.965), tone(skin, 0.88)];
    PAINT.skinEdge = [tone(skin, 0.84), tone(skin, 0.84)];
    PAINT.ear = [tone(skin, 0.95), tone(skin, 0.95), tone(skin, 0.84), tone(skin, 0.84)];
    PAINT.mouth = [tone(skin, 0.72), tone(skin, 0.72)];
    PAINT.hair = [hair, hair];
    PAINT.shirt = [shirt, tone(shirt, 0.84), tone(shirt, 0.8), tone(shirt, 0.7)];
    PAINT.shirtFlat = [shirt, tone(shirt, 0.84)];
    PAINT.shirtShade = [tone(shirt, 0.9), tone(shirt, 0.84)];
    PAINT.trim = [tone(shirt, 0.68), tone(shirt, 0.68)];
  }

  /** Paint list for one pose: [{d, fill, stroke, sw, po}], in drawing order. Pass pts to collect every outline point. */
  function bodyOps(j, f, view, ops, pts, opt) {
    parts(j, f, view, opt).forEach(function (g) {
      const c = PAINT[g.m], k = g.far ? 1 : 0;
      if (g.line) { ops.push({ d: g.shapes.map(lineOf).join(""), stroke: c[k], sw: g.w, cap: 1 }); return; }
      if (pts) g.shapes.forEach(function (s) { s.forEach(function (q) { pts.push(q); }); });
      const o = { d: pathOf(g.shapes), fill: c[k] };
      if (c[2]) { o.stroke = c[2 + k]; o.sw = 2 * EDGE; o.po = 1; }
      ops.push(o);
    });
    return ops;
  }

  // ------------------------------------------------------------ props and floor
  const WOOD = "#dcb78b", WOOD_D = "#b98d60", FLOOR_LINE = "#c3cad6", MAT = "#b9d65b", MAT_D = "#9dbb45", SHADOW = "#1c2b47";
  // ------------------------------------------------------------ the gym's equipment (tools/gym_figures.py)
  // A dumbbell, a cable's handle or rope and the cable itself move with the hands that hold them, and a stability ball
  // rolls with the part of the body on it: they are put where the joints of each moment are (placed). The bench, the
  // incline bench, the tower and the bar stand still, as the workbook's furniture does.
  const STEEL = "#97a1b0", STEEL_D = "#6d7787", PAD = "#30353e", PAD_D = "#17191e", IRON = "#3a404b", IRON_D = "#20242b", CHROME = "#c3cad4",
    BALL_C = "#7aa4dc", BALL_D = "#4f7dbd", CABLE = "#2a2e35";
  function isHeld(p) { return p.k === "db" || p.k === "handle" || p.k === "rope" || (p.k === "tower" && !!p.hand) || (p.k === "ball" && !!p.follow); }
  function handPoint(j, hand) { return hand === "W" ? lerpP(j.W1, j.W2, 0.5) : hand === "A" ? lerpP(j.A1, j.A2, 0.5) : j[hand] || j.W1; }
  function gripOf(j, hand, kind, bar, dx, dy) {
    const at = handPoint(j, hand), i = hand === "W2" ? 2 : 1, fore = ang(j["E" + i], j["W" + i]);
    const b = bar == null ? null : bar === "across" ? fore + 90 : bar === "along" ? fore : +bar;
    return { k: kind, x: at[0] + (dx || 0), y: at[1] + (dy || 0), bar: b, fore: fore, placed: true };
  }
  /** The props of a moment, the held ones put where its joints are: { back: drawn behind the body, front: in front of
      it (what the near hand holds), still: the furniture alone, for the body's own drawing }. */
  function placed(props, j) {
    const out = { back: [], front: [], still: [] };
    (props || []).forEach(function (p) {
      if (p.k === "db" || p.k === "handle" || p.k === "rope") (p.hand === "W2" ? out.back : out.front).push(gripOf(j, p.hand, p.k, p.bar, p.dx, p.dy));
      else if (p.k === "tower" && p.hand) {
        const at = handPoint(j, p.hand);
        out.back.push(Object.assign({}, p, { hx: at[0], hy: at[1], placed: true }));
        if (p.grip) out.front.push(gripOf(j, p.hand, p.grip, p.grip === "rope" ? "along" : "across"));
        out.still.push(Object.assign({}, p, { hand: null }));
      }
      else if (p.k === "ball" && p.follow) out.back.push(Object.assign({}, p, { x: j[p.follow[0]][0] + p.follow[1], y: p.r, placed: true }));
      else { out.back.push(p); out.still.push(p); }
    });
    return out;
  }
  /** An incline bench's corners: the seat, the back pad's hinge and top. */
  function inclineGeom(p) {
    const hx = p.side === "left" ? p.x0 : p.x1, d = p.side === "left" ? -1 : 1, a = p.ang * RAD, g = p.gap || 0;
    return { hinge: [hx, p.h], top: [hx + d * Math.cos(a) * (g + p.len), p.h + Math.sin(a) * (g + p.len)], start: [hx + d * Math.cos(a) * g, p.h + Math.sin(a) * g], d: d, a: a };
  }
  function propPoints(p) {
    switch (p.k) {
      case "db": return [[p.x - 0.06, p.y - 0.06], [p.x + 0.06, p.y + 0.06]];
      case "handle": case "rope": return [[p.x - 0.03, p.y - 0.06], [p.x + 0.03, p.y + 0.03]];
      case "tower": return [[p.x - 0.035, 0], [p.x + 0.035, 1.22]].concat(p.hx != null ? [[p.hx, p.hy]] : []);
      case "ball": return p.x == null ? [] : [[p.x - p.r, 0], [p.x + p.r, 2 * p.r]];
      case "bar": return [[p.x - 0.36, p.y - 0.02], [p.x + 0.03, p.y + 0.07], [p.x - 0.36, 0]];
      case "incline": { const g = inclineGeom(p); return [[p.x0, p.h], [p.x1, p.h], g.top, [p.x0, 0], [p.x1, 0]]; }
      case "boxer": return [[p.x - 0.08, 0], [p.x + 0.12, 1.02]];
      case "chair": return [[p.x0, p.y], [p.x1, p.y]].concat(p.back ? [[p.back === "left" ? p.x0 : p.x1, p.y + 0.24]] : []);
      case "table": return [[p.x0, p.y + 0.03], [p.x1, p.y + 0.03]];
      case "wall": return [[p.x, p.h], [p.x + p.side * 0.05, 0]];
      case "block": return [[p.x0, p.h], [p.x1, p.h]];
      case "counter": return [[p.x0, p.y], [p.x1, p.y], [p.x1, 0]];
      case "towel": return [[p.x - p.w / 2, 0], [p.x + p.w / 2, 0]];
      case "door": return [[p.x - 0.03, 1.05], [p.x + 0.03, 0]];
    }
    return [];
  }
  function rect(x0, y0, x1, y1) { return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; }
  /** A box `len` long and `w` across, along direction a (degrees) from its middle c. */
  function bar2(c, a, len, w) {
    const u = [Math.cos(a * RAD) * len / 2, Math.sin(a * RAD) * len / 2], v = [-Math.sin(a * RAD) * w / 2, Math.cos(a * RAD) * w / 2];
    return [[c[0] - u[0] - v[0], c[1] - u[1] - v[1]], [c[0] + u[0] - v[0], c[1] + u[1] - v[1]], [c[0] + u[0] + v[0], c[1] + u[1] + v[1]], [c[0] - u[0] + v[0], c[1] - u[1] + v[1]]];
  }
  function gymOps(p, ops) {
    switch (p.k) {
      case "db": {
        // a hex dumbbell: seen end-on a plate, else its handle with a plate at each end
        if (p.bar == null) { ops.push({ d: pathOf([disc([p.x, p.y], 0.034, 6)]), fill: IRON, stroke: IRON_D, sw: 0.005, po: 1 }); ops.push({ d: pathOf([disc([p.x, p.y], 0.009, 10)]), fill: CHROME }); break; }
        const u = [Math.cos(p.bar * RAD), Math.sin(p.bar * RAD)];
        ops.push({ d: pathOf([bar2([p.x, p.y], p.bar, 0.11, 0.016)]), fill: CHROME, stroke: STEEL_D, sw: 0.003, po: 1 });
        [-1, 1].forEach(function (sg) { ops.push({ d: pathOf([bar2([p.x + u[0] * 0.062 * sg, p.y + u[1] * 0.062 * sg], p.bar, 0.034, 0.066)]), fill: IRON, stroke: IRON_D, sw: 0.004, po: 1 }); });
        break;
      }
      case "handle": ops.push({ d: pathOf([bar2([p.x, p.y], p.bar == null ? p.fore + 90 : p.bar, 0.07, 0.018)]), fill: "#3d434e", stroke: IRON_D, sw: 0.003, po: 1 }); break;
      case "rope": {
        const a = (p.bar == null ? p.fore : p.bar) * RAD, c = [p.x, p.y];
        [[0.015, 1], [-0.015, 1]].forEach(function (o) { ops.push({ d: lineOf([[c[0] - Math.sin(a) * o[0], c[1] + Math.cos(a) * o[0]], [c[0] + Math.cos(a) * 0.06 - Math.sin(a) * o[0], c[1] + Math.sin(a) * 0.06 + Math.cos(a) * o[0]]]), stroke: "#2f3a4d", sw: 0.014, cap: 1 }); });
        break;
      }
      case "tower": {
        // the cable tower's upright, its pulley, and the cable from the pulley to the hand
        const px = p.x + (p.side || 1) * 0.03;
        ops.push({ d: pathOf([roundRect(p.x - 0.03, 0, p.x + 0.03, 1.22, 0.008)]), fill: STEEL, stroke: STEEL_D, sw: 0.004, po: 1 });
        ops.push({ d: pathOf([rect(p.x - 0.07, 0, p.x + 0.07, 0.025)]), fill: STEEL_D });
        if (p.hx != null) ops.push({ d: lineOf([[px, p.py], [p.hx, p.hy]]), stroke: CABLE, sw: 0.006, cap: 1 });
        ops.push({ d: pathOf([disc([px, p.py], 0.026, 14)]), fill: IRON, stroke: IRON_D, sw: 0.004, po: 1 });
        ops.push({ d: pathOf([disc([px, p.py], 0.008, 8)]), fill: CHROME });
        break;
      }
      case "ball":
        ops.push({ d: pathOf([disc([p.x, p.y], p.r, 36)]), fill: BALL_C, stroke: BALL_D, sw: 0.005, po: 1 });
        ops.push({ d: pathOf([ellipse([p.x, p.y], 0, p.r * 0.98, p.r * 0.32, 24)]), stroke: BALL_D, sw: 0.003 });
        break;
      case "bar":
        // on top of the tower: its beam out over the person, the bar across the end of it (seen end-on)
        ops.push({ d: pathOf([roundRect(p.x - 0.39, 0, p.x - 0.33, p.y + 0.07, 0.008)]), fill: STEEL, stroke: STEEL_D, sw: 0.004, po: 1 });
        ops.push({ d: pathOf([roundRect(p.x - 0.39, p.y + 0.03, p.x + 0.02, p.y + 0.07, 0.008)]), fill: STEEL, stroke: STEEL_D, sw: 0.004, po: 1 });
        ops.push({ d: pathOf([disc([p.x, p.y], 0.017, 16)]), fill: CHROME, stroke: STEEL_D, sw: 0.004, po: 1 });
        break;
      case "boxer":
        // the boxing trainer: a stand on its base, its head and screen on top, red pads facing the person
        ops.push({ d: pathOf([rect(p.x - 0.09, 0, p.x + 0.13, 0.022)]), fill: IRON_D });
        ops.push({ d: pathOf([roundRect(p.x, 0.02, p.x + 0.06, 0.94, 0.01)]), fill: IRON, stroke: IRON_D, sw: 0.004, po: 1 });
        ops.push({ d: pathOf([roundRect(p.x - 0.02, 0.9, p.x + 0.09, 1.02, 0.016)]), fill: IRON, stroke: IRON_D, sw: 0.004, po: 1 });
        ops.push({ d: pathOf([roundRect(p.x - 0.012, 0.93, p.x + 0.004, 0.99, 0.004)]), fill: "#6fb4e8" });
        [0.78, 0.66, 0.54].forEach(function (y) { ops.push({ d: pathOf([roundRect(p.x - 0.06, y - 0.045, p.x + 0.008, y + 0.045, 0.02)]), fill: "#d9534f", stroke: "#a93734", sw: 0.004, po: 1 }); });
        break;
      case "incline": {
        // the seat on its legs, and the back pad raised from the seat's end on a strut: its top is the surface lain on
        const g = inclineGeom(p), th = g.d < 0 ? 180 - p.ang : p.ang, n = [g.d < 0 ? Math.sin(g.a) : -Math.sin(g.a), Math.cos(g.a)];
        const mid = [(g.start[0] + g.top[0]) / 2 - n[0] * 0.015, (g.start[1] + g.top[1]) / 2 - n[1] * 0.015];
        ops.push({ d: lineOf([[p.x0 + 0.03, p.h - 0.03], [p.x0 + 0.03, 0.009]]) + lineOf([[p.x1 - 0.03, p.h - 0.03], [p.x1 - 0.03, 0.009]]) +
          lineOf([[mid[0], mid[1] - 0.01], [g.hinge[0] + g.d * 0.02, 0.009]]), stroke: STEEL_D, sw: 0.02, cap: 1 });
        ops.push({ d: pathOf([roundRect(p.x0, p.h - 0.03, p.x1, p.h, 0.012)]), fill: PAD, stroke: PAD_D, sw: 0.005, po: 1 });
        ops.push({ d: pathOf([bar2(mid, th, p.len, 0.03)]), fill: PAD, stroke: PAD_D, sw: 0.005, po: 1 });
        break;
      }
    }
    return ops;
  }
  function propOps(p, ops) {
    if (/^(db|handle|rope|tower|ball|bar|incline|boxer)$/.test(p.k)) return gymOps(p, ops);
    switch (p.k) {
      case "chair": {
        const legs = [[[p.x0 + 0.015, p.y - 0.02], [p.x0 + 0.015, 0.008]], [[p.x1 - 0.015, p.y - 0.02], [p.x1 - 0.015, 0.008]]];
        if (p.back) { const bx = p.back === "left" ? p.x0 + 0.015 : p.x1 - 0.015; legs.push([[bx, p.y], [bx, p.y + 0.24]]); }
        ops.push({ d: legs.map(lineOf).join(""), stroke: WOOD_D, sw: 0.02, cap: 1 });
        ops.push({ d: pathOf([roundRect(p.x0 - 0.004, p.y - 0.022, p.x1 + 0.004, p.y, 0.008)]), fill: WOOD, stroke: WOOD_D, sw: 0.005, po: 1 });
        break;
      }
      case "table":
        ops.push({ d: lineOf([[p.x0 + 0.02, p.y], [p.x0 + 0.02, 0.009]]) + lineOf([[p.x1 - 0.02, p.y], [p.x1 - 0.02, 0.009]]), stroke: WOOD_D, sw: 0.022, cap: 1 });
        ops.push({ d: pathOf([roundRect(p.x0 - 0.006, p.y, p.x1 + 0.006, p.y + 0.03, 0.008)]), fill: WOOD, stroke: WOOD_D, sw: 0.005, po: 1 });
        break;
      case "wall":
        ops.push({ d: pathOf([rect(Math.min(p.x, p.x + p.side * 0.05), 0, Math.max(p.x, p.x + p.side * 0.05), p.h)]), fill: "#d5dbe5" });
        ops.push({ d: lineOf([[p.x, 0], [p.x, p.h]]), stroke: "#a9b2c1", sw: 0.006 });
        break;
      case "block":
        if (p.gap) ops.push({ d: lineOf([[p.x0 + 0.02, p.gap], [p.x0 + 0.02, 0.009]]) + lineOf([[p.x1 - 0.02, p.gap], [p.x1 - 0.02, 0.009]]), stroke: p.gym ? STEEL_D : WOOD_D, sw: 0.022, cap: 1 });
        ops.push({ d: pathOf([roundRect(p.x0, p.gap || 0, p.x1, p.h, 0.012)]), fill: p.gym ? PAD : WOOD, stroke: p.gym ? PAD_D : WOOD_D, sw: 0.006, po: 1 });
        break;
      case "counter": {
        // a kitchen counter seen from its end: the cabinet stands back under the worktop, which overhangs towards the room
        const base = p.x0 + p.over, mid = (base + p.x1) / 2;
        ops.push({ d: pathOf([rect(base + 0.014, 0, p.x1 - 0.004, 0.032)]), fill: WOOD_D });
        ops.push({ d: pathOf([roundRect(base, 0.028, p.x1, p.y - 0.03, 0.006)]), fill: "#ead9be", stroke: WOOD_D, sw: 0.005, po: 1 });
        ops.push({ d: lineOf([[mid, 0.045], [mid, p.y - 0.045]]), stroke: WOOD_D, sw: 0.004 });
        ops.push({ d: pathOf([roundRect(p.x0, p.y - 0.034, p.x1 + 0.012, p.y, 0.008)]), fill: WOOD, stroke: WOOD_D, sw: 0.005, po: 1 });
        break;
      }
      case "towel": ops.push({ d: pathOf([roundRect(p.x - p.w / 2, 0, p.x + p.w / 2, 0.016, 0.006)]), fill: "#ef7d6a", stroke: "#cf5f4e", sw: 0.004, po: 1 }); break;
      case "door": ops.push({ d: pathOf([rect(p.x - 0.03, 0, p.x + 0.03, 1.05)]), fill: WOOD, stroke: WOOD_D, sw: 0.006, po: 1 }); break;
    }
    return ops;
  }
  function arrowOps(pts, ops) {
    const a = pts[pts.length - 2], b = pts[pts.length - 1], t = Math.atan2(b[1] - a[1], b[0] - a[0]), L = 0.045;
    const head = [[b[0] - L * Math.cos(t - 0.45), b[1] - L * Math.sin(t - 0.45)], b, [b[0] - L * Math.cos(t + 0.45), b[1] - L * Math.sin(t + 0.45)]];
    ops.push({ d: lineOf(pts), stroke: "#3c4a63", sw: 0.011, cap: 1 });
    ops.push({ d: pathOf([head]), fill: "#3c4a63", stroke: "#3c4a63", sw: 0.006 });
  }
  /** Does someone in this position lie, kneel or put their hands on the floor? Then they get a mat. */
  function onFloor(j) {
    function low(keys, y) { return keys.some(function (k) { return j[k][1] < y; }); }
    return low(["H", "S", "C"], 0.09) || low(["E1", "E2", "W1", "W2"], 0.065) || low(["K1", "K2"], 0.06);
  }
  /** Whether an exercise's picture has a floor line that things stand and lie on. Not when it is drawn from above (the
      floor is then the whole picture), nor from above and in front (GROUND type "plane": the floor is a surface, and what
      is nearer the viewer rests on it lower down the picture). */
  function floorLine(key) { return !!EX[key] && !!EX[key].ground && !EX[key].plane; }
  /** Floor line and exercise mat for a view from x0 to x1. mat: [from, to] along the floor, or for a view from above [x0, y0, x1, y1]. */
  function floorOps(e, x0, x1, mat, ops) {
    if (!e.ground || (mat && mat.length === 4)) { if (mat) ops.push({ d: pathOf([roundRect(mat[0], mat[1], mat[2], mat[3], 0.03)]), fill: MAT, stroke: MAT_D, sw: 0.006, po: 1 }); return ops; }
    ops.push({ d: lineOf([[x0, 0], [x1, 0]]), stroke: FLOOR_LINE, sw: 0.004 });
    if (mat) ops.push({ d: pathOf([roundRect(mat[0], -0.015, mat[1], 0, 0.006)]), fill: MAT, stroke: MAT_D, sw: 0.004, po: 1 });
    return ops;
  }
  /** Where a mat goes for these positions (all the ones an exercise passes through): under the whole body
      whenever it is down on the floor. None for standing work, or under a table. */
  function matFor(e, list, props, key) {
    if (e.ground && key && GROUND[key] && GROUND[key].type === "plane") {
      // seen from a little above: the mat is a surface that runs from behind the body to in front of the knees and the
      // hand, which are nearer the viewer than the trunk and so lower in the picture
      const xs = [], ys = [];
      list.forEach(function (j) { Object.keys(j).forEach(function (k) { xs.push(j[k][0]); ys.push(j[k][1] - (k.charAt(0) === "W" ? 0.1 : 0.04)); }); });      // a hand reaches on past its wrist
      return [Math.min.apply(null, xs) - 0.07, Math.min.apply(null, ys) - 0.04, Math.max.apply(null, xs) + 0.07, 0.085];
    }
    if (!e.ground) {
      const j = list[0], xs = Object.keys(j).map(function (k) { return j[k][0]; });
      return [Math.min.apply(null, xs) - 0.05, j.H[1] - 0.2, j.C[0] + 0.11, j.H[1] + 0.2];
    }
    if ((props || []).some(function (p) { return p.k === "table"; })) return null;
    const xs = [];
    list.filter(onFloor).forEach(function (j) { Object.keys(j).forEach(function (k) { xs.push(j[k][0]); }); });
    return xs.length ? [Math.min.apply(null, xs) - 0.09, Math.max.apply(null, xs) + 0.09] : null;
  }
  /** Soft shadow under whatever is near the floor. */
  function shadowOp(j) {
    const xs = [];
    Object.keys(j).forEach(function (k) { if (j[k][1] < 0.1) xs.push(j[k][0]); });
    let x0, x1, grow = 0.06;
    if (xs.length) { x0 = Math.min.apply(null, xs); x1 = Math.max.apply(null, xs); }
    else { x0 = Math.min(j.A1[0], j.A2[0]); x1 = Math.max(j.A1[0], j.A2[0]); grow = 0.02; }
    return { d: pathOf([ellipse([(x0 + x1) / 2, -0.004], 0, (x1 - x0) / 2 + grow, 0.011, 20)]), fill: SHADOW, op: 0.14 };
  }

  // ------------------------------------------------------------ SVG output
  function n(v) { return Math.round(v * U); }
  function turnOf(pts) {
    let s = 0;
    for (let i = 0, k = pts.length - 1; i < pts.length; k = i++) s += (pts[k][0] - pts[i][0]) * (pts[k][1] + pts[i][1]);
    return s;
  }
  /** Closed shapes as one path. Every shape is wound the same way, so overlapping shapes join instead of cutting holes. */
  function pathOf(polys) {
    let d = "";
    polys.forEach(function (pts) {
      const N = pts.length, rev = turnOf(pts) < 0;
      for (let i = 0; i < N; i++) { const q = pts[rev ? N - 1 - i : i]; d += (i ? "L" : "M") + n(q[0]) + " " + n(-q[1]); }
      d += "Z";
    });
    return d;
  }
  function lineOf(pts) {
    let d = "M" + n(pts[0][0]) + " " + n(-pts[0][1]);
    for (let i = 1; i < pts.length; i++) d += "L" + n(pts[i][0]) + " " + n(-pts[i][1]);
    return d;
  }
  function opAttrs(o) {
    let a = 'd="' + o.d + '" fill="' + (o.fill || "none") + '"';
    if (o.stroke) a += ' stroke="' + o.stroke + '" stroke-width="' + n(o.sw) + '" stroke-linejoin="round"' + (o.cap ? ' stroke-linecap="round"' : "") + (o.po ? ' paint-order="stroke"' : "");
    if (o.op != null) a += ' opacity="' + o.op + '"';
    return a;
  }
  function opsSvg(ops) { return ops.map(function (o) { return "<path " + opAttrs(o) + "/>"; }).join(""); }

  /** What the painter needs to know about an exercise: which look, which muscles it works, what the hands may rest on. */
  function optFor(key, look, props) {
    const info = root.WORKBOOK && root.WORKBOOK.exercises && root.WORKBOOK.exercises[key];
    return { look: look === "muscles" && info ? "muscles" : "person", prim: info ? info.prim : [], sec: info ? info.sec : [], props: props || [], mview: MUSCLE_VIEW[key],
      above: !!EX[key] && !floorLine(key), upside: !!(EX[key] && EX[key].plane),
      fist: !!(MOTION[key] && MOTION[key].fist) };
  }
  function boxOf(pts, e) {
    const xs = pts.map(function (q) { return q[0]; }), ys = pts.map(function (q) { return q[1]; });
    // a picture with a floor line ends at the floor; one drawn from above, or from above and in front, shows all of its mat
    return [Math.min.apply(null, xs) - 0.03, e.ground && !e.plane ? 0 : Math.min.apply(null, ys) - 0.03, Math.max.apply(null, xs) + 0.03, Math.max.apply(null, ys) + 0.03];
  }
  function matPoints(e, mat) { return !mat ? [] : mat.length === 4 ? [[mat[0], mat[1]], [mat[2], mat[3]]] : [[mat[0], 0], [mat[1], 0]]; }
  function svgOpen(b, cls) {
    return '<svg class="fig' + (cls ? " " + cls : "") + '" viewBox="' + vbOf(b).join(" ") + '" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">';
  }
  /** One of the workbook's poses as a still picture, cropped to the figure. o.look: "person" or "muscles".
      o.plain: no floor, mat or shadow (for small pictures in lists). */
  function still(key, fi, o) {
    const e = EX[key];
    if (!e) return "";
    o = o || {};
    const f = framesOf(key)[fi || 0], j = solve(f, e.view), pts = [[0, 0]], body = [], ops = [], pl = placed(f.props, j), front = [];
    pl.back.concat(pl.front).forEach(function (p) { propPoints(p).forEach(function (q) { pts.push(q); }); });
    bodyOps(j, f, e.view, body, pts, optFor(key, o.look, pl.still));
    const mat = o.plain ? null : matFor(e, [j], pl.still, key);
    matPoints(e, mat).forEach(function (q) { pts.push(q); });
    const b = boxOf(pts, e);
    if (!o.plain) { floorOps(e, b[0], b[2], mat, ops); if (e.ground && !(mat && mat.length === 4)) ops.push(shadowOp(j)); }
    pl.back.forEach(function (p) { propOps(p, ops); });
    pl.front.forEach(function (p) { propOps(p, front); });
    return svgOpen(b) + opsSvg(ops.concat(body, front)) + "</svg>";
  }

  // ------------------------------------------------------------ motion between poses
  // Angles are blended joint by joint (each limb relative to the one it hangs from), never positions,
  // so limbs keep their length. Points that stay planted (feet on the floor, hands on a table) are held still,
  // and a hand or foot that moves to a new spot on the floor is lifted on the way.
  function toRel(f) {
    return {
      t: f.t, hr: f.h - f.t, bend: f.bend, a1s: armScale(f, 1), a2s: armScale(f, 2), ls1: legScale(f, 1), ls2: legScale(f, 2), sx: f.sx || [0, 0],
      a1: [f.a1[0] - f.t, f.a1[1] - f.a1[0]], a2: [f.a2[0] - f.t, f.a2[1] - f.a2[0]],
      l1: [f.l1[0] - f.t, f.l1[1] - f.l1[0], f.l1[2] - f.l1[1]], l2: [f.l2[0] - f.t, f.l2[1] - f.l2[0], f.l2[2] - f.l2[1]],
    };
  }
  function blendRel(a, b, u, turn, side) {
    function A(x, y, k) { const d = wrap(y - x); return x + (turn && turn[k] ? d - 360 * Math.sign(d) : d) * u; }
    // Seen from the side, an upper arm goes between two places the way a shoulder can: forwards and up over the head,
    // back only as far as about 65 degrees behind the body. So an arm raised overhead is never swung there backwards.
    function Sh(x, y, k) {
      if (!side || (turn && turn[k])) return A(x, y, k);
      const n = function (r) { const p = wrap(r - 180); return p < -65 ? p + 360 : p; };
      return lerp(n(x), n(y), u) + 180;
    }
    return {
      t: A(a.t, b.t, "t"), hr: A(a.hr, b.hr, "hr"), bend: lerp(a.bend, b.bend, u), a1s: lerpP(a.a1s, b.a1s, u), a2s: lerpP(a.a2s, b.a2s, u), ls1: lerpP(a.ls1, b.ls1, u), ls2: lerpP(a.ls2, b.ls2, u), sx: lerpP(a.sx, b.sx, u),
      a1: [Sh(a.a1[0], b.a1[0], "a1"), A(a.a1[1], b.a1[1], "e1")], a2: [Sh(a.a2[0], b.a2[0], "a2"), A(a.a2[1], b.a2[1], "e2")],
      l1: [A(a.l1[0], b.l1[0], "l1"), A(a.l1[1], b.l1[1], "k1"), A(a.l1[2], b.l1[2], "f1")],
      l2: [A(a.l2[0], b.l2[0], "l2"), A(a.l2[1], b.l2[1], "k2"), A(a.l2[2], b.l2[2], "f2")],
    };
  }
  function fromRel(r, rootPt) {
    const f = { t: r.t, h: r.t + r.hr, bend: r.bend, a1s: r.a1s, a2s: r.a2s, th1: r.ls1[0], sh1: r.ls1[1], th2: r.ls2[0], sh2: r.ls2[1], root: rootPt };
    if (r.sx[0] || r.sx[1]) f.sx = r.sx;
    [1, 2].forEach(function (i) {
      const a = r["a" + i], l = r["l" + i], ua = r.t + a[0], th = r.t + l[0], sh = th + l[1];
      f["a" + i] = [ua, ua + a[1]];
      f["l" + i] = [th, sh, sh + l[2]];
    });
    return f;
  }
  const ENDS = { W1: ["S1", "E1", "ua", "fa", 1], W2: ["S2", "E2", "ua", "fa", 2], A1: ["H1", "K1", "th", "sh", 1], A2: ["H2", "K2", "th", "sh", 2] };
  /** Two-bone reach: move the elbow or knee so the hand or ankle lands on target, bending the same way as before. */
  function bendOf(j, end) {
    const c = ENDS[end], R = j[c[0]], M = j[c[1]], P = j[end];
    return (M[0] - R[0]) * (P[1] - R[1]) - (M[1] - R[1]) * (P[0] - R[0]);
  }
  function reach(j, end, target, scale, side) {
    const k = typeof scale === "number" ? [scale, scale] : scale, c = ENDS[end], R = j[c[0]], L1 = SEG[c[2]] * k[0], L2 = SEG[c[3]] * k[1];
    side = side || (bendOf(j, end) >= 0 ? 1 : -1);
    const base = ang(R, target), d = Math.min(L1 + L2 - 1e-6, Math.max(Math.abs(L1 - L2) + 1e-6, dist(R, target)));
    const al = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)))) / RAD;
    const mid = add(R, base - side * al, L1); // a positive bend has the end anticlockwise of the middle joint
    j[c[1]] = mid;
    j[end] = add(mid, ang(mid, add(R, base, d)), L2);
  }

  // How close to the floor each kind of joint is when the body rests on it there.
  const FLOOR = { B: 0.02, L: 0.02, T: 0.05, A: 0.08, W: 0.06, K: 0.07, E: 0.06, H: 0.1, S: 0.1, C: 0.1 };
  const PLANTED = 0.06;      // a resting hip, shoulder or head that moves less than this between two poses stays put
  const PLANTED_END = 0.13;  // the same for hands, feet and knees, which the workbook's drawings place less exactly
  // A foot is planted by its ball (B) or its heel (L), not its toe joint: those are the points it turns about when the
  // heel or the toes lift.
  const JOINTS = ["B1", "B2", "L1", "L2", "A1", "A2", "W1", "W2", "K1", "K2", "E1", "E2", "H", "H1", "H2", "S", "S1", "S2", "C"];
  const CHAIN = { B1: "A1", L1: "A1", T1: "A1", A1: "A1", K1: "A1", B2: "A2", L2: "A2", T2: "A2", A2: "A2", K2: "A2", W1: "W1", E1: "W1", W2: "W2", E2: "W2" };
  const TRUNK = { H: 1, H1: 1, H2: 1, S: 1, S1: 1, S2: 1 };

  function propRects(p) {
    switch (p.k) {
      case "chair": return [[p.x0, p.y - 0.02, p.x1, p.y]].concat(p.back ? [[p.back === "left" ? p.x0 : p.x1 - 0.03, p.y, p.back === "left" ? p.x0 + 0.03 : p.x1, p.y + 0.24]] : []);
      case "table": return [[p.x0, p.y, p.x1, p.y + 0.03]];
      case "wall": return [[p.x - 0.012, 0, p.x + 0.012, p.h]];
      case "block": return [[p.x0, p.gap || 0, p.x1, p.h]];
      case "counter": return [[p.x0, p.y - 0.034, p.x1, p.y], [p.x0 + p.over, 0, p.x1, p.y - 0.034]];      // the worktop, and the cabinet under it
      case "towel": return [[p.x - p.w / 2, 0, p.x + p.w / 2, 0.018]];
      case "door": return [[p.x - 0.03, 0, p.x + 0.03, 1.05]];
      case "tower": return p.x == null ? [] : [[p.x - 0.03, 0, p.x + 0.03, 1.22]];
      case "bar": return [[p.x - 0.02, p.y - 0.02, p.x + 0.02, p.y + 0.02]];
      case "boxer": return [[p.x - 0.06, 0, p.x + 0.06, 1.02]];
      case "incline": {
        // the seat, and the back pad as a few boxes along its slope
        const g = inclineGeom(p), out = [[p.x0, p.h - 0.03, p.x1, p.h]];
        for (let k = 0; k < 4; k++) { const u = (k + 0.5) / 4, q = [g.start[0] + (g.top[0] - g.start[0]) * u, g.start[1] + (g.top[1] - g.start[1]) * u]; out.push([q[0] - 0.04, q[1] - 0.03, q[0] + 0.04, q[1] + 0.005]); }
        return out;
      }
    }
    return [];
  }
  function toRect(q, r) {
    const dx = Math.max(r[0] - q[0], 0, q[0] - r[2]), dy = Math.max(r[1] - q[1], 0, q[1] - r[3]);
    return Math.hypot(dx, dy);
  }
  /** Is this joint resting on the floor or on a prop? */
  function rests(j, k, props) {
    if (j[k][1] < FLOOR[k.charAt(0)]) return true;
    return props.some(function (p) { return propRects(p).some(function (r) { return toRect(j[k], r) < 0.05; }); });
  }
  function shifted(j, dx) { const o = {}; Object.keys(j).forEach(function (k) { o[k] = [j[k][0] + dx, j[k][1]]; }); return o; }
  function shiftProp(p, dx) {
    const o = Object.assign({}, p);
    ["x", "x0", "x1"].forEach(function (k) { if (o[k] != null) o[k] += dx; });
    return o;
  }
  /** Sideways shift that lines pose b up with pose a: props in the same place, resting points as close as they can be. */
  function lineUp(a, b, above) {
    const keys = JOINTS.filter(function (k) { return above || (rests(a.j, k, a.props) && rests(b.j, k, b.props)); });
    const shifts = keys.map(function (k) { return a.j[k][0] - b.j[k][0]; });
    a.props.forEach(function (p, i) { if (b.props[i]) shifts.push(propPoints(p)[0][0] - propPoints(b.props[i])[0][0]); });
    if (!shifts.length) return (a.j.A1[0] + a.j.A2[0]) / 2 - (b.j.A1[0] + b.j.A2[0]) / 2;
    // How much a resting point says about where the body stays. A foot that is flat in both poses says a lot (ball,
    // heel and ankle all rest); one that goes from flat to its toes says little, since that is a foot about to move:
    // from a crouch to a plank it is the hands that stay and the feet that jump back.
    const weight = {};
    keys.forEach(function (k) {
      const c = k.charAt(0), i = k.charAt(1);
      // and where the trunk itself rests on the floor in both poses, that is what stays (a body rolls on its hip; its hands move)
      weight[k] = TRUNK[k] ? 4 : c === "B" || c === "L" || c === "A" ? ["B", "L", "A"].filter(function (q) { return keys.indexOf(q + i) >= 0; }).length / 3 : 1;
    });
    let best = shifts[0], bestCost = Infinity;
    shifts.forEach(function (s) {
      let cost = 0;
      keys.forEach(function (k) { cost += weight[k] * Math.abs(a.j[k][0] - b.j[k][0] - s); });
      a.props.forEach(function (p, i) {
        if (!b.props[i]) return;
        const pa = propPoints(p), pb = propPoints(b.props[i]);
        pa.forEach(function (q, n) { cost += 4 * Math.abs(q[0] - pb[n][0] - s); });
      });
      if (cost < bestCost - 1e-9) { bestCost = cost; best = s; }
    });
    return best;
  }

  // How each exercise moves. Default: from the first pose to the last and back, one rep per cycle.
  //   seq   poses to visit in order (the cycle returns to the first)
  //   hold  share of each step spent still before moving on (default 0.24)
  //   still index of one pose to show without moving (a hold, or a pair that is not a movement)
  //   swap  show each pose in turn, fading between them, for pairs that are versions of a position
  //   reps  reps per cycle (2 when the poses swap sides)
  //   turn  {stepIndex: {angleName: true}} to go the long way round
  //   base  which step's places count when poses disagree (default 0); props are drawn as in that pose
  //   pivot how a pose is turned to reach its planted points: tilt the whole body about the anchor (default),
  //         "knee" (shins stay), "torso" (legs stay) or "legs" (only the legs swing)
  //   free  joints never held in place
  //   plant joints held in place whenever they rest on something, however far apart the poses put them
  //   pin   joints held in place although they rest on nothing (a foot that lies on the other foot)
  //   tilt  most degrees a pose may be tilted to reach its planted points (default 20)
  //   keep  "H": the hips stay in one place (for drawings from above where only the arms move); "Hx": only sideways
  //   hop   how high the body rises between two poses when nothing is planted (a jump)
  //   mirror adds each pose done on the other side, numbered after the workbook's (2 and 3 for a pair)
  //   fix   {poseIndex: {angles..., ground: joint}} corrects a workbook pose that does not join up with the others
  //   pace  seconds per rep for moves with a natural speed (jumping, running); others follow the person's own pace
  //   cycle the move is one flowing stride (a gait in GAITS) instead of poses to move between
  //   fist  hands loosely closed, as a runner's are
  //   slide a foot that moves between poses slides along the floor (on a towel) instead of stepping
  //   pike  {stepIndex: degrees} the hips lift this much on the way through a step, as when the feet jump back or in
  const CALF_WALL = [{ k: "wall", x: 0.36, h: 1.05, side: 1, at: [["W1", 0.03]] }, { k: "block", x0: 0.0395, x1: 0.3695, h: 0.07, at: [["T1", -0.03], ["T1", 0.3]] }];
  const MOTION = {
    plank: { still: 0 },
    // A knee only bends back. Seen from the front, lower legs bent straight back behind the knees point away from the
    // viewer and are hidden by the knees themselves, so the legs are drawn as far as the knees (the workbook folds the
    // lower legs up the page, which reads as knees bent sideways). The top knee rests on the bottom one, and the top
    // hand is on the hip.
    knee_side_plank: { fix: { 0: { a1: [182, 231], l1: [214, 182, 182], l2: [204, 182, 182], sh1: 0, sh2: 0 } } },
    side_plank: { fix: { 0: { a1: [174, 223], l1: [200.5, 200.5, 110.5] } } },
    side_plank_dip: { fix: { 0: { a1: [174, 223], l1: [200.5, 200.5, 110.5] }, 1: { a1: [174, 223], l1: [200.5, 200.5, 110.5] } } },
    copenhagen: { fix: { 0: { a1: [163, 212] }, 1: { a1: [163, 212] } } }, copenhagen_long: { fix: { 0: { a1: [162, 211] }, 1: { a1: [162, 211] } } },
    // lying on the side the top leg rests on the bottom one before it lifts
    // and the bottom arm is stretched out along the floor under the head (the workbook folds it up beside the head)
    side_leg_raise: { fix: { 0: { a2: [-3, -1], l1: [184.5, 184.5, 184.5] }, 1: { a2: [-3, -1] } } },
    // The top leg crosses over in front, its foot planted in front of the bottom knee: the knee points at the ceiling, so
    // from the front the thigh rises from the hip to the knee and the lower leg comes straight down to the floor, in
    // front of the bottom leg (worked out in three dimensions; the workbook has the foot back by the hips).
    adductor_lift: { fix: { 0: { a2: [-3, -1], l1: [148.5, 262.4, 262.4], th1: 0.905, sh1: 0.95 }, 1: { a2: [-3, -1], l1: [148.5, 262.4, 262.4], th1: 0.905, sh1: 0.95 } } },
    // The clamshell is worked out in three dimensions and drawn as seen from above and in front (50 degrees up), because from
    // straight in front its knees, which point at the viewer, cannot be seen to bend. Lying on the side: hips bent 45
    // degrees, knees 90, the top knee on the bottom knee and the top foot on the bottom foot. Opening, the top leg turns
    // as one piece about the line from its hip to its ankle (35 degrees): the knee keeps its right angle, the foot stays
    // where it is, and only the hip turns. Seen from above, both knees bend the natural way at every moment, towards
    // the viewer and down the picture; the top knee lifts off the bottom one and its bend looks shallower as it rises.
    // l: where the thigh and lower leg point in the picture; th, sh: how long they look (worked out by tools/clamshell_view.js).
    // The top hand rests on the mat in front of the chest, the elbow a little bent.
    clamshell: { pin: ["A1"], fix: {
      0: { a1: [-84, -100], a1s: [0.8, 0.86], a2: [-3, -1], l1: [227.8, 146.5, 146.5], th1: 1.026, sh1: 0.869, l2: [213.9, 143.3, 143.3], th2: 0.852, sh2: 0.881 },
      1: { a1: [-84, -100], a1s: [0.8, 0.86], a2: [-3, -1], l1: [210.2, 166, 166], th1: 0.897, sh1: 0.655, l2: [213.9, 143.3, 143.3], th2: 0.852, sh2: 0.881 } } },
    // the bottom arm lies on the floor past the head, then props the body on its forearm as the trunk and legs lift
    side_jackknife: { fix: { 0: { a2: [22, -38], l1: [184.5, 184.5, 184.5] }, 1: { a2: [-48, 2] } } },
    // A hip hinge: the hips go back as the trunk comes forward, shins upright, so the weight stays over the feet
    // (the workbook keeps the hips over the ankles, which would tip a person onto their face).
    // Hands behind the head, here and in the two below: the elbows point out to the sides, towards the viewer, so the arms
    // show short, forwards and up from the shoulder with the forearm back to the head (the workbook swings them up
    // behind the back, past where a shoulder goes).
    good_morning: { fix: { 0: { a1: [72, 150], a2: [72, 150], a1s: 0.6, a2s: 0.6 },
      1: { a1: [0, 78], a2: [0, 78], a1s: 0.6, a2s: 0.6, l1: [-66, -90, 0], l2: [-66, -90, 0] } } },
    thoracic_ext: { fix: { 0: { a1: [72, 150], a2: [72, 150], a1s: 0.6, a2s: 0.6 }, 1: { a1: [98, 176], a2: [98, 176], a1s: 0.6, a2s: 0.6 } } },
    back_ext: { fix: { 0: { a1: [8, 40], a2: [8, 40], a1s: 0.5, a2s: 0.5 }, 1: { a1: [30, 62], a2: [30, 62], a1s: 0.5, a2s: 0.5 } } },
    // On the edge of a step the weight is over the balls of the feet, so the body leans a little forward from the ankles
    // (upright over the ankles, with the heels hanging, a person falls off backwards).
    // "Hold a wall": both hands reach forward to it at about the height of the shoulders, the elbows a little soft
    calf_raise: { fix: { 0: { t: 84, h: 85, a1: [-14, 4], a2: [-14, 4], l1: [-96, -96, 22], l2: [-96, -96, 22], props: CALF_WALL },
      1: { t: 84, h: 85, a1: [-14, 4], a2: [-14, 4], l1: [-96, -96, -52], l2: [-96, -96, -52], props: CALF_WALL } } },
    sl_calf_raise: { fix: { 0: { t: 84, h: 85, a1: [-1, -1], a2: [-86, -86], l1: [-96, -96, 22], l2: [-98, 154, 154] },
      1: { t: 84, h: 85, a1: [-1, -1], a2: [-86, -86], l1: [-96, -96, -52], l2: [-98, 154, 154] } } },
    // the back leg is straight (the workbook's bends backwards at the knee)
    // and the arm on the frame is out to the side, so its upper arm points at the viewer and shows short
    // (the forearm stays where it is on the frame as the body steps through: the elbow opens, the body is not tilted back)
    doorway_pec: { fix: { 0: { a1s: [0.45, 1] }, 1: { a1s: [0.45, 1], l2: [-106, -106, -16] } }, lean: { 1: -3 } },
    // feet flat on the wall with the toes towards the floor (the workbook has them heel-down, soles away from the wall)
    wall_handstand: { swap: true, fix: { 0: { l1: [180, 180, -90], l2: [180, 180, -90],
      props: [{ k: "wall", x: 0, h: 1.05, side: -1, at: [["A1", -0.05]] }] } } },                  // the wall is where the soles are
    // the legs hang free; at the bottom the feet go further back so the weight stays over the hands
    // The counters of an inside corner are beside the body and ahead of it, with open floor behind. So the far counter is
    // drawn from under the hands forwards, its cabinet set back under the worktop, and the body hangs in front of it with
    // nothing in the way of the legs (the workbook drew a solid box behind the hands, where the legs are).
    counter_dip: { free: ["K1", "K2", "A1", "A2", "B1", "B2", "L1", "L2"], fix: {
      0: { props: [{ k: "counter", x0: 0, x1: 0.54, y: 0.5, over: 0.22, at: [["W1", -0.08], ["W1", 0.46]] }] },
      1: { t: 76, h: 78, l1: [-126, 150, 150], l2: [-126, 150, 150], props: [{ k: "counter", x0: 0, x1: 0.54, y: 0.5, over: 0.22, at: [["W1", -0.08], ["W1", 0.46]] }] } } },
    // rows: the table stays where the top of the pull puts it, and the hang lowers the body until the arms are straight
    row_bent: { base: 1, plant: ["W1", "W2"], pivot: "knee", tilt: 45 }, row_straight: { base: 1, plant: ["W1", "W2"], tilt: 45 },
    chin_row: { base: 1, plant: ["W1", "W2"], pivot: "knee", tilt: 45 }, archer_row: { base: 1, plant: ["W1"], tilt: 45 },
    row_elev: { base: 1, plant: ["W1", "W2"], tilt: 45 },
    // (an upside-down V, as its steps say: the workbook drew the legs straight down under the hips, a fold of 40 degrees
    //  that closed to 15 at the bottom; with the feet further back the V stays open, 60 degrees closing to about 47 as
    //  the head goes down, the hips high. The bottom's legs are drawn a little steeper and its elbows a little less bent, so
    //  that every body, the drawing and both 3D people, keeps its feet planted and its hands on the floor)
    pike_pushup: { plant: ["W1", "W2", "B1", "B2"], tilt: 45, pivot: "legs", fix: { 0: { l1: [-115, -115, -45], l2: [-115, -115, -45], ground: "B1" }, 1: { l1: [-100, -100, -45], l2: [-100, -100, -45], a1: [-148, -72], a2: [-148, -72], ground: "B1" } } }, elevated_pike: { plant: ["W1", "W2", "B1", "B2"], tilt: 45, pivot: "legs" },
    // drawn from above, where a planted hand cannot be kept with a straight arm: the body stays and the arms move
    archer_pushup: { keep: "H", free: ["W1", "W2", "E1", "E2"] },
    // moves that alternate sides: each pose, then the same on the other side
    running: { cycle: "run", reps: 2, pace: 0.38, fist: true }, mountain_climber: { mirror: true, seq: [0, 1, 2, 3], reps: 2, hold: 0.08, pace: 0.5,
      // The workbook's plank has the hips too low for a knee to pass under the body (the thigh is longer than the hips
      // are high), and its knee drive puts the foot through the floor. Both poses redone: hips a little higher, as
      // they are held for this move, and the knee driven to the chest with the foot off the floor.
      fix: { 0: { t: 14, h: 19, l1: [206.7, 206.7, -80], l2: [206.7, 206.7, -80], ground: "W1" },
        1: { t: 14, h: 19, l1: [-25, -165, -78], l2: [206.7, 206.7, -80], ground: "W1" } } },
    bird_dog: { mirror: true, seq: [0, 1, 2, 3], reps: 2, hold: 0.35 }, dead_bug: { mirror: true, seq: [0, 1, 2, 3], reps: 2 },
    shoulder_tap: { mirror: true, seq: [0, 1, 2, 3], reps: 2 }, jump_lunge: { mirror: true, seq: [0, 1, 2, 3], reps: 2, hold: 0.1, pace: 1.1 },
    reverse_lunge: { mirror: true, seq: [0, 1, 2, 3], reps: 2 },
    // A split squat keeps both feet where the bottom of the squat has them. The workbook's standing pose has them
    // closer together, so it is redone: the same stance, hips over the middle, back heel up.
    split_squat: { base: 1, plant: ["B2"], fix: { 0: { l1: [-62.2, -81.2, 0], l2: [-98.1, -134.7, -45] } } },
    // the workbook's lower pose drops the back foot off the chair: both poses redone so it stays there, laces down,
    // with the front foot far enough ahead for the knee to stay over it
    bulgarian: { fix: {
      0: { t: 90, h: 90, l1: [-66, -78, 0], l2: [-123.9, -179.5, 180], props: [{ k: "chair", x0: -0.586, x1: -0.386, y: 0.26, back: "left" }] },
      1: { t: 82, h: 85, l1: [-8, -88, 0], l2: [-121.5, 126.9, 180], props: [{ k: "chair", x0: -0.484, x1: -0.284, y: 0.26, back: "left" }] } } },
    // the crouch is on the balls of the feet (flat-footed it asks more of the ankles than they have)
    burpee: { seq: [0, 1, 2, 1, 3], hold: 0.1, pace: 3.5, pike: { 1: 24, 2: 24 }, fix: { 1: { l1: [10, -125, -18], l2: [10, -125, -18] } } },
    // A step-up starts with the weight already going onto the foot on the step: trunk forward, back leg long, back
    // heel off the floor. (The workbook starts with the weight between the feet, from where the back foot cannot be
    // lifted without falling back.)
    step_up: { fix: { 0: { t: 76, h: 82, a1: [-75, -55], a2: [-105, -75], l1: [-10, -120, 0], l2: [-95, -109.6, -40] } } }, jump_squat: { hold: 0.1, pace: 1.6 }, pogo: { hold: 0.05, pace: 0.55 },
    jumping_jack: { hold: 0.08, pace: 1.0, keep: "Hx", free: ["B1", "B2", "L1", "L2", "T1", "T2", "A1", "A2"], hop: 0.035 }, high_knees: { cycle: "knees", reps: 2, pace: 0.36, fist: true },
    // "Bring one knee in while turning the opposite elbow toward it." The trunk turns, so seen from the side the far
    // shoulder comes up and forward and its elbow swings round to point at the knee that is in, while the near elbow
    // drops back behind the head; then the other way. The hands stay by the ears, so the arms show short (the workbook
    // keeps both elbows still, pointing up).
    bicycle: { reps: 2, pace: 1.6, hold: 0.12, fist: true, fix: {
      0: { a1: [150, 90], a1s: [0.4, 0.48], a2: [40, 186], a2s: [0.45, 1], sx: [-0.03, 0.05] },
      1: { a1: [40, 186], a1s: [0.45, 1], a2: [150, 90], a2s: [0.4, 0.48], sx: [0.05, -0.03] } } },
    // "Rotate your shoulders to touch the floor beside one hip, then the other." Turning towards the viewer the near
    // shoulder goes back and the far one comes forward; turning away, the other way round, with the arms across the body.
    russian_twist: { seq: [0, 1, 0, 3], reps: 2, mirror: true, fix: { 1: { sx: [-0.045, 0.05], a2: [-52, -100], a2s: [0.8, 0.85] } } },
    // drawn from above: the body stays, the arms sweep and hold at each position
    ytw: { seq: [0, 1, 2], hold: 0.45, keep: "H", free: ["W1", "W2", "E1", "E2"] }, snow_angel: { hold: 0.2, keep: "H", free: ["W1", "W2", "E1", "E2"] },
    hollow_hold: { swap: true }, lsit: { swap: true },
    // the feet stay where the top of the bridge has them: lying down, that puts them a natural step from the hips
    glute_bridge: { base: 1 }, sl_bridge: { base: 1 },
    // heels on the towel: with the knees bent the feet are nearly flat (the workbook lifts the toes further than an ankle bends)
    slider_curl: { slide: true, fix: { 1: { l1: [21.9, -98, 14], l2: [21.9, -98, 14] } } }, sl_slider_curl: { slide: true, fix: { 1: { l1: [21.9, -98, 14] } } },
    // back on the wall, heels planted: as the toes lift the foot turns about its heel, so the ankle comes back and up
    // and the leg stands a little steeper (the workbook turns the foot about the ankle, which would drag the heel)
    // and the toes lift as far as an ankle bends, about 28 degrees past a right angle
    // Back against the wall, heels a foot's length out, feet flat. The toes lift as far as an ankle bends with the knee
    // straight (the workbook starts with them already up and lifts them to 55 degrees). The heels stay where they are
    // and the foot turns about them, which brings the ankle up and back a little: the legs stand a little steeper and
    // the back slides up the wall by a finger's width.
    toe_raise: { fix: { 0: { l1: [-75, -75, 0], l2: [-75, -75, 0] }, 1: { l1: [-78.4, -78.4, 30], l2: [-78.4, -78.4, 30] } } },
  };
  // the gym's exercises (tools/gym_figures.py): the rollout goes out over the ball and back without a stop half way;
  // hands that hold a dumbbell, a cable's handle or rope, or the bar are closed
  MOTION.g_ball_rollout = { hold: 0.04 };
  // boxing rounds: guard, jab, guard, cross, briskly
  MOTION.g_boxing = { seq: [0, 1, 0, 2], hold: 0.08, pace: 1.1, fist: true };
  Object.keys(EX).forEach(function (k) {
    if (!/^g_/.test(k) || (MOTION[k] && MOTION[k].fist != null)) return;
    if (EX[k].frames.some(function (f) { return f.props.some(function (p) { return /^(db|handle|rope|bar|boxer)$/.test(p.k) || (p.k === "tower" && p.hand); }); })) MOTION[k] = Object.assign({ fist: true }, MOTION[k] || {});
  });
  function motion(key) {
    const e = EX[key], m = MOTION[key] || {};
    if (e.frames.length === 1) return { still: 0 };
    if (m.still != null || m.swap || m.cycle) return m;
    const n = e.frames.length;
    const seq = m.seq || (n === 2 ? [0, 1] : e.frames.map(function (_, i) { return i; }).concat(e.frames.slice(1, -1).map(function (_, i) { return n - 2 - i; })));
    return { seq: seq, hold: m.hold == null ? 0.24 : m.hold, reps: m.reps || 1, turn: m.turn || {}, base: m.base || 0, pivot: m.pivot, free: m.free, plant: m.plant || [], tilt: m.tilt, lean: m.lean, keep: m.keep, mirror: m.mirror, fix: m.fix, pace: m.pace, hop: m.hop, slide: m.slide, pike: m.pike, pin: m.pin };
  }

  // ------------------------------------------------------------ running
  // Running is built the way a stride works, not as poses to move between. Each leg's stride has eight even steps.
  // From 0 to 3 its foot is on the ground, and the ground passes back under the runner at a steady speed: the heel
  // lands just ahead of the hips, the foot comes flat, the body passes over it while the knee gives, then the heel
  // lifts and the ball of the foot pushes off. That foot never slides against the ground. From 3 to 8 the leg swings:
  // the heel comes up behind, the knee drives forward and up, and the foot reaches forward and is already moving back
  // with the ground when it lands. The other leg is half a stride behind, so after each push-off both feet are in the
  // air for one step, and the hips rise and fall as a body in flight does. The arms swing against the legs, elbows bent.
  // Sizes are shares of body height. The shape of the stride is taken from Muybridge's photographs of athletes running
  // and from gait measurements of distance running (see DESIGN_NOTES.md). High knees is the same stride done on the
  // spot: up on the balls of the feet, each knee driven to hip height.
  const GAITS = {
    run: {
      v: 0.1477,                    // ground passing under the runner in one step: a stride is 8 steps, 1.18 body heights
      heel: 0.105,                  // where the heel lands, ahead of the hips
      flat: 0.4, lift: 1.5,         // the step at which the foot is flat on the ground, and at which its heel starts to lift
      land: 0.509, low: 0.486, lowAt: 1.35, off: 0.508,   // hip height when a foot lands, at its lowest, and at push-off
      fall: 0.0253,                 // how far a body falls in one step of flight (0.095 s of a 0.76 s stride)
      toes: -62,                    // where the toes point at push-off (0 is flat)
      // the swinging leg at steps 4 to 7: where its ankle is from the hip (forward, up), and where the toes point
      swing: [[-0.294, -0.221, -119], [-0.181, -0.199, -115], [-0.046, -0.305, -68], [0.0865, -0.3786, -24]],
      lean: 80, sway: 1.2,          // how the trunk leans (90 is upright), and how much more as each foot takes the weight
    },
    knees: {
      v: 0,                         // on the spot
      ball: 0.03,                   // the ball of the foot lands here, just ahead of the hips, and stays: the heel never comes down
      toes0: -22, toes1: -7,        // where the toes point on landing, and with the weight on the foot
      land: 0.543, low: 0.522, lowAt: 1.3, off: 0.552, fall: 0.023, toes: -38,
      swing: [[0.05, -0.37, -55], [0.185, -0.262, -40], [0.214, -0.263, -30], [0.11, -0.37, -30]],   // thigh level at step 6
      lean: 86, sway: 0.8,
    },
  };
  function hermite(p0, p1, m0, m1, u) {
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * p1 + (u3 - u2) * m1;
  }
  /** Hip height u steps after a foot lands (0 to 4, one step of the stride): down as the leg takes the weight, up as
      it pushes off, then the rise and fall of a body in the air. */
  function runHip(u, R) {
    const up = R.land - R.off + R.fall, down = up - 2 * R.fall;      // speed upward at push-off, and at landing
    if (u <= R.lowAt) return hermite(R.land, R.low, down * R.lowAt, 0, u / R.lowAt);
    if (u <= 3) return hermite(R.low, R.off, 0, up * (3 - R.lowAt), (u - R.lowAt) / (3 - R.lowAt));
    return R.off + up * (u - 3) - R.fall * (u - 3) * (u - 3);
  }
  /** The foot on the ground u steps after it lands (0 to 3): its ankle (hips at x = 0) and where its toes point.
      Running, it turns about its heel until it is flat, lies flat, then turns about the ball of the foot as the heel
      lifts. On the spot it stays on the ball of the foot. */
  function runStance(u, R) {
    if (R.ball != null) {
      const ft = u < R.lowAt ? lerp(R.toes0, R.toes1, ease(u / R.lowAt)) : lerp(R.toes1, R.toes, ease((u - R.lowAt) / (3 - R.lowAt)));
      return { A: add(add([R.ball - R.v * u, 0], ft, -BALL), ft - 90, -SOLE), ft: ft };
    }
    const xh = R.heel - R.v * u;
    if (u < R.flat) { const ft = 10 * (1 - ease(u / R.flat)); return { A: add(add([xh, 0], ft, HEEL), ft - 90, -SOLE), ft: ft }; }
    if (u <= R.lift) return { A: [xh + HEEL, SOLE], ft: 0 };
    const ft = R.toes * Math.pow((u - R.lift) / (3 - R.lift), 1.5);
    return { A: add(add([xh + HEEL + BALL, 0], ft, -BALL), ft - 90, -SOLE), ft: ft };
  }
  /** The swinging foot u steps after it landed last (3 to 8): a smooth path from push-off through R.swing to landing,
      leaving and meeting the ground at the ground's own speed. */
  function runSwing(u, R) {
    const rel = function (q) { const g = runStance(q, R); return [g.A[0], g.A[1] - runHip(q, R), g.ft]; };
    if (!R.ends) {
      // how the foot is moving, seen from the hip, as it leaves the ground and as it meets it again
      const e = 1e-4, a = rel(3), a0 = rel(3 - e), b = rel(0), b1 = rel(e);
      R.ends = [a.map(function (v, c) { return (v - a0[c]) / e; }), b.map(function (v, c) { return (b1[c] - v) / e; })];
    }
    const keys = [rel(3)].concat(R.swing, [rel(0)]), n = Math.min(4, Math.floor(u - 3)), w = u - 3 - n;
    const tan = function (i) { return i === 0 ? R.ends[0] : i === 5 ? R.ends[1] : keys[i + 1].map(function (v, c) { return (v - keys[i - 1][c]) / 2; }); };
    const m0 = tan(n), m1 = tan(n + 1), q = [0, 1, 2].map(function (c) { return hermite(keys[n][c], keys[n + 1][c], m0[c], m1[c], w); });
    return { A: [q[0], q[1] + runHip(u % 4, R)], ft: q[2] };
  }
  /** The runner k steps into the stride (0 to 8). */
  function runPose(k, R) {
    k = ((k % 8) + 8) % 8;
    // leaning into the run, a little more as each foot takes the weight; the head held level
    const lean = R.lean + R.sway * Math.cos(Math.PI * (k % 4 - 3.5) / 2), f = { t: lean, h: lean + (90 - R.lean) * 0.6, bend: 0, a2s: 1, sx: [0, 0], root: [0, runHip(k % 4, R)], props: [] };
    [1, 2].forEach(function (i) {
      const u = (k + (i === 1 ? 0 : 4)) % 8, foot = u <= 3 ? runStance(u, R) : runSwing(u, R), j = { H1: f.root, H2: f.root };
      reach(j, "A" + i, foot.A, 1, NATURAL["A" + i]);
      f["l" + i] = [ang(f.root, j["K" + i]), ang(j["K" + i], j["A" + i]), foot.ft];
      // Each arm swings from the shoulder against its own leg, and is furthest forward as that leg pushes off behind.
      // The swing is compact: the hand travels from beside the hip to the front of the chest and no further. The upper
      // arm goes about 16 degrees ahead of the body and 40 behind it; the elbow stays near a right angle, closing as the
      // hand comes up in front and opening a little as it drops back past the hip, a moment after the upper arm turns.
      // The shoulders turn with the arms, so each shoulder is a little ahead of the spine when its arm is forward.
      const ph = Math.PI * (u - 3.2) / 4, sw = Math.cos(ph), upper = lean - 180 - 12 + 28 * sw;
      f["a" + i] = [upper, upper + 93 + 15 * Math.cos(ph - 0.35)];
      f.sx[i - 1] = 0.02 * sw;
    });
    return f;
  }
  /** The lowest point of either shoe that carries weight: the heel or the ball of the foot (the toes give way). */
  function lowFoot(j, f) {
    let low = Infinity;
    [1, 2].forEach(function (i) {
      const A = j["A" + i], ft = f["l" + i][2], B = j["B" + i];
      low = Math.min(low, heelOf(A, ft)[1], B[1]);
    });
    return low;
  }
  function stride(t) {
    t.cyc = GAITS[t.m.cycle];
    t.stops = [0, 1, 2, 3, 4, 5, 6, 7].map(function (k) { const s = at(t, k / 8); return { i: 0, f: s.f, j: s.j, props: [] }; });
  }
  /** The ground passing under the runner: marks a quarter of a stride apart, moving back at the speed the feet do. */
  function groundMarks(t, k) {
    const gap = 2 * t.cyc.v, x0 = t.view[0] + 0.01, x1 = t.view[2] - 0.01, off = ((-k * t.cyc.v) % gap + gap) % gap;
    let d = "";
    for (let x = Math.floor(x0 / gap) * gap + off - gap; x < x1 + gap; x += gap) {
      const a = Math.max(x0, x - 0.035), b = Math.min(x1, x + 0.035);
      if (b - a > 0.004) d += lineOf([[a, -0.014], [b, -0.014]]);
    }
    return { d: d, stroke: "#aeb7c6", sw: 0.007, cap: 1 };
  }

  /** Everything needed to draw an exercise at any moment of its cycle, worked out once. */
  /** Measurements of the body the poses are worked out for, where they differ from the drawn figure's:
        palm     how far a wrist is above what its flat hand lies on (see PALM)
        heel     how far behind the ankle the bottom corner of the heel is
        profile  thickness tables as in PROFILE (torso, thigh, shin, ua, fa, torsoF, thighF1/2, shinF1/2), measured on that body
      Without one of these the drawn figure's own value is used. Everything worked out so far is forgotten, so poses are
      set down afresh for the body. */
  function setBody(o) {
    addBody("", o);
    useBody("");
  }
  // Bodies the engine poses for: "" is the drawn figure; a 3D character adds its own (addBody) with its measured hand,
  // heel and thickness, and has poses worked out for it while withBody runs. Each body keeps its own poses, so going
  // back and forth between them costs nothing, and the drawing is never changed by the 3D character.
  const BODIES = {};
  let tracks = {}, settled = {}, bodyNow = "";
  function addBody(id, o) {
    o = o || {};
    BODIES[id] = { palm: o.palm == null ? 0.0395 : o.palm, heel: o.heel == null ? 0.036 : o.heel, profile: o.profile || null, tracks: {}, settled: {} };
  }
  function useBody(id) {
    const b = BODIES[id] || BODIES[""];
    PALM = b.palm; HEEL = b.heel; SOLE_REAR = soleRear(HEEL);
    Object.keys(PROFILE0).forEach(function (k) { PROFILE[k] = (b.profile && b.profile[k]) || PROFILE0[k]; });
    tracks = b.tracks; settled = b.settled; bodyNow = BODIES[id] ? id : "";
  }
  /** Run fn with the engine set for body id (see addBody), then set it back. */
  function withBody(id, fn) {
    const was = bodyNow;
    if (id === was || !BODIES[id]) return fn();
    useBody(id);
    try { return fn(); } finally { useBody(was); }
  }
  addBody("", {});
  useBody("");
  function track(key) {
    if (tracks[key]) return tracks[key];
    const e = EX[key], m = motion(key);
    let frames = framesOf(key);
    frames = frames.concat(m.mirror ? frames.map(mirrored) : []);
    const poses = frames.map(function (f, i) { return { i: i % e.frames.length, mir: i >= e.frames.length, f: f, j: solve(f, e.view), props: f.props, rel: toRel(f) }; });
    const t = { key: key, e: e, m: m, stops: [], legs: [] };
    if (m.cycle) stride(t);
    else if (m.still != null) t.stops = [poses[m.still]];
    else if (m.swap) t.stops = poses;
    else build(t, poses);
    t.props = (t.stops[m.base || 0] || t.stops[0]).props;
    t.view = viewBox(t);
    tracks[key] = t;
    return t;
  }
  function fixed(p) { return p.k !== "towel" && !isHeld(p); }
  /** A workbook pose with some angles changed, lowered or raised so `ground` sits as it does in the first pose. */
  function refit(f, fix, e) {
    const g = Object.assign({}, f, fix, { root: f.root.slice() });
    if (fix.ground) {
      const j0 = solve(e.frames[0], e.view), j1 = solve(g, e.view);
      g.root[1] += j0[fix.ground][1] - j1[fix.ground][1];
    }
    return g;
  }
  /** The same pose on the other side: near and far limbs swap. */
  function mirrored(f) {
    const p = legScale(f, 1), q = legScale(f, 2);
    return Object.assign({}, f, { a1: f.a2, a2: f.a1, l1: f.l2, l2: f.l1, a1s: armScale(f, 2), a2s: armScale(f, 1), th1: q[0], sh1: q[1], th2: p[0], sh2: p[1],
      sx: f.sx ? [f.sx[1], f.sx[0]] : undefined });
  }
  function build(t, poses) {
    const e = t.e, m = t.m, N = m.seq.length, base = m.base || 0;
    // line every pose up with the one before it, starting from the base pose
    const dx = {};
    dx[m.seq[base]] = 0;
    for (let c = 0; c < N; c++) {
      const n = (base + c) % N, i = m.seq[n], next = m.seq[(n + 1) % N];
      if (dx[next] != null) continue;
      const a = { j: shifted(poses[i].j, dx[i]), props: poses[i].props.filter(fixed).map(function (p) { return shiftProp(p, dx[i]); }) };
      // `a` is already where it belongs, so what lines the next pose up with it is that pose's whole shift
      dx[next] = lineUp(a, { j: poses[next].j, props: poses[next].props.filter(fixed) }, !e.ground);
    }
    // lying still while the arms move: keep the hips in one place
    const dy = {};
    m.seq.forEach(function (i) { dy[i] = 0; });
    if (m.keep) m.seq.forEach(function (i) { dx[i] = poses[m.seq[base]].j.H[0] - poses[i].j.H[0]; dy[i] = m.keep === "H" ? poses[m.seq[base]].j.H[1] - poses[i].j.H[1] : 0; });
    t.stops = m.seq.map(function (i) {
      const p = poses[i];
      const j = {};
      Object.keys(p.j).forEach(function (k) { j[k] = [p.j[k][0] + dx[i], p.j[k][1] + dy[i]]; });
      return { i: p.i, mir: p.mir, f: p.f, rel: p.rel, j: j, props: p.props.map(function (q) { return shiftProp(q, dx[i]); }) };
    });
    // each elbow and knee bends the way it does in the pose where it bends most
    const bend = {};
    Object.keys(ENDS).forEach(function (end) {
      let best = 0;
      poses.forEach(function (p) { const v = bendOf(p.j, end); if (Math.abs(v) > Math.abs(best)) best = v; });
      // seen from the side a knee only ever folds the shin back; an elbow follows its poses (the arm can turn in the shoulder)
      bend[end] = e.view === "side" && (end.charAt(0) === "A" || Math.abs(best) < 1e-5) ? NATURAL[end] : best >= 0 ? 1 : -1;
    });
    t.bend = bend;
    // drawn from above (no floor line): everything lies on the floor
    const rest = function (s, k) { return ((m.pin || []).indexOf(k) >= 0 || !e.ground || rests(s.j, k, s.props.filter(fixed))) && (m.free || []).indexOf(k) < 0; };
    // a resting point keeps one place through every run of poses it stays planted in: the base pose's place, or the first
    const spot = t.stops.map(function () { return {}; });
    JOINTS.forEach(function (k) {
      const held = t.stops.map(function (s, n) {
        const b = t.stops[(n + 1) % N];
        return rest(s, k) && rest(b, k) && (m.plant.indexOf(k) >= 0 || dist(s.j[k], b.j[k]) < (CHAIN[k] ? PLANTED_END : PLANTED));
      });
      let n0 = 0;
      while (n0 < N && held[(n0 - 1 + N) % N]) n0++;
      if (n0 === N) { t.stops.forEach(function (s, n) { spot[n][k] = t.stops[base].j[k]; }); return; }
      for (let c = 0; c < N; c++) {
        const n = (n0 + c) % N;
        if (!held[n] || (held[(n - 1 + N) % N] && c > 0)) continue;
        const run = [n];
        for (let q = n; held[q] && run.length <= N; q = (q + 1) % N) run.push((q + 1) % N);
        const from = run.indexOf(base) >= 0 ? base : n, pos = t.stops[from].j[k];
        run.forEach(function (q) { spot[q][k] = pos; });
      }
    });
    // bring each pose onto its planted points: tilt it about one of them until the others can be reached
    t.stops.forEach(function (s, n) {
      const here = spot[n], keys = JOINTS.filter(function (k) { return here[k]; }), own = s.j;
      if (!keys.length) return;
      // A planted point keeps its place along the ground. Its height is the one this pose rests at, which differs a
      // little from pose to pose: an ankle is higher over a heel with the toes lifted, a shoulder lower in a bridge.
      // A hand pressed on a wall or the wall beside a doorway keeps its height as well: down the wall is sliding.
      const onWall = function (k) {
        return own[k][1] > FLOOR[k.charAt(0)] && s.props.some(function (p) {
          return (p.k === "wall" || p.k === "door") && propRects(p).some(function (r) { return toRect(own[k], r) < 0.05; });
        });
      };
      const spotOf = function (k) { const q = here[k]; return Math.abs(own[k][1] - q[1]) < 0.03 && !onWall(k) ? [q[0], own[k][1]] : q; };
      const off = function (k) { return dist(s.j[k], here[k]); }, anchor = turningPoint(keys, here, off);
      const by = {};
      Object.keys(ENDS).forEach(function (end) { const k = end !== CHAIN[anchor] && heldBy(end, here, off); if (k) by[end] = k; });
      const locks = Object.keys(by), aim = function (j, end) { return aimAt(j, end, by[end], spotOf(by[end])); };
      const spotA = spotOf(anchor);
      const place = function (rel) {
        const j0 = solve(fromRel(rel, [0, 0]), e.view), A = spotA;
        return fromRel(rel, [A[0] - j0[anchor][0], A[1] - j0[anchor][1]]);
      };
      let rel = s.rel;
      // Turning about a foot with a hand planted too (or about a hand with a foot planted), the pose tilts until that
      // limb reaches its place at the length the pose gives it. A body that rests on its trunk, or stands on both feet,
      // is not tilted: its limbs bend to reach.
      const kind = CHAIN[anchor] ? CHAIN[anchor].charAt(0) : "", L = kind ? locks.filter(function (end) { return end.charAt(0) !== kind; })[0] : null;
      if (L && n !== base) {
        const c = ENDS[L];
        const want = dist(s.j[c[0]], s.j[L]);
        // a planted foot that lies flat, or on its instep, stays as it lies when the body over it tilts
        const lies = [1, 2].filter(function (i) {
          return (here["B" + i] && here["L" + i]) || (here["A" + i] && Math.cos((s.f["l" + i][2]) * RAD) < -0.5);
        });
        const tilt = function (phi) {
          const r = JSON.parse(JSON.stringify(s.rel));
          if (m.pivot !== "knee" && m.pivot !== "torso") lies.forEach(function (i) { r["l" + i][2] -= phi; });
          if (m.pivot === "legs") { r.l1[0] += phi; r.l2[0] += phi; return r; }   // legs swing about the feet, the rest keeps its angles
          r.t += phi;                                                                // the whole body tilts about the planted point
          if (m.pivot === "knee") { r.l1[1] -= phi; r.l2[1] -= phi; }               // ... but the shins stay put
          if (m.pivot === "torso") { r.l1[0] -= phi; r.l2[0] -= phi; }              // ... but the legs stay put
          return r;
        };
        const g = function (phi) { const j = solve(place(tilt(phi)), e.view); return dist(j[c[0]], aim(j, L)) - want; };
        // the smallest tilt that works; if none within 20 degrees, keep the pose and let the limb bend to reach
        // (or the lean an exercise sets for this pose: the limb bends to reach)
        const g0 = m.lean && m.lean[n] != null ? 0 : g(0);
        let lo = null, hi = null;
        if (m.lean && m.lean[n] != null) rel = tilt(m.lean[n]);
        else for (let step = 0.5; step <= (m.tilt || 20) && lo == null; step += 0.5) {
          [step, -step].forEach(function (phi) {
            if (lo != null) return;
            const prev = phi > 0 ? phi - 0.5 : phi + 0.5;
            const gp = prev === 0 ? g0 : g(prev), gv = g(phi);
            if ((gp <= 0) !== (gv <= 0)) { lo = prev; hi = phi; }
          });
        }
        if (lo != null) {
          let glo = g(lo);
          for (let it = 0; it < 30; it++) {
            const mid = (lo + hi) / 2, gm = g(mid);
            if ((gm <= 0) === (glo <= 0)) { lo = mid; glo = gm; } else hi = mid;
          }
          rel = tilt((lo + hi) / 2);
        }
      }
      const f = place(rel), j = solve(f, e.view);
      locks.forEach(function (end) { settleEnd(j, f, end, aim(j, end), e.view, bend[end]); });
      s.rel = rel; s.j = j; s.fit = f;
    });
    t.stops.forEach(function (a, n) {
      const b = t.stops[(n + 1) % N], here = spot[n], there = spot[(n + 1) % N];
      const planted = JOINTS.filter(function (k) { return here[k] && there[k] && here[k] === there[k]; });
      const locks = [], steps = [], swing = [], by = {}, held = {}, moved = function (k) { return dist(a.j[k], b.j[k]); };
      planted.forEach(function (k) { held[k] = true; });
      const anchor = turningPoint(planted, held, moved);
      // does this hand or foot rest on something in a pose? A foot rests by its ball, its heel or its ankle.
      const down = function (s, end) {
        return end.charAt(0) === "W" ? rest(s, end) : ["A", "B", "L"].some(function (c) { return rest(s, c + end.charAt(1)); });
      };
      Object.keys(ENDS).forEach(function (end) {
        if (anchor && CHAIN[anchor] === end) return;
        const k = heldBy(end, held, moved);
        if (k) { locks.push(end); by[end] = k; }
        else if (down(a, end) && down(b, end) && moved(end) > 0.02) steps.push(end);    // it steps to a new place
        else if (end.charAt(0) === "A" && down(a, end) !== down(b, end) && moved(end) > 0.1) swing.push(end);   // it leaves the floor, or lands
      });
      t.legs.push({ a: a, b: b, anchor: anchor, to: anchor ? here[anchor] : null, rise: anchor ? [a.j[anchor], b.j[anchor]] : null,
        locks: locks, by: by, spot: here, steps: steps, swing: swing, turn: m.turn[n], pike: m.pike ? m.pike[n] : 0 });
      if (anchor && anchor.charAt(0) === "H") {
        // the body rests on its hips: what it lies on is the trunk, and each thigh that is down with it in both poses
        const leg = t.legs[t.legs.length - 1], fa = a.fit || a.f, fb = b.fit || b.f;
        const lying = [1, 2].filter(function (i) {
          const turned = Math.abs(wrap(ang(a.j["H" + i], a.j["K" + i]) - ang(b.j["H" + i], b.j["K" + i])));
          return turned < 2 && [[a.j, fa], [b.j, fb]].every(function (q) { return trunkLow(q[0], q[1], e.view, [i]) > trunkLow(q[0], q[1], e.view) - 0.03; });
        });
        leg.lying = lying;
        leg.under = [trunkLow(a.j, fa, e.view, lying), trunkLow(b.j, fb, e.view, lying)];
      }
    });
    t.cuts = timeCuts(t);
    // a swinging foot that would pass through a step or a seat folds first (see bodyAt): the least folding that clears
    t.legs.forEach(function (leg) {
      if (e.view !== "side" || !leg.swing.length || !leg.a.props.some(function (p) { return p.k === "block" || p.k === "chair"; })) return;
      const rects = [];
      leg.a.props.forEach(function (p) { if (p.k === "block" || p.k === "chair") propRects(p).forEach(function (r) { rects.push(r); }); });
      const deepest = function () {
        let worst = 0;
        for (let n = 1; n < 24; n++) {
          const j = bodyAt(t, leg, n / 24).j;
          leg.swing.forEach(function (end) {
            const i = end.charAt(1);
            [j["B" + i], j["L" + i], j["T" + i], j["A" + i]].forEach(function (q) {
              rects.forEach(function (r) { const d = Math.min(q[0] - r[0], r[2] - q[0], q[1] - r[1], r[3] - q[1]); if (d > worst) worst = d; });
            });
          });
        }
        return worst;
      };
      if (deepest() < 0.006) return;
      leg.fold = {};
      [0.25, 0.4, 0.55, 0.7].some(function (d) { leg.swing.forEach(function (end) { leg.fold[end] = d; }); return deepest() < 0.006; });
    });
  }
  /** Which point a planted hand or foot is held by, or null if it is not planted. A hand: the wrist. A foot: of the
      ball of the foot, the heel and the ankle (those that are planted), the one the poses agree on best, which is the
      one it turns about. A foot up on its toes is held by the ball although its ankle is off the ground. */
  function heldBy(end, has, move) {
    if (end.charAt(0) === "W") return has[end] ? end : null;
    let best = null, bd = Infinity;
    ["B", "L", "A"].forEach(function (c) { const k = c + end.charAt(1); if (has[k]) { const d = move(k); if (d < bd - 1e-9) { bd = d; best = k; } } });
    return best;
  }
  /** Of the points planted through a step of a move, the one the body turns about: the trunk if it rests on the floor;
      else a knee that is knelt on; else a foot; else an elbow; else a hand. So in a push-up or a row the feet are the
      pivot and the arms bend, as they do. Among equals, the one the poses agree on best. */
  function turningPoint(keys, has, move) {
    function rank(k) {
      const c = k.charAt(0), i = k.charAt(1);
      if (TRUNK[k]) return 0;
      if (c === "K") return has["A" + i] || has["B" + i] || has["L" + i] ? 1 : 3;
      if (c === "B" || c === "L" || c === "A") return 2;
      return c === "E" ? 3 : c === "W" ? 4 : 5;
    }
    let best = null, br = 9, bd = Infinity;
    keys.forEach(function (k) { const r = rank(k), d = move(k); if (r < br || (r === br && d < bd - 1e-9)) { best = k; br = r; bd = d; } });
    return best;
  }
  /** The lowest point of what a lying body rests on: the underside of the trunk, and of the thighs named in `legs`
      (those that lie on the floor with it). */
  function trunkLow(j, f, view, legs) {
    const side = view === "side";
    let low = Infinity;
    const shapes = [band(torsoPath(j, f), side ? PROFILE.torso : PROFILE.torsoF, -90, { pad: 0.004, round: 0.6, n: 14 })];
    [1, 2].forEach(function (i) {
      const lies = (legs || []).indexOf(i) >= 0;
      // seen from the front the bulge of each hip (the top of the thigh) is part of what the body lies on
      if (lies || !side) shapes.push(band(straight(j["H" + i], j["K" + i]), side ? PROFILE.thigh : PROFILE["thighF" + i], 90,
        { to: lies ? undefined : 0.25, pad: 0.008, round: [0.7, 0], n: 8 }));
    });
    shapes.forEach(function (pts) { pts.forEach(function (q) { if (q[1] < low) low = q[1]; }); });
    return low;
  }
  /** Where the wrist or ankle has to go for the point it is held by to be on its spot. */
  function aimAt(j, end, key, spot) { return key === end ? spot : [spot[0] - j[key][0] + j[end][0], spot[1] - j[key][1] + j[end][1]]; }
  const BENT0 = new WeakMap();      // pose (j) -> { end: how bent that limb was when settleEnd first saw it }
  function settleEnd(j, f, end, target, view, side) {
    const isArm = end.charAt(0) === "W", i = +end.charAt(1), c = ENDS[end], scale = isArm ? armScale(f, i) : legScale(f, i);
    const footAng = isArm ? 0 : ang(j["A" + i], j["T" + i]);
    const R = j[c[0]], L1 = SEG[c[2]] * scale[0], L2 = SEG[c[3]] * scale[1];
    const over = dist(R, target) - L1 - L2;
    // a straight limb whose place is a hair out of reach stays straight and points at it, rather than buckle. Near that
    // it eases between straight and bent (by how straight it is in the pose, 4 to 8 degrees, and how far out of reach its
    // place is, 3 to 12 mm): a hard switch threw a push-up's elbows 4 cm in one frame as the arms began to bend. "In the
    // pose": as the limb was before anything here set it, the first time this pose comes here; a second setting judged
    // by the first one's result (a foot lifted, then kept off the floor) went from straight to 13 degrees in a frame
    // (a reverse lunge's knee)
    let first = BENT0.get(j);
    if (!first) BENT0.set(j, first = {});
    if (first[end] == null) first[end] = Math.abs(wrap(ang(R, j[c[1]]) - ang(j[c[1]], j[end])));
    const k = (1 - smoothstep((first[end] - 4) / 4)) * smoothstep((over + 0.012) / 0.009);
    reach(j, end, target, scale, side);
    if (k > 0) {
      // (straight at its full length pointing at its place when that is out of reach; within reach, straight to its place,
      //  the limb a few millimetres short: stretched to full length, the foot went past its place, into the floor, and a
      //  second setting lifting it again made the knee jump as it stopped)
      const a = ang(R, target), dd = Math.min(1, dist(R, target) / (L1 + L2)), sE = add(R, a, L1 * dd), sW = add(sE, a, L2 * dd);
      j[c[1]] = lerpP(j[c[1]], sE, k); j[end] = lerpP(j[end], sW, k);
    }
    if (!isArm) {
      j["T" + i] = add(j["A" + i], footAng, view === "side" ? SEG.ft : 0.04);
      j["B" + i] = ballOf(j["A" + i], footAng, view, j["T" + i]);
      j["L" + i] = view === "side" ? heelOf(j["A" + i], footAng) : j["A" + i];
    }
  }

  // ------------------------------------------------------------ resting on the ground
  // The workbook sets each pose down by the thick joints of its stick figure. Drawn as a person, with arms of their real
  // length and limbs of their real thickness, that leaves hands, knees or feet hovering over the floor or sunk into it.
  // settle() puts a pose down the way a body rests on the floor, a chair seat or a block:
  //   lying     the trunk lies on it; the head, and any limb that is nearly down, lie on it too
  //   hands     on hands and feet (or knees): both ends carry weight
  //   standing  the body comes down onto its feet, or the knee it kneels on; each foot at the ground stands on it
  //   seated    the seat carries the trunk and the feet stand on the floor
  // Which of these a pose is follows from the pose itself. GROUND says so where it cannot be told, and also:
  //   type "plane" is a drawing made as if from a little above (knees towards the viewer): it gets a strip of mat, not a line
  //   hover  "legs" or "all": limbs held just off the floor on purpose, which are not laid down
  //   edge   the ball of the foot stands at the edge of the block with the heel hanging off (a calf raise)
  //   block  what the workbook's block is: {gap, h} its underside and top (room beneath), or {slab} a board this thick on legs
  const GROUND = {
    clamshell: { type: "plane" }, side_leg_raise: { type: "lying" }, adductor_lift: { type: "lying", hover: "legs" }, side_jackknife: { type: "lying", hover: "legs" },
    dead_bug: { hover: "legs" }, leg_raise: { hover: "legs" }, reverse_crunch: { hover: "legs" }, hollow_hold: { hover: "all" }, v_up: { hover: "all" },
    bicycle: { hover: "all" }, russian_twist: { hover: "all", type: "seated" }, sl_bridge: { hover: "legs" }, sl_slider_curl: { hover: "legs" },
    // the heels hook under a heavy sofa: it stands off the floor, and its underside holds the heels down
    nordic: { type: "standing", block: { gap: 0.135, h: 0.33 } }, calf_raise: { edge: true }, sl_calf_raise: { edge: true },
    // the top leg lies on a bench; the bottom leg is under it, so the bench is a board on legs, not a box
    copenhagen: { block: { slab: 0.045 } }, copenhagen_long: { block: { slab: 0.045 } },
    // the gym's: heels up on a stability ball, not on the floor
    g_ball_curl: { asIs: true },
  };
  Object.keys(GROUND).forEach(function (k) { if (GROUND[k].type === "plane" && EX[k]) EX[k].plane = true; });
  const NATURAL = { W1: 1, W2: 1, A1: -1, A2: -1 };   // seen from the side, an elbow folds the forearm forwards and a knee the shin back
  const BODY = ["trunk", "neck", "head", "arm1", "arm2", "leg1", "leg2", "shoe1", "shoe2"];
  function copyOf(f) { return Object.assign({}, f, { root: f.root.slice(), a1: f.a1.slice(), a2: f.a2.slice(), l1: f.l1.slice(), l2: f.l2.slice() }); }
  function least(c, tags) { let v = Infinity; tags.forEach(function (k) { if (c[k] != null && c[k] < v) v = c[k]; }); return v; }
  /** Every outline point of a pose, with the part of the body it belongs to. Returns the joints (worked out from the
      pose, unless the joints are given, as they are for a moment of a move, where planted hands and feet have been set). */
  function eachPoint(f, view, props, fn, joints) {
    const j = joints || solve(f, view);
    parts(j, f, view, { props: props, plant: true }).forEach(function (g) {
      if (g.line || !(g.tag || g.tags)) return;
      g.shapes.forEach(function (sh, n) {
        const tag = g.tags ? g.tags[n] : g.tag;
        if (tag) tag.split("+").forEach(function (name) { for (let q = 0; q < sh.length; q++) fn(name, sh[q]); });
      });
    });
    return j;
  }
  /** Which chair seats and blocks each part of the body is on in a pose: {part: [[x0, x1, top], ...]}. A part is on one
      when its underside, over it, is near the top: legs that hang in front of a counter are not on the counter. */
  function standsOn(f, view, props, joints) {
    const tops = [], low = {}, on = {};
    // a table top carries a body that lies on it, but hands and feet at a table hold its edge from below
    // (and a worktop carries the hands that are put on it)
    props.forEach(function (p) { if (/^(chair|block|table|counter)$/.test(p.k)) { const r = propRects(p)[0]; tops.push([r[0], r[2], r[3], p.k]); } });
    if (!tops.length) return on;
    eachPoint(f, view, props, function (tag, q) {
      tops.forEach(function (tp, n) {
        if (tp[3] === "table" && /^(arm|fore|shoe|toes)/.test(tag)) return;
        if (tp[3] === "counter" && !/^(arm|fore)/.test(tag)) return;
        if (q[0] > tp[0] - 0.012 && q[0] < tp[1] + 0.012 && !(low[tag + ":" + n] <= q[1])) low[tag + ":" + n] = q[1];
      });
    }, joints);
    Object.keys(low).forEach(function (k) {
      const tag = k.split(":")[0], tp = tops[+k.split(":")[1]];
      if (low[k] > tp[2] - 0.08 && low[k] < tp[2] + 0.1) (on[tag] = on[tag] || []).push(tp);
    });
    return on;
  }
  /** How far each part of the body is above what is under it (trunk, neck, head, arm1, arm2, leg1, leg2, shoe1, shoe2),
      where each part's lowest point is (part + "At"), and the joints (j). */
  function clear(f, view, props, on, joints) {
    const c = {};
    c.j = eachPoint(f, view, props, function (tag, q) {
      const tops = on[tag];
      let top = 0;
      if (tops) for (let k = 0; k < tops.length; k++) if (q[0] > tops[k][0] && q[0] < tops[k][1] && tops[k][2] > top) top = tops[k][2];
      if (!(c[tag] <= q[1] - top)) { c[tag] = q[1] - top; c[tag + "At"] = q; }
    }, joints);
    return c;
  }
  /** Chairs, blocks, tables and walls stay where the hands and feet that use them are: side to side each follows the
      joint the workbook placed it by (its "at"), so a pose that has been set down still has its chair under its feet.
      Heights are the prop's own. */
  function followProps(f, view, keepBlocks) {
    const j = solve(f, view);
    f.props = f.props.map(function (p) {
      if (keepBlocks && p.k === "block") return p;
      const x = (p.at || []).map(function (r) { return r && j[r[0]] ? j[r[0]][0] + r[1] : null; }), q = Object.assign({}, p);
      if (p.k === "chair") {
        if (x[0] != null) {
          // feet go on the front of a seat, clear of the chair's back: the toes at most 1 cm in from the edge
          const d = p.x1 - p.x0, edge = /^T/.test(p.at[0][0]) ? j[p.at[0][0]][0] + Math.min(p.at[0][1], 0.01) : x[0];
          if (p.back === "left") { q.x1 = edge; q.x0 = edge - d; } else { q.x0 = edge; q.x1 = edge + d; }
        }
      }
      else if (p.k === "table" || p.k === "block" || p.k === "counter" || p.k === "incline") { if (x[0] != null) q.x0 = x[0]; if (x[1] != null) q.x1 = x[1]; }
      else if (x[0] != null) q.x = x[0];
      return q;
    });
  }
  /** Toes point only as far as an ankle lets them. Seen from the side. */
  function pointToes(f) {
    [1, 2].forEach(function (i) {
      const l = f["l" + i], a = wrap(l[2] - l[1] - 90);
      if (a < pointLimit()) l[2] = l[1] + 90 + pointLimit();
    });
  }
  /** How far toes can point, in degrees past a right angle (negative). The same everywhere: an ankle does not fold
      back far enough to lay a foot flat on its instep, so behind a knee that is knelt on the foot stands on its toes. */
  function pointLimit() { return -62; }
  function settle(f0, view, spec) {
    const f = copyOf(f0), side = view === "side", g0 = f0.g, hover = spec.hover;
    const props = f.props = f0.props.map(function (p) { return Object.assign({}, p); });
    // posed exactly where it is (the gym's moves on a ball, whose feet or hips are on it, not on the floor)
    if (spec.asIs) { if (side) pointToes(f); return f; }
    // in the air on purpose (a jump, the flight of a stride): nothing to set down
    if (g0 && /[TA]/.test(g0[0]) && g0[1] >= 0.03 && !props.some(function (p) { return p.k === "block" || p.k === "chair"; })) {
      if (side) pointToes(f);
      return f;
    }
    if (spec.edge && side) {
      const j = solve(f, view), i = j.B1[1] <= j.B2[1] ? 1 : 2;
      props.forEach(function (p) { if (p.k === "block") { const dx = j["B" + i][0] - 0.014 - p.x0; p.x0 += dx; p.x1 += dx; } });
    }
    const on = standsOn(f, view, props);
    function C() { return clear(f, view, props, on); }
    function gapOf(tags) { return function () { return least(C(), tags); }; }
    function shift(dy) { f.root[1] += dy; }
    function restore(k) { f.t = k.t; f.h = k.h; f.root = k.root.slice(); f.a1 = k.a1.slice(); f.a2 = k.a2.slice(); f.l1 = k.l1.slice(); f.l2 = k.l2.slice(); }
    /** Turn part of the pose (set(degrees)) by the smallest amount, up to `most`, that brings gap() to zero: down onto
        the ground if it was above it, clear of the ground if it was in it. False, and nothing changed, if no turn does. */
    function turnTo(set, gap, most) {
      const keep = copyOf(f), g0 = gap();
      if (Math.abs(g0) < 0.0006) return true;
      for (let st = 0.5; st <= most; st += 0.5) {
        for (let dir = 1; dir >= -1; dir -= 2) {
          restore(keep); set(st * dir);
          if ((gap() <= 0) === (g0 <= 0)) continue;
          let same = (st - 0.5) * dir, other = st * dir;
          for (let it = 0; it < 12; it++) { const mid = (same + other) / 2; restore(keep); set(mid); if ((gap() <= 0) === (g0 <= 0)) same = mid; else other = mid; }
          restore(keep); set(g0 > 0 ? same : other);     // end just clear of the ground, never in it
          return true;
        }
      }
      restore(keep);
      return false;
    }
    function legTurn(i, shinOnly, withFoot) { return function (d) { const l = f["l" + i]; if (!shinOnly) l[0] += d; l[1] += d; if (withFoot) l[2] += d; }; }
    function armTurn(i) { return function (d) { f["a" + i][0] += d; f["a" + i][1] += d; }; }
    /** Move a wrist or ankle straight up or down, bending the elbow or knee as that takes. */
    function moveEnd(end, dy) {
      const j = solve(f, view), i = +end.charAt(1), arm = end.charAt(0) === "W", b = bendOf(j, end), c = ENDS[end], lim = f[(arm ? "a" : "l") + i];
      reach(j, end, [j[end][0], j[end][1] + dy], arm ? armScale(f, i) : legScale(f, i), Math.abs(b) > 1e-5 ? (b > 0 ? 1 : -1) : NATURAL[end]);
      lim[0] = ang(j[c[0]], j[c[1]]); lim[1] = ang(j[c[1]], j[end]);
    }
    function bringEnd(end, tag) { for (let n = 0; n < 5; n++) { const g = C()[tag]; if (g == null || Math.abs(g) < 0.0006) break; moveEnd(end, -g); } }
    /** Stand a foot on the ground it is at (no more than `win` above it). A straight leg swings from the hip and
        stays straight; a bent one bends more, or less. */
    function plantFoot(i, win) {
      const tag = "shoe" + i, v = C()[tag], l = f["l" + i];
      if (v == null || v > win || v < -0.35 || Math.abs(v) < 0.0008) return;
      if (Math.abs(wrap(l[0] - l[1])) < 12 && turnTo(legTurn(i), gapOf([tag]), 12)) return;
      bringEnd("A" + i, tag);
    }
    function steep(i) { return Math.abs(Math.sin(f["l" + i][1] * RAD)) > 0.6; }
    /** Does this leg kneel: shin along the ground behind the knee, foot in line with it, and near the ground? */
    function kneels(i, c, m) {
      const l = f["l" + i];
      const was = f0["l" + i];       // the workbook draws a kneeling foot in line with the shin, a lunging one on its toes
      return side && Math.abs(Math.sin(l[1] * RAD)) < 0.4 && Math.cos(l[1] * RAD) < 0 && Math.cos((was[2] - was[1]) * RAD) > 0.3 && c["leg" + i] - m < 0.13;
    }
    function layShin(i) { turnTo(legTurn(i, true, true), gapOf(["shoe" + i]), 25); }
    /** Set the body down on two supports at once, the hands (A) and the feet or knees (B), by turning it: all of it
        about the hands, or (mode "trunk") the trunk alone, so that arms and thighs stay upright, as on all fours. */
    /** The whole pose as it was (keep), turned by th degrees about a point. */
    function spin(keep, piv, th) {
      f.t = keep.t + th; f.h = keep.h + th;
      ["a1", "a2", "l1", "l2"].forEach(function (k) { f[k] = keep[k].map(function (v) { return v + th; }); });
      f.root = add(piv, ang(piv, keep.root) + th, dist(piv, keep.root));
    }
    function bothDown(A, B, mode) {
      const keep = copyOf(f), jb = solve(keep, view), piv = jb["W" + A[0].charAt(3)];
      function set(th) {
        if (mode === "trunk") { f.t = keep.t + th; f.h = keep.h + th; f.root = add(jb.S, f.t + 180, SEG.torso); }
        else spin(keep, piv, th);
        shift(-least(C(), A));
      }
      set(0);
      turnTo(set, function () { const v = C(); return least(v, B) - least(v, A); }, mode === "trunk" ? 25 : 12);
    }

    let c = C(), m = least(c, BODY);
    if (side) {
      // A foot behind a knee that is knelt on, on the floor, stands on its toes with the heel up: the shin then slopes up
      // a little from the knee. Everywhere else toes point only as far as an ankle goes.
      [1, 2].forEach(function (i) { const l = f["l" + i]; if (kneels(i, c, m) && !on["leg" + i] && !on["shoe" + i]) l[2] = l[1] + 90 + 12; });
      pointToes(f);
      c = C(); m = least(c, BODY);
    }
    const table = props.some(function (p) { return p.k === "table"; });
    const pinned = g0 && /[WEH]/.test(g0[0]) ? g0[0] : null;
    const sinT = Math.abs(Math.sin(f.t * RAD)), supine = Math.cos(f.t * RAD) < 0;
    let type = spec.type;
    if (!type) {
      if (pinned) type = "pinned";
      else if (!side) type = "plain";
      else if (sinT < 0.45 && c.trunk - m < (supine ? 0.075 : 0.03)) type = "lying";
      else if (c.trunk - m < 0.03) type = "seated";
      else if (!table && least(c, ["arm1", "arm2"]) - m < 0.045) type = "hands";
      else type = "standing";
    }
    if (type === "plane") shift(-c.trunk);      // drawn from a little above: the trunk lies on the mat, and what is nearer the viewer (knees, a hand) shows lower down the picture
    else if (type === "plain") {
      // seen from the front: a side plank rests on an arm and on the feet, or a knee
      const lowA = least(c, ["arm1", "arm2"]), legs = ["leg1", "leg2", "shoe1", "shoe2"], lowB = least(c, legs);
      const A = ["arm1", "arm2"].filter(function (k) { return c[k] - lowA < 0.03; }), B = legs.filter(function (k) { return c[k] != null && c[k] - lowB < 0.03; });
      if (lowA - m < 0.06 && lowB - m < 0.06 && Math.abs(Math.sin(f.t * RAD)) < 0.7) bothDown(A, B, "rigid"); else shift(-m);
    }
    else if (type === "pinned") {
      // held where the workbook says (hands on a chair, hips on a table): only what stands on the floor is set down
      const tag = pinned.charAt(0) === "H" ? "trunk" : "arm" + pinned.charAt(1);
      if (on[tag] && Math.abs(c[tag]) < 0.06) shift(-c[tag]);
      [1, 2].forEach(function (i) {
        if (side) plantFoot(i, 0.03);
        else if (C()["shoe" + i] < -0.003) turnTo(legTurn(i, false, true), gapOf(["shoe" + i]), 15);
      });
    } else if (type === "lying") {
      // what lies on the floor is the trunk, or the thighs of straight legs that lie along it, whichever is down first:
      // face down with the chest lifted, the body rests on the tops of the thighs and the legs stay flat
      const flat = [1, 2].filter(function (i) {
        const l = f["l" + i];
        return Math.abs(wrap(l[0] - l[1])) < 20 && Math.abs(Math.sin(l[0] * RAD)) < 0.3 && c["leg" + i] - c.trunk < 0.03;
      });
      // The hip end of the body: the pelvis, the bulge of each hip, and any leg that lies flat. Its lowest point.
      const hipEnd = function () {
        const jj = solve(f, view), out = { v: Infinity, at: null };
        eachPoint(f, view, props, function (tag, q) {
          const i = tag === "leg1" ? 1 : tag === "leg2" ? 2 : 0;
          if (tag !== "pelvis" && !(i && (flat.indexOf(i) >= 0 || dist(q, jj["H" + i]) < 0.09))) return;
          const tops = on[tag];
          let top = 0;
          if (tops) for (let k = 0; k < tops.length; k++) if (q[0] > tops[k][0] && q[0] < tops[k][1] && tops[k][2] > top) top = tops[k][2];
          if (q[1] - top < out.v) { out.v = q[1] - top; out.at = q; }
        }, jj);
        return out;
      };
      shift(-Math.min(c.trunk, hipEnd().v));
      // A body lying flat rests on both its shoulders and its hips. The shoulders are wider, so on its side the hips come
      // down a little further: the body tilts about whichever is down until the other is down too. Not when one end is
      // held up on purpose (a raised chest, lifted hips).
      c = C();
      if (hover !== "all" && c.chest != null) {
        const hp = hipEnd(), up = Math.max(c.chest, hp.v), down = Math.min(c.chest, hp.v);
        if (down < 0.004 && up > 0.004 && up < (side ? 0.03 : 0.07)) {
          const keep = copyOf(f), piv = (c.chest < hp.v ? c.chestAt : hp.at).slice();
          turnTo(function (d) { spin(keep, piv, d); }, function () { const q = C(), h = hipEnd().v; return Math.max(q.chest, h) - Math.max(0, -Math.min(q.chest, h)); }, 15);
          shift(-Math.min(C().trunk, hipEnd().v));
        }
      }
      [1, 2].forEach(function (i) {
        const tags = ["leg" + i, "shoe" + i];
        c = C();
        const v = least(c, tags), at = c[(c["leg" + i] <= v ? "leg" : "shoe") + i + "At"];
        if (steep(i) && c["shoe" + i] > -0.35 && c["shoe" + i] < 0.08) plantFoot(i, 0.08);                     // a foot the body is propped on
        else if (v < -0.004) {                                                                                 // a leg in the floor comes up:
          if (c["leg" + i] >= -0.004 && turnTo(legTurn(i, true, true), gapOf(["shoe" + i]), 30)) return;               // the knee gives if only the foot is in it
          if (dist(at, c.j["H" + i]) > 0.1) turnTo(legTurn(i, false, true), gapOf(tags), 40);
        }
        else if ((v > 0.006 || c["shoe" + i] > 0.006) && !hover) {                                             // a leg nearly down lies down
          turnTo(legTurn(i, false, true), function () { const q = C(); return Math.min(q["shoe" + i], q["leg" + i] + 0.004); }, 7);
        }
      });
      [1, 2].forEach(function (i) {
        const tag = "arm" + i;
        c = C();
        const v = c[tag], down = Math.sin(ang(c.j["S" + i], c.j["W" + i]) * RAD) < -0.5;
        if (!side && down && v < 0.03) {
          // Seen from the front, an arm set down on the floor in front of the body reaches towards the viewer: it is
          // straight and shows short, from the shoulder down to the hand on the floor.
          const a0 = f["a" + i][0], k = Math.max(0.35, Math.min(1, (c.j["S" + i][1] - 0.03) / ((SEG.ua + SEG.fa) * -Math.sin(a0 * RAD))));
          f["a" + i][1] = a0; f["a" + i + "s"] = [k, k];
        } else if (down && v < 0.03 && v > -0.35) bringEnd("W" + i, tag);                                      // a hand the body leans on
        else if (v < -0.004) { if (dist(c[tag + "At"], c.j["S" + i]) > 0.08) turnTo(armTurn(i), gapOf([tag]), 40); }
        // an arm that is still in the floor turns up out of it at the shoulder: an arm cannot lift a lying body
        if (C()[tag] < -0.003) turnTo(armTurn(i), gapOf([tag]), 70);
        else if (v > 0.006 && hover !== "all") turnTo(armTurn(i), function () { const q = C(); return Math.min(q[tag], q["fore" + i]); }, 15);
        // an arm that lies on the floor lies on it to the fingertips
        c = C();
        if (hover !== "all" && c.j["E" + i][1] < 0.07 && c["fore" + i] > 0.006 && c["fore" + i] < 0.12) turnTo(function (d) { f["a" + i][1] += d; }, gapOf(["fore" + i]), 35);
      });
      c = C();
      if (hover !== "all" && c.head < 0.07 && Math.abs(c.head) > 0.002) turnTo(function (d) { f.h += d; }, gapOf(["head"]), 40);
      else if (!side && hover !== "all" && c.arm2 < 0.012 && c.head < 0.2 && (c.j.W2[0] - c.j.C[0]) * (c.j.C[0] - c.j.S[0]) > 0) {
        // lying on the side with the bottom arm stretched out past the head: the head rests on that arm
        turnTo(function (d) { f.h += d; }, function () { return C().head - 0.066; }, 35);
      }
      const low = least(C(), BODY);
      if (low < -0.0006) shift(-low);
    } else if (type === "seated") {
      shift(-c.trunk);
      [1, 2].forEach(function (i) {
        if (steep(i)) plantFoot(i, 0.09);
        if (C()["arm" + i] < -0.004) bringEnd("W" + i, "arm" + i);
      });
    } else if (type === "hands") {
      const lowA = least(c, ["arm1", "arm2"]), A = ["arm1", "arm2"].filter(function (k) { return c[k] - lowA < 0.06; });
      const kn = [1, 2].filter(function (i) { return kneels(i, c, m); });
      let B = kn.map(function (i) { return "leg" + i; });
      if (!B.length) {
        const lowS = least(c, ["shoe1", "shoe2"]);
        B = ["shoe1", "shoe2"].filter(function (k) { return c[k] != null && c[k] - lowS < 0.05 && c[k] - lowA < 0.12; });
      }
      if (B.length) bothDown(A, B, kn.length ? "trunk" : "rigid"); else shift(-lowA);
      [1, 2].forEach(function (i) { if (kn.indexOf(i) < 0) plantFoot(i, B.indexOf("shoe" + i) < 0 ? 0 : 0.03); });
      kn.forEach(layShin);
    } else {
      const kn = [1, 2].filter(function (i) { return kneels(i, c, m); });
      const feet = [1, 2].filter(function (i) { return kn.indexOf(i) < 0 && c["shoe" + i] != null; });
      let near;
      if (kn.length) {
        // kneeling: the knee is on the ground, the shin and foot lie behind it, and the other foot stands
        for (let n = 0; n < 3; n++) {
          if (!table) shift(-Math.min.apply(null, kn.map(function (i) { return C()["leg" + i]; })));
          kn.forEach(layShin);
        }
        c = C();
        near = feet.filter(function (i) { return c["shoe" + i] < 0.09; });
      } else {
        // the body comes down onto the foot that stands flat; a foot on its toes gives way
        const lowS = least(c, feet.map(function (i) { return "shoe" + i; }));
        near = feet.filter(function (i) { return c["shoe" + i] - lowS < 0.09; });
        const flat = near.filter(function (i) { return Math.abs(Math.sin(f["l" + i][2] * RAD)) < 0.26; }), by = flat.length ? flat : near;
        if (!table && by.length) shift(-Math.max.apply(null, by.map(function (i) { return c["shoe" + i]; })));
      }
      near.forEach(function (i) { plantFoot(i, 0.09); });
    }
    if (side) pointToes(f);
    followProps(f, view, spec.edge);     // (a step whose edge has been put under the ball of the foot stays there)
    return f;
  }
  /** An exercise's poses, corrected where MOTION says to, each set down on the ground (see settle). */
  function framesOf(key) {
    if (settled[key]) return settled[key];
    const e = EX[key], m = MOTION[key] || {}, spec = GROUND[key] || {};
    let frames = e.frames;
    if (m.fix) frames = frames.map(function (f, i) { return m.fix[i] ? refit(f, m.fix[i], e) : f; });
    if (e.ground) {
      // a table is as high as the hands that hold it: if that puts the feet in the floor, table and body go up together
      const lift = Math.max.apply(null, frames.map(function (f) {
        if (!f.props.some(function (p) { return p.k === "table"; })) return 0;
        return Math.max(0, -least(clear(f, e.view, f.props, standsOn(f, e.view, f.props)), ["shoe1", "shoe2"]));
      }));
      if (lift > 0) frames = frames.map(function (f) {
        const g = copyOf(f);
        g.root[1] += lift;
        g.props = f.props.map(function (p) { return p.k === "table" ? Object.assign({}, p, { y: p.y + lift }) : p; });
        return g;
      });
      if (spec.block) frames = frames.map(function (f) {
        return Object.assign({}, f, { props: f.props.map(function (p) {
          return p.k !== "block" ? p : Object.assign({}, p, spec.block.h ? { h: spec.block.h } : {}, { gap: spec.block.gap || p.h - spec.block.slab });
        }) });
      });
      frames = frames.map(function (f) { return settle(f, e.view, spec); });
    }
    return (settled[key] = frames);
  }

  function ease(u) { return u <= 0 ? 0 : u >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * u); }
  /** Roughly where the body's weight is, as a height: used to tell lowering from lifting. */
  function heightOf(j) {
    const mid = function (a, b) { return (j[a][1] + j[b][1]) / 2; };
    return 0.46 * mid("H", "S") + 0.08 * j.C[1] + 0.1 * (mid("H1", "K1") + mid("H2", "K2")) + 0.06 * (mid("K1", "A1") + mid("K2", "A2")) +
      0.04 * (mid("S1", "E1") + mid("S2", "E2")) + 0.03 * (mid("E1", "W1") + mid("E2", "W2"));
  }
  /** Each step's share of the cycle. Lowering under control takes longer than lifting, as the workbook teaches
      ("lower slowly, 2 to 3 seconds"). Moves with a natural speed of their own (jumps, running) keep even steps. */
  function timeCuts(t) {
    const shares = t.legs.map(function (leg) {
      if (t.m.pace) return 1;
      const d = heightOf(leg.b.j) - heightOf(leg.a.j);
      return d < -0.008 ? 1.3 : d > 0.008 ? 0.82 : 1;
    });
    const total = shares.reduce(function (x, y) { return x + y; }, 0), cuts = [0];
    shares.forEach(function (v) { cuts.push(cuts[cuts.length - 1] + v / total); });
    cuts[cuts.length - 1] = 1;
    return cuts;
  }
  /** Which step of the cycle a moment falls in, and how far through it (0..1). */
  function stepAt(t, phase) {
    const c = t.cuts;
    let k = 0;
    while (k < c.length - 2 && phase >= c[k + 1]) k++;
    return { k: k, w: (phase - c[k]) / (c[k + 1] - c[k]) };
  }
  /** Where the body's weight is along the floor, from the joints. */
  function weightX(j) {
    const mid = function (a, b) { return (j[a][0] + j[b][0]) / 2; };
    return 0.46 * mid("H", "S") + 0.08 * j.C[0] + 0.1 * (mid("H1", "K1") + mid("H2", "K2")) + 0.045 * (mid("K1", "A1") + mid("K2", "A2")) +
      0.015 * (mid("A1", "T1") + mid("A2", "T2")) + 0.03 * (mid("S1", "E1") + mid("S2", "E2")) + 0.02 * (mid("E1", "W1") + mid("E2", "W2"));
  }
  /** The body u of the way through one step of a move (0..1), set on its planted points: everything but the hands and
      feet that step or swing on that step. Returns {f, j}. */
  function bodyAt(t, leg, u) {
    const e = t.e, a = leg.a, b = leg.b;
    const sideOn = t.e.view === "side", rel = blendRel(a.rel, b.rel, u, leg.turn, sideOn);
    if (leg.fold) Object.keys(leg.fold).forEach(function (end) {
      // A leg that swings up past the edge of a step folds first and swings after (and coming down, swings back first
      // and unfolds after), so the foot goes over the step, not through it.
      const k = "l" + end.charAt(1), d = leg.fold[end], up = Math.abs(b.rel[k][1]) > Math.abs(a.rel[k][1]);
      const early = smoothstep(u / (1 - d)), late = smoothstep((u - d) / (1 - d));
      const one = blendRel(a.rel, b.rel, up ? late : early, leg.turn, sideOn), two = blendRel(a.rel, b.rel, up ? early : late, leg.turn, sideOn);
      rel[k] = [one[k][0], two[k][1], two[k][2]];
    });
    if (leg.pike) {
      // the hips lift on the way, about the shoulders, which makes room for the legs to swing through under the body
      const d = leg.pike * Math.sin(Math.PI * u);
      rel.t -= d; rel.hr += d * 0.6;
      ["a1", "a2", "l1", "l2"].forEach(function (k) { rel[k][0] += d; });
    }
    // place the hip so the anchor stays where it should be
    const j0 = solve(fromRel(rel, [0, 0]), e.view);
    let rootPt;
    if (leg.anchor) { const to = [leg.to[0], lerp(leg.rise[0][1], leg.rise[1][1], u)]; rootPt = [to[0] - j0[leg.anchor][0], to[1] - j0[leg.anchor][1]]; }
    else { rootPt = lerpP(a.j.H, b.j.H, u); if (t.m.hop) rootPt[1] += t.m.hop * Math.sin(Math.PI * u); }
    const f = fromRel(rel, rootPt);
    let j = solve(f, e.view);
    if (leg.under) {
      // a trunk that rests on its hips stays on the floor as it turns about them: its underside is as far off the floor
      // as its poses have it (turning about the shoulders, the shoulders themselves keep it down)
      const up = lerp(leg.under[0], leg.under[1], u) - trunkLow(j, f, e.view, leg.lying);
      if (Math.abs(up) > 1e-6) { f.root = [rootPt[0], rootPt[1] + up]; j = solve(f, e.view); }
    }
    if (e.ground && e.view === "side" && leg.anchor && /^[ABL]/.test(leg.anchor)) {
      // the foot the body turns about stays on the floor, not in it, as it rolls from heel to toe
      const i = leg.anchor.charAt(1), low = Math.min(j["B" + i][1], j["L" + i][1]);
      if (low < -0.0005) { f.root = [f.root[0], f.root[1] - low]; j = solve(f, e.view); }
    }
    leg.locks.forEach(function (end) {
      const k = leg.by[end];
      settleEnd(j, f, end, aimAt(j, end, k, [leg.spot[k][0], lerp(a.j[k][1], b.j[k][1], u)]), e.view, t.bend[end]);
      if (e.ground && e.view === "side" && end.charAt(0) === "A") {
        // a planted foot that turns a little on the way stays on the floor, not in it
        const i = end.charAt(1), low = Math.min(j["B" + i][1], j["L" + i][1]);
        if (low < -0.0005 && low > -0.03) settleEnd(j, f, end, [j[end][0], j[end][1] - low], e.view, t.bend[end]);
      }
    });
    return { f: f, j: j };
  }
  /** The point a stepping hand or foot is set down by: the wrist; for a foot its ball, or its heel if that is what
      meets the ground. */
  function stepPoint(leg, end) {
    if (end.charAt(0) === "W") return end;
    const i = end.charAt(1), a = leg.a.j, b = leg.b.j;
    return (a["L" + i][1] + b["L" + i][1] < a["B" + i][1] + b["B" + i][1] ? "L" : "B") + i;
  }
  /** Set each hand or foot that steps to a new place on this step of a move s of the way there (0..1), lifted on the
      way unless it slides. */
  function placeSteps(t, leg, f, j, s) {
    leg.steps.forEach(function (end) {
      const k = stepPoint(leg, end), p = lerpP(aimAt(j, end, k, leg.a.j[k]), aimAt(j, end, k, leg.b.j[k]), s);
      const lift = t.m.slide ? 0 : Math.min(0.06, dist(leg.a.j[end], leg.b.j[end]) * 0.4) * Math.sin(Math.PI * s);
      settleEnd(j, f, end, [p[0], p[1] + lift], t.e.view, t.bend[end]);
    });
  }
  /** Which foot the body stands on while its other foot steps to a new place, if that is what this step of a move is
      (seen from the side, and with no hand holding on to anything): "1", "2" or null. */
  function standsOnOne(t, leg) {
    const i = leg.anchor && /^[ABL]/.test(leg.anchor) ? leg.anchor.charAt(1) : null;
    if (!i || t.e.view !== "side" || !leg.steps.some(function (end) { return end.charAt(0) === "A"; })) return null;
    return leg.locks.some(function (end) { return end.charAt(0) === "W"; }) ? null : i;
  }
  /** The body u of the way through a step of a move, with its stepping hands and feet s of the way to their new
      places. Standing on one foot, the hips are kept over that foot as far as `keep` says (0..1): a person reaches a
      foot back into a lunge by bending the standing knee forwards over the toes, with the weight still on that foot,
      and only then sits back onto the foot that has landed. */
  function stepBody(t, leg, u, s, keep) {
    const q = bodyAt(t, leg, u), f = q.f, j = q.j, view = t.e.view, i = standsOnOne(t, leg);
    placeSteps(t, leg, f, j, s);
    if (!i || !(keep > 0)) return q;
    const end = "A" + i, root0 = f.root.slice(), ankle = j[end].slice();
    const move = function (dx) {
      f.root = [root0[0] + dx, root0[1]];
      const j2 = solve(f, view);
      Object.keys(j2).forEach(function (k) { j[k] = j2[k]; });
      settleEnd(j, f, end, ankle, view, t.bend[end]);       // the standing foot stays where it is: its knee gives
      placeSteps(t, leg, f, j, s);
    };
    let dx = 0;
    for (let n = 0; n < 6; n++) {
      // (a step is a small fall onto the foot that lands: the weight may lead the standing foot by a few centimetres)
      const x = weightX(j), lo = Math.min(j["L" + i][0], j["B" + i][0]) - 0.03, hi = Math.max(j["L" + i][0], j["B" + i][0]) + 0.03;
      const need = x < lo ? lo - x : x > hi ? hi - x : 0;
      if (Math.abs(need) < 4e-4) break;
      dx += need * 1.15;
      move(dx);
    }
    if (keep < 1 && dx) move(dx * keep);
    return q;
  }
  /** When the stepping foot is in the air, as a part {from, to} of a step that the body does standing on its other
      foot: from the start until the foot can reach its new place (stepping away from the standing foot), or from when
      it can no longer stay on its old place until the end (stepping home). whole: not such a step, and the hand or foot
      moves all through it. */
  function stepWindow(t, leg) {
    const i = standsOnOne(t, leg);
    if (!i) return { from: 0, to: 1, whole: true };
    const end = leg.steps.filter(function (x) { return x.charAt(0) === "A"; })[0], k = stepPoint(leg, end), N = 20;
    const away = Math.abs(leg.b.j[k][0] - leg.b.j[leg.anchor][0]) > Math.abs(leg.a.j[k][0] - leg.a.j[leg.anchor][0]);
    const reaches = function (u) { return dist(stepBody(t, leg, u, away ? 1 : 0, 1).j[k], (away ? leg.b : leg.a).j[k]) < 0.004; };
    let n;
    if (away) { n = N; while (n > 0 && reaches((n - 1) / N)) n--; return { from: 0, to: Math.max(0.3, n / N), away: true }; }
    n = 0;
    while (n < N && reaches((n + 1) / N)) n++;
    return { from: Math.min(0.7, n / N), to: 1, away: false };
  }
  /** Pose at a point in the cycle, phase 0..1. Returns {f, j, label, fade} (fade: the next pose to blend in, for swaps). */
  function at(t, phase) {
    const e = t.e;
    phase = ((phase % 1) + 1) % 1;
    if (t.cyc) {
      const k = phase * 8, f = runPose(k, t.cyc);
      let j = solve(f, "side");
      const low = lowFoot(j, f);
      if (low < 0) { f.root = [0, f.root[1] - low]; j = solve(f, "side"); }     // nothing goes through the floor
      return { f: f, j: j, label: -1, props: [], k: k };
    }
    if (t.m.still != null) {
      // a held position is not frozen: the chest rises and falls a little
      const s = t.stops[0];
      return { f: Object.assign({}, s.f, { bend: (s.f.bend || 0) - 0.0035 * (0.5 - 0.5 * Math.cos(2 * Math.PI * phase)) }), j: s.j, label: s.i, props: s.props };
    }
    if (t.m.swap) {
      const n = t.stops.length, k = Math.floor(phase * n) % n, w = (phase * n) % 1, s = t.stops[k];
      return { f: s.f, j: s.j, label: s.i, props: s.props };
    }
    const hold = t.m.hold, at0 = stepAt(t, phase), w = at0.w;
    const leg = t.legs[at0.k], a = leg.a, b = leg.b;
    const u = ease(w < hold ? 0 : (w - hold) / (1 - hold));
    const win = leg.steps.length ? leg.win || (leg.win = stepWindow(t, leg)) : null;
    let q;
    if (!win) q = bodyAt(t, leg, u);
    else if (win.whole) { q = bodyAt(t, leg, u); placeSteps(t, leg, q.f, q.j, u); }
    else {
      // Standing on one foot while the other steps: the foot is in the air for part of the step, and through that part
      // the hips stay over the standing foot. They sit back once the foot has landed (or come forward before it lifts).
      const s = smoothstep((u - win.from) / (win.to - win.from));
      const keep = win.away ? 1 - smoothstep((u - win.to) / Math.max(1e-6, 1 - win.to)) : smoothstep(u / Math.max(1e-6, win.from));
      q = stepBody(t, leg, u, s, keep);
    }
    const f = q.f, j = q.j;
    function settle(end, target) { settleEnd(j, f, end, target, e.view, t.bend[end]); }
    // a foot that swings or steps keeps its ankle within what an ankle can do: toes up 35 degrees past a right angle at
    // most, and pointed only as far as pointLimit allows
    if (e.view === "side") [1, 2].forEach(function (i) {
      const end = "A" + i;
      if (leg.locks.indexOf(end) >= 0 || (leg.anchor && CHAIN[leg.anchor] === end)) return;
      const A = j[end], sh = ang(j["K" + i], A), al = wrap(ang(A, j["T" + i]) - sh - 90);
      const lim = al > 35 ? 35 : al < pointLimit() ? pointLimit() : null;
      if (lim == null) return;
      j["T" + i] = add(A, sh + 90 + lim, SEG.ft); j["B" + i] = ballOf(A, sh + 90 + lim, "side", j["T" + i]); j["L" + i] = heelOf(A, sh + 90 + lim);
    });
    // nothing that moves freely goes through the floor
    if (e.ground) Object.keys(ENDS).forEach(function (end) {
      if (leg.locks.indexOf(end) >= 0 || (leg.anchor && CHAIN[leg.anchor] === end)) return;
      const i = end.charAt(1), isArm = end.charAt(0) === "W";
      // (a hand under a forearm that points down lies flat, which needs its wrist a little higher than a hand lying along the floor)
      const downArm = isArm && Math.sin(ang(j["E" + i], j[end]) * RAD) <= (j["S" + i][1] - j[end][1] > 0.15 ? -0.06 : -0.34);
      const low = isArm ? j[end][1] - (downArm ? PALM + 0.0002 : Math.max(PALM, 0.03 * PALM / 0.0395)) : e.view === "side" ? Math.min(j["B" + i][1], heelOf(j["A" + i], ang(j["A" + i], j["T" + i]))[1]) : Math.min(j["T" + i][1] - 0.015, j["A" + i][1] - 0.043);
      // a foot on its way to or from a place off the floor swings clear of the floor; it does not drag along it
      const clearBy = !isArm && leg.swing.indexOf(end) >= 0 ? 0.05 * Math.sin(Math.PI * u) : 0;
      // (lifted clear the way the limb bends now: the move's usual bend could fold an elbow bent the other way over to
      // its far side, in a single frame, as the hand reached the floor: the Russian twist did, 18 cm at the elbow)
      if (low < clearBy - 0.0005) { const bb = bendOf(j, end); settleEnd(j, f, end, [j[end][0], j[end][1] + clearBy - low], e.view, Math.abs(bb) > 1e-4 ? (bb > 0 ? 1 : -1) : t.bend[end]); }
    });
    return { f: f, j: j, label: u < 0.5 ? a.i : b.i };
  }

  /** The frame every moment of the cycle fits in, from the drawn outlines, so the figure never changes size while it moves.
      Also decides whether the exercise gets a mat, and where. */
  function viewBox(t) {
    const pts = [[0, 0]], e = t.e;
    const samples = t.m.still != null || t.m.swap ? [] : Array.from({ length: 48 }, function (_, i) { return at(t, i / 48); });
    t.stops.forEach(function (s) { samples.push({ f: s.fit || s.f, j: s.j }); });
    samples.forEach(function (s) { bodyOps(s.j, s.f, e.view, [], pts); });
    (t.m.swap ? t.stops : [t.stops[t.m.base || 0] || t.stops[0]]).forEach(function (s) {
      s.props.forEach(function (p) { if (!isHeld(p)) propPoints(p).forEach(function (q) { pts.push(q); }); });
    });
    if (t.props && t.props.some(isHeld)) samples.forEach(function (s) {
      const pl = placed(t.props, s.j);
      pl.back.concat(pl.front).forEach(function (p) { if (p.placed) propPoints(p).forEach(function (q) { pts.push(q); }); });
    });
    t.mat = matFor(e, e.ground ? samples.map(function (s) { return s.j; }) : [t.stops[0].j], t.props, t.key);
    matPoints(e, t.mat).forEach(function (q) { pts.push(q); });
    const b = boxOf(pts, e);
    // room above the head for the label that names each position
    if (e.labels && t.stops.some(function (s) { return shownLabel(e, s.i); })) b[3] += 0.1;
    return b;
  }

  /** How far a planted point is from its place: along the ground, and outside the heights its two poses rest at. */
  function strayOf(leg, j, k) {
    k = k || leg.anchor;
    const lo = Math.min(leg.a.j[k][1], leg.b.j[k][1]), hi = Math.max(leg.a.j[k][1], leg.b.j[k][1]), y = j[k][1];
    return Math.hypot(j[k][0] - leg.spot[k][0], y < lo ? lo - y : y > hi ? y - hi : 0);
  }
  /** Where the animation strays from the workbook's poses, for the tests and for checking new poses:
      props: how far a prop would have to jump between poses; slide: how far a planted point is from where a pose put it. */
  function diag(key) {
    const t = track(key), out = { props: 0, slide: 0 };
    if (t.m.still != null || t.m.swap) return out;
    t.stops.forEach(function (s) {
      s.props.forEach(function (p, i) {
        if (!fixed(p)) return;
        const q0 = propPoints(t.props[i]), q1 = propPoints(p);
        q0.forEach(function (q, k) { out.props = Math.max(out.props, dist(q, q1[k])); });
      });
    });
    t.legs.forEach(function (leg) {
      leg.locks.map(function (end) { return leg.by[end]; }).concat(leg.anchor ? [leg.anchor] : []).forEach(function (k) {
        out.slide = Math.max(out.slide, strayOf(leg, leg.a.j, k), strayOf(leg, leg.b.j, k));
      });
    });
    return out;
  }

  // ------------------------------------------------------------ drawing a moment
  function chip(text, x, y, bad, h) {
    const w = h * (0.5 + text.length * 0.56);
    return { d: pathOf([roundRect(x, y - h, x + w, y, h * 0.3)]), fill: bad ? "#c2332f" : "#27324a", text: text, tx: x + w / 2, ty: y - h * 0.72, size: h * 0.62 };
  }
  function shownLabel(e, i) {
    const l = e.labels && e.labels[i];
    return l && !/^\d+$/.test(l) && l !== "HOLD" ? l : "";
  }
  /** Paint list for one moment of a track: floor, mat, shadow, props, then the figure. */
  function sceneOps(t, s, look) {
    const ops = [], e = t.e, props = s.props || t.props, pl = placed(props, s.j);
    floorOps(e, t.view[0], t.view[2], t.mat, ops);
    if (t.cyc && t.cyc.v) ops.push(groundMarks(t, s.k || 0));
    if (e.ground && !(t.mat && t.mat.length === 4)) ops.push(shadowOp(s.j));
    pl.back.forEach(function (p) {
      if (p.k === "towel") p = Object.assign({}, p, { x: (s.j.T1[0] + s.j.T2[0]) / 2 });
      propOps(p, ops);
    });
    const o = optFor(t.key, look, pl.still);
    o.eye = s.eye;
    bodyOps(s.j, s.f, e.view, ops, null, o);
    pl.front.forEach(function (p) { propOps(p, ops); });
    return ops;
  }
  function chipSize(b) { return Math.max(0.06, Math.min(0.12, (b[3] - b[1]) * 0.085)); }
  function vbOf(b) { return [n(b[0]), n(-b[3]), n(b[2] - b[0]), n(b[3] - b[1] + 0.02)]; }
  function labelSvg(c) {
    return '<path d="' + c.d + '" fill="' + c.fill + '"/><text x="' + n(c.tx) + '" y="' + n(-c.ty) + '" font-size="' + n(c.size) + '" font-weight="700" font-family="-apple-system,system-ui,sans-serif" fill="#fff" text-anchor="middle">' + c.text + "</text>";
  }
  /** One moment of an exercise's cycle as an SVG string (phase 0..1), in the cycle's fixed frame. */
  function frameSvg(key, phase, look) {
    const t = track(key), s = at(t, phase || 0), lab = shownLabel(t.e, s.label);
    let out = svgOpen(t.view) + opsSvg(sceneOps(t, s, look));
    if (lab) out += labelSvg(chip(lab, t.view[0] + 0.01, t.view[3] - 0.005, /AVOID/.test(lab), chipSize(t.view)));
    return out + "</svg>";
  }

  // ------------------------------------------------------------ the workbook's still poses, side by side
  /** All of an exercise's workbook poses in a row, labelled as in the workbook (GOOD / AVOID, Y-T-W, 1-2-3). */
  function strip(key, look) {
    const e = EX[key];
    if (!e) return "";
    let x = 0, body = "";
    // the poses as the animation uses them (lined up on the same props), else as the workbook drew them
    const t = track(key);
    const boxes = framesOf(key).map(function (f0, i) {
      const s = t.legs.length ? t.stops.filter(function (q) { return q.i === i && !q.mir; })[0] : null, raw = e.frames[i].root;
      const off = s ? [s.j.H[0] - raw[0], s.j.H[1] - raw[1]] : [f0.root[0] - raw[0], f0.root[1] - raw[1]];
      const arrows = (f0.arrows || []).map(function (ar) { return ar.map(function (q) { return [q[0] + off[0], q[1] + off[1]]; }); });
      const f = s ? Object.assign({}, s.fit || s.f, { props: t.props, arrows: arrows }) : f0;
      const j = s ? s.j : solve(f, e.view), pts = [[0, 0]];
      bodyOps(j, f, e.view, [], pts);
      const pl = placed(f.props, j);
      pl.back.concat(pl.front).forEach(function (p) { propPoints(p).forEach(function (q) { pts.push(q); }); });
      if (t.mat && t.mat.length === 4 && e.ground) pts.push([j.H[0], t.mat[1] - 0.01], [j.H[0], t.mat[3]]);      // a mat drawn as a surface is part of the picture
      return { j: j, f: f, b: boxOf(pts, e) }; });
    const top = Math.max.apply(null, boxes.map(function (q) { return q.b[3]; })) + 0.1, low = Math.min.apply(null, boxes.map(function (q) { return q.b[1]; })), gap = 0.08;
    boxes.forEach(function (q, i) {
      const dx = x - q.b[0], ops = [], jj = shifted(q.j, dx), props = q.f.props.map(function (p) { return shiftProp(p, dx); }), pl = placed(props, jj);
      const plane = t.mat && t.mat.length === 4;
      floorOps(e, x, x + q.b[2] - q.b[0], plane ? [x + 0.01, t.mat[1], x + q.b[2] - q.b[0] - 0.01, t.mat[3]] : null, ops);
      if (e.ground && !plane) ops.push(shadowOp(jj));
      pl.back.forEach(function (p) { propOps(p, ops); });
      bodyOps(jj, q.f, e.view, ops, null, optFor(key, look, pl.still));
      pl.front.forEach(function (p) { propOps(p, ops); });
      (q.f.arrows || []).forEach(function (ar) { arrowOps(ar.map(function (pt) { return [pt[0] + dx, pt[1]]; }), ops); });
      body += opsSvg(ops);
      const lab = e.labels ? e.labels[i] : e.frames.length > 1 ? String(i + 1) : "";
      if (lab) body += labelSvg(chip(lab, x, top - 0.01, /AVOID/.test(lab), 0.075));
      x += q.b[2] - q.b[0] + gap;
      if (i < boxes.length - 1) body += '<path d="M' + n(x - gap / 2) + " " + n(-top + 0.02) + "V" + n(-low) + '" stroke="#c3cad6" stroke-width="4" stroke-dasharray="14 12"/>';
    });
    return svgOpen([-0.01, low, x - gap + 0.01, top], "strip") + body + "</svg>";
  }

  // ------------------------------------------------------------ playing
  // One clock for every figure on screen. It runs only while a figure is showing and stops while paused.
  const playing = [];
  const NS = "http://www.w3.org/2000/svg";
  let clock = 0, last = 0, paused = false, raf = 0, motionOK = true;
  // A figure scrolled out of sight, or under something drawn over it (the app says what: an open sheet, the workout
  // screen), is not drawn; its clock runs on, so it is in step when it shows again. A 3D figure saves a whole render.
  let coveredBy = null;
  const sight = root.IntersectionObserver ? new root.IntersectionObserver(function (list) {
    list.forEach(function (en) { en.target.figInSight = en.isIntersecting; });
  }, { rootMargin: "40px" }) : null;
  function showing(a) {
    if (a.box.figInSight === false) return false;
    return !(coveredBy && coveredBy(a.box));
  }
  const epochs = {};
  try { motionOK = !(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (err) { motionOK = true; }
  const settings = { on: true };

  const BREATH = 4.4; // seconds for one breath in a held position
  /** Eyes blink now and then: 1 is open, a small number is shut. */
  function eyeAt(now) { const c = now % 4.7; return c < 0.14 || (c > 2.9 && c < 3.02 && Math.floor(now / 4.7) % 3 === 0) ? 0.12 : 1; }
  function periodOf(t, tempo) {
    const per = t.m.pace || tempo || 3.2;
    return Math.max(t.m.cycle ? 0.6 : 0.9, Math.min(12, per * (t.m.reps || 1)));
  }
  function el(name, attrs) {
    const x = document.createElementNS(NS, name);
    Object.keys(attrs).forEach(function (k) { x.setAttribute(k, attrs[k]); });
    return x;
  }
  function setPath(p, o) {
    p.setAttribute("d", o.d);
    p.setAttribute("fill", o.fill || "none");
    if (o.stroke) {
      p.setAttribute("stroke", o.stroke); p.setAttribute("stroke-width", n(o.sw)); p.setAttribute("stroke-linejoin", "round");
      if (o.cap) p.setAttribute("stroke-linecap", "round");
      if (o.po) p.setAttribute("paint-order", "stroke");
    }
    if (o.op != null) p.setAttribute("opacity", o.op);
  }
  /** Show an exercise moving inside box (any element). opts.tempo: seconds per rep. opts.look: "person" or "muscles".
      Returns false if there is no figure for it. */
  function play(box, key, opts) {
    if (!EX[key]) return false;
    opts = opts || {};
    const t = track(key), vb = vbOf(t.view), still = !motionOK || !settings.on;
    box.innerHTML = "";
    // the chosen 3D person is on the way (the first seconds after opening): an empty stage, not the drawing
    if (root.Body3D && root.Body3D.waiting && root.Body3D.waiting()) {
      box.insertAdjacentHTML("beforeend", '<span class="fig3d-wait" aria-hidden="true"></span>');
      return true;
    }
    // a realistic 3D person instead of the drawing, when one is chosen and can be shown (body3d.js)
    const b3 = root.Body3D && root.Body3D.wants(key, opts.look) ? root.Body3D : null;
    const svg = b3 ? b3.mount(box, key) : el("svg", { viewBox: vb.join(" "), class: "fig anim", "aria-hidden": "true" });
    if (!b3) box.appendChild(svg);
    const a = { box: box, svg: svg, t: t, key: key, look: opts.look, period: t.m.still != null ? BREATH : periodOf(t, opts.tempo), groups: [], paths: [], label: null, b3: b3 };
    if (b3) { /* drawn whole each time */ }
    else if (t.m.swap) {
      // versions of one position: each drawn once, shown in turn
      t.stops.forEach(function (s, i) {
        const g = el("g", { opacity: i ? 0 : 1 });
        sceneOps(t, s, a.look).forEach(function (o) { const p = el("path", {}); setPath(p, o); g.appendChild(p); });
        const lab = shownLabel(t.e, s.i);
        if (lab) g.insertAdjacentHTML("beforeend", labelSvg(chip(lab, t.view[0] + 0.01, t.view[3] - 0.005, false, chipSize(t.view))));
        svg.appendChild(g);
        a.groups.push(g);
      });
    } else {
      const g = el("g", {});
      sceneOps(t, at(t, 0), a.look).forEach(function (o) { const p = el("path", {}); setPath(p, o); g.appendChild(p); a.paths.push(p); });
      svg.appendChild(g);
      // a label that names each position; not on fast moves, where it would flicker
      if (t.e.labels && !t.m.pace && t.stops.some(function (s) { return shownLabel(t.e, s.i); })) {
        a.label = el("g", {});
        svg.appendChild(a.label);
      }
    }
    if (still) { draw(a, 0); return true; }
    const prev = epochs[key];
    a.start = prev && clock - prev.seen < 2 ? prev.start : clock;
    playing.push(a);
    if (sight) sight.observe(box);
    draw(a, clock);
    if (!raf) { last = 0; raf = root.requestAnimationFrame(tick); }
    return true;
  }
  function draw(a, now) {
    const t = a.t, phase = ((now - (a.start || 0)) / a.period) % 1;
    if (a.b3) { a.b3.draw(a.svg, a.key, phase, a.look); return; }
    if (t.m.swap) {
      const n2 = t.stops.length, k = Math.floor(phase * n2) % n2, w = (phase * n2) % 1, f = w > 0.85 ? (w - 0.85) / 0.15 : 0;
      a.groups.forEach(function (g, i) { g.setAttribute("opacity", i === k ? 1 - f : i === (k + 1) % n2 ? f : 0); });
      return;
    }
    const s = at(t, phase);
    s.eye = a.start == null ? 1 : eyeAt(now);
    const ops = sceneOps(t, s, a.look);
    if (ops.length !== a.paths.length) return;
    for (let i = 0; i < ops.length; i++) if (a.paths[i].getAttribute("d") !== ops[i].d) a.paths[i].setAttribute("d", ops[i].d);
    if (a.label) {
      const lab = shownLabel(t.e, s.label);
      if (lab !== a.labelText) { a.labelText = lab; a.label.innerHTML = lab ? labelSvg(chip(lab, t.view[0] + 0.01, t.view[3] - 0.005, /AVOID/.test(lab), chipSize(t.view))) : ""; }
    }
  }
  function tick(ms) {
    raf = 0;
    const dt = last ? Math.min(0.1, (ms - last) / 1000) : 0;
    last = ms;
    if (!paused) clock += dt;
    for (let i = playing.length - 1; i >= 0; i--) {
      const a = playing[i];
      if (!a.svg.isConnected) { playing.splice(i, 1); if (sight && !playing.some(function (b) { return b.box === a.box; })) sight.unobserve(a.box); continue; }
      epochs[a.key] = { start: a.start, seen: clock };
      if (!paused && showing(a)) draw(a, clock);
    }
    if (playing.length) raf = root.requestAnimationFrame(tick);
  }
  /** Fill every element with data-anim="key" (and optional data-tempo and data-look) under scope. */
  function scan(scope) {
    const kind = root.Body3D ? root.Body3D.kind() : "";
    (scope || document).querySelectorAll("[data-anim]").forEach(function (box) {
      const want = box.getAttribute("data-anim") + "|" + (box.getAttribute("data-look") || "") + "|" + kind;
      if (box.getAttribute("data-anim-on") === want) return;
      box.setAttribute("data-anim-on", want);
      play(box, box.getAttribute("data-anim"), { tempo: +box.getAttribute("data-tempo") || 0, look: box.getAttribute("data-look") });
    });
  }

  /** How well an exercise's cycle holds together, sampled at n points, for the tests:
      slide: furthest a planted point strays; floor: deepest any joint goes below the floor; length: worst limb
      stretch; loop: jump where the cycle starts again. */
  function audit(key, n) {
    const t = track(key), e = t.e, out = { slide: 0, floor: 0, length: 0, loop: 0 };
    n = n || 60;
    const R = { T: 0.012, A: 0.035, W: 0.025, K: 0.035, E: 0.03, H: 0.05, S: 0.05, C: 0.05 };
    const bones = [["S1", "E1", "ua"], ["E1", "W1", "fa"], ["H1", "K1", "th"], ["K1", "A1", "sh"], ["H2", "K2", "th"], ["K2", "A2", "sh"]];
    for (let i = 0; i < n; i++) {
      const phase = i / n, s = at(t, phase), j = s.j;
      bones.forEach(function (b) {
        // a lower leg or an arm that points towards or away from the viewer is drawn short
        const i = b[0].charAt(1), shown = b[2] === "th" ? legScale(s.f, i)[0] : b[2] === "sh" ? legScale(s.f, i)[1] : b[2] === "ua" ? armScale(s.f, i)[0] : armScale(s.f, i)[1];
        out.length = Math.max(out.length, Math.abs(dist(j[b[0]], j[b[1]]) - SEG[b[2]] * Math.abs(shown)));
      });
      if (floorLine(key)) Object.keys(j).forEach(function (k) { if (R[k.charAt(0)]) out.floor = Math.max(out.floor, -(j[k][1] - R[k.charAt(0)] * 0.5)); });
      if (t.legs.length) {
        const leg = t.legs[stepAt(t, phase).k];
        leg.locks.map(function (end) { return leg.by[end]; }).concat(leg.anchor ? [leg.anchor] : []).forEach(function (k) { out.slide = Math.max(out.slide, strayOf(leg, j, k)); });
      }
    }
    if (t.legs.length) {
      const a = at(t, 0).j, b = at(t, 1 - 1e-9).j;
      Object.keys(a).forEach(function (k) { out.loop = Math.max(out.loop, dist(a[k], b[k])); });
    }
    return out;
  }

  /** Where the shoes are at a moment of an exercise (for the tests): the lowest point of any shoe, and how flat the
      flattest toe cap lies (its width over its height). */
  function footCheck(key, phase) {
    const t = track(key), s = at(t, phase), out = { low: Infinity, flat: 0 };
    parts(s.j, s.f, t.e.view, optFor(key, "", s.props || t.props)).forEach(function (g) {
      if (g.m !== "sole" && g.m !== "toe" && g.m !== "shoe") return;
      g.shapes.forEach(function (sh) {
        const xs = sh.map(function (q) { return q[0]; }), ys = sh.map(function (q) { return q[1]; });
        out.low = Math.min(out.low, Math.min.apply(null, ys));
        if (g.m === "toe") out.flat = Math.max(out.flat, (Math.max.apply(null, xs) - Math.min.apply(null, xs)) / (Math.max.apply(null, ys) - Math.min.apply(null, ys)));
      });
    });
    return out;
  }
  /** How many shapes the muscles view lights for an exercise's main and other muscles (for the tests). */
  function litCount(key) {
    const e = EX[key], f = e.frames[0], out = { m1: 0, m2: 0 };
    parts(solve(f, e.view), f, e.view, optFor(key, "muscles", f.props)).forEach(function (g) { if (out[g.m] != null) out[g.m] += g.shapes.length; });
    return out;
  }

  root.Figure = {
    has: function (key) { return !!EX[key]; }, keys: Object.keys(EX),
    play: play, scan: scan, strip: strip, frame: frameSvg, still: still,
    pause: function (on) { paused = !!on; },
    /** Start every moving figure under scope again from its first pose, and set its seconds per rep. */
    restart: function (scope, tempo) {
      playing.forEach(function (a) {
        if (scope && !scope.contains(a.svg)) return;
        a.start = clock;
        if (tempo) { a.period = periodOf(a.t, tempo); a.base = 0; }
        delete epochs[a.key];
      });
    },
    /** Play every moving figure under scope at a speed (factor 2 is half speed), carrying on from where it is. */
    speed: function (scope, factor) {
      playing.forEach(function (a) {
        if (scope && !scope.contains(a.svg)) return;
        if (!a.base) a.base = a.period;
        const phase = (((clock - (a.start || 0)) / a.period) % 1 + 1) % 1;
        a.period = a.base * (factor || 1);
        a.start = clock - phase * a.period;
      });
    },
    setOn: function (on) { settings.on = on !== false; },
    /** What is drawn over figures: fn(box) says whether the figure in box is hidden under something (it is not
        drawn while it is). */
    setCovered: function (fn) { coveredBy = typeof fn === "function" ? fn : null; },
    /** Draw every figure under scope afresh (after the 3D character has loaded or been changed). */
    refresh: function (scope) { (scope || document).querySelectorAll("[data-anim-on]").forEach(function (box) { box.removeAttribute("data-anim-on"); }); scan(scope); },
    addBody: addBody, withBody: withBody,
    /** The name shown for a moment of an exercise (Y, T, W; GOOD or AVOID), or "". */
    _label: function (key, i) { return EX[key] ? shownLabel(EX[key], i) || "" : ""; },
    setStyle: setStyle, styles: STYLES,
    moving: function () { return motionOK && settings.on; },
    solve: solve, audit: audit, litCount: litCount, footCheck: footCheck, hasFloor: floorLine, setBody: setBody, _ground: groundOf, _rects: propRects,
    partCount: function (key, phase, look) { const t = track(key); return sceneOps(t, at(t, phase), look).length; }, _ex: EX, _track: track, _at: at, _diag: diag, _motion: MOTION, _parts: parts, _props: propRects, _frames: framesOf, _low: lowFoot, _run: GAITS.run, _pointLimit: pointLimit, _hand: HAND_OPEN,
    /** What holds the body up at a moment of an exercise, and where its weight is (for the tests): x0..x1 is the span
        of everything that rests on the floor, a seat or a block, or leans on a wall; grip says a hand holds a table or
        a door frame, which can pull as well as push; com is where the body's weight is along the floor; stepping says a
        hand or foot is on its way to a new place. */
    _support: function (key, phase) {
      const t = track(key), s = at(t, phase), view = t.e.view, props = s.props || t.props, j = s.j, f = s.f;
      const on = standsOn(f, view, props, j), out = { x0: Infinity, x1: -Infinity, grip: false, air: true };
      let trunkDown = false;
      const walls = props.filter(function (p) { return p.k === "wall" || p.k === "door" || (p.k === "tower" && !p.beside); }).map(function (p) { return propRects(p)[0]; });
      const pads = [];
      props.forEach(function (p) { if (p.k === "incline") propRects(p).slice(1).forEach(function (r) { pads.push(r); }); });
      const balls = placed(props, j).back.filter(function (p) { return p.k === "ball"; });
      eachPoint(f, view, props, function (tag, q) {
        const tops = on[tag];
        let top = 0;
        if (tops) for (let k = 0; k < tops.length; k++) if (q[0] > tops[k][0] && q[0] < tops[k][1] && tops[k][2] > top) top = tops[k][2];
        const leans = walls.some(function (r) { return toRect(q, r) < 0.02; }) || pads.some(function (r) { return toRect(q, r) < 0.02; }) ||
          balls.some(function (b) { return dist(q, [b.x, b.y]) < b.r + 0.02; });
        if (q[1] - top < 0.012 || leans) {
          out.air = false; if (q[0] < out.x0) out.x0 = q[0]; if (q[0] > out.x1) out.x1 = q[0];
          // the trunk is down, or the body lies on its hips (the tops of the thighs, the seat)
          if (!leans && (tag === "trunk" || ((tag === "leg1" || tag === "leg2") && dist(q, j["H" + tag.charAt(3)]) < 0.12))) trunkDown = true;
        }
      }, j);
      [1, 2].forEach(function (i) {
        const W = j["W" + i];
        props.forEach(function (p) {
          if ((p.k === "table" || p.k === "door" || p.k === "wall" || p.k === "bar") && propRects(p).some(function (r) { return toRect(W, r) < 0.06; })) {
            out.grip = out.grip || p.k !== "wall"; out.air = false;
            if (W[0] < out.x0) out.x0 = W[0]; if (W[0] > out.x1) out.x1 = W[0];
          }
        });
      });
      if (trunkDown && Math.abs(Math.sin(f.t * RAD)) < 0.55) {
        // a lying or rocking body rests along its back or belly, which is rounded: from the seat to the middle of the back
        const tp = torsoPath(j, f);
        [-0.25, 0.5].forEach(function (u) { const x = tp.pos(u)[0]; if (x < out.x0) out.x0 = x; if (x > out.x1) out.x1 = x; });
      }
      out.com = weightX(j);
      // is a hand or foot on its way to a new place at this moment? (a step is a small fall onto the next foot)
      const leg = t.legs.length ? t.legs[stepAt(t, ((phase % 1) + 1) % 1).k] : null;
      out.stepping = !!leg && leg.steps.length + leg.swing.length > 0;
      return out;
    },
    /** How far each part of the body is inside each solid thing at a moment of an exercise (for the tests):
        [{part, prop, depth, at}], deepest first. A hand or foot resting on a seat is at its surface, depth 0. */
    _hits: function (key, phase) {
      const t = track(key), s = at(t, phase), view = t.e.view, props = s.props || t.props, deep = {};
      eachPoint(s.f, view, props, function (tag, q) {
        props.forEach(function (p, n) {
          if (p.k === "towel") return;
          // an incline bench's back pad is narrower than the body: arms and legs pass either side of it
          if (p.k === "incline" && !/^(trunk|head|neck)/.test(tag)) return;
          if (p.beside) return;      // (a cable tower beside the person, seen behind them)
          if ((p.k === "tower" || p.k === "boxer") && /^(arm|fore)/.test(tag)) return;      // a hand may hold the tower's post, or punch a pad
          propRects(p).forEach(function (r, m) {
            // a wall is solid on the far side of its face; a body that leans on it touches the face
            if (p.k === "wall") r = p.side > 0 ? [p.x + 0.004, 0, p.x + 0.2, p.h] : [p.x - 0.2, 0, p.x - 0.004, p.h];
            const d = Math.min(q[0] - r[0], r[2] - q[0], q[1] - r[1], r[3] - q[1]);
            const name = p.k + (!m ? "" : p.k === "counter" ? " cabinet" : " back"), id = tag + "|" + name + "|" + n;
            if (d > 0 && !(deep[id] && deep[id].depth >= d)) deep[id] = { part: tag, prop: name, depth: d, at: q };
          });
        });
      }, s.j);
      return Object.keys(deep).map(function (k) { return deep[k]; }).sort(function (a, b) { return b.depth - a.depth; });
    },
    /** Joint angles at a moment of an exercise seen from the side, in degrees (for the tests): how far each hip and
        knee is bent (0 is straight, a negative knee would be bent backwards), and each ankle (0 is a right angle,
        negative with the toes pointed). */
    _angles: function (key, phase) {
      const t = track(key), s = at(t, phase), j = s.j, f = s.f, out = {};
      [1, 2].forEach(function (i) {
        const th = ang(j["H" + i], j["K" + i]), sh = ang(j["K" + i], j["A" + i]), ft = ang(j["A" + i], j["T" + i]);
        out["hip" + i] = wrap(th - f.t - 180); out["knee" + i] = wrap(th - sh); out["ankle" + i] = wrap(ft - sh - 90);
        out["elbow" + i] = wrap(ang(j["E" + i], j["W" + i]) - ang(j["S" + i], j["E" + i]));
        out["shoulder" + i] = wrap(ang(j["S" + i], j["E" + i]) - f.t - 180);      // 0 with the arm down the side, positive forwards
      });
      return out;
    },
    /** How far each part of the body is above the ground at a moment of an exercise (for the tests). */
    _clearAt: function (key, phase) {
      const t = track(key), s = at(t, phase), props = s.props || t.props;
      return clear(s.f, t.e.view, props, standsOn(s.f, t.e.view, props, s.j), s.j);
    }, _clear: function (key, i) { const e = EX[key], f = framesOf(key)[i]; return clear(f, e.view, f.props, standsOn(f, e.view, f.props)); } };
})(window);
