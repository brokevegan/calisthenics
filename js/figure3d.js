/* The exercise figure as a real three-dimensional person.

   The pose engine (figure.js) still decides every pose: where the hips are, what each joint does, what is planted on
   the floor. This file lifts those poses into three dimensions and puts them on a rigged model whose skeleton has the
   engine's own proportions (made by tools/3d/fit.py), then draws the model with three.js.

   Scene axes for a drawing from the side: x and y as in the engine's picture, z towards the viewer. The person's
   right side is the near one. Units are the engine's (a standing person is about 1 tall). */
(function (root) {
  "use strict";
  let T = null;                       // the three.js module
  let GLTFLoader = null;
  const RAD = Math.PI / 180;

  function init(three, loader) { T = three; GLTFLoader = loader; }
  const V = function (x, y, z) { return new T.Vector3(x, y, z); };

  // ------------------------------------------------------------ small geometry
  /** A right-handed frame whose first axis is a and whose second is b made square to it. */
  function basis(a, b) {
    const x = a.clone().normalize();
    const y = b.clone().addScaledVector(x, -b.dot(x));
    if (y.lengthSq() < 1e-12) y.set(x.y, -x.x, 0).addScaledVector(x, -(x.y * x.x - x.x * x.y));
    if (y.lengthSq() < 1e-12) y.set(0, 0, 1);
    y.normalize();
    return new T.Matrix4().makeBasis(x, y, new T.Vector3().crossVectors(x, y));
  }
  /** The rotation that takes directions a1, b1 to a2, b2 (b's are made square to their a's first). */
  function frameRot(a1, b1, a2, b2) {
    return new T.Quaternion().setFromRotationMatrix(basis(a2, b2).multiply(basis(a1, b1).transpose()));
  }
  const turn2 = function (v, deg) { const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD); return V(v.x * c - v.y * s, v.x * s + v.y * c, v.z); };
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function smooth(v) { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); }

  /** Two bones of lengths l1 and l2 from p0 reaching for target, bending towards pole. Returns the middle joint and the end. */
  function twoBone(p0, target, pole, l1, l2, spare, straight, soft, theta) {
    const d = target.clone().sub(p0), len = d.length(), dir = d.clone().normalize(), full = l1 + l2;
    const dd = clamp(len, Math.abs(l1 - l2) + 1e-5, full * 0.99995);
    // which way it bends: towards the pole, as far as the pole says so clearly (its distance from the line, up to 6% of
    // the limb); where it is all but on the line (a limb straight in the engine), towards `spare`. Between the two it
    // turns round the line, never through it: a hair's change used to flip an elbow or knee to its other side in a frame
    const off = pole.clone().sub(p0);
    off.addScaledVector(dir, -off.dot(dir));
    const pw = off.lengthSq() > 1e-14 ? smooth(off.length() / (0.06 * full)) : 0;
    // an arm the engine bends (pw) has its elbow worked out from a reach eased in over the last 2% of its length ("soft"
    // reach): from the exact reach, a joint near straight moves as the square root of what is left, and an elbow that
    // came to straight before the drawing's did shot the last 3 cm in a frame and stopped dead (the diamond push-up's).
    // The hand is still where it is put: the forearm gives by a millimetre or two. (Not a leg: at the top of a squat
    // the knee, bent a little more, went straight in a frame as the engine's leg did.)
    const ds = soft ? 0.02 * full * pw : 0, da = full - ds;
    const ex = ds > 1e-6 && len > da ? clamp(da + ds * (1 - Math.exp(-(len - da) / ds)), Math.abs(l1 - l2) + 1e-5, full * 0.99995) : dd;
    const a = (l1 * l1 - l2 * l2 + ex * ex) / (2 * ex), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    let perp = spare.clone();
    perp.addScaledVector(dir, -perp.dot(dir));
    if (perp.lengthSq() < 1e-12) perp = Math.abs(dir.y) < 0.9 ? new T.Vector3(0, 1, 0).cross(dir) : new T.Vector3(1, 0, 0).cross(dir);
    perp.normalize();
    if (pw > 0) perp = turnToward(perp, off, dir, pw);
    const mid = p0.clone().addScaledVector(dir, a).addScaledVector(perp, h), end = p0.clone().addScaledVector(dir, dd);
    // a limb straight in the engine (straight: 0 to 1, how straight) reaches the hand or foot even a little past its length
    const k = (+straight || 0) * smooth((len / full - 0.95) / 0.04);
    if (k > 0) end.lerp(target, k);
    // near its full reach (95 to 99% of its length) a limb bends no more than the engine's (theta, radians; null where the
    // drawing cannot say), its bones giving a little: a hair's difference in reach must not buckle a straight leg. (It
    // was pulled straight as the engine's limb came within 2 to 3.5 degrees of straight, and the engine's comes to
    // straight fastest at the very end: at the top of a squat the knee went straight, 2 cm, in a frame.)
    let bent = h;
    const kr = theta != null ? smooth((len / full - 0.95) / 0.04) : 0;
    if (kr > 0) {
      const th3 = Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - ex * ex) / (2 * l1 * l2), -1, 1));
      if (theta < th3) {
        const th = th3 + (theta - th3) * kr, D = end.distanceTo(p0), sc = D / Math.sqrt(l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(th));
        const L1 = l1 * sc, L2 = l2 * sc, a2 = (L1 * L1 - L2 * L2 + D * D) / (2 * D);
        bent = Math.sqrt(Math.max(0, L1 * L1 - a2 * a2));
        mid.copy(p0).addScaledVector(dir, a2).addScaledVector(perp, bent);
      }
    }
    // (side: the way it bends, even when straight; pw: how far that is the pole's say)
    return { mid: mid, end: end, bent: bent, side: perp, dir: dir, pw: pw };
  }

  // ------------------------------------------------------------ the body
  /** A loaded character: its bones, and where each is in the pose it was modelled in (facing +z, y up, its left at +x). */
  function Body(gltf) {
    const self = this;
    this.root = gltf.scene;
    this.bones = {};
    this.meshes = [];
    this.root.traverse(function (o) {
      if (o.isBone) self.bones[o.name] = o;
      if (o.isSkinnedMesh || o.isMesh) self.meshes.push(o);
    });
    this.root.updateMatrixWorld(true);
    this.bind = {};
    Object.keys(this.bones).forEach(function (n) {
      const b = self.bones[n];
      self.bind[n] = { p: new T.Vector3().setFromMatrixPosition(b.matrixWorld), q: b.getWorldQuaternion(new T.Quaternion()),
        lp: b.position.clone(), lq: b.quaternion.clone(), parent: b.parent && b.parent.isBone ? b.parent.name : null };
    });
    const P = function (n) { return self.bind[n].p; };
    const mid = function (a, b) { return P(a).clone().add(P(b)).multiplyScalar(0.5); };
    this.hipC = mid("thigh_l", "thigh_r");
    this.shC = mid("upperarm_l", "upperarm_r");
    this.trunkDir = this.shC.clone().sub(this.hipC).normalize();
    this.len = {};
    this.dir = {};
    this.hinge = {};
    ["l", "r"].forEach(function (s) {
      const seg = function (a, b) { return P(b + "_" + s).clone().sub(P(a + "_" + s)); };
      const ua = seg("upperarm", "lowerarm"), fa = seg("lowerarm", "hand"), th = seg("thigh", "calf"), sh = seg("calf", "foot");
      self.len[s] = { ua: ua.length(), fa: fa.length(), th: th.length(), sh: sh.length() };
      self.dir[s] = { ua: ua.clone().normalize(), fa: fa.clone().normalize(), th: th.clone().normalize(), sh: sh.clone().normalize() };
      // the axis each joint bends about, as the model was built: the elbow from its own slight bend, the knee straight across
      self.hinge[s] = { elbow: new T.Vector3().crossVectors(ua, fa).normalize(), knee: V(1, 0, 0) };
      // the hand: which way the fingers point and which way the palm faces
      const fingers = P("middle_03_" + s).clone().sub(P("hand_" + s)).normalize();
      const across = P("index_01_" + s).clone().sub(P("pinky_01_" + s)).normalize();
      const palm = s === "l" ? new T.Vector3().crossVectors(fingers, across) : new T.Vector3().crossVectors(across, fingers);
      self.dir[s].fingers = fingers;
      self.dir[s].palm = palm.normalize();
    });
    this.hand = {};
    this.measureHands();
    this.world = {};
  }
  const FINGERS = ["index", "middle", "ring", "pinky", "thumb"];
  /** How long each hand is, and how far its heel is below the wrist joint when it lies flat (from the model's own skin). */
  Body.prototype.measureHands = function () {
    const self = this, mesh = this.meshes.filter(function (m) { return m.isSkinnedMesh && /body/.test(m.name); })[0];
    const pos = mesh.geometry.attributes.position, si = mesh.geometry.attributes.skinIndex, sw = mesh.geometry.attributes.skinWeight;
    const names = mesh.skeleton.bones.map(function (b) { return b.name; }), v = new T.Vector3();
    ["l", "r"].forEach(function (s) {
      const end = "_" + s, wrist = self.bind["hand" + end].p, f = self.dir[s].fingers, n = self.dir[s].palm;
      let len = 0, heel = 0;
      for (let i = 0; i < pos.count; i++) {
        let hand = 0, finger = 0;
        for (let k = 0; k < 4; k++) {
          const name = names[si.getComponent(i, k)], w = sw.getComponent(i, k);
          if (!name || name.slice(-2) !== end) continue;
          if (name === "hand" + end) hand += w;
          else if (/^(index|middle|ring|pinky|thumb)_0\d_/.test(name)) { hand += w; if (name.indexOf("thumb") < 0) finger += w; }
        }
        if (hand < 0.6) continue;
        v.fromBufferAttribute(pos, i).sub(wrist);
        const along = v.dot(f);
        if (along > len) len = along;
        if (finger < 0.3 && along > 0 && along < 0.03 && Math.abs(v.clone().addScaledVector(f, -along).addScaledVector(n, -v.dot(n)).length()) < 0.02) heel = Math.max(heel, v.dot(n));
      }
      self.hand[s] = { len: len, heel: heel, chains: FINGERS.map(function (name) { return [1, 2, 3].map(function (k) { return name + "_0" + k + end; }); }) };
    });
    this.palm = Math.max(this.hand.l.heel, this.hand.r.heel) + 0.0005;
  };
  /** Pose the fingers of a hand turned by r: "flat" lays every finger in the plane of the palm, "fist" curls them, by `amount`. */
  Body.prototype.fingers = function (s, r, mode, amount) {
    const self = this, n = this.dir[s].palm, P = function (name) { return self.bind[name].p; };
    this.hand[s].chains.forEach(function (chain) {
      let d = null;
      chain.forEach(function (name, i) {
        if (!mode || !amount) { self.carry(name); return; }
        if (i < 2) d = P(chain[i + 1]).clone().sub(P(name)).normalize();
        let q;
        if (mode === "flat") q = new T.Quaternion().setFromUnitVectors(d, d.clone().addScaledVector(n, -d.dot(n)).normalize());
        else {
          const thumb = name.indexOf("thumb") === 0, axis = new T.Vector3().crossVectors(d, n).normalize();
          // hooked over an edge: the fingers fold over the top and the thumb goes under it, straight out from the palm
          // (hooked over an edge, the thumb goes under it: out from the palm and down, whichever way the hand is turned)
          if (mode === "hook" && thumb) q = new T.Quaternion().setFromUnitVectors(d, n.clone().addScaledVector(V(0, -1, 0).applyQuaternion(r.clone().invert()), 1.1).normalize());
          else if (mode === "edge" && thumb) q = new T.Quaternion().setFromUnitVectors(d, d.clone().addScaledVector(n, -d.dot(n)).normalize());
          else q = new T.Quaternion().setFromAxisAngle(axis, mode === "hook" ? [0.3, 1.5, 1.75][i] : mode === "edge" ? [1.45, 1.6, 1.7][i] : (thumb ? [0.25, 0.6, 0.9] : [1.25, 2.75, 3.6])[i]);
        }
        self.turn(name, r.clone().multiply(new T.Quaternion().slerp(q, amount)));
      });
    });
  };
  /** Give a bone its place in the scene: rotation q (and position p, else where its parent puts it). */
  Body.prototype.put = function (name, q, p) {
    const b = this.bind[name], par = b.parent ? this.world[b.parent] : { p: V(0, 0, 0), q: new T.Quaternion() };
    const inv = par.q.clone().invert();
    const pos = p || par.p.clone().add(b.lp.clone().applyQuaternion(par.q));
    this.bones[name].quaternion.copy(inv.clone().multiply(q));
    this.bones[name].position.copy(pos.clone().sub(par.p).applyQuaternion(inv));
    this.world[name] = { p: pos, q: q.clone() };
    return this.world[name];
  };
  /** Turn a part of the body by r from the way it was modelled. */
  Body.prototype.turn = function (name, r, p) { return this.put(name, r.clone().multiply(this.bind[name].q), p); };
  /** Leave a bone as its parent carries it. */
  Body.prototype.carry = function (name) {
    const b = this.bind[name], par = b.parent ? this.world[b.parent] : { p: V(0, 0, 0), q: new T.Quaternion() };
    this.bones[name].quaternion.copy(b.lq);
    this.bones[name].position.copy(b.lp);
    this.world[name] = { p: par.p.clone().add(b.lp.clone().applyQuaternion(par.q)), q: par.q.clone().multiply(b.lq) };
    return this.world[name];
  };
  /** Where a point of the modelled body ends up when its part is turned by r and that part's bone is at w. */
  Body.prototype.carried = function (bone, point, r) {
    return this.world[bone].p.clone().add(point.clone().sub(this.bind[bone].p).applyQuaternion(r));
  };

  // ------------------------------------------------------------ from the engine's picture to three dimensions
  /** Whether three joints of the engine's picture lie in one line. */
  /** How straight the engine has a limb: 1 within 1.7 degrees, 0 past 3.4, smoothly between (a hard line flipped). */
  function straight(a, b, c) {
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    if (ux * vx + uy * vy <= 0) return 0;
    const sn = Math.abs(ux * vy - uy * vx) / Math.max(1e-9, Math.hypot(ux, uy) * Math.hypot(vx, vy));
    return 1 - smooth((sn - 0.03) / 0.03);
  }
  /** How far the engine's limb a-b-c bends at b (radians, 0 straight). */
  function bendAt(a, b, c) {
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    return Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy);
  }
  /** What the engine's joints mean in space for a drawing from the side. */
  function liftSide(j, f, seg, ctx) {
    const u = V(Math.cos(f.t * RAD), Math.sin(f.t * RAD), 0), p = turn2(u, 90), b = f.bend || 0;
    const uH = u.clone().multiplyScalar(seg.torso / 2).addScaledVector(p, 2 * b).normalize();
    const uS = u.clone().multiplyScalar(seg.torso / 2).addScaledVector(p, -2 * b).normalize();
    const sx = f.sx || [0, 0], twist = Math.asin(clamp((sx[0] - sx[1]) / (2 * seg.sw), -0.95, 0.95));
    const nS = turn2(uS, -90);
    const out = { H: V(j.H[0], j.H[1], 0), S: V(j.S[0], j.S[1], 0).addScaledVector(nS, (sx[0] + sx[1]) / 2), upH: uH, upS: uS,
      leftH: V(0, 0, -1), leftS: V(0, 0, -1).multiplyScalar(Math.cos(twist)).addScaledVector(nS, -Math.sin(twist)),
      headUp: V(Math.cos(f.h * RAD), Math.sin(f.h * RAD), 0), limbs: {} };
    out.headLeft = V(0, 0, -1);
    [1, 2].forEach(function (i) {
      const side = i === 1 ? "r" : "l", z = i === 1 ? 1 : -1;      // limb 1 is the near one: the person's right
      const k = f["a" + i + "s"], ks = k == null ? [1, 1] : typeof k === "number" ? [k, k] : k;
      const dzu = z * seg.ua * Math.sqrt(Math.max(0, 1 - ks[0] * ks[0])), dzf = -z * seg.fa * Math.sqrt(Math.max(0, 1 - ks[1] * ks[1]));
      const th = f["th" + i] == null ? 1 : f["th" + i], sh = f["sh" + i] == null ? 1 : f["sh" + i];
      const dzt = z * seg.th * Math.sqrt(Math.max(0, 1 - th * th)), dzs = -z * seg.sh * Math.sqrt(Math.max(0, 1 - sh * sh));
      const ft = Math.atan2(j["T" + i][1] - j["A" + i][1], j["T" + i][0] - j["A" + i][0]) / RAD;      // (the engine may have turned the foot since)
      out.limbs[side] = { Hp: V(j["H" + i][0], j["H" + i][1], 0), straightArm: !dzu && !dzf ? straight(j["S" + i], j["E" + i], j["W" + i]) : 0,
        straightLeg: !dzt && !dzs ? straight(j["H" + i], j["K" + i], j["A" + i]) : 0,
        bendArm: !dzu && !dzf ? bendAt(j["S" + i], j["E" + i], j["W" + i]) : null, bendLeg: !dzt && !dzs ? bendAt(j["H" + i], j["K" + i], j["A" + i]) : null,
        E: V(j["E" + i][0], j["E" + i][1], dzu), W: V(j["W" + i][0], j["W" + i][1], dzu + dzf),
        K: V(j["K" + i][0], j["K" + i][1], dzt), A: V(j["A" + i][0], j["A" + i][1], dzt + dzs),
        foot: V(Math.cos(ft * RAD), Math.sin(ft * RAD), 0), footUp: V(-Math.sin(ft * RAD), Math.cos(ft * RAD), 0), deep: true,
        flex: toeFlex(ft, j["B" + i], ctx), S: V(j["S" + i][0], j["S" + i][1], 0) };
    });
    out.side = true;
    out.ctx = ctx;
    // lying face down on the hips (head towards +x), as in a back extension or a superman: the back arches (see apply)
    if (j.H[1] < 0.13 && Math.cos(f.t * RAD) > 0.5 && !f.sx) out.arch = 0.3;
    [1, 2].forEach(function (i) { out.limbs[i === 1 ? "r" : "l"].Sz = seg.sw; });
    const set = SET[ctx.key] || {}, pair = set.pair || set.corner ? set : null;
    let moved = false;
    if (set.arms) set.arms(out, f, seg, ctx);
    if (pair) {
      // a hand on each support: wider than the shoulders and, in a corner, further forward
      ["l", "r"].forEach(function (sd) {
        const z = sd === "r" ? 1 : -1, lim = out.limbs[sd], fwd = pair.fwd || 0;
        lim.W.z += z * pair.wide; lim.W.x += fwd;
        lim.E.z += z * (pair.wide + 0.03); lim.E.x += fwd * 0.5;
        lim.straightArm = false;
      });
      moved = true;
      if (pair.corner) ctx.flatDir = { r: V(1, 0, 1).normalize(), l: V(1, 0, -1).normalize() };      // fingers square to the edge of each run
    }
    // a prop that was moved to stand beside this body (Body.fitOf) takes the hands that are on it with it
    if (ctx.fit) ctx.props.forEach(function (p, i) {
      const dx = ctx.fit[i];
      if (!dx) return;
      const r = ctx.rects(p)[0];
      ["l", "r"].forEach(function (sd) {
        const lim = out.limbs[sd];
        if (lim.W.x > r[0] - 0.05 && lim.W.x < r[2] + 0.05 && lim.W.y > r[3] - 0.01 && lim.W.y < r[3] + 0.06) { lim.W.x += dx; lim.E.x += dx * 0.5; lim.straightArm = false; moved = true; }
      });
    });
    if (moved) {
      // straight arms that slope reach less far down: the body hangs that much lower, and with it a leg that is off the floor
      const R = (seg.ua + seg.fa) * 0.997;
      let drop = 0;
      ["l", "r"].forEach(function (sd) {
        const lim = out.limbs[sd], dx = lim.W.x - lim.S.x, flat = dx * dx + lim.W.z * lim.W.z;
        if (flat < R * R) drop = Math.max(drop, lim.S.y - lim.W.y - Math.sqrt(R * R - flat));
      });
      if (drop > 0) {
        out.H.y -= drop; out.S.y -= drop;
        ["l", "r"].forEach(function (sd) {
          const lim = out.limbs[sd], hangs = lim.A.y > 0.09;
          [lim.S, lim.Hp, lim.E].concat(hangs ? [lim.K, lim.A] : []).forEach(function (q) { q.y -= drop; });
        });
      }
    }
    return out;
  }
  // Exercises done between two supports, one for each hand: the engine draws one, from the side. Two chairs stand one
  // each side of the body, `gap` from the middle. The two runs of a worktop meet in a corner in front of the person.
  // The hands are `wide` further out than the shoulders (and `fwd` further forward), and the picture is taken from
  // where the supports do not hide the body.
  // Other exercises have their arms arranged in space (`arms`), where the engine's flat picture leaves them in the air.
  const SET = {
    counter_dip: { corner: true, wide: 0.115, fwd: 0.06, view: [-58, 18] },
    lsit: { pair: true, gap: 0.13, wide: 0.065, view: [62, 16] },
    reverse_hyper: { half: 0.27, arms: holdSides },
    archer_row: { arms: archer, half: 0.47 },      // (a wide table: the far hand slides out along its edge)
    wall_angel: { wallBehind: true, arms: againstWall },
    sl_hip_thrust: { arms: handsOnHips },
    chair_dip: { arms: dipGrip }, chair_dip_straight: { arms: dipGrip },
    pseudo_planche: { arms: handsOut },
    russian_twist: { arms: clasped },
    pushup: { arms: handsAt(0.03, 0.04) }, diamond_pushup: { arms: handsAt(-0.03, 0.012, true) } };
  /** Where the hands go across the floor in a push-up, from the shoulders (out +, in -), and the elbows (the side view
      has them under the shoulders): "hands slightly wider than your shoulders", elbows at about 45 degrees; a diamond
      push-up's hands together under the chest, thumbs and index fingers making a diamond, elbows brushing the ribs. */
  function handsAt(out, elbowOut, diamond) {
    return function (L, f, seg, ctx) {
      ["l", "r"].forEach(function (sd) {
        const z = sd === "r" ? 1 : -1, lim = L.limbs[sd];
        lim.W.z += z * out;
        lim.E.z += z * elbowOut;
        lim.straightArm = false;
      });
      // (the fingers point a little in for a diamond, so that the thumbs and first fingers meet)
      if (diamond) { ctx.flatDir = { r: V(1, 0, -1.2).normalize(), l: V(1, 0, 1.2).normalize() }; ctx.flatFull = true; }
    };
  }
  /** Hands clasped in front of the chest (the Russian twist: "clasp your hands in front of your chest", then touch the
      floor beside each hip with them): both wrists at the middle of where the engine has them, a hand's width apart,
      palms together and fingers wrapped round. The engine's side view puts the two arms in different places. */
  function clasped(L, f, seg, ctx) {
    const r = L.limbs.r, l = L.limbs.l, zr = seg.sw, zl = -seg.sw;      // (a hand's depth is counted from its shoulder)
    const wr = V(r.W.x, r.W.y, r.W.z + zr), wl = V(l.W.x, l.W.y, l.W.z + zl), mid = wr.clone().add(wl).multiplyScalar(0.5);
    // (going down to the floor they go out beside the hip on the side turned to, the lower arm's side, not onto the thigh)
    // (which side, from how much lower one wrist is than the other, smoothly: a hard switch threw the hands from one hip to
    // the other in a single frame as the wrists passed level, 18 to 21 cm at the elbow)
    mid.z += clamp((wl.y - wr.y) / 0.05, -1, 1) * 0.15 * smooth((0.24 - mid.y) / 0.18);
    const half = 0.032;
    r.W = V(mid.x, mid.y, mid.z + half - zr); l.W = V(mid.x, mid.y, mid.z - half - zl);
    r.straightArm = l.straightArm = false;
    ctx.hands = {};
    ["l", "r"].forEach(function (sd) {
      const toOther = V(0, 0, sd === "r" ? -1 : 1);
      ctx.hands[sd] = function (d, W, rF) {
        // fingers on along the forearm, the palm towards the other hand
        const fa = d.fa.clone().applyQuaternion(rF), along = fa.clone().addScaledVector(toOther, -fa.dot(toOther));
        if (along.lengthSq() < 1e-6) along.set(1, 0, 0);
        return { r: frameRot(d.fingers, d.palm, along.normalize(), toOther), fingers: "fist", amount: 0.55 };
      };
    });
  }
  /** Dips on a chair behind the body: the hands hold the front edge of the seat, the palms on it and the fingers curled
      down over the edge, pointing forwards and a little out, beside the hips (flat on the seat, they would point into
      the seat of the shorts). settle() puts the knuckles just over the edge and the palm on the seat. */
  function dipGrip(L, f, seg, ctx) {
    let i = -1;
    ctx.props.forEach(function (p, n) { if (p.k === "chair" && i < 0) i = n; });
    if (i < 0) return;
    const p = ctx.props[i], dx = (ctx.fit && ctx.fit[i]) || 0, dir = L.H.x > (p.x0 + p.x1) / 2 + dx ? 1 : -1;
    const edge = (dir > 0 ? p.x1 : p.x0) + dx + dir * 0.004;
    ctx.hands = {};
    ["l", "r"].forEach(function (sd) {
      const z = sd === "r" ? 1 : -1, lim = L.limbs[sd];
      // (an elbow bends backwards in a dip: where the arm is straight its own picture gives no side to bend to, and a
      //  little give would fold it forwards)
      lim.E = lim.S.clone().lerp(lim.W, 0.5).add(V(-dir * 0.12, 0, lim.E.z));
      ctx.hands[sd] = function (d) { return { r: frameRot(d.fingers, d.palm, V(dir, 0, z * 0.45).normalize(), V(0, -1, 0)), fingers: "edge", amount: 1, edge: edge, dir: dir, top: p.y }; };
    });
  }
  /** The pseudo-planche push-up: the shoulders go far forward of the hands, so the hands are turned out, the fingers
      to the sides and a little back, as it is coached (pointing forwards, the wrists would bend back 120 degrees). */
  function handsOut(L, f, seg, ctx) {
    ctx.flatDir = { r: V(-0.45, 0, 1).normalize(), l: V(-0.45, 0, -1).normalize() };
  }
  /** Lying face down on a table with the legs off its end: the hands hold its two sides, level with the head. */
  function holdSides(L, f, seg, ctx) {
    const table = ctx.props.filter(function (p) { return p.k === "table"; })[0], half = SET[ctx.key].half;
    if (!table) return;
    ctx.hands = {};
    ["l", "r"].forEach(function (sd) {
      const z = sd === "r" ? 1 : -1, lim = L.limbs[sd], at = L.S.clone().addScaledVector(L.upS, 0.13);
      lim.W = V(at.x, table.y + 0.03 + (ctx.body ? ctx.body.palm + 0.002 : 0.02), z * (half - 0.032 - seg.sw));
      // (the elbow above the table and inside its edge: the forearm reaches out to the edge and the fingers carry on
      //  over it; an elbow out past the edge would bend the wrist back on itself)
      lim.E = V(L.S.x + L.upS.x * 0.02, L.S.y + 0.08, z * 0.08);
      lim.straightArm = false;
      // palm on the top, fingers over the edge and down the side
      ctx.hands[sd] = function (d) { return { r: frameRot(d.fingers, d.palm, V(0, -0.12, z).normalize(), V(0, -1, -0.12 * z).normalize()), fingers: "edge", amount: 1, placed: true }; };
    });
  }
  /** Standing with the back to a wall (drawn from the front, so the engine has no wall): the elbows and the backs of
      the hands are pressed back against it, as the arms slide up and down. */
  function againstWall(L, f, seg, ctx) {
    const b = ctx.body;
    if (!b) return;
    const back = b.backZ(), shZ = b.bind.upperarm_r.p.z - b.hipC.z;
    ["l", "r"].forEach(function (sd) {
      const lim = L.limbs[sd];
      lim.E.z = back + 0.027 - shZ;
      lim.W.z = back + 0.024 - shZ;
      lim.straightArm = false;
    });
  }
  /** How far through the pull a moment is (0 hanging, 1 at the top), from the height of the chest over the cycle. */
  function pullOf(key, y) {
    const F = root.Figure, range = (pullOf.cache = pullOf.cache || {})[key] || (pullOf.cache[key] = (function () {
      const t = F._track(key);
      let lo = Infinity, hi = -Infinity;
      for (let n = 0; n < 24; n++) { const sy = F._at(t, n / 24).j.S[1]; lo = Math.min(lo, sy); hi = Math.max(hi, sy); }
      return [lo, hi];
    })());
    return range[1] - range[0] < 1e-4 ? 0 : clamp((y - range[0]) / (range[1] - range[0]), 0, 1);
  }
  /** The archer row: both hands on the edge of the table, wider than the shoulders. The chest comes up to the near hand
      and moves over towards it; the far hand slides out along the edge as its arm straightens. */
  function archer(L, f, seg, ctx) {
    // (a hand's depth is counted from its own shoulder, as in liftSide)
    const pull = smooth(pullOf(ctx.key, L.S.y)), r = L.limbs.r, l = L.limbs.l, shift = 0.07 * pull, R = (seg.ua + seg.fa) * 0.996;
    L.S.z += shift; L.H.z += shift * 0.5;
    // the heels stay where they are on the floor: the legs lean over to the hips (a leg's depth is counted from its hip)
    [r, l].forEach(function (lim) { lim.A.z -= shift * 0.5; lim.K.z -= shift * 0.5 * seg.th / (seg.th + seg.sh); });
    const edge = r.W.clone();
    // the near hand stays where it is on the edge, a little wider than its shoulder; the chest comes over towards it
    r.W.z = 0.04 - shift; r.E.z = 0.5 * r.W.z + 0.02;
    // the far hand: as far out along the edge as its straight arm reaches from where its shoulder is now
    const dx = edge.x - l.S.x, dy = edge.y - l.S.y, reach = Math.sqrt(Math.max(0, R * R - dx * dx - dy * dy));
    l.W = V(edge.x, edge.y, -Math.max(0.04 + shift, reach));
    l.straightArm = reach > 0.04 + shift;
    l.E = l.S.clone().lerp(l.W, seg.ua / R);
  }
  /** Lying back with the hips lifting and nothing for the hands to do: they rest on the hips, at the waist above the
      crease of the hip (where a thigh lifting towards the chest does not come), elbows out. */
  function handsOnHips(L, f, seg, ctx) {
    const front = turn2(L.upH, -90), deep = ctx.body ? ctx.body.frontAt(0.105, 0.09) : 0.09;
    ctx.hands = {};
    ["l", "r"].forEach(function (sd) {
      const z = sd === "r" ? 1 : -1, lim = L.limbs[sd];
      const at = L.H.clone().addScaledVector(L.upH, 0.105).addScaledVector(front, deep + 0.012);
      lim.W = V(at.x, at.y, z * (0.09 - seg.sw));
      const mid = lim.S.clone().add(at).multiplyScalar(0.5).addScaledVector(front, -0.04);
      lim.E = V(mid.x, mid.y, z * 0.16);
      lim.straightArm = false;
      const inwards = V(0, 0, -z).addScaledVector(L.upH, -0.45).normalize();
      ctx.hands[sd] = function (d) { return { r: frameRot(d.fingers, d.palm, inwards, front.clone().negate()), fingers: null, amount: 1, placed: true }; };
    });
  }
  // Which way a part that is drawn short really goes, where it is not the usual way (see liftFront): +1 towards the viewer.
  const DEPTH = { adductor_lift: { sh1: 1 } };
  // ------------------------------------------------------------ drawn from above
  // Three exercises are drawn from above (view "back"): the picture shows which way each arm points across the floor,
  // drawn full length, but not how high anything is. Here the body lies face down along x, head towards +x, its left
  // side towards -z (the picture's up is the person's left, limb 1). Heights come from the exercise: lying on the floor
  // with the hands lifted a few centimetres (Y-T-W, snow angel), or up on the hands and toes (archer push-up).
  const ABOVE = {
    ytw: { hands: 0.05, chest: 0, eng: { pelvis: 0, chest: 0, head: 0, shoe1: 0, shoe2: 0 }, towel: true, palms: "thumbs", view: [24, 52] },
    snow_angel: { hands: 0.055, chest: 0.03, lift: 9, eng: { pelvis: 0, chest: 0.03, head: null, shoe1: 0, shoe2: 0 }, palms: "down", view: [24, 52] },
    archer_pushup: { pushup: true, wide: 0.2, eng: { head: null, shoe1: 0, shoe2: 0, fore1: 0, fore2: 0 }, palms: "floor", view: [28, 30] } };
  /** The angle between two directions of the picture, in degrees (0 to 180). */
  function apart(a, b) { const d = Math.abs(((a - b) % 360 + 540) % 360 - 180); return d; }
  function liftAbove(j, f, seg, ctx, key) {
    const A = ABOVE[key] || ABOVE.ytw, mid = j.H[1], R = (seg.ua + seg.fa) * 0.996, palm = ctx.body ? ctx.body.palm + 0.002 : 0.02;
    const lat = function (q) { return -(q[1] - mid); };                // across the body, from the picture's up
    const out = { limbs: {}, ctx: ctx, above: true };
    let hS = 0.1, hH = 0.095, shift = 0, hands = {};
    if (A.pushup) {
      // the hands stay where they were put, wide; the body lowers towards the hand whose arm bends, the other arm straight
      const bend = clamp(apart(f.a2[0], f.a2[1]) / 88, 0, 1), top = Math.sqrt(R * R - A.wide * A.wide);
      shift = 0.105 * smooth(bend);
      const across = A.wide + shift;
      hS = palm + Math.sqrt(Math.max(0.0001, R * R - across * across));
      hands.l = V(j.S[0] + 0.02, palm, -(seg.sw + A.wide));
      hands.r = V(j.S[0] + 0.02, palm, seg.sw + A.wide);
      out.pushTop = palm + top;
    }
    const S = V(j.S[0], hS + (A.chest || 0), shift), H = V(j.H[0], hH, shift * 0.6);
    if (A.pushup) {
      // a straight body from the shoulders to the toes: the hips on that line
      const ankleX = j.H[0] - (seg.th + seg.sh) * 0.99, ankleY = 0.075, k = (S.x - H.x) / (S.x - ankleX);
      H.y = S.y + (ankleY - S.y) * k;
      out.toes = { x: ankleX, y: ankleY };
    }
    const along = S.clone().sub(H).normalize(), Z = V(0, 0, -1);
    const upS = A.lift ? along.clone().add(V(0, Math.tan(A.lift * RAD), 0)).normalize() : along.clone();
    Object.assign(out, { H: H, S: S, upH: along, upS: upS, leftH: Z.clone(), leftS: Z.clone(), headUp: upS.clone(), headLeft: Z.clone() });
    [1, 2].forEach(function (i) {
      const sd = i === 1 ? "l" : "r", zS = (i === 1 ? -1 : 1) * seg.sw, zH = (i === 1 ? -1 : 1) * seg.hw;
      const lim = { S: V(j["S" + i][0], S.y, 0), Hp: V(j["H" + i][0], H.y, 0), zS: zS + shift, zH: zH + shift * 0.6 };
      if (A.pushup) {
        const W = hands[sd];
        lim.W = V(W.x, W.y, W.z - lim.zS);
        // the arm bends with its elbow out and back, as in a push-up; the straight one stays straight
        const e = S.clone().lerp(W, 0.5);
        lim.E = V(e.x - 0.05, (S.y + W.y) / 2 + 0.06, (W.z + lim.zS) / 2 + (i === 1 ? -0.06 : 0.06) - lim.zS);
        lim.straightArm = i === 1;
      } else {
        // the arm as drawn, across the floor, sloping down from the shoulder to the lifted hand
        const toW = (A.hands || 0.05), toE = (S.y + toW) / 2 + 0.005;
        lim.W = V(j["W" + i][0], toW, lat(j["W" + i]) - zS);
        lim.E = V(j["E" + i][0], toE, lat(j["E" + i]) - zS);
        lim.straightArm = straight(j["S" + i], j["E" + i], j["W" + i]);
      }
      // the legs: straight back along the floor (lying), or to the toes (push-up)
      if (A.pushup) {
        // (the toes stay where they are on the floor as the hips go over towards the bent arm: a leg's depth is
        //  counted from its hip, which has moved shift * 0.6)
        lim.A = V(out.toes.x, out.toes.y, -shift * 0.6);
        lim.K = H.clone().lerp(V(out.toes.x, out.toes.y, 0), seg.th / (seg.th + seg.sh)).setZ(-shift * 0.6 * seg.th / (seg.th + seg.sh));
        lim.straightLeg = true;
        // on the balls of the feet: the toes bent up, the sole facing back
        lim.foot = V(0.2, -1, 0).normalize(); lim.footUp = V(1, 0.2, 0).normalize(); lim.flex = 62;
      } else {
        lim.A = V(j["A" + i][0], 0.05, lat(j["A" + i]) - zH);
        lim.K = V(j["K" + i][0], 0.062, lat(j["K" + i]) - zH);
        lim.straightLeg = true;
        // the feet pointed, their tops on the floor
        const a = 22 * RAD;
        lim.foot = V(-Math.cos(a), -Math.sin(a), 0); lim.footUp = V(Math.sin(a), -Math.cos(a), 0);
      }
      out.limbs[sd] = lim;
    });
    // what the hands are doing
    ctx.hands = {};
    ["l", "r"].forEach(function (sd) {
      ctx.hands[sd] = function (d, W, rF) {
        const z = sd === "l" ? -1 : 1;
        if (A.palms === "floor") return { r: frameRot(d.fingers, d.palm, V(1, 0, 0.25 * z).normalize(), V(0, -1, 0)), fingers: "flat", amount: 1 };
        // along the forearm, palm down or turned thumb up
        const fwd = d.fa.clone().applyQuaternion(rF), flat = V(fwd.x, 0, fwd.z).normalize();
        if (A.palms === "down") return { r: frameRot(d.fingers, d.palm, flat, V(0, -1, 0)), fingers: "flat", amount: 0.6 };
        const inward = new T.Vector3().crossVectors(V(0, 1, 0), flat).multiplyScalar(z > 0 ? 1 : -1);      // (thumb up: the palm faces in)
        return { r: frameRot(d.fingers, d.palm, flat, inward.lengthSq() > 1e-6 ? inward.normalize() : V(0, -1, 0)), fingers: null, amount: 1 };
      };
    });
    return out;
  }
  /** What the engine's joints mean in space for a drawing from the front: the person faces the viewer.
      A limb drawn short points towards or away from the viewer. Arms and thighs come forwards; a lower leg goes back,
      as a knee bends. A forearm that lies on the floor under a body on its side points forwards, as it does in a side plank. */
  function liftFront(j, f, seg, ctx, key) {
    const u = V(Math.cos(f.t * RAD), Math.sin(f.t * RAD), 0), p = turn2(u, 90), b = f.bend || 0, Z = V(0, 0, 1);
    const uH = u.clone().multiplyScalar(seg.torso / 2).addScaledVector(p, 2 * b).normalize();
    const uS = u.clone().multiplyScalar(seg.torso / 2).addScaledVector(p, -2 * b).normalize();
    const hu = V(Math.cos(f.h * RAD), Math.sin(f.h * RAD), 0), hint = DEPTH[key] || {};
    const out = { H: V(j.H[0], j.H[1], 0), S: V(j.S[0], j.S[1], 0), upH: uH, upS: uS, leftH: new T.Vector3().crossVectors(uH, Z), leftS: new T.Vector3().crossVectors(uS, Z),
      headUp: hu, headLeft: new T.Vector3().crossVectors(hu, Z), limbs: {}, ctx: ctx };
    const lying = Math.abs(Math.sin(f.t * RAD)) < 0.7;
    [1, 2].forEach(function (i) {
      const side = i === 1 ? "r" : "l";
      const k = f["a" + i + "s"], ks = k == null ? [1, 1] : typeof k === "number" ? [k, k] : k;
      const th = f["th" + i] == null ? 1 : f["th" + i], sh = f["sh" + i] == null ? 1 : f["sh" + i];
      const deep = function (len, shown, sign) { return sign * len * Math.sqrt(Math.max(0, 1 - Math.min(1, shown) * Math.min(1, shown))); };
      const dzu = deep(seg.ua, ks[0], hint["ua" + i] || 1), dzf = deep(seg.fa, ks[1], hint["fa" + i] || 1);
      const dzt = deep(seg.th, th, hint["th" + i] || 1), dzs = deep(seg.sh, sh, hint["sh" + i] || -1);
      const lim = { Hp: V(j["H" + i][0], j["H" + i][1], 0), straightArm: !dzu && !dzf ? straight(j["S" + i], j["E" + i], j["W" + i]) : 0,
        straightLeg: !dzt && !dzs ? straight(j["H" + i], j["K" + i], j["A" + i]) : 0,
        bendArm: !dzu && !dzf ? bendAt(j["S" + i], j["E" + i], j["W" + i]) : null, bendLeg: !dzt && !dzs ? bendAt(j["H" + i], j["K" + i], j["A" + i]) : null,
        E: V(j["E" + i][0], j["E" + i][1], dzu), W: V(j["W" + i][0], j["W" + i][1], dzu + dzf),
        K: V(j["K" + i][0], j["K" + i][1], dzt), A: V(j["A" + i][0], j["A" + i][1], dzt + dzs), S: V(j["S" + i][0], j["S" + i][1], 0) };
      if (lying && j["E" + i][1] < 0.07 && j["W" + i][1] < 0.07 && j["S" + i][1] > j["E" + i][1] + 0.08) lim.W = lim.E.clone().add(V(0, j["W" + i][1] - j["E" + i][1], seg.fa));
      out.limbs[side] = lim;
    });
    if (key === "clamshell") clamshell(out, f, seg);
    return out;
  }
  /** The clamshell, as it really goes: lying on one side with the hips bent 45 degrees and the knees 90, the top knee on the
      bottom knee and the top foot on the bottom foot. The top leg turns as one piece about the line from its hip to its
      ankle: the knee keeps its right angle and lifts, and the feet stay together. (tools/clamshell_view.js is the same sum.) */
  function clamshell(L, f, seg) {
    const kneeR = 0.033, shoeHalf = 0.0275, hw = seg.hw, top = L.limbs.r, bottom = L.limbs.l;
    const HB = L.H.clone().addScaledVector(L.leftH, hw), HT = L.H.clone().addScaledVector(L.leftH, -hw);      // lying on the left side
    const hk = Math.sqrt(seg.th * seg.th - Math.pow(HB.y - kneeR, 2)), K = V(HB.x - hk * Math.SQRT1_2, kneeR, hk * Math.SQRT1_2);
    const ka = Math.sqrt(seg.sh * seg.sh - Math.pow(kneeR - shoeHalf, 2)), A = V(K.x - ka * Math.SQRT1_2, shoeHalf, K.z - ka * Math.SQRT1_2);
    bottom.K = K; bottom.A = A;
    const AT = V(A.x, A.y + 2 * shoeHalf, A.z), ax = AT.clone().sub(HT).normalize(), D = AT.distanceTo(HT);
    const along = (seg.th * seg.th - seg.sh * seg.sh + D * D) / (2 * D), r = Math.sqrt(Math.max(0, seg.th * seg.th - along * along)), C = HT.clone().addScaledVector(ax, along);
    const e1 = V(0, 0, 1).addScaledVector(ax, -ax.z).normalize(), e2 = new T.Vector3().crossVectors(ax, e1);
    const knee = function (psi) { return C.clone().addScaledVector(e1, r * Math.cos(psi)).addScaledVector(e2, r * Math.sin(psi)); };
    let psi = 0;
    for (let n = 0; n < 40; n++) psi -= (knee(psi).y - (K.y + 2 * kneeR)) / (r * Math.cos(psi) * e2.y - r * Math.sin(psi) * e1.y || 1e-6);
    const open = clamp((227.8 - f.l1[0]) / (227.8 - 210.2), 0, 1) * 35 * RAD;      // how far the engine has the top knee lifted
    top.K = knee(psi + open); top.A = AT;
    // the top hand rests on the mat in front of the chest
    top.W = V(L.S.x - 0.02, 0.02, 0.2); top.E = V(L.S.x + 0.01, L.S.y + 0.02, 0.16);
  }
  const TOES = 0.047;
  /** How far the toes bend up, in degrees, as the engine has it: flat once the ball of the foot is down, not at all in the air. */
  function toeFlex(ft, ball, ctx) {
    const a = -(((ft + 180) % 360 + 360) % 360 - 180), h = ball[1] - ctx.ground(ball[0], ball[1]);
    const most = a <= 0 ? 0 : a < 110 ? Math.min(a, 85) : 85 * clamp((150 - a) / 40, 0, 1);
    return h >= TOES * Math.sin(Math.min(a, 90) * RAD) ? 0 : Math.max(0, Math.min(most, a - Math.asin(clamp(h / TOES, 0, 1)) / RAD));
  }
  /** What a hand is doing, from where its wrist is: lying flat on the floor or a seat, pressing a wall, gripping, or free.
      Returns the hand's rotation, how its fingers are held, and how far the forearm should turn with it. */
  function handJob(B, s, W, rF, df, S, ctx) {
    const d = B.dir[s], H = B.hand[s], free = { r: rF, fingers: ctx.fist ? "fist" : null, amount: 1 };
    if (ctx.hands && ctx.hands[s]) return ctx.hands[s](d, W, rF);
    if (!ctx.side) {
      // seen from the front: a hand at the floor lies on it, palm down, fingers the way the forearm points (or away from
      // the feet). Lifting, it turns to the forearm's way over the next 6 cm (it turned all at once at 10 cm up)
      const kF = ctx.above ? 0 : 1 - smooth((W.y - 0.04) / 0.035);
      if (kF <= 0) return free;
      const flatDir = V(df.x, 0, df.z);
      if (flatDir.lengthSq() < 0.04) flatDir.set(ctx.headward || 1, 0, 0);
      const flatF = frameRot(d.fingers, d.palm, flatDir.normalize(), V(0, -1, 0));
      return kF >= 1 ? { r: flatF, fingers: "flat", amount: 1 } : { r: rF.clone().slerp(flatF, kF), fingers: "flat", amount: kF };
    }
    let top = ctx.above ? null : 0;
    if (top != null) ctx.props.forEach(function (p) {
      if (!/^(chair|block|table|counter)$/.test(p.k)) return;
      const r = ctx.rects(p)[0];
      if (W.x > r[0] - 0.05 && W.x < r[2] + 0.05 && W.y > r[3] - 0.01 && r[3] > top) top = r[3];
    });
    // the lowest point of the hand when it is turned by r: heel of the palm, knuckles, fingertips
    const pts = [[0.012, H.heel], [0.062, 0.012], [H.len, 0.011]].map(function (q) { return d.fingers.clone().multiplyScalar(q[0]).addScaledVector(d.palm, q[1]); });
    const low = function (r) { let m = Infinity; pts.forEach(function (q) { m = Math.min(m, W.y + q.clone().applyQuaternion(r).y); }); return m - top; };
    const h = top == null ? Infinity : W.y - top;
    if (h < 0.15 && df.y <= (S.y - W.y > 0.15 ? -0.06 : -0.34)) {
      // the forearm points down at something within a hand's length: the hand is set flat on it, the wrist bent back.
      // Lifting, the hand turns back to the forearm's way over the next 17 cm, as fast as keeps it out of what is under
      // it: from no turn on does the hand go into it. (Turned only as far as kept the hand out, it went from 3/4 flat
      // to no turn in a frame as a shoulder tap's hand left the floor: on the way between the two, the fingers point
      // straight down.)
      const flat = frameRot(d.fingers, d.palm, (ctx.flatDir && ctx.flatDir[s]) || V(1, 0, 0), V(0, -1, 0));
      const at = function (k) { return low(rF.clone().slerp(flat, k)); };
      let k = 1;
      // (a hand set flat on purpose, as for a diamond push-up, stays flat: tilted, its fingers would move on the floor)
      if (low(flat) > 0 && !ctx.flatFull) {
        k = 1 - smooth((h - 0.05) / 0.1);
        // the last turn, from flat back, that still goes in: the hand stays flatter than that
        let bad = -1;
        for (let n = 15; n >= 0; n--) if (at(n / 16) < 0) { bad = n / 16; break; }
        if (bad >= 0) {
          let lo = bad, hi = bad + 1 / 16;
          for (let n = 0; n < 8; n++) { const mid = (lo + hi) / 2; if (at(mid) < 0) lo = mid; else hi = mid; }
          k = Math.max(k, hi);
        }
      }
      if (k > 0) return { r: rF.clone().slerp(flat, k), fingers: "flat", amount: k };
    }
    const kB = (1 - smooth((h - 0.03) / 0.03)) * (1 - smooth((Math.abs(df.y) - 0.4) / 0.1));
    if (kB > 0) {
      // a hand that lies along the floor beside the body lies palm down; lifting, it turns to the forearm's way over the
      // next 5 cm (the superman's hands turned 88 degrees in a frame at 7.5 cm up)
      const along = frameRot(d.fingers, d.palm, V(df.x, 0, df.z).normalize(), V(0, -1, 0));
      return kB >= 1 ? { r: along, fingers: "flat", amount: 1 } : { r: rF.clone().slerp(along, kB), fingers: "flat", amount: kB };
    }
    for (let n = 0; n < ctx.props.length; n++) {
      const p = ctx.props[n];
      if (p.k === "door" && Math.abs(W.z) > DOOR.half && Math.abs(W.x - p.x - ((ctx.fit && ctx.fit[n]) || 0)) < 0.12) {
        // on the wall beside the opening: palm flat on it, fingers up
        const side = S.x > p.x ? 1 : -1;
        return { r: frameRot(d.fingers, d.palm, V(0, 1, 0), V(-side, 0, 0)), fingers: "flat", amount: 1, wall: p };
      }
      if (p.k === "wall" && Math.abs(W.x - p.x) < 0.07 && Math.abs(df.x) > 0.5) {
        // palm flat on the wall, the fingers up and turned out a little (straight up, a hand below the shoulder bends
        // the wrist back further than it goes)
        const out = s === "r" ? 1 : -1;
        return { r: frameRot(d.fingers, d.palm, V(0, 1, out * 0.6).normalize(), V(p.x > W.x ? 1 : -1, 0, 0)), fingers: "flat", amount: 1, wall: p };
      }
      if (p.k === "table" && ctx.rects(p).some(function (r) { return Math.hypot(Math.max(r[0] - W.x, 0, W.x - r[2]), Math.max(r[1] - W.y, 0, W.y - r[3])) < 0.045; })) {
        // hanging from the edge of a table: the palm on its end, the fingers hooked over the top
        // the fingers point up the end of the board, over the top: the way the forearm points, brought up towards upright
        // by as much as a wrist can tilt sideways (about 35 degrees)
        const dir = (p.x0 + p.x1) / 2 > W.x ? 1 : -1, fa = V(0, df.y, df.z);
        const tilt = fa.lengthSq() < 1e-6 ? 0 : Math.max(0, Math.acos(clamp(fa.normalize().y, -1, 1)) - 35 * RAD), along = V(0, Math.cos(tilt), (fa.z < 0 ? -1 : 1) * Math.sin(tilt));
        return { r: frameRot(d.fingers, d.palm, V(dir * 0.18, along.y, along.z), V(dir, 0, 0)), fingers: "hook", amount: 1, grip: p, dir: dir };
      }
    }
    return free;
  }
  const HIPTURN = 35 * Math.PI / 180;
  /** Where a knee may be. It bends forwards, give or take the turn of the hip (35 degrees either way). The engine's
      flat picture can ask for a knee out to the side of its own leg (a kink drawn in a body seen from the front);
      that knee is brought round the line of the leg to where a hip could put it. right: the pelvis's right. */
  function kneeAt(hip, ankle, K, right) {
    const a = ankle.clone().sub(hip), D = a.length();
    if (D < 1e-6) return K;
    a.multiplyScalar(1 / D);
    const off = K.clone().sub(hip);
    off.addScaledVector(a, -off.dot(a));
    const r = off.length(), e0 = new T.Vector3().crossVectors(right, a);
    if (r < 0.012 || e0.lengthSq() < 1e-6) return K;
    e0.normalize();
    const e = off.clone().multiplyScalar(1 / r), ang = Math.acos(clamp(e.dot(e0), -1, 1)), round = new T.Vector3().crossVectors(e, e0);
    if (ang <= HIPTURN || round.lengthSq() < 1e-8) return K;
    return K.clone().sub(off).add(off.clone().applyQuaternion(new T.Quaternion().setFromAxisAngle(round.normalize(), ang - HIPTURN)));
  }
  /** An elbow or a knee: where twoBone put it (limb, from p0), moved up or down by settle()'s correction `by` (fix.elbow,
      fix.knee), but never past the line from the shoulder or hip to the hand or foot, the other way from the side the limb
      bends to: there the joint is bent backwards. (The superman's arms, straight along the floor with the elbows brought
      down to it, were bent backwards 20 degrees, and so turned round 170 degrees in three frames to bend that way, then
      back as the arms came up.) The correction goes as far as the line: returned is how far up (+) or down it goes. */
  function room(limb, p0, by) {
    if (!by) return 0;
    const o = limb.mid.clone().sub(p0);
    o.addScaledVector(limb.dir, -o.dot(limb.dir));
    const h = o.dot(limb.side), toward = by * limb.side.y;
    return toward < 0 && h + toward < 0 ? by * Math.max(0, h) / -toward : by;
  }
  /** The part of rotation q that is a turn about the direction d. */
  /** a turned about `axis` w of the way towards b (both square to axis, or made so), by angle rather than as a straight mix. */
  function turnToward(a, b, axis, w) {
    const ax = axis.clone().normalize(), p = a.clone().addScaledVector(ax, -a.dot(ax)), q = b.clone().addScaledVector(ax, -b.dot(ax));
    if (p.lengthSq() < 1e-10 || q.lengthSq() < 1e-10) return (w < 0.5 ? a : b).clone().normalize();
    p.normalize(); q.normalize();
    const ang = Math.atan2(new T.Vector3().crossVectors(p, q).dot(ax), clamp(p.dot(q), -1, 1));
    return p.applyAxisAngle(ax, ang * w).addScaledVector(ax, a.clone().normalize().dot(ax) * (1 - w) + b.clone().normalize().dot(ax) * w).normalize();
  }
  function twistAbout(q, d) {
    const p = d.clone().multiplyScalar(q.x * d.x + q.y * d.y + q.z * d.z), t = new T.Quaternion(p.x, p.y, p.z, q.w);
    return t.lengthSq() < 1e-12 ? new T.Quaternion() : t.normalize();
  }

  /** Put a lifted pose on a body. Every joint goes where the engine has it (shoulders, elbows, wrists, hips, knees,
      ankles), at the depth the lifting gave it. L.fix holds the small corrections of settle(): the trunk up or down,
      a knee or an elbow up or down, the head nodded, so that what rests on something touches it. A correction moves
      a joint without moving the hand or foot beyond it; the part between gives by a centimetre or two. */
  function apply(body, L) {
    const B = body, X = V(1, 0, 0), fix = L.fix || {}, upH = V(0, fix.pelvis || 0, 0), upS = V(0, fix.chest || 0, 0);
    B.world = {};
    B.carry("Root");
    // trunk: hips at H, shoulders at S, the spine sharing the bend between them
    let rP = frameRot(B.trunkDir, X, L.upH, L.leftH), rC = frameRot(B.trunkDir, X, L.upS, L.leftS);
    const H = L.H.clone().add(upH), S = L.S.clone().add(upS);
    if (L.arch != null) {
      // lying face down on the hips with the chest up (L.arch, from liftSide): the pelvis stays nearly flat on the floor,
      // turned only L.arch of the way, and the lower back arches; the chest turns up further, until the shoulders,
      // carried along the bent spine, are in line with S seen from the hips
      const tilt = Math.atan2(L.upH.y, L.upH.x) * L.arch;
      rP = frameRot(B.trunkDir, X, V(Math.cos(tilt), Math.sin(tilt), 0), L.leftH);
      B.turn("pelvis", rP, H.clone().add(B.bind.pelvis.p.clone().sub(B.hipC).applyQuaternion(rP)));
      let a = Math.atan2(L.upS.y, L.upS.x);
      const want = Math.atan2(S.y - H.y, S.x - H.x);
      for (let n = 0; n < 5; n++) {
        rC = frameRot(B.trunkDir, X, V(Math.cos(a), Math.sin(a), 0), L.leftS);
        B.turn("spine_01", rP.clone().slerp(rC, 0.3));
        B.turn("spine_02", rP.clone().slerp(rC, 0.65));
        const ch = B.turn("spine_03", rC), at = ch.p.clone().add(B.shC.clone().sub(B.bind.spine_03.p).applyQuaternion(rC));
        const err = want - Math.atan2(at.y - H.y, at.x - H.x);
        if (Math.abs(err) < 0.002) break;
        a = clamp(a + err * 1.6, -0.3, 1.3);
      }
    }
    B.turn("pelvis", rP, H.clone().add(B.bind.pelvis.p.clone().sub(B.hipC).applyQuaternion(rP)));
    B.turn("spine_01", rP.clone().slerp(rC, 0.3));
    B.turn("spine_02", rP.clone().slerp(rC, 0.65));
    // the chest is put where it brings the middle of the shoulders exactly onto S
    const chest = B.turn("spine_03", rC);
    const shNow = chest.p.clone().add(B.shC.clone().sub(B.bind.spine_03.p).applyQuaternion(rC));
    B.turn("spine_03", rC, chest.p.clone().add(S.clone().sub(shNow)));
    // neck and head
    let rHead = frameRot(V(0, 1, 0), X, L.headUp, L.headLeft || L.leftS);
    if (fix.head) rHead = new T.Quaternion().setFromAxisAngle((L.headLeft || L.leftS).clone().normalize(), fix.head).multiply(rHead);
    B.turn("neck_01", rC.clone().slerp(rHead, 0.5));
    B.turn("head", rHead);

    ["l", "r"].forEach(function (s) {
      const lim = L.limbs[s], len = B.len[s], d0 = B.dir[s], hinge = B.hinge[s];
      // ---- arm: from the engine's shoulder joint, at the depth the chest gives it
      B.turn("clavicle_" + s, rC);
      const shModel = B.carried("clavicle_" + s, B.bind["upperarm_" + s].p, rC);
      const sh = V(lim.S.x, lim.S.y + upS.y, shModel.z), off = V(0, 0, sh.z);
      const outZ = (fix.wristZ && fix.wristZ[s]) || 0;
      const wrist = lim.W.clone().add(off).add(V((fix.wristX && fix.wristX[s]) || 0, (fix.wrist && fix.wrist[s]) || 0, outZ));
      // (an elbow with no way given points back, a little up and out: never straight against the way it is given)
      let back = V(0, 0, -1).addScaledVector(V(s === "l" ? 1 : -1, 0, 0), 0.4).applyQuaternion(rC).addScaledVector(L.upS, 0.3);
      // (where the exercise's own bends say which way an arm pointing this way bends: that way. bendAxes)
      const sw = wrist.clone().sub(sh).normalize(), near = bendNear(L.bendAxis && L.bendAxis[s], sw, frameRot(B.trunkDir, X, L.upS, L.leftS)), bendAx = near && near.ax;
      // (out to the side a little, as `back` is: the engine's elbows are all in the drawing's plane, and one straight
      //  against it, turned towards from exactly the other side, went round one way or the other as a hair's change in
      //  the arm's depth said, the nordic's elbow from side to side in a frame)
      if (near) { const b = new T.Vector3().crossVectors(sw, bendAx); if (b.lengthSq() > 0.04) back = turnToward(back, b.normalize().addScaledVector(V(s === "l" ? 1 : -1, 0, 0).applyQuaternion(rC), 0.4), sw, near.sure); }
      // (the engine's elbow, moved half as far as settle() moves the wrist: moved only sideways, a wrist moved up past it
      // bent the elbow the other way, and the arm turned round to bend so: the superman's, 130 degrees in a frame)
      const pole = lim.E.clone().add(off).add(V(((fix.wristX && fix.wristX[s]) || 0) * 0.5, ((fix.wrist && fix.wrist[s]) || 0) * 0.5, outZ * 0.5));
      // (the engine's bend; an arm an exercise's own arrangement sets straight, without one, is straight: the archer row's
      //  went straight in its last few frames, 2.6 cm, as its reach came to full length)
      const arm = twoBone(sh, wrist, pole, len.ua, len.fa, back, lim.straightArm, true, lim.bendArm != null ? lim.bendArm : lim.straightArm === true ? 0 : null);
      const byE = room(arm, sh, (fix.elbow && fix.elbow[s]) || 0), elbow = arm.mid.clone().add(V(0, byE, 0));
      if (L.settling && fix.elbow && byE !== fix.elbow[s]) fix.elbow[s] = byE;      // (settle() asks no more of it than it can do)
      const du = elbow.clone().sub(sh).normalize(), df = wrist.clone().sub(elbow).normalize();
      // the elbow's axis: across both bones when it is bent; when the arm is straight, where the chest's turn leaves it
      // the elbow's axis when the arm is straight: the rest pose's, carried by the turn from the arm's rest direction to
      // where it points. For an arm raised past 100 degrees from its rest (overhead to the chest) the turn goes the way a
      // real arm goes there, out to the side and up: the shortest turn is undefined for an arm pointing nearly the other
      // way, and the pike push-up's forearms flipped 85 to 90 degrees in a frame
      const restDir = d0.ua.clone().applyQuaternion(rC), sideDir = V(s === "l" ? 1 : -1, 0, 0).applyQuaternion(rC);
      const direct = hinge.elbow.clone().applyQuaternion(new T.Quaternion().setFromUnitVectors(restDir, du).multiply(rC));
      const kUp = smooth((Math.acos(clamp(restDir.dot(du), -1, 1)) * 180 / Math.PI - 100) / 40);
      let spareE = kUp > 0 ? turnToward(direct, hinge.elbow.clone().applyQuaternion(new T.Quaternion().setFromUnitVectors(sideDir, du).multiply(new T.Quaternion().setFromUnitVectors(restDir, sideDir)).multiply(rC)), du, kUp) : direct;
      if (near) { const b = bendAx.clone().addScaledVector(du, -bendAx.dot(du)); spareE = turnToward(spareE, b, du, near.sure * smooth((b.length() - 0.2) / 0.3)); }
      // the axis of a bent arm: across both bones. As the arm straightens it keeps the side the engine bends the elbow to
      // (twoBone's side, there even when the arm is straight) while the engine's elbow is clearly off the line: an arm
      // that reaches its full length a little before the drawing's does (the superman's, lifting) turned 170 degrees
      // in three frames, from the bent arm's axis to the straight arm's, when only the bend said which it was
      const bentE = new T.Vector3().crossVectors(du, df), sideAx = new T.Vector3().crossVectors(arm.side, arm.dir);
      const axB = bentE.lengthSq() > 1e-8 ? turnToward(sideAx, bentE.clone().normalize(), du, smooth((bentE.length() - 0.01) / 0.05)) : sideAx;
      const wB = Math.max(bentE.lengthSq() > 1e-8 ? smooth((bentE.length() - 0.05) / 0.2) : 0, arm.pw);
      // (turned from the one to the other about the upper arm, not mixed as straight lines: where they pointed nearly
      // opposite ways, the mix passed through almost nothing and flipped, and the forearm with it, 85 to 130 degrees)
      const axE = wB > 0 ? turnToward(spareE, axB, du, wB) : spareE;
      const rU = frameRot(d0.ua, hinge.elbow, du, axE), rF = frameRot(d0.fa, hinge.elbow, df, axE);
      // the hand does its job, and the forearm turns half of the way with it, as a forearm does
      const job = handJob(B, s, wrist, rF, df, lim.S || sh, L.ctx || {});
      B.turn("upperarm_" + s, rU, sh);
      const half = new T.Quaternion().slerp(twistAbout(job.r.clone().multiply(rF.clone().invert()), df), 0.5);
      B.turn("lowerarm_" + s, half.multiply(rF), elbow);
      B.turn("hand_" + s, job.r, wrist);
      B.fingers(s, job.r, job.fingers, job.amount);
      (L.jobs = L.jobs || {})[s] = { job: job, wrist: wrist };
      // ---- leg: from the engine's hip joint
      const hipModel = B.carried("pelvis", B.bind["thigh_" + s].p, rP);
      const hip = V(lim.Hp.x, lim.Hp.y + upH.y, hipModel.z), offL = V(0, 0, hip.z);
      const ankle = lim.A.clone().add(offL).add(V(0, (fix.ankle && fix.ankle[s]) || 0, 0));
      // (a knee with no way given points the way the hips face: in a drawing from the front that was sideways, and the
      // knee swung from the side to the front as a jumping jack's legs bent)
      const leg = twoBone(hip, ankle, kneeAt(hip, ankle, lim.K.clone().add(offL), L.leftH.clone().negate()), len.th, len.sh, V(0, 0, 1).applyQuaternion(rP), lim.straightLeg, false, lim.bendLeg != null ? lim.bendLeg : lim.straightLeg === true ? 0 : null);
      const byK = room(leg, hip, (fix.knee && fix.knee[s]) || 0), knee = leg.mid.clone().add(V(0, byK, 0));
      if (L.settling && fix.knee && byK !== fix.knee[s]) fix.knee[s] = byK;
      const dt = knee.clone().sub(hip).normalize(), ds = ankle.clone().sub(knee).normalize();
      const spareK = hinge.knee.clone().applyQuaternion(rP);
      const bentK = new T.Vector3().crossVectors(dt, ds);
      // (turned from the one to the other about the thigh, as the elbow's is: mixed as straight lines, a jumping jack's
      //  shins turned 15 degrees in a frame as the knees bent on landing)
      const axK = bentK.lengthSq() > 1e-8 ? turnToward(spareK, bentK.clone().normalize(), dt, smooth((bentK.length() - 0.03) / 0.35)) : spareK;
      B.turn("thigh_" + s, frameRot(d0.th, hinge.knee, dt, axK), hip);
      B.turn("calf_" + s, frameRot(d0.sh, hinge.knee, ds, axK), knee);
      // ---- foot: flat to its own sole, toes where the engine points them (seen from the front: square to the shin, toes the way the knee faces)
      const footUp = lim.footUp || ds.clone().negate(), foot = lim.foot || new T.Vector3().crossVectors(ds, axK).normalize();
      const rFoot = frameRot(V(0, 0, 1), V(0, 1, 0), foot, footUp);
      B.turn("foot_" + s, rFoot, ankle);
      B.turn("ball_" + s, lim.flex ? rFoot.clone().multiply(new T.Quaternion().setFromAxisAngle(V(1, 0, 0), -lim.flex * RAD)) : rFoot);
    });
    B.root.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------ the things in the picture
  const WOOD = 0xdcb78b, WOOD_D = 0xb98d60, MAT = 0xb9d65b, CABINET = 0xead9be, MAT_HALF = 0.19;
  // the gym's: steel frames, black padding, iron dumbbells with chrome handles, a blue ball, a dark cable
  const STEEL3 = 0x9aa4b3, PAD3 = 0x2c3038, IRON3 = 0x3a3f48, CHROME3 = 0xcfd5dd, BALL3 = 0x6f9ddb, CABLE3 = 0x23272d, ROPE3 = 0x2f3a4d;
  /** Where a hand holds things: the middle of its closed fist, and the way across the palm (thumb to little finger). */
  function gripOf(body, s) {
    const name = "hand_" + s, w = body && body.world && body.world[name], bind = body && body.bind && body.bind[name];
    if (!w || !bind || !body.dir || !body.dir[s]) return null;
    const rel = w.q.clone().multiply(bind.q.clone().invert());
    const fingers = body.dir[s].fingers.clone().applyQuaternion(rel).normalize(), palm = body.dir[s].palm.clone().applyQuaternion(rel).normalize();
    const len = (body.hand && body.hand[s] && body.hand[s].len) || 0.1;
    return { c: w.p.clone().addScaledVector(fingers, len * 0.42).addScaledVector(palm, -0.022), across: new T.Vector3().crossVectors(fingers, palm).normalize() };
  }
  /** The gym's equipment (tools/gym_figures.py) as solid things: the incline bench, the cable tower and its cable,
      the pull-up bar, a stability ball, and what the hands hold (dumbbells, a cable's handle or rope), where the hands
      are now. Round things and held things are `ghost`: drawn, but not pushed against. */
  function gymSolids(props, j, L, out, box) {
    const body = L && L.ctx ? L.ctx.body : null;
    let held = false;
    const thing = function (o) { o.h = o.h || [o.r, o.r, o.r]; o.turn = o.turn || 0; o.ghost = true; if (held) o.held = true; out.push(o); return o; };
    const rod = function (a, b, r, colour, more) {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(d[0], d[1], d[2]) || 1e-6;
      return thing(Object.assign({ shape: "rod", c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], r: r, len: len, axis: [d[0] / len, d[1] / len, d[2] / len],
        h: [Math.abs(d[0]) / 2 + r, Math.abs(d[1]) / 2 + r, Math.abs(d[2]) / 2 + r], colour: colour }, more || {}));
    };
    const V3 = function (v) { return [v.x, v.y, v.z]; };
    const along = function (c, u, k) { return [c[0] + u[0] * k, c[1] + u[1] * k, c[2] + u[2] * k]; };
    const dumbbell = function (c, u) {
      rod(along(c, u, -0.042), along(c, u, 0.042), 0.0085, CHROME3, { metal: 0.8, rough: 0.3 });
      [-1, 1].forEach(function (sg) { rod(along(c, u, sg * 0.042), along(c, u, sg * 0.074), 0.034, IRON3, { shape: "hex", rough: 0.55 }); });
    };
    const grips = body ? { W1: gripOf(body, "r"), W2: gripOf(body, "l") } : {};
    const both = function () {
      const a = grips.W1, b = grips.W2;
      if (!a || !b) return null;
      return { c: a.c.clone().add(b.c).multiplyScalar(0.5), across: a.across.clone().add(b.across.clone().negate()).normalize() };
    };
    const gripFor = function (hand) { return hand === "W" ? both() : grips[hand] || null; };
    props.forEach(function (p) {
      held = p.k === "db" || p.k === "ball";
      switch (p.k) {
        case "db": {
          const g = gripFor(p.hand);
          if (!g) break;
          let c = V3(g.c), u = V3(g.across);
          if (p.hand === "W") {
            // one dumbbell in both hands: upright (or as the drawing has it), the hands under its top end
            u = p.bar == null ? [0, 0, 1] : [Math.cos(p.bar * Math.PI / 180), Math.sin(p.bar * Math.PI / 180), 0];
            c = [c[0] + (p.dx || 0), c[1] + (p.dy || 0), c[2]];
          }
          dumbbell(c, u);
          break;
        }
        case "tower": {
          const z = p.beside ? -0.5 : 0, px = p.x + (p.side || 1) * 0.035;
          box(p.x - 0.035, 0, z - 0.035, p.x + 0.035, 1.22, z + 0.035, STEEL3, { metal: 0.6, rough: 0.4, frame: !p.beside });
          box(p.x - 0.1, 0, z - 0.1, p.x + 0.1, 0.02, z + 0.1, STEEL3, { metal: 0.6, rough: 0.4 });
          rod([px, p.py, z - 0.012], [px, p.py, z + 0.012], 0.028, IRON3);
          if (!p.hand) break;
          const g = gripFor(p.hand);
          if (!g) break;
          held = true;
          const at = V3(g.c), u = V3(g.across);
          if (p.grip === "rope" && grips.W1 && grips.W2) {
            // the rope: its two ends in the hands, joined where the cable is clipped on just past them
            const mid = along(at, [px - at[0], p.py - at[1], z - at[2]].map(function (v, n, a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return v / l; }), 0.06);
            [grips.W1, grips.W2].forEach(function (h) { rod(V3(h.c), mid, 0.011, ROPE3); });
            rod(mid, [px, p.py, z], 0.0045, CABLE3);
          } else {
            rod(along(at, u, -0.055), along(at, u, 0.055), 0.011, IRON3);
            rod(at, [px, p.py, z], 0.0045, CABLE3);
          }
          break;
        }
        case "ball": {
          const x = j && j[p.follow[0]] ? j[p.follow[0]][0] + p.follow[1] : 0;
          thing({ shape: "sphere", c: [x, p.r, 0], r: p.r, colour: BALL3, rough: 0.5 });
          break;
        }
        case "bar": {
          rod([p.x, p.y, -0.46], [p.x, p.y, 0.46], 0.016, CHROME3, { metal: 0.8, rough: 0.3 });
          [-0.49, 0.49].forEach(function (z) {
            box(p.x - 0.4, 0, z - 0.035, p.x - 0.33, p.y + 0.08, z + 0.035, STEEL3, { metal: 0.6, rough: 0.4 });
            box(p.x - 0.4, p.y + 0.03, z - 0.03, p.x + 0.03, p.y + 0.08, z + 0.03, STEEL3, { metal: 0.6, rough: 0.4 });
          });
          break;
        }
        case "boxer": {
          // the boxing trainer: base, stand, head with its screen, red pads facing the person
          box(p.x - 0.1, 0, -0.15, p.x + 0.14, 0.022, 0.15, IRON3);
          box(p.x, 0.02, -0.045, p.x + 0.06, 0.94, 0.045, IRON3, { rough: 0.5 });
          box(p.x - 0.02, 0.9, -0.13, p.x + 0.09, 1.02, 0.13, IRON3, { rough: 0.5 });
          box(p.x - 0.024, 0.93, -0.06, p.x - 0.018, 0.99, 0.06, 0x6fb4e8, { rough: 0.3, ghost: true });
          [[0.78, 0], [0.66, -0.09], [0.66, 0.09], [0.54, 0]].forEach(function (q) { box(p.x - 0.06, q[0] - 0.045, q[1] - 0.045, p.x, q[0] + 0.045, q[1] + 0.045, 0xd9534f, { rough: 0.6, ghost: true }); });
          break;
        }
        case "incline": {
          // the seat on its frame, and the back pad raised from the seat's end (after its gap) on a strut
          const d = 0.12, a = p.ang * Math.PI / 180, sd = p.side === "left" ? -1 : 1, hx = p.side === "left" ? p.x0 : p.x1, g = p.gap || 0;
          box(p.x0, p.h - 0.03, -d, p.x1, p.h, d, PAD3, { rough: 0.6 });
          [p.x0 + 0.03, p.x1 - 0.03].forEach(function (x) { box(x - 0.012, 0, -d + 0.02, x + 0.012, p.h - 0.03, d - 0.02, STEEL3, { metal: 0.6, rough: 0.4 }); });
          const u = [sd * Math.cos(a), Math.sin(a)], n = [sd < 0 ? Math.sin(a) : -Math.sin(a), Math.cos(a)];
          const m0 = [hx + u[0] * (g + p.len / 2) - n[0] * 0.015, p.h + u[1] * (g + p.len / 2) - n[1] * 0.015];
          const pad = box(m0[0] - p.len / 2, m0[1] - 0.015, -d, m0[0] + p.len / 2, m0[1] + 0.015, d, PAD3, { rough: 0.6, ghost: true });
          pad.tilt = sd < 0 ? Math.PI - a : a;
          rod([m0[0] - n[0] * 0.02, m0[1] - n[1] * 0.02, 0], [hx + sd * 0.02, 0, 0], 0.014, STEEL3, { metal: 0.6, rough: 0.4 });
          break;
        }
      }
    });
  }
  /** The props of one moment as boxes: { c: centre, h: half sizes, turn: radians about the upright, colour }, with
      `soft` on what is lain on and not bumped into (a mat, a towel) and `wall` on a wall. They are as deep as real ones
      and centred on the person, except where an exercise is done between two supports. L: the lifted pose, for what the
      hands hold. The list's `frame` holds extra points a picture should take in. */
  function solids(props, mat, j, L) {
    const set = (L && L.ctx && SET[L.ctx.key]) || {}, pair = set.pair || set.corner ? set : null, fit = (L && L.ctx && L.ctx.fit) || {};
    const out = [];
    out.frame = [];
    const box = function (x0, y0, z0, x1, y1, z1, colour, more) {
      const b = Object.assign({ c: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], h: [Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, Math.abs(z1 - z0) / 2], turn: 0, colour: colour }, more || {});
      out.push(b);
      return b;
    };
    /** A box lying along the direction u ([x, z]) through `at`: from s0 to s1 along it and d0 to d1 to its side (-u.z, u.x). */
    const slab = function (at, u, s0, s1, d0, d1, y0, y1, colour, more) {
      const sm = (s0 + s1) / 2, dm = (d0 + d1) / 2;
      const b = box(0, y0, 0, 0, y1, 0, colour, more);
      b.c[0] = at[0] + u[0] * sm - u[1] * dm; b.c[2] = at[1] + u[1] * sm + u[0] * dm;
      b.h[0] = Math.abs(s1 - s0) / 2; b.h[2] = Math.abs(d1 - d0) / 2;
      b.turn = Math.atan2(-u[1], u[0]);
      return b;
    };
    const legs = function (x0, x1, z0, z1, top, r) {
      const zi = z0 < z1 ? 1 : -1;
      [[x0 + 0.015, z0 + zi * 0.02], [x0 + 0.015, z1 - zi * 0.02], [x1 - 0.015, z0 + zi * 0.02], [x1 - 0.015, z1 - zi * 0.02]].forEach(function (q) { box(q[0] - r, 0, q[1] - r, q[0] + r, top, q[1] + r, WOOD_D); });
    };
    const chair = function (p, z0, z1) {
      const zi = z0 < z1 ? 1 : -1;
      box(p.x0 - 0.004, p.y - 0.022, z0, p.x1 + 0.004, p.y, z1, WOOD);
      legs(p.x0, p.x1, z0, z1, p.y - 0.022, 0.01);
      if (p.back) {
        const bx = p.back === "left" ? p.x0 + 0.015 : p.x1 - 0.015;
        [z0 + zi * 0.02, z1 - zi * 0.02].forEach(function (z) { box(bx - 0.01, p.y, z - 0.01, bx + 0.01, p.y + 0.24, z + 0.01, WOOD_D); });
        box(bx - 0.008, p.y + 0.13, z0 + zi * 0.02, bx + 0.008, p.y + 0.24, z1 - zi * 0.02, WOOD);
      }
    };
    // a table that hands hang from is where those hands are: its end against the palms, its top under the hooked fingers
    const grips = L && L.jobs ? ["r", "l"].filter(function (sd) { return L.jobs[sd] && L.jobs[sd].job.grip; }).map(function (sd) { return { side: sd, job: L.jobs[sd].job, wrist: L.jobs[sd].wrist }; }) : [];
    const body = L && L.ctx ? L.ctx.body : null;
    (props || []).forEach(function (p0, i) {
      let p = p0;
      if (fit[i]) p = Object.assign({}, p0, p0.x0 != null ? { x0: p0.x0 + fit[i], x1: p0.x1 + fit[i] } : { x: p0.x + fit[i] });      // moved to stand beside the body
      if (p.k === "table" && grips.length) {
        const g = grips[0], gf = (body && body.gripFit && body.gripFit[g.side]) || GRIP, edge = g.wrist.x + g.job.dir * gf.in, top = g.wrist.y + gf.up, long = p0.x1 - p0.x0;
        p = Object.assign({}, p0, g.job.dir > 0 ? { x0: edge + 0.006, x1: edge + 0.006 + long } : { x1: edge - 0.006, x0: edge - 0.006 - long }, { y: top - gf.thick, thick: gf.thick, hung: g.job.dir });
      }
      if (pair && pair.corner && p.k === "counter" && L.limbs) {
        // the inside corner of a kitchen worktop: its two runs meet in front of the person, who stands between them with
        // a hand on each. The corner is where that puts it: each wrist `inset` in from the edge of its run.
        const hand = L.limbs.r.W, wide = Math.abs(hand.z) + L.limbs.r.Sz, inset = 0.045, apex = [hand.x + wide - Math.SQRT2 * inset, 0];
        const deep = 0.36, long = 0.95, k = Math.SQRT1_2;
        [[[k, -k], -long, deep], [[-k, -k], -deep, long]].forEach(function (run) {
          slab(apex, run[0], run[1], run[2], 0.05, deep, 0, 0.03, WOOD_D, { frame: false });
          slab(apex, run[0], run[1], run[2], 0.02, deep, 0.03, p.y - 0.034, CABINET, { frame: false });
          slab(apex, run[0], run[1], run[2], 0, deep, p.y - 0.034, p.y, WOOD, { frame: false });
        });
        [[apex[0], p.y, 0], [apex[0] - 0.5, p.y, 0.5], [apex[0] - 0.5, p.y, -0.5], [apex[0] - 0.5, 0, 0.5], [apex[0] - 0.5, 0, -0.5], [apex[0] + 0.3, p.y, 0]].forEach(function (q) { out.frame.push(q); });
        return;
      }
      if (pair && p.k === "chair") {
        // two chairs side by side, the person between them
        [1, -1].forEach(function (sgn) { chair(p, sgn * pair.gap, sgn * (pair.gap + 0.25)); });
        return;
      }
      switch (p.k) {
        case "chair": chair(p, -0.2, 0.2); break;
        case "table": {
          const d = set.half || 0.36;
          box(p.x0 - 0.006, p.y, -d, p.x1 + 0.006, p.y + (p.thick || 0.03), d, WOOD, p.hung ? { edge: p.hung > 0 ? p.x0 - 0.006 : p.x1 + 0.006 } : null);
          legs(p.x0 + 0.005, p.x1 - 0.005, -d + 0.01, d - 0.01, p.y, 0.011);
          break;
        }
        case "wall": box(p.x, 0, -0.7, p.x + p.side * 0.05, p.h, 0.7, WALL, { wall: p }); break;
        case "block": {
          if (p.gym) {
            // the gym's bench: a padded board on a steel frame, narrow along a body lying on it, long across one stepped on
            const d = p.x1 - p.x0 < 0.25 ? 0.32 : 0.085, z = p.z || 0;
            box(p.x0, p.gap, z - d, p.x1, p.h, z + d, PAD3, { rough: 0.6 });
            [[p.x0 + 0.03, -d + 0.03], [p.x0 + 0.03, d - 0.03], [p.x1 - 0.03, -d + 0.03], [p.x1 - 0.03, d - 0.03]].forEach(function (q) { box(q[0] - 0.012, 0, z + q[1] - 0.012, q[0] + 0.012, p.gap, z + q[1] + 0.012, STEEL3, { metal: 0.6, rough: 0.4 }); });
            break;
          }
          const d = 0.22;
          box(p.x0, p.gap || 0, -d, p.x1, p.h, d, WOOD);
          if (p.gap) legs(p.x0 + 0.005, p.x1 - 0.005, -d + 0.01, d - 0.01, p.gap, 0.011);
          break;
        }
        case "counter": {
          const base = p.x0 + p.over, d = 0.5;
          box(base + 0.014, 0, -d + 0.02, p.x1 - 0.004, 0.032, d - 0.02, WOOD_D);
          box(base, 0.028, -d, p.x1, p.y - 0.03, d, CABINET);
          box(p.x0, p.y - 0.034, -d - 0.01, p.x1 + 0.012, p.y, d + 0.01, WOOD);
          break;
        }
        case "towel": if (j) [j.T1, j.T2].forEach(function (t, n) { box(t[0] - p.w / 2, 0, (n ? -1 : 1) * 0.058 - 0.045, t[0] + p.w / 2, 0.004, (n ? -1 : 1) * 0.058 + 0.045, 0xef7d6a, { soft: true }); }); break;
        case "door": {
          // a wall with a doorway in it, as high as a real door; a wooden frame round the opening
          const o = DOOR.half, hi = DOOR.high, w = DOOR.wall, more = { frame: false, door: true };
          [1, -1].forEach(function (sgn) { box(p.x - w, 0, sgn * (o + DOOR.frame), p.x + w, DOOR.top, sgn * 0.9, WALL, more); });
          box(p.x - w, hi + DOOR.frame, -o - DOOR.frame, p.x + w, DOOR.top, o + DOOR.frame, WALL, more);
          [1, -1].forEach(function (sgn) { box(p.x - w - 0.004, 0, sgn * o, p.x + w + 0.004, hi + DOOR.frame, sgn * (o + DOOR.frame), WOOD, more); });
          box(p.x - w - 0.004, hi, -o, p.x + w + 0.004, hi + DOOR.frame, o, WOOD, more);
          [[p.x, 0, o + 0.12], [p.x, 0, -o - 0.12], [p.x, 1.08, o + 0.12], [p.x, 1.08, -o - 0.12]].forEach(function (q) { out.frame.push(q); });
          break;
        }
      }
    });
    if (L && L.above && L.ctx && (ABOVE[L.ctx.key] || {}).towel) box(L.S.x + 0.07, 0, -0.075, L.S.x + 0.22, 0.022, 0.075, 0xef7d6a, { towel: true });
    gymSolids(props || [], j, L, out, box);
    if (set.wallBehind && body) box(-0.75, 0, body.backZ() - 0.05, 0.75, 1.25, body.backZ(), WALL, { frame: false, behind: true });
    if (mat && mat.length === 2) {
      // (a yoga mat, about 65 cm wide; it stops at a wall)
      let m0 = mat[0], m1 = mat[1];
      (props || []).forEach(function (p) { if (p.k === "wall") { if (p.side > 0 && p.x < m1 && p.x > m0) m1 = p.x; if (p.side < 0 && p.x > m0 && p.x < m1) m0 = p.x; } });
      box(m0, -0.012, -MAT_HALF, m1, 0.0, MAT_HALF, MAT, { soft: true });
    }
    if (mat && mat.length === 4) box(mat[0], -0.012, -0.26, mat[2], 0.0, 0.4, MAT, { soft: true });      // a drawing with the floor as a surface
    return out;
  }
  // A doorway: the opening `half` either side of the middle and `high`, in a wall `wall` either side of the door's line.
  // (The engine's figure is 1.03 high: a door 1.2 high is a real 2 m door.)
  const WALL = 0xd5dbe5, DOOR = { half: 0.2, high: 1.2, frame: 0.024, wall: 0.03, top: 1.45 };
  // Where the edge of a table is from the wrist of a hand that hangs from it: `in` towards the table, `up` to its top.
  const GRIP = { in: 0.016, up: 0.06, thick: 0.024 };
  /** A point in a box's own frame: [along, up, across] from its centre. */
  function inBox(b, x, y, z) {
    const dx = x - b.c[0], dz = z - b.c[2], cs = Math.cos(b.turn), sn = Math.sin(b.turn);
    return [dx * cs - dz * sn, y - b.c[1], dx * sn + dz * cs];
  }
  /** The top of the highest solid thing under a point, unless the point is well below that top (the floor is 0).
      from: the height of the joint the point belongs to; a point whose joint is below the middle of a thing came up
      into it from below, and that thing is not under it (without a joint: a point in its lower half). */
  function topUnder(things, x, y, z, from) {
    let top = 0;
    for (let n = 0; n < things.length; n++) {
      const b = things[n], t = b.c[1] + b.h[1];
      if (b.soft || b.wall || b.ghost || t <= top || y < t - 0.04 || (from != null ? from : y) < b.c[1]) continue;
      const q = inBox(b, x, y, z);
      if (Math.abs(q[0]) < b.h[0] && Math.abs(q[2]) < b.h[2]) top = t;
    }
    return top;
  }
  /** How deep a point is inside the floor or a solid thing: the shortest way out of it (0 when it is in none). Walls are not counted. */
  function depthIn(things, x, y, z) {
    let deep = Math.max(0, -y);
    for (let n = 0; n < things.length; n++) {
      const b = things[n];
      if (b.soft || b.wall || b.ghost) continue;
      const q = inBox(b, x, y, z), ax = b.h[0] - Math.abs(q[0]), ay = b.h[1] - Math.abs(q[1]), az = b.h[2] - Math.abs(q[2]);
      if (ax <= 0 || ay <= 0 || az <= 0) continue;
      const out = Math.min(ax, az, b.h[1] - q[1], b.c[1] - b.h[1] > 0.001 ? b.h[1] + q[1] : Infinity);
      if (out > deep) deep = out;
    }
    return deep;
  }

  // ------------------------------------------------------------ resting on things
  // The engine sets every pose down with its own outline of the body. The model's skin is not exactly that outline
  // (a bent knee, a seat, a belly), so after posing, each part that the engine has resting on something is measured on
  // the model itself and brought to the same clearance: the trunk, each knee, each elbow, the head.
  /** The vertices that can touch things, by part, found once: [mesh, indices]. Every third vertex is enough. */
  Body.prototype.touching = function () {
    if (this.touch) return this.touch;
    const self = this, out = { pelvis: [], chest: [], head: [] }, v = new T.Vector3();
    ["knee", "thigh", "shoe", "elbow", "hand"].forEach(function (k) { out[k + "_l"] = []; out[k + "_r"] = []; });
    const far = function (i, pos, joint) { v.fromBufferAttribute(pos, i); return v.distanceTo(self.bind[joint].p); };
    this.meshes.forEach(function (m) {
      if (!m.isSkinnedMesh || /eyebrow|eyelash|low-poly/.test(m.name)) return;
      const hair = /short0|ponytail/.test(m.name), pos = m.geometry.attributes.position, si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
      const names = m.skeleton.bones.map(function (b) { return b.name; }), lists = {};
      for (let i = 0; i < pos.count; i += 3) {
        let best = 0, bone = "";
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > best) { best = w; bone = names[si.getComponent(i, k)]; } }
        let part = null;
        const side = bone.slice(-2) === "_l" ? "l" : bone.slice(-2) === "_r" ? "r" : "";
        if (hair || /^(head|neck)/.test(bone)) part = "head";
        else if (/^(pelvis|spine_01)/.test(bone)) part = "pelvis";
        else if (/^(spine|clavicle)/.test(bone)) part = "chest";
        else if (/^calf_/.test(bone)) part = "knee_" + side;
        else if (/^(foot|ball)_/.test(bone)) part = "shoe_" + side;
        else if (/^thigh_/.test(bone)) {
          // (a body on its side rests on the top of its thigh, the widest part of the hips; the rest of a thigh lies with its knee)
          part = "thigh_" + side;
          (lists[far(i, pos, "thigh_" + side) < 0.13 ? "pelvis" : "knee_" + side] = lists[far(i, pos, "thigh_" + side) < 0.13 ? "pelvis" : "knee_" + side] || []).push(i);
        }
        else if (/^upperarm_/.test(bone)) part = far(i, pos, "upperarm_" + side) < 0.075 ? "chest" : "elbow_" + side;      // (a body on its side rests on its shoulder)
        else if (/^lowerarm_/.test(bone)) part = far(i, pos, "lowerarm_" + side) < self.len[side].fa * 0.55 ? "elbow_" + side : "hand_" + side;
        else if (/^(hand|index|middle|ring|pinky|thumb)/.test(bone)) part = "hand_" + side;
        if (part) (lists[part] = lists[part] || []).push(i);
      }
      Object.keys(lists).forEach(function (k) { out[k].push([m, lists[k], hair]); });
    });
    return (this.touch = out);
  };
  /** How far each prop has to move along the picture for this body to be beside it and not in it. The engine draws a
      body flat; a real one has depth: the seat is behind the hips in a chair dip, the end of a table is at the hip
      crease when the legs hang from it. Found once for a body and an exercise, over the whole movement, from the
      trunk and the legs (hands are on things, not beside them). Returns { index of the prop: how far }. */
  Body.prototype.fitOf = function (key) {
    this.fits = this.fits || {};
    if (this.fits[key]) return this.fits[key];
    const F = root.Figure, t = F._track(key), fit = (this.fits[key] = {}), parts = this.touching(), v = new T.Vector3(), N = 8;
    if (F._ex[key].view !== "side" || (SET[key] && (SET[key].pair || SET[key].corner))) return fit;
    for (let n = 0; n < N; n++) {
      // (moved by the most it has to move at any moment: a door or a chair stays where it is)
      const s = F._at(t, n / N), L = lift(key, s, t, null, this), props = s.props || t.props || [];
      apply(this, L);
      if (L.jobs && ((L.jobs.l && L.jobs.l.job.grip) || (L.jobs.r && L.jobs.r.job.grip))) return fit;      // hung from: it is where the hands are
      props.forEach(function (p, i) {
        if (p.k === "door") {
          // the wall of a doorway: moved back until the arm that is on it is not in it
          const side = s.j.S[0] > p.x ? 1 : -1, face = p.x + side * (DOOR.wall + 0.004);
          let far = 0;
          ["elbow_l", "elbow_r", "hand_l", "hand_r"].forEach(function (part) {
            parts[part].forEach(function (pr) {
              const m = pr[0], list = pr[1];
              for (let k = 0; k < list.length; k++) {
                m.getVertexPosition(list[k], v);
                if (Math.abs(v.z) < DOOR.half || v.y > DOOR.high) continue;
                const over = side * (face - v.x);
                if (over > far && over < 0.15) far = over;
              }
            });
          });
          if (far > 0.001 && far + 0.002 > Math.abs(fit[i] || 0)) fit[i] = -side * (far + 0.002);
          return;
        }
        if (!/^(chair|block|table)$/.test(p.k)) return;
        const r = F._rects(p)[0], side = s.j.H[0] > (r[0] + r[2]) / 2 ? 1 : -1, y0 = r[1] + 0.003, y1 = r[3] - 0.008;
        let far = 0;
        ["pelvis", "chest", "thigh_l", "thigh_r", "knee_l", "knee_r"].forEach(function (part) {
          parts[part].forEach(function (pr) {
            const m = pr[0], list = pr[1];
            for (let k = 0; k < list.length; k++) {
              m.getVertexPosition(list[k], v);
              if (v.y < y0 || v.y > y1) continue;
              const over = side > 0 ? r[2] - v.x : v.x - r[0];
              if (over > far && over < 0.16) far = over;
            }
          });
        });
        if (far > 0.002 && far + 0.003 > Math.abs(fit[i] || 0)) fit[i] = -side * (far + 0.003);
      });
    }
    return fit;
  };
  /** How far the back of the body is behind the middle of the hips, standing as modelled (head, back, seat, heels; not hair). */
  Body.prototype.backZ = function () {
    if (this.back != null) return this.back;
    const self = this, v = new T.Vector3();
    let far = 0;
    this.meshes.forEach(function (m) {
      if (!m.isSkinnedMesh || /eyebrow|eyelash|low-poly|short0|ponytail/.test(m.name)) return;
      const pos = m.geometry.attributes.position, si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight, names = m.skeleton.bones.map(function (b) { return b.name; });
      for (let i = 0; i < pos.count; i++) {
        let best = 0, bone = "";
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > best) { best = w; bone = names[si.getComponent(i, k)]; } }
        if (!/^(pelvis|spine|neck|head|thigh|calf|foot)/.test(bone)) continue;
        v.fromBufferAttribute(pos, i);
        far = Math.min(far, v.z - self.hipC.z);
      }
    });
    return (this.back = far - 0.001);
  };
  /** How far the front of the trunk is from the line of the hips, `up` above them and `out` from the middle. */
  Body.prototype.frontAt = function (up, out) {
    const key = up + "," + out, v = new T.Vector3(), self = this;
    this.fronts = this.fronts || {};
    if (this.fronts[key] != null) return this.fronts[key];
    let far = 0;
    this.meshes.forEach(function (m) {
      if (!m.isSkinnedMesh || /eyebrow|eyelash|low-poly|short0|ponytail/.test(m.name)) return;
      const pos = m.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        if (Math.abs(Math.abs(v.x - self.hipC.x) - out) < 0.02 && Math.abs(v.y - self.hipC.y - up) < 0.02) far = Math.max(far, v.z - self.hipC.z);
      }
    });
    return (this.fronts[key] = far || 0.095);
  };
  /** How far a part has come up into something from below: the most negative of (the underside of the thing - the
      point), over the points that are in the lower half of a raised thing (a bench, a table top). Infinity if none. */
  Body.prototype.headroom = function (part, things, from) {
    const v = new T.Vector3(), raised = things.filter(function (b) { return !b.soft && !b.wall && !b.ghost && b.c[1] - b.h[1] > 0.01 && (from == null || from < b.c[1]); });
    let worst = Infinity;
    if (!raised.length) return worst;
    this.touching()[part].forEach(function (pair) {
      const m = pair[0], list = pair[1];
      for (let n = 0; n < list.length; n++) {
        m.getVertexPosition(list[n], v);
        for (let k = 0; k < raised.length; k++) {
          const b = raised[k], q = inBox(b, v.x, v.y, v.z);
          if (Math.abs(q[0]) >= b.h[0] || Math.abs(q[2]) >= b.h[2] || q[1] <= -b.h[1] || (from == null && q[1] >= 0)) continue;
          worst = Math.min(worst, b.c[1] - b.h[1] - v.y);
        }
      }
    });
    return worst;
  };
  /** Where the edge of a table is for a hand hanging from it (side s, the table `dir` along x of the wrist): its end
      against the palm, its top under the pads of the hooked fingers. Measured once on the posed hand, as distances
      from the wrist: { in: towards the table, up }. */
  Body.prototype.measureGrip = function (s, dir, wrist, fresh) {
    this.gripFit = this.gripFit || {};
    if (this.gripFit[s] && !fresh) return this.gripFit[s];
    const v = new T.Vector3(), pts = [];
    this.meshes.forEach(function (m) {
      if (!m.isSkinnedMesh || /eyebrow|eyelash|low-poly|short0|ponytail/.test(m.name)) return;
      const pos = m.geometry.attributes.position, si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight, names = m.skeleton.bones.map(function (b) { return b.name; });
      for (let i = 0; i < pos.count; i++) {
        let best = 0, bone = "";
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > best) { best = w; bone = names[si.getComponent(i, k)]; } }
        if (bone.slice(-2) !== "_" + s || !/^(hand|index|middle|ring|pinky|thumb)/.test(bone)) continue;
        m.getVertexPosition(i, v);
        pts.push({ x: dir * (v.x - wrist.x), y: v.y - wrist.y, pad: /^(index|middle|ring|pinky)_0[123]/.test(bone), thumb: /^thumb/.test(bone), palm: /^hand/.test(bone) });
      }
    });
    let front = -Infinity;
    pts.forEach(function (q) { if (q.palm) front = Math.max(front, q.x); });
    // the top: under the fingers where they are over the table, beyond the front of the palm
    let top = Infinity;
    pts.forEach(function (q) { if (q.pad && q.x > front + 0.004) top = Math.min(top, q.y); });
    top -= 0.0015;
    // the end: just clear of the hand at the height of the board (the thumb is under it)
    let edge = -Infinity;
    pts.forEach(function (q) { if (!q.thumb && q.y > top - GRIP.thick && q.y < top) edge = Math.max(edge, q.x); });
    edge += 0.0015;
    // as thick as a table top is, less if the thumb under it says so
    let thumb = -Infinity;
    pts.forEach(function (q) { if (q.thumb && q.x > edge) thumb = Math.max(thumb, q.y); });
    const thick = clamp(top - thumb - 0.0015, 0.012, GRIP.thick), got = isFinite(top) && isFinite(edge) ? { in: edge, up: top, thick: thick } : GRIP;
    if (!fresh) this.gripFit[s] = got;
    return got;
  };
  // The body's own trunk, head and legs as solids, for keeping a hand out of them: each bone's own skin and clothes, as
  // the model stands, cut into 1 cm slices along the bone, each slice kept as an ellipse in the bone's frame (its middle
  // and half-widths). A point is inside the part when it is inside the ellipse of its slice. (tools/3d/web/selfhit.html
  // measures every part against every other in the same way.)
  const SELF = { pelvis: "spine_01", spine_01: "spine_02", spine_02: "spine_03", spine_03: "neck_01", head: null, thigh_l: "calf_l", thigh_r: "calf_r", calf_l: "foot_l", calf_r: "foot_r" };
  Body.prototype.selfParts = function () {
    if (this.selfAt) return this.selfAt;
    const self = this, out = {}, raw = {}, v = new T.Vector3();
    Object.keys(SELF).forEach(function (bn) {
      const b = self.bind[bn];
      if (!b) return;
      const qi = b.q.clone().invert(), to = SELF[bn] && self.bind[SELF[bn]];
      const axis = (to ? to.p.clone().sub(b.p) : V(0, 1, 0).applyQuaternion(b.q)).applyQuaternion(qi).normalize();
      const e1 = new T.Vector3().crossVectors(axis, Math.abs(axis.x) < 0.9 ? V(1, 0, 0) : V(0, 0, 1)).normalize();
      // (a leg is cut between its own two joints: the skin before the hip or past the knee is not a slice of it)
      const leg = /^(thigh|calf)_/.test(bn) && to, len = leg ? to.p.distanceTo(b.p) : 0;
      out[bn] = { axis: axis, e1: e1, e2: new T.Vector3().crossVectors(axis, e1), qi: qi, slices: {}, from: leg ? 0 : -Infinity, to: leg ? Math.round(len / 0.01) : Infinity };
      raw[bn] = {};
    });
    this.meshes.forEach(function (m) {
      if (!m.isSkinnedMesh || /eyebrow|eyelash|low-poly|short0|ponytail|eye/i.test(m.name)) return;
      const pos = m.geometry.attributes.position, si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight, names = m.skeleton.bones.map(function (b) { return b.name; });
      for (let i = 0; i < pos.count; i++) {
        let best = 0, bone = "";
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > best) { best = w; bone = names[si.getComponent(i, k)]; } }
        const p = out[bone];
        if (!p) continue;
        v.fromBufferAttribute(pos, i).sub(self.bind[bone].p).applyQuaternion(p.qi);
        const u = Math.round(v.dot(p.axis) / 0.01), x = v.dot(p.e1), z = v.dot(p.e2), r = raw[bone][u] = raw[bone][u] || [Infinity, -Infinity, Infinity, -Infinity, 0];
        r[0] = Math.min(r[0], x); r[1] = Math.max(r[1], x); r[2] = Math.min(r[2], z); r[3] = Math.max(r[3], z); r[4]++;
      }
    });
    Object.keys(out).forEach(function (bn) {
      Object.keys(raw[bn]).forEach(function (u) { const r = raw[bn][u]; if (r[4] >= 6 && +u >= out[bn].from && +u <= out[bn].to) out[bn].slices[u] = [(r[0] + r[1]) / 2, (r[1] - r[0]) / 2, (r[2] + r[3]) / 2, (r[3] - r[2]) / 2]; });
      // (a capsule round the whole part, for skipping it quickly when a hand is nowhere near)
      const us = Object.keys(out[bn].slices).map(Number), P = out[bn];
      P.u0 = Math.min.apply(null, us) * 0.01; P.u1 = Math.max.apply(null, us) * 0.01;
      P.reach = Math.max.apply(null, us.map(function (u) { const sl = P.slices[u]; return Math.hypot(sl[0], sl[2]) + Math.max(sl[1], sl[3]); }));
    });
    return (this.selfAt = out);
  };
  /** How deep a part (as touching() lists it) is inside the body's own trunk, head or legs, posed as they are now, and
      the way out of the deepest place: { d, n } (n in space, or null when it is in nothing). */
  Body.prototype.intoSelf = function (part) {
    const P = this.selfParts(), W = this.world, v = new T.Vector3(), w = new T.Vector3(), out = { d: 0, n: null };
    // (only the parts near enough to touch: the hand and forearm reach about 20 cm from the wrist)
    const mid = W["hand_" + part.slice(-1)] ? W["hand_" + part.slice(-1)].p : null;
    const frames = Object.keys(P).filter(function (bn) {
      if (!W[bn] || P[bn].u0 == null) return false;
      if (!mid) return true;
      const ax = P[bn].axis.clone().applyQuaternion(W[bn].q), t = clamp(mid.clone().sub(W[bn].p).dot(ax), P[bn].u0, P[bn].u1);
      return mid.distanceTo(W[bn].p.clone().addScaledVector(ax, t)) < P[bn].reach + 0.2;
    }).map(function (bn) { return { p: P[bn], at: W[bn].p, q: W[bn].q, qi: W[bn].q.clone().invert() }; });
    if (!frames.length) return out;
    this.touching()[part].forEach(function (pair) {
      if (pair[2]) return;
      const m = pair[0], list = pair[1];
      for (let k = 0; k < list.length; k++) {
        m.getVertexPosition(list[k], v);
        for (let f = 0; f < frames.length; f++) {
          const F0 = frames[f], p = F0.p;
          w.copy(v).sub(F0.at).applyQuaternion(F0.qi);
          const sl = p.slices[Math.round(w.dot(p.axis) / 0.01)];
          if (!sl) continue;
          const dx = (w.dot(p.e1) - sl[0]) / sl[1], dz = (w.dot(p.e2) - sl[2]) / sl[3], r = Math.hypot(dx, dz);
          if (r >= 1) continue;
          const d = (1 - r) * Math.min(sl[1], sl[3]);
          if (d <= out.d) continue;
          // out across the ellipse, the way its edge faces there (straight out along e1 from the very middle)
          const nl = r < 1e-3 ? p.e1.clone() : p.e1.clone().multiplyScalar(dx / sl[1]).addScaledVector(p.e2, dz / sl[3]).normalize();
          out.d = d; out.n = nl.applyQuaternion(F0.q);
        }
      }
    });
    return out;
  };
  /** How far a part is from the nearest solid surface (the floor, a prop, a wall; negative when it is in one), and the
      way that surface faces: { d, n: [x, y, z] }. */
  Body.prototype.surfaceGap = function (part, things) {
    const v = new T.Vector3(), out = { d: Infinity, n: [0, 1, 0] }, solid = things.filter(function (b) { return !b.soft && !b.ghost; });
    this.touching()[part].forEach(function (pair) {
      const m = pair[0], list = pair[1];
      for (let k = 0; k < list.length; k++) {
        m.getVertexPosition(list[k], v);
        if (v.y < out.d) { out.d = v.y; out.n = [0, 1, 0]; }
        for (let n = 0; n < solid.length; n++) {
          const b = solid[n], q = inBox(b, v.x, v.y, v.z), e = [Math.abs(q[0]) - b.h[0], Math.abs(q[1]) - b.h[1], Math.abs(q[2]) - b.h[2]];
          let d, nq;
          if (e[0] > 0 || e[1] > 0 || e[2] > 0) {
            const o = [Math.max(e[0], 0), Math.max(e[1], 0), Math.max(e[2], 0)];
            d = Math.hypot(o[0], o[1], o[2]);
            if (d >= out.d) continue;
            nq = [o[0] * Math.sign(q[0]) / d, o[1] * Math.sign(q[1]) / d, o[2] * Math.sign(q[2]) / d];
          } else {
            const a = e.indexOf(Math.max(e[0], e[1], e[2]));      // (inside: out the nearest face)
            d = e[a];
            if (d >= out.d) continue;
            nq = [0, 0, 0]; nq[a] = Math.sign(q[a]) || 1;
          }
          const cs = Math.cos(b.turn), sn = Math.sin(b.turn);
          out.d = d; out.n = [nq[0] * cs + nq[2] * sn, nq[1], -nq[0] * sn + nq[2] * cs];
        }
      }
    });
    return out;
  };
  /** How far the lowest point of a part is above what is under it, and where that point is. */
  Body.prototype.clearance = function (part, topAt, from) {
    const self = this, v = new T.Vector3(), out = { c: Infinity, p: null };
    this.touching()[part].forEach(function (pair) {
      const m = pair[0], list = pair[1], hair = pair[2];
      for (let n = 0; n < list.length; n++) {
        m.getVertexPosition(list[n], v);
        if (hair) self.hairAt(v, m, list[n]);
        const c = v.y - topAt(v.x, v.y, v.z, from);
        if (c < out.c) { out.c = c; out.p = v.clone(); }
      }
    });
    return out;
  };
  /** Work out the corrections for a pose already applied: L.fix. eng: the engine's own clearances for this moment
      (Figure._clearAt). things: what is in the picture (solids). Returns true if anything needs to change. */
  function settle(body, L, eng, things, stage) {
    const topAt = function (x, y, z, from) { return topUnder(things, x, y, z, from); };
    const fix = L.fix = L.fix || { pelvis: 0, chest: 0, head: 0, knee: { l: 0, r: 0 }, ankle: { l: 0, r: 0 }, elbow: { l: 0, r: 0 }, wrist: { l: 0, r: 0 }, wristX: { l: 0, r: 0 }, wristZ: { l: 0, r: 0 } };
    let changed = false;
    /** How far to move a part: to the engine's clearance when the engine has it resting or nearly, and out of the surface always. */
    const want = function (have, engine) {
      let d = 0;
      if (engine != null && engine < 0.03) d = smooth((0.03 - engine) / 0.02) * (Math.max(0, engine) - have);
      if (have + d < 0) d = -have;
      return Math.abs(d) < 0.0015 ? 0 : clamp(d, -0.05, 0.05);
    };
    const near = function (q, by) { return q.y - topAt(q.x, q.y, q.z) < by; };
    // the trunk, at each end: where the hips or the shoulders are down near something. The engine may have that end
    // resting by the top of a leg or an arm (its own outline of them): that counts too.
    const engineAt = function (part, limb, bone) {
      if (!eng) return null;
      let c = eng[part] != null ? eng[part] : eng.trunk;
      [1, 2].forEach(function (i) {
        // (only where that limb's own joint is down there too: an elbow under a shoulder in a plank is not the chest resting)
        const at = eng[limb + i + "At"], jt = body.world[bone + (i === 1 ? "_r" : "_l")].p;
        if (at && eng[limb + i] != null && Math.abs(at[0] - jt.x) < 0.13 && near(jt, 0.14) && (c == null || eng[limb + i] < c)) c = eng[limb + i];
      });
      return c;
    };
    if (stage !== "limbs") [["pelvis", L.H, "leg", "thigh"], ["chest", L.S, "arm", "upperarm"]].forEach(function (q) {
      if (!near(q[1].clone().add(V(0, fix[q[0]], 0)), 0.22)) return;
      const d = want(body.clearance(q[0], topAt, q[1].y + fix[q[0]]).c, engineAt(q[0], q[2], q[3]));
      if (d) { fix[q[0]] += d; changed = true; }
    });
    if (stage !== "trunk") ["l", "r"].forEach(function (s) {
      const i = s === "r" ? 1 : 2, W = body.world;
      const knee = W["calf_" + s].p, hip = W["thigh_" + s].p, ankle = W["foot_" + s].p, elbow = W["lowerarm_" + s].p, wrist = W["hand_" + s].p, shoulder = W["upperarm_" + s].p;
      const grip = L.jobs && L.jobs[s] && L.jobs[s].job.grip;
      /** How much a point of a limb moves when its middle joint moves (the ends staying put): all of it at the joint, none at the ends. */
      const lever = function (q, a, b, c) {
        const ab = b.clone().sub(a), u = q.clone().sub(a).dot(ab) / ab.lengthSq();
        if (u < 1) return clamp(u, 0, 1);
        const bc = c.clone().sub(b);
        return 1 - clamp(q.clone().sub(b).dot(bc) / bc.lengthSq(), 0, 1);
      };
      const key = function (part) { return part === "shoe" ? "ankle" : part === "hand" ? "wrist" : part; };
      const nudge = function (joint, part, by, engine, loose) {
        const low = body.clearance(part + "_" + s, topAt, loose ? null : joint.y);
        if (!near(joint, by) && low.c >= 0) return;
        let d = want(low.c, near(joint, by) ? engine : null);
        const lev = !low.p ? 1 : part === "elbow" ? lever(low.p, shoulder, elbow, wrist) : part === "knee" ? lever(low.p, hip, knee, ankle) : 1;
        if (d > 0 && lev < 0.5) {
          // what is in the floor is next to the shoulder or the hip (a body on its side lies on its shoulder): that end
          // comes up, not the elbow or the knee, which a lever that short would throw up in the air
          fix[part === "elbow" ? "chest" : "pelvis"] += Math.min(d, 0.02);
          changed = true;
          return;
        }
        if (d) d = clamp(d / Math.max(0.35, lev), -0.05, 0.05);
        if (d) { fix[key(part)][s] += d; changed = true; }
      };
      // a part that has come up into something from below (a foot under a bench) goes back down out of it
      const under = function (part, joint) {
        const h = body.headroom(part + "_" + s, things, joint.y);
        if (h < -0.0015) { fix[key(part)][s] += Math.max(h - 0.001, -0.05); changed = true; }
      };
      under("shoe", ankle); under("knee", knee); under("elbow", elbow);
      if (!grip) under("hand", wrist);
      // a hand or a foot that the engine has planted for this step of the move rests on what it is on, the nearest
      // surface within 5 cm (a foot 3 cm): the floor, a seat, a worktop, a wall (a foot only on something under it). Not a hand an
      // exercise places itself (on the hips, holding a table's sides), nor in a drawing made from above, where "planted" means only
      // that it stays in the same place seen from above.
      const held = L.held && L.held[s] && !L.above && !(L.jobs && L.jobs[s] && L.jobs[s].job.placed) ? L.held[s] : {};
      const press = function (part, any) {
        const g = body.surfaceGap(part + "_" + s, things);
        if (!(g.d < (part === "hand" ? 0.05 : 0.03) && g.d > -0.03) || (!any && g.n[1] < 0.7)) return false;
        const d = g.d - 0.0005;
        if (Math.abs(d) > 0.0015) {
          if (part === "hand") { fix.wristX[s] -= clamp(g.n[0] * d, -0.05, 0.05); fix.wrist[s] -= clamp(g.n[1] * d, -0.05, 0.05); }
          else fix.ankle[s] -= clamp(g.n[1] * d, -0.05, 0.05);
          changed = true;
        }
        return true;
      };
      // a knee: brought to the engine's clearance when it is knelt on (it is under its hip); otherwise only kept out of the floor
      nudge(knee, "knee", 0.1, eng && hip.y - knee.y > 0.1 ? eng["leg" + i] : null);
      if (!(held.foot && press("shoe", false))) nudge(ankle, "shoe", 0.13, eng ? eng["shoe" + i] : null);
      nudge(elbow, "elbow", 0.09, eng ? eng["arm" + i] : null);
      // (a gripping hand is where its grip is: the table is put where the near one has it. The other one, if its hook is
      //  not the same, is lifted clear of the top; its fingers come over it from above though its wrist is below)
      const defines = grip && (s === "r" || !(L.jobs.r && L.jobs.r.job.grip));
      const own = L.jobs && L.jobs[s] && L.jobs[s].job, edgeHold = own && own.edge != null && body.world["middle_01_" + s];
      if (!grip && !edgeHold) { if (!(held.hand && press("hand", true))) nudge(wrist, "hand", 0.09, eng ? eng["fore" + i] : null); }
      // a hand holding the front edge of a seat (dipGrip): its knuckles just over the edge, the fingers down in front of it,
      // and the lowest part of the hand over the seat on the seat's top (the heel of the palm, or the knuckles when the
      // hand has rolled over the edge)
      if (edgeHold) {
        const v = new T.Vector3();
        let low = Infinity;
        body.touching()["hand_" + s].forEach(function (pair) { const m = pair[0]; pair[1].forEach(function (n) { m.getVertexPosition(n, v); if (own.dir * v.x <= own.dir * own.edge) low = Math.min(low, v.y); }); });
        const dy = isFinite(low) ? clamp(own.top + 0.0005 - low, -0.05, 0.05) : 0;
        if (Math.abs(dy) > 0.0015) {
          fix.wrist[s] += dy;
          // (the body hangs from its hands: on a straight arm the shoulders go up and down with the hand, half each)
          const reach = shoulder.distanceTo(wrist) / (body.len[s].ua + body.len[s].fa);
          fix.chest += dy * 0.5 * smooth((reach - 0.93) / 0.05);
          changed = true;
        }
      }
      if (edgeHold) {
        // (the knuckle furthest back: a hand turned a little out has its knuckles in a slanting line)
        let back = Infinity;
        ["index", "middle", "ring", "pinky"].forEach(function (fg) { const k = body.world[fg + "_01_" + s]; if (k) back = Math.min(back, own.dir * k.p.x); });
        const dx = clamp(own.edge + own.dir * 0.005 - own.dir * back, -0.04, 0.04) * own.dir;
        if (Math.abs(dx) > 0.0015) { fix.wristX[s] += dx; changed = true; }
      }
      // a hand that is not planted or holding on stays out of the body's own thighs, shins, trunk and head: it rests
      // against them (the wrist goes out the way the skin faces there, the elbow half as far)
      if (!grip && !held.hand) {
        (fix.free = fix.free || {})[s] = 1;          // (its push is smoothed between moments: blendFix)
        const into = body.intoSelf("hand_" + s), zs = s === "r" ? 1 : -1;
        if (into.n) {
          // (not across the middle of the body towards the other hand, where there is another way out; not down into
          //  the floor or what the hand is just over)
          // (a hand out at its own side, beside the hip where the thigh's top meets it, goes out that side: there the
          //  way out of the thin top of the thigh can point either way)
          const n = into.n.clone();
          if (n.z * zs < 0) { if (wrist.z * zs > 0.05) n.z = -n.z; else n.z = 0; if (n.lengthSq() >= 0.09) into.n.copy(n.normalize()); }
          if (into.n.y < 0 && wrist.y - topAt(wrist.x, wrist.y, wrist.z) < 0.06) { into.n.y = 0; if (into.n.lengthSq() < 0.09) into.n = null; else into.n.normalize(); }
        }
        if (into.n && into.d > 0.002) {
          const by = Math.min(into.d + 0.006, 0.045);   // (a little past the skin: the push between moments is smoothed)
          fix.wristX[s] += into.n.x * by; fix.wrist[s] += into.n.y * by; fix.wristZ[s] = (fix.wristZ[s] || 0) + into.n.z * by;
          changed = true;
        }
      }
      else if (!defines) {
        const top = things.filter(function (b) { return b.edge != null; })[0];
        if (top) {
          const dir = L.jobs[s].job.dir, g = body.measureGrip(s, dir, wrist, true);
          const dx = clamp(top.edge + dir * 0.0 - dir * g.in - wrist.x, -0.05, 0.05), dy = clamp(top.c[1] + top.h[1] - g.up - wrist.y, -0.05, 0.05);
          if (Math.abs(dx) > 0.0015 || Math.abs(dy) > 0.0015) { fix.wristX[s] += dx; fix.wrist[s] += dy; changed = true; }
        }
      }
    });
    // the head: nodded up or down about the base of the neck
    const neck = body.world.neck_01.p;
    if (stage !== "limbs" && near(body.world.head.p, 0.2)) {
      const low = body.clearance("head", topAt, body.world.head.p.y), d = want(low.c, eng ? eng.head : null);
      if (d && low.p) {
        const axis = (L.headLeft || L.leftS).clone().normalize(), lever = new T.Vector3().crossVectors(axis, low.p.clone().sub(neck)).y;
        if (Math.abs(lever) > 0.03) { fix.head = clamp(fix.head + d / lever, -0.45, 0.45); changed = true; }
      }
    }
    return changed;
  }
  /** The settled corrections (L.fix) for a moment of a cycle, blended from settled moments: sliceAt(u) gives them for
      moment u of n (0 to n, halves allowed), or null if not worked out yet. Between two moments whose corrections differ
      by more than 8 mm (a foot coming down, a hand landing), the moment half way between is used too. */
  function blendFix(sliceAt, phase, n) {
    const x = (((phase % 1) + 1) % 1) * n, k = Math.floor(x) % n, w = x - Math.floor(x);
    const a = sliceAt(k), b = sliceAt((k + 1) % n);
    if (!a || !b) return a || b || null;
    let out;
    if (fixApart(a, b) > 0.008) {
      const m = sliceAt(k + 0.5);
      if (m) out = w < 0.5 ? mixFix(a, m, w * 2) : mixFix(m, b, (w - 0.5) * 2);
    }
    return smoothFree(out || mixFix(a, b, w), sliceAt, k, w, n);
  }
  /** A free hand's way round the body's own thighs and trunk (settle's push) can turn another way from one moment to the
      next (as a running hand passes the thigh, 13 cm between moments a frame or two apart in a fast move). For a hand
      free at the four nearest moments, those corrections are smoothed over them (a cubic B-spline), so it does not jump. */
  function smoothFree(out, sliceAt, k, w, n) {
    // (each of the four taken as the middle of its own three: one moment's push far out of line with those either side
    //  of it, a hand caught at the top of the thigh and sent up instead of out, threw her split squat's hand up 4 cm and
    //  back over a few frames)
    const q = [-2, -1, 0, 1, 2, 3].map(function (d) { return sliceAt((k + d + 2 * n) % n); });
    if (q.some(function (x) { return !x; })) return out;
    const w2 = w * w, w3 = w2 * w, bw = [(1 - w) * (1 - w) * (1 - w) / 6, (3 * w3 - 6 * w2 + 4) / 6, (-3 * w3 + 3 * w2 + 3 * w + 1) / 6, w3 / 6];
    const mid3 = function (a, b, c) { return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c)); };
    ["l", "r"].forEach(function (s) {
      if (!q.every(function (x) { return x.free && x.free[s]; })) return;
      ["wrist", "wristX", "wristZ", "elbow"].forEach(function (f) {
        const at = function (i) { return (q[i][f] && q[i][f][s]) || 0; };
        let v = 0;
        for (let i = 0; i < 4; i++) v += bw[i] * mid3(at(i), at(i + 1), at(i + 2));
        out[f] = Object.assign({}, out[f] || {});
        out[f][s] = v;
      });
    });
    return out;
  }
  function mixFix(a, b, w) {
    if (typeof a === "number") return a + ((typeof b === "number" ? b : a) - a) * w;
    const out = {};
    Object.keys(a).forEach(function (k) { out[k] = b && b[k] != null ? mixFix(a[k], b[k], w) : a[k]; });
    return out;
  }
  function fixApart(a, b) {
    if (typeof a === "number") return typeof b === "number" ? Math.abs(a - b) : 0;
    let most = 0;
    Object.keys(a).forEach(function (k) { if (b && b[k] != null) most = Math.max(most, fixApart(a[k], b[k])); });
    return most;
  }
  /** Pose a body for one moment of an exercise, settled on what it rests on. Returns what was used. */
  function pose(body, key, phase) {
    const F = root.Figure, t = F._track(key), fit = body.fitOf(key), s = F._at(t, phase), L = lift(key, s, t, fit, body), props = s.props || t.props;
    apply(body, L);
    body.hairFor(solids(props, null, s.j, L), props);
    let eng = null;
    try { eng = F._clearAt(key, phase); } catch (e) { eng = null; }
    // (a drawing made from above and in front has no floor line for the engine to measure from: the body lies on its side)
    if (F._ex[key].plane) eng = { trunk: 0, pelvis: 0, chest: 0, head: null };
    if (F._ex[key].view === "back") eng = Object.assign({}, (ABOVE[key] || ABOVE.ytw).eng);
    // a hand that hangs from the edge of a table: where the edge is, from the hand itself (found once)
    if (L.jobs) ["l", "r"].forEach(function (sd) { const q = L.jobs[sd]; if (q && q.job.grip) body.measureGrip(sd, q.job.dir, q.wrist); });
    // the hands and feet the engine has planted in this step of the move (engine 1 is the right side)
    if (t.legs && t.legs.length && t.m.still == null && !t.m.swap) {
      const c = t.cuts, u = ((phase % 1) + 1) % 1;
      let k = 0;
      while (k < c.length - 2 && u >= c[k + 1]) k++;
      const leg = t.legs[k];
      L.held = { r: {}, l: {} };
      leg.locks.map(function (e) { return leg.by[e]; }).concat(leg.anchor ? [leg.anchor] : []).forEach(function (j) {
        const sd = j.charAt(1) === "2" ? "l" : "r", c0 = j.charAt(0);
        if (c0 === "W") L.held[sd].hand = true;
        else if ("BLA".indexOf(c0) >= 0) L.held[sd].foot = true;
      });
    }
    // the trunk first, then the arms and legs from it
    L.settling = true;
    for (let n = 0; n < 3; n++) { if (!settle(body, L, eng, solids(props, null, s.j, L), "trunk")) break; apply(body, L); }
    for (let n = 0; n < 4; n++) { if (!settle(body, L, eng, solids(props, null, s.j, L), "limbs")) break; apply(body, L); }
    delete L.settling;
    const things = solids(props, t.mat, s.j, L);
    body.hairFor(things, props);
    return { t: t, s: s, L: L, props: props, things: things, key: key };
  }


  // ------------------------------------------------------------ the muscles view
  // The map's muscles (Anatomy.limbs: each piece listed along the part it lies on, u along it from one joint to the
  // next, v across it) are drawn once into a small picture per part and side, front and back (ATLAS). Each triangle of
  // the skin and the clothes is placed on its own part the way the model stands, on the front or the back by the way it
  // faces, and every pixel on screen looks its muscle up in that picture: so the shapes are as sharp as the drawing's,
  // with an edge where one muscle meets the next. In the muscles view the person is a plain grey figure with the
  // exercise's main muscles red, its helpers pink and the others a darker grey; hair, brows and lashes are left out.
  const INK3 = { body: 0xdfe4eb, rest: 0xd2d8e1, m1: 0xd93a40, m2: 0xe2857f, shoe: 0xc9d0da };
  const KINDS = ["torso", "neck", "ua", "fa", "th", "sh"];
  // the stretch of u and v each part's picture covers (the trunk is drawn for one side: v from the midline out)
  const RANGE = { torso: [-0.25, 1.2, 0, 1], neck: [1.35, 2.4, -1, 1], ua: [-0.2, 1.05, -1, 1], fa: [-0.2, 1.05, -1, 1], th: [-0.2, 1.05, -1, 1], sh: [-0.2, 1.05, -1, 1] };
  const CELL = 256, COLS = 4, ROWS = 3;
  function partOfBone(bone) {
    if (/^(pelvis|spine_0|clavicle)/.test(bone)) return "torso";
    if (/^upperarm_/.test(bone)) return "ua";
    if (/^lowerarm_/.test(bone)) return "fa";
    if (/^thigh_/.test(bone)) return "th";
    if (/^calf_/.test(bone)) return "sh";
    if (/^neck/.test(bone)) return "neck";
    return null;
  }
  function inside(pts, u, v) {
    let hit = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a[1] > v) !== (b[1] > v) && u < (b[0] - a[0]) * (v - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit;
  }
  let ATLAS = null;
  /** The map's pieces drawn into one picture: a cell per part and view, each pixel the number of its piece (255: none). */
  function atlas() {
    if (ATLAS) return ATLAS;
    const A = root.Anatomy, list = [], data = new Uint8Array(COLS * CELL * ROWS * CELL).fill(255);
    ["front", "back"].forEach(function (view, back) {
      KINDS.forEach(function (kind, k) {
        const slot = k * 2 + back, cx = (slot % COLS) * CELL, cy = Math.floor(slot / COLS) * CELL, r = RANGE[kind];
        // the deep muscles first, so the ones over them win
        const pieces = A.limbs[view].filter(function (q) { return q.part === kind; }).sort(function (x, y) { return (y.deep ? 1 : 0) - (x.deep ? 1 : 0); });
        pieces.forEach(function (q) {
          const id = list.push(q) - 1;
          // the pieces of the trunk are listed for one side and mirrored; the trunk's picture is that one side
          let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
          q.pts.forEach(function (p) { u0 = Math.min(u0, p[0]); u1 = Math.max(u1, p[0]); v0 = Math.min(v0, p[1]); v1 = Math.max(v1, p[1]); });
          for (let y = 0; y < CELL; y++) {
            const v = r[2] + (r[3] - r[2]) * (y + 0.5) / CELL;
            if (v < v0 - 0.01 && !q.sym) continue;
            for (let x = 0; x < CELL; x++) {
              const u = r[0] + (r[1] - r[0]) * (x + 0.5) / CELL;
              if (u < u0 || u > u1) continue;
              if (inside(q.pts, u, v) || (q.sym && kind !== "torso" && inside(q.pts, u, -v))) data[(cy + y) * COLS * CELL + cx + x] = id;
            }
          }
        });
      });
    });
    const tex = new T.DataTexture(data, COLS * CELL, ROWS * CELL, T.RedFormat, T.UnsignedByteType);
    tex.magFilter = T.NearestFilter; tex.minFilter = T.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
    return (ATLAS = { tex: tex, list: list });
  }
  const MUSCLE_VERT = ["attribute vec3 aMus;", "varying vec3 vMus;"].join("\n");
  const MUSCLE_FRAG = [
    "uniform sampler2D uAtlas;", "uniform sampler2D uPalette;", "uniform vec3 uBody;", "varying vec3 vMus;",
    "float musAt(vec2 c, float slot) {",
    "  vec2 cell = vec2(mod(slot, " + COLS + ".0), floor(slot / " + COLS + ".0));",
    "  vec2 uv = (cell + clamp(c, 0.5 / " + CELL + ".0, 1.0 - 0.5 / " + CELL + ".0)) / vec2(" + COLS + ".0, " + ROWS + ".0);",
    "  return floor(texture2D(uAtlas, uv).r * 255.0 + 0.5);",
    "}",
    "vec3 musColour() {",
    "  if (vMus.x < -0.5) return uBody;",
    "  float slot = floor(vMus.x + 0.5), id = musAt(vMus.yz, slot);",
    "  if (id > 254.5) return uBody;",
    "  vec3 c = texture2D(uPalette, vec2((id + 0.5) / 256.0, 0.5)).rgb;",
    "  float d = 1.0 / " + CELL + ".0, e = 0.0;",
    "  e += step(0.5, abs(musAt(vMus.yz + vec2(d, 0.0), slot) - id)); e += step(0.5, abs(musAt(vMus.yz - vec2(d, 0.0), slot) - id));",
    "  e += step(0.5, abs(musAt(vMus.yz + vec2(0.0, d), slot) - id)); e += step(0.5, abs(musAt(vMus.yz - vec2(0.0, d), slot) - id));",
    "  return c * (1.0 - (c.r - c.g > 0.2 ? 0.2 : 0.07) * min(e, 1.0));",      // (a crisper edge on the coloured ones)
    "}"].join("\n");
  /** The body's skin and clothes, again, for the muscles view: each triangle on its own (so that it can be placed on one
      part), with where it is on that part as an attribute. Made once per body, on first use. */
  Body.prototype.musclePieces = function () {
    if (this.mus !== undefined) return this.mus;
    if (!root.Anatomy || !root.Anatomy.limbs) return (this.mus = null);
    const self = this, at = atlas(), P = function (n) { return self.bind[n].p; }, hipY = this.hipC.y, span = this.shC.y - hipY;
    const neckY = P("neck_01").y, headY = P("head").y;
    const frames = {};
    ["l", "r"].forEach(function (s) {
      const sign = s === "l" ? 1 : -1;
      const limb = function (a, b, front) {
        const o = P(a + "_" + s), axis = P(b + "_" + s).clone().sub(o), len = axis.length();
        axis.normalize();
        const fr = front.clone().addScaledVector(axis, -front.dot(axis)).normalize();
        return { o: o, axis: axis, len: len, front: fr, inner: new T.Vector3().crossVectors(axis, fr).multiplyScalar(sign).normalize() };
      };
      frames["ua_" + s] = limb("upperarm", "lowerarm", V(0, 0, 1));
      frames["fa_" + s] = limb("lowerarm", "hand", self.dir[s].palm);      // (the front of a forearm is its palm side)
      frames["th_" + s] = limb("thigh", "calf", V(0, 0, 1));
      frames["sh_" + s] = limb("calf", "foot", V(0, 0, 1));
    });
    /** Where a point is on part kind (on the side of the body it is on): u along, signed offset across, which width table. */
    const place = function (kind, p) {
      const side = p.x >= 0 ? "l" : "r";
      if (kind === "torso") return { u: (p.y - hipY) / span, off: Math.abs(p.x), table: "torso", bin: Math.round((p.y - hipY) / span * 40) };
      if (kind === "neck") return { u: 1.4 + 0.9 * (p.y - neckY) / Math.max(0.01, headY - neckY), off: p.x, table: "neck", bin: Math.round((p.y - neckY) / Math.max(0.01, headY - neckY) * 20) };
      const f = frames[kind + "_" + side], d = p.clone().sub(f.o), along = d.dot(f.axis), across = d.addScaledVector(f.axis, -along).dot(f.inner);
      return { u: along / f.len, off: across, table: kind + "_" + side, bin: Math.round(along / f.len * 20), f: f };
    };
    const faces = function (kind, p, n) {
      if (kind === "torso" || kind === "neck") return n.z > 0;
      return n.dot(frames[kind + "_" + (p.x >= 0 ? "l" : "r")].front) > 0;
    };
    const meshes = this.meshes.filter(function (m) { return m.isSkinnedMesh && !/eyebrow|eyelash|low-poly|short0|ponytail|shoes/.test(m.name); });
    const v = new T.Vector3(), q3 = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
    // each point's part, from its strongest bone; how wide each part is, each side of its line, along it
    const width = {}, partsOf = new Map();
    meshes.forEach(function (m) {
      const g = m.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, names = m.skeleton.bones.map(function (b) { return b.name; }), parts = [];
      for (let i = 0; i < pos.count; i++) {
        let best = 0, bone = "";
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > best) { best = w; bone = names[si.getComponent(i, k)]; } }
        const kind = partOfBone(bone);
        parts.push(kind);
        if (!kind) continue;
        v.fromBufferAttribute(pos, i);
        const q = place(kind, v), w = width[q.table] = width[q.table] || {}, key = q.bin + (q.off >= 0 ? "+" : "-");
        w[key] = Math.max(w[key] || 0, Math.abs(q.off));
      }
      partsOf.set(m, parts);
    });
    const across = function (q) {
      const w = width[q.table] || {}, s = q.off >= 0 ? "+" : "-";
      let wide = 0;
      for (let d = -1; d <= 1; d++) wide = Math.max(wide, w[(q.bin + d) + s] || 0);
      return wide > 1e-4 ? Math.max(-1, Math.min(1, q.off / wide)) : 0;
    };
    const cell = function (kind, q) {
      // (the drawing keeps its pieces just inside a limb's outline; the model's outline is its widest point all round)
      const r = RANGE[kind], vv = kind === "torso" ? Math.abs(across(q)) * 0.98 : across(q) * 0.95;
      return [(q.u - r[0]) / (r[1] - r[0]), (vv - r[2]) / (r[3] - r[2])];
    };
    /** Whether a point of part kind falls in any piece of that part's picture. */
    const hits = function (kind, back, c) {
      const slot = KINDS.indexOf(kind) * 2 + back, x = Math.floor(Math.max(0, Math.min(0.999, c[0])) * CELL), y = Math.floor(Math.max(0, Math.min(0.999, c[1])) * CELL);
      return at.tex.image.data[(Math.floor(slot / COLS) * CELL + y) * COLS * CELL + (slot % COLS) * CELL + x] !== 255;
    };
    const out = [];
    meshes.forEach(function (m) {
      const g0 = m.geometry, g = g0.index ? g0.toNonIndexed() : g0.clone(), parts = partsOf.get(m), idx = g0.index;
      const pos = g0.attributes.position, n = g.attributes.position.count, mus = new Float32Array(n * 3);
      for (let t = 0; t < n; t += 3) {
        const corner = [0, 1, 2].map(function (c) { return idx ? idx.getX(t + c) : t + c; });
        corner.forEach(function (i, c) { q3[c].fromBufferAttribute(pos, i); });
        const kinds = corner.map(function (i) { return parts[i]; });
        let kind = kinds[0] && (kinds[0] === kinds[1] || kinds[0] === kinds[2]) ? kinds[0] : kinds[1] && kinds[1] === kinds[2] ? kinds[1] : kinds[0] || kinds[1] || kinds[2];
        const mid = q3[0].clone().add(q3[1]).add(q3[2]).multiplyScalar(1 / 3);
        const nrm = new T.Vector3().crossVectors(q3[1].clone().sub(q3[0]), q3[2].clone().sub(q3[0])).normalize();
        if (kind) {
          // where parts meet, a muscle may belong to the next part: the seat and the hip to the trunk, the shoulder to the arm
          const tries = [kind].concat(kind === "th" || kind === "ua" || kind === "neck" ? ["torso"] : kind === "torso" ? (mid.y < hipY ? ["th"] : Math.abs(mid.x) > 0.075 && mid.y > self.shC.y - 0.09 ? ["ua"] : []) : []);
          for (let k = 0; k < tries.length; k++) { if (hits(tries[k], faces(tries[k], mid, nrm) ? 0 : 1, cell(tries[k], place(tries[k], mid)))) { kind = tries[k]; break; } }
        }
        const back = kind ? (faces(kind, mid, nrm) ? 0 : 1) : 0;
        for (let c = 0; c < 3; c++) {
          if (!kind) { mus[(t + c) * 3] = -1; continue; }
          const cc = cell(kind, place(kind, q3[c]));
          mus[(t + c) * 3] = KINDS.indexOf(kind) * 2 + back; mus[(t + c) * 3 + 1] = cc[0]; mus[(t + c) * 3 + 2] = cc[1];
        }
      }
      g.setAttribute("aMus", new T.BufferAttribute(mus, 3));
      out.push({ m: m, g: g });
    });
    // one palette for this body: the colour of each piece, set for each exercise
    const pal = new Uint8Array(256 * 4).fill(255), palette = new T.DataTexture(pal, 256, 1, T.RGBAFormat, T.UnsignedByteType);
    palette.magFilter = T.NearestFilter; palette.minFilter = T.NearestFilter; palette.generateMipmaps = false;
    palette.colorSpace = T.SRGBColorSpace;
    palette.needsUpdate = true;
    const mat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0, side: T.DoubleSide });      // (the inside of a sleeve or a shorts leg shows)
    mat.onBeforeCompile = function (sh) {
      sh.uniforms.uAtlas = { value: at.tex }; sh.uniforms.uPalette = { value: palette }; sh.uniforms.uBody = { value: new T.Color(INK3.body) };
      sh.vertexShader = MUSCLE_VERT + "\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvMus = aMus;");
      sh.fragmentShader = MUSCLE_FRAG + "\n" + sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= musColour();");
    };
    mat.customProgramCacheKey = function () { return "muscles-3d"; };
    const twins = out.map(function (q) {
      const t = new T.SkinnedMesh(q.g, mat);
      t.bind(q.m.skeleton, q.m.bindMatrix);
      t.castShadow = true; t.frustumCulled = false; t.visible = false;
      q.m.parent.add(t);
      return { m: q.m, twin: t };
    });
    return (this.mus = { twins: twins, palette: palette, pal: pal, list: at.list });
  };
  /** Show the body as itself, or (mode "muscles") as the grey figure with the muscles of exercise key coloured, or
      (mode "heat") with each muscle coloured by how much it was worked: key = { levels: { muscle: 0 to 1 }, colours:
      [light .. dark] }, as the flat map on Progress colours them. */
  Body.prototype.look = function (mode, key) {
    const heat = mode === "heat" && key && key.levels;
    const want = mode === "muscles" ? "muscles:" + key : heat ? "heat:" + Object.keys(key.levels).sort().map(function (k) { return k + key.levels[k].toFixed(2); }).join(",") : "person";
    if (this.lookNow === want) return;
    const on = mode === "muscles" || !!heat, mus = on ? this.musclePieces() : this.mus, self = this;
    if (on && !mus) return;
    if (on) {
      const ex = (!heat && root.WORKBOOK && root.WORKBOOK.exercises[key]) || {}, prim = ex.prim || [], sec = ex.sec || [], c = new T.Color();
      const level = function (piece) { let v = 0; piece.keys.forEach(function (k) { if (key.levels[k] > v) v = key.levels[k]; }); return v; };
      mus.list.forEach(function (piece, i) {
        const v = heat ? level(piece) : 0;
        if (heat) c.set(v > 0 ? key.colours[Math.min(key.colours.length - 1, Math.floor(v * key.colours.length - 1e-9))] : piece.keys.length ? INK3.rest : INK3.body);
        else c.set(piece.keys.some(function (k) { return prim.indexOf(k) >= 0; }) ? INK3.m1 : piece.keys.some(function (k) { return sec.indexOf(k) >= 0; }) ? INK3.m2 : piece.keys.length ? INK3.rest : INK3.body);
        const s = c.clone().convertLinearToSRGB();
        mus.pal[i * 4] = Math.round(s.r * 255); mus.pal[i * 4 + 1] = Math.round(s.g * 255); mus.pal[i * 4 + 2] = Math.round(s.b * 255); mus.pal[i * 4 + 3] = 255;
      });
      mus.palette.needsUpdate = true;
    }
    if (mus) mus.twins.forEach(function (q) { q.twin.visible = on; q.m.visible = !on; });
    this.meshes.forEach(function (m) {
      if (mus && mus.twins.some(function (q) { return q.m === m; })) return;
      if (/eyebrow|eyelash|short0|ponytail/.test(m.name)) { m.visible = !on; return; }
      if (/shoes/.test(m.name)) {
        if (!m.userData.person) m.userData.person = m.material;
        if (!m.userData.plain) m.userData.plain = new T.MeshStandardMaterial({ color: INK3.shoe, roughness: 0.82, metalness: 0 });
        m.material = on ? m.userData.plain : m.userData.person;
      }
    });
    this.lookNow = want;
  };

  // ------------------------------------------------------------ the scene
  function Stage(width, height) {
    this.renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    // a photographer's studio: colours kept as they are (Khronos' neutral tone mapping), a soft room all round for the
    // reflections (studio()), a warm key light high in front with the shadow, a cool fill from the other side, a light
    // from behind for the edges, and less light from everywhere than before, so the body has its shape
    this.renderer.toneMapping = T.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.scene = new T.Scene();
    // (the soft room is drawn into half-float pictures; a phone that cannot draw into them gets more light from all
    //  round instead of reflections that would come out black)
    const ext = this.renderer.extensions, room = ext.has("EXT_color_buffer_half_float") || ext.has("EXT_color_buffer_float");
    if (room) { this.scene.environment = studio(this.renderer); this.scene.environmentIntensity = 0.5; }
    this.scene.add(new T.HemisphereLight(0xffffff, 0xb9c0cc, room ? 0.5 : 1.0));
    this.key = new T.DirectionalLight(0xfff6ea, 2.5);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.bias = -0.0006;
    this.scene.add(this.key);
    this.scene.add(this.key.target);
    this.fill = new T.DirectionalLight(0xdfe8ff, 0.4);
    this.scene.add(this.fill);
    this.rim = new T.DirectionalLight(0xe8efff, 1.1);
    this.scene.add(this.rim);
    this.scene.add(this.rim.target);
    // a soft light straight from above, with a coarse, blurred shadow: a dark patch on the floor right under whatever
    // is on it or near it (a foot, the hands of a plank, a body lying down), as in a studio, so the person sits on the
    // floor instead of hovering over the key light's shadow
    this.top = new T.DirectionalLight(0xffffff, 0.3);
    this.top.castShadow = true;
    this.top.shadow.mapSize.set(256, 256);
    this.top.shadow.bias = -0.002;
    this.top.shadow.intensity = 0.75;
    this.scene.add(this.top);
    this.scene.add(this.top.target);
    this.floor = new T.Mesh(new T.PlaneGeometry(40, 40), new T.ShadowMaterial({ opacity: 0.17 }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);
    this.things = new T.Group();
    this.scene.add(this.things);
    this.camera = new T.PerspectiveCamera(18, width / height, 0.1, 80);
    this.size = [width, height];
  }
  /** The things of a moment (the list that solids() or pose() gave) as meshes, in a group. */
  function thingMeshes(things) {
    const g = new T.Group();
    (things || []).forEach(function (b) { g.add(thingMesh(b)); });
    return g;
  }
  let UP = null;      // (three.js is loaded later than this file)
  function thingMesh(b) {
    const geo = b.shape === "sphere" ? new T.SphereGeometry(b.r, 40, 24) : b.shape === "rod" || b.shape === "hex" ? new T.CylinderGeometry(b.r, b.r, b.len, b.shape === "hex" ? 6 : 16)
      : new T.BoxGeometry(2 * b.h[0], 2 * b.h[1], 2 * b.h[2]);
    const m = new T.Mesh(geo, new T.MeshStandardMaterial({ color: b.colour, roughness: b.rough != null ? b.rough : 0.85, metalness: b.metal || 0 }));
    placeThing(m, b);
    m.castShadow = !b.soft;
    m.receiveShadow = true;
    return m;
  }
  /** Put a thing's mesh where the thing is: a box turned about the upright (and tilted), a rod along its axis. */
  function placeThing(m, b) {
    m.position.set(b.c[0], b.c[1], b.c[2]);
    if (b.axis) m.quaternion.setFromUnitVectors(UP || (UP = new T.Vector3(0, 1, 0)), new T.Vector3(b.axis[0], b.axis[1], b.axis[2]).normalize());
    else { m.rotation.set(0, b.turn || 0, b.tilt || 0); }
  }
  /** Free what a group of things holds. */
  function dropThings(g) { g.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
  /** Put the things of a moment in the scene: the list that solids() or pose() gave. */
  Stage.prototype.setThings = function (things) {
    const S = this;
    while (S.things.children.length) dropThings(S.things.children.pop());
    S.things.add(thingMeshes(things));
  };
  Stage.prototype.setProps = function (props, mat, j, L) { this.setThings(solids(props, mat, j, L)); };
  /** Look at the box [x0, y0, x1, y1] of the engine's picture from az degrees round to the person's front and el degrees up. */
  Stage.prototype.look = function (frame, az, el) {
    const w = frame[2] - frame[0] + 0.34 * Math.abs(Math.sin(az * RAD)), h = frame[3] - frame[1] + 0.5 * Math.abs(Math.sin(el * RAD));
    const cx = (frame[0] + frame[2]) / 2, cy = (frame[1] + frame[3]) / 2 - 0.1 * Math.abs(Math.sin(el * RAD));
    const aspect = this.size[0] / this.size[1], fov = this.camera.fov * RAD;
    const span = Math.max(h, w / aspect) * 1.04, dist = span / 2 / Math.tan(fov / 2);
    const a = az * RAD, e = el * RAD;
    this.camera.aspect = aspect;
    this.camera.position.set(cx + Math.sin(a) * Math.cos(e) * dist, cy + Math.sin(e) * dist, Math.cos(a) * Math.cos(e) * dist);
    this.camera.lookAt(cx, cy, 0);
    this.camera.updateProjectionMatrix();
    this.key.position.set(cx + 1.6, cy + 3.2, 2.6);
    this.key.target.position.set(cx, cy * 0.5, 0);
    const r = Math.max(w, h) * 0.75 + 0.3;
    Object.assign(this.key.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.5, far: 12 });
    this.key.shadow.camera.updateProjectionMatrix();
    this.fill.position.set(cx - 3, cy + 2, 1.5);
    this.placeRim(V(cx, cy, 0));
  };
  /** Drawn lighter (on a slow phone): a plainer, smaller shadow, and none from the light above. */
  Stage.prototype.lighter = function (on) {
    const R = this.renderer, size = on ? 512 : 1024;
    R.shadowMap.type = on ? T.PCFShadowMap : T.PCFSoftShadowMap;
    this.top.castShadow = !on;
    if (this.key.shadow.mapSize.x !== size) {
      this.key.shadow.mapSize.set(size, size);
      if (this.key.shadow.map) { this.key.shadow.map.dispose(); this.key.shadow.map = null; }
    }
    R.shadowMap.needsUpdate = true;
    this.scene.traverse(function (o) { if (o.material) [].concat(o.material).forEach(function (m) { m.needsUpdate = true; }); });
  };
  /** The light from behind: beyond the person from the camera, high, a little to the side the key light is not. */
  Stage.prototype.placeRim = function (target) {
    const back = target.clone().sub(this.camera.position).setY(0);
    if (back.lengthSq() < 1e-8) back.set(0, 0, -1);
    back.normalize();
    this.rim.position.copy(target).addScaledVector(back, 3).add(V(0, 2.4, 0)).addScaledVector(new T.Vector3().crossVectors(back, V(0, 1, 0)), -1.2);
    this.rim.target.position.copy(target);
    // (the light from above: over the person, its shadow covering what the key light's does)
    this.top.position.set(target.x, target.y + 4, target.z + 0.001);
    this.top.target.position.set(target.x, 0, target.z);
    const ks = this.key.shadow.camera;
    Object.assign(this.top.shadow.camera, { left: ks.left, right: ks.right, top: ks.top, bottom: ks.bottom, near: 0.5, far: 12 });
    this.top.shadow.camera.updateProjectionMatrix();
  };
  /** Look from az degrees round and el degrees up so that all of these points are in the picture, with `pad` to spare. */
  Stage.prototype.frame = function (pts, az, el, pad) {
    const a = az * RAD, e = el * RAD, fwd = V(-Math.sin(a) * Math.cos(e), -Math.sin(e), -Math.cos(a) * Math.cos(e));
    const right = new T.Vector3().crossVectors(fwd, V(0, 1, 0)).normalize(), up = new T.Vector3().crossVectors(right, fwd);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, near = Infinity;
    pts.forEach(function (q) { const x = q.dot(right), y = q.dot(up), z = q.dot(fwd); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); near = Math.min(near, z); });
    pad = pad == null ? 0.06 : pad;
    const aspect = this.size[0] / this.size[1], t = Math.tan(this.camera.fov * RAD / 2);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hx = (x1 - x0) / 2 + pad, hy = (y1 - y0) / 2 + pad;
    const mid = right.clone().multiplyScalar(cx).addScaledVector(up, cy);
    // far enough that the nearest point still fits
    let dist = Math.max(hy / t, hx / (t * aspect));
    const centreZ = pts.reduce(function (m, q) { return m + q.dot(fwd); }, 0) / pts.length;
    dist += Math.max(0, centreZ - near);
    const target = mid.clone().addScaledVector(fwd, centreZ);
    this.camera.aspect = aspect;
    this.camera.position.copy(target).addScaledVector(fwd, -dist);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(target);
    this.camera.updateProjectionMatrix();
    this.key.position.set(target.x + 1.6, target.y + 3.2, target.z + 2.6);
    this.key.target.position.copy(target);
    const r = Math.max(hx, hy) * 1.3 + 0.3;
    Object.assign(this.key.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.5, far: 12 });
    this.key.shadow.camera.updateProjectionMatrix();
    this.fill.position.set(target.x - 3, target.y + 2, target.z + 1.5);
    this.placeRim(target);
  };
  Stage.prototype.render = function () { this.renderer.render(this.scene, this.camera); };
  /** A soft studio for reflections, made once for a renderer: a pale room, brighter above, darker below, a big softbox
      high in front and to the left, a strip light behind, a softer panel on the right. */
  function studio(renderer) {
    const env = new T.Scene();
    env.add(new T.Mesh(new T.SphereGeometry(10, 32, 16), new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false,
      vertexShader: "varying vec3 vP; void main() { vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec3 vP; void main() { float y = vP.y; vec3 top = vec3(0.95, 0.96, 1.0), mid = vec3(0.55, 0.57, 0.62), low = vec3(0.30, 0.28, 0.27);" +
        " gl_FragColor = vec4(y > 0.0 ? mix(mid, top, smoothstep(0.0, 0.9, y)) : mix(mid, low, smoothstep(0.0, -0.6, y)), 1.0); }"
    })));
    const panel = function (w, h, at, colour) {
      const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: colour, side: T.DoubleSide }));
      m.position.set(at[0], at[1], at[2]); m.lookAt(0, 1, 0); env.add(m);
    };
    panel(5, 3.5, [2.5, 5, 6], new T.Color(3.2, 3.1, 2.9));
    panel(1.2, 6, [-4, 3, -5], new T.Color(2.4, 2.6, 3.0));
    panel(3, 3, [-6, 2, 3], new T.Color(1.1, 1.15, 1.25));
    const pm = new T.PMREMGenerator(renderer), rt = pm.fromScene(env, 0.035);
    pm.dispose();
    env.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    return rt.texture;
  }

  // Hair is part of the head: it turns with it. Where the head lies on the floor or a bench, or is against a wall, the
  // hair (a ponytail most of all) would go through it; a real one lies flat on it or is pressed against it. So the hair's
  // points are kept above `floor` and on the near side of `wall`, as it is drawn (HAIR_GLSL) and as it is measured
  // (Body.hairAt). They are set for each moment by pose().
  const PONY_GLSL = [
    "{",
    "  vec4 pw = modelMatrix * vec4(transformed, 1.0);",
    "  float a = uPonyAngle * aSway; vec3 q = pw.xyz - uPonyRoot;",
    "  pw.xyz = uPonyRoot + q * cos(a) + cross(uPonyAxis, q) * sin(a) + uPonyAxis * dot(uPonyAxis, q) * (1.0 - cos(a));",
    "  transformed = (inverse(modelMatrix) * pw).xyz;",
    "}"].join("\n");
  const HAIR_GLSL = [
    "{",
    "  vec4 hw = modelMatrix * vec4(transformed, 1.0);",
    "  hw.y = max(hw.y, uHairFloor);",
    "  if (dot(uHairWall.xyz, uHairWall.xyz) > 0.5) { float hd = dot(uHairWall.xyz, hw.xyz) - uHairWall.w; if (hd < 0.0) hw.xyz -= uHairWall.xyz * hd; }",
    "  transformed = (inverse(modelMatrix) * hw).xyz;",
    "}"].join("\n");
  /** The same, for a point of the hair in the scene (changed in place): point i of mesh m, for a ponytail's swing. */
  Body.prototype.hairAt = function (v, m, i) {
    const u = this.hairU, w = u.wall.value, p = this.pony;
    if (p && m === p.mesh && i != null && u.ponyAngle.value) {
      const a = u.ponyAngle.value * p.sway[i], k = u.ponyAxis.value, r = u.ponyRoot.value, q = v.clone().sub(r);
      const c = Math.cos(a), s = Math.sin(a), kq = new T.Vector3().crossVectors(k, q), kd = k.dot(q) * (1 - c);
      v.copy(r).addScaledVector(q, c).addScaledVector(kq, s).addScaledVector(k, kd);
    }
    if (v.y < u.floor.value) v.y = u.floor.value;
    if (w.x * w.x + w.y * w.y + w.z * w.z > 0.5) { const d = w.x * v.x + w.y * v.y + w.z * v.z - w.w; if (d < 0) { v.x -= w.x * d; v.y -= w.y * d; v.z -= w.z * d; } }
    return v;
  };
  /** Where the hair has to stop for this moment: what is under the head, and a wall it is against. A ponytail swings
      down about its tie, as far as it can while staying behind the head (lying face down it lies along the back). */
  Body.prototype.hairFor = function (things, props) {
    const h = this.world.head ? this.world.head.p : V(0, 2, 0), u = this.hairU, p = this.pony;
    if (p && this.world.head) {
      const rH = this.world.head.q.clone().multiply(this.bind.head.q.clone().invert()), hb = this.bind.head.p;
      const at = function (q) { return q.clone().sub(hb).applyQuaternion(rH).add(h); };
      const root = at(p.tie), d = at(p.tail).sub(root).normalize(), down = V(0, -1, 0), face = V(0, 0, 1).applyQuaternion(rH);
      const most = Math.min(Math.acos(clamp(d.dot(down), -1, 1)) * 0.92, 175 * RAD);
      // it swings round the back of the head, never through it (upside down, "down" is straight behind the tail)
      let axis = new T.Vector3().crossVectors(d, down);
      if (axis.lengthSq() < 0.04) axis = new T.Vector3().crossVectors(d, face.clone().negate());
      let lo = 0, hi = most;
      if (axis.lengthSq() < 1e-6 || most < 2 * RAD) hi = 0;
      else {
        axis.normalize();
        const ok = function (a) { return d.clone().applyAxisAngle(axis, a).dot(face) <= 0.05 || a === 0; };
        if (!ok(hi)) { for (let n = 0; n < 10; n++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; } hi = lo; }
      }
      u.ponyRoot.value.copy(root); u.ponyAxis.value.copy(axis.lengthSq() > 0 ? axis : V(1, 0, 0)); u.ponyAngle.value = hi;
      this.ponyNow = { axis: u.ponyAxis.value.clone(), angle: hi, d: d, face: face };
    }
    u.floor.value = topUnder(things, h.x, h.y, h.z) + 0.0015;
    const wall = (props || []).filter(function (p) { return p.k === "wall"; })[0];
    const behind = things.filter(function (b) { return b.behind; })[0];
    if (wall) u.wall.value.set(-wall.side, 0, 0, -wall.side * wall.x + 0.0015);
    else if (behind) u.wall.value.set(0, 0, 1, behind.c[2] + behind.h[2] + 0.0015);
    else u.wall.value.set(0, 0, 0, 0);
  };
  /** How high the ponytail's tie is now (for the player, which follows the head's movement from frame to frame). */
  Body.prototype.ponyY = function () { return this.pony && this.ponyNow ? this.hairU.ponyRoot.value.y : null; };
  /** Lift the ponytail by `lam` (radians) from where hairFor hung it, away from the face, as a ponytail flies out behind
      the head when the weight comes off it (in the air in a jump, at the top of a running stride). Behind the head it
      moves away from it, never into it; it stops short of pointing straight back. For the moment just posed. */
  Body.prototype.ponyLift = function (lam) {
    const n = this.ponyNow, u = this.hairU;
    if (!n || !(lam > 0.002)) return;
    const q1 = new T.Quaternion().setFromAxisAngle(n.axis, n.angle), now = n.d.clone().applyQuaternion(q1), back = n.face.clone().negate();
    lam = Math.min(lam, Math.acos(clamp(now.dot(back), -1, 1)) - 10 * RAD);
    const ax = new T.Vector3().crossVectors(now, back);
    if (!(lam > 0.002) || ax.lengthSq() < 1e-8) return;
    const q = new T.Quaternion().setFromAxisAngle(ax.normalize(), lam).multiply(q1);
    // one axis and angle again, for the shader (which turns each point of the tail by its share of it)
    const sgn = q.w < 0 ? -1 : 1, sn = Math.sqrt(Math.max(0, 1 - q.w * q.w));
    if (sn < 1e-6) return;
    u.ponyAxis.value.set(q.x * sgn / sn, q.y * sgn / sn, q.z * sgn / sn);
    u.ponyAngle.value = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
  };
  /** Make the materials of a loaded character draw well: soft brows and lashes, crisp hair edges, eyes that catch light. */
  function dress(body) {
    body.hairU = { floor: { value: 0.0015 }, wall: { value: new T.Vector4(0, 0, 0, 0) }, ponyRoot: { value: new T.Vector3() }, ponyAxis: { value: new T.Vector3(1, 0, 0) }, ponyAngle: { value: 0 } };
    // a ponytail: the cap lies on the scalp (within about 9.5 cm of the head joint); the tail beyond it swings from its tie
    body.meshes.forEach(function (o) {
      if (!/ponytail/.test(o.name)) return;
      const pos = o.geometry.attributes.position, v = new T.Vector3(), H0 = body.bind.head.p, sway = new Float32Array(pos.count), tie = V(0, 0, 0), tail = V(0, 0, 0);
      let nt = 0, nl = 0, far = 0.1;
      for (let i = 0; i < pos.count; i++) far = Math.max(far, v.fromBufferAttribute(pos, i).distanceTo(H0));
      for (let i = 0; i < pos.count; i++) {
        const r = v.fromBufferAttribute(pos, i).distanceTo(H0);
        sway[i] = smooth((r - 0.095) / Math.max(0.01, far - 0.095));
        if (r > 0.09 && r < 0.105) { tie.add(v); nt++; }
        if (r > 0.11) { tail.add(v); nl++; }
      }
      if (!nt || !nl) return;
      body.pony = { mesh: o, sway: sway, tie: tie.multiplyScalar(1 / nt), tail: tail.multiplyScalar(1 / nl) };
      o.geometry.setAttribute("aSway", new T.BufferAttribute(sway, 1));
    });
    body.meshes.forEach(function (o) {
      o.castShadow = true;
      o.frustumCulled = false;
      const m = o.material;
      if (m.map) m.map.anisotropy = 4;
      if (/eyelash|eyebrow/i.test(m.name)) { m.transparent = true; m.alphaTest = 0.02; m.depthWrite = false; m.side = T.DoubleSide; o.renderOrder = 2; o.castShadow = false; }
      else if (/hair|ponytail|short0/i.test(m.name)) {
        // (alpha to coverage, for softer strip edges, left dotted light lines along the strips in a close look; at the
        // size the app draws her the edges look the same without it, and they are the same on every graphics chip)
        m.transparent = false; m.alphaTest = 0.4; m.alphaToCoverage = false; m.side = T.DoubleSide; m.depthWrite = true;
        const pony = /ponytail/.test(o.name) && !!o.geometry.attributes.aSway;
        const hairShader = function (sh) {
          sh.uniforms.uHairFloor = body.hairU.floor;
          sh.uniforms.uHairWall = body.hairU.wall;
          sh.uniforms.uPonyRoot = body.hairU.ponyRoot; sh.uniforms.uPonyAxis = body.hairU.ponyAxis; sh.uniforms.uPonyAngle = body.hairU.ponyAngle;
          sh.vertexShader = "uniform float uHairFloor;\nuniform vec4 uHairWall;\nuniform vec3 uPonyRoot;\nuniform vec3 uPonyAxis;\nuniform float uPonyAngle;\n" + (pony ? "attribute float aSway;\n" : "") +
            sh.vertexShader.replace("#include <skinning_vertex>", "#include <skinning_vertex>\n" + (pony ? PONY_GLSL + "\n" : "") + HAIR_GLSL);
        };
        m.onBeforeCompile = hairShader;
        m.customProgramCacheKey = function () { return pony ? "hair-pony" : "hair-stops"; };
        // its shadow moves with it
        const dm = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map: m.map, alphaTest: 0.4, side: T.DoubleSide });
        dm.onBeforeCompile = hairShader;
        dm.customProgramCacheKey = function () { return pony ? "hair-pony-depth" : "hair-stops-depth"; };
        o.customDepthMaterial = dm;
      }
      else { m.transparent = false; m.alphaTest = 0; m.depthWrite = true; }
      if (/low-poly|eye$/i.test(m.name) && !/brow|lash/i.test(m.name)) {
        // eyes catch a little light of their own, as eyes do in a photograph, but do not glow; her blue is a softer blue-grey
        m.emissiveMap = m.map; m.emissive = new T.Color(0x2a2a2a); m.roughness = 0.3;
        if (/female/i.test(m.name)) m.color = new T.Color(0.74, 0.77, 0.8);
      }
    });
    clothe(body);
    body.wear(/female/i.test(body.meshes.map(function (m) { return m.name; }).join(" ")) ? "coral" : "electric");
  }

  // ------------------------------------------------------------ the look: outfits, skin, soft shadows, light
  /** The outfits. A top: its colour, a second colour and where that goes ("sleeves": raglan sleeves, "yoke": across the
      shoulders, the tops of the sleeves and the upper chest, "band": a band round the chest, "": nowhere) and a trim at
      the neck, cuffs and hem (null: none). Shorts: their colour, a stripe down the outside of each leg and the waistband
      (null: none). The colour of the shoes' coloured parts and of the socks (null: as they were made). */
  const OUTFITS = [
    { id: "coral", name: "coral and teal", top: "#ff6f61", top2: "#17a7a1", where: "sleeves", trim: "#ffffff", shorts: "#0f6f6b", stripe: "#ff6f61", waist: "#0b5552", shoes: "#17a7a1", socks: "#ffffff" },
    { id: "electric", name: "electric blue", top: "#2563eb", top2: "#f3f6fb", where: "sleeves", trim: "#ff7a1a", shorts: "#202833", stripe: "#ff7a1a", waist: "#202833", shoes: "#2b3442", socks: "#ffffff" },
    { id: "violet", name: "violet and lime", top: "#7c3aed", top2: "#1d1631", where: "yoke", trim: "#b5f03c", shorts: "#1d1631", stripe: "#b5f03c", waist: "#1d1631", shoes: "#b5f03c", socks: "#ffffff" },
    { id: "sun", name: "sunshine and navy", top: "#ffc531", top2: "#1e3a8a", where: "band", trim: "#1e3a8a", shorts: "#1e3a8a", stripe: "#ffc531", waist: "#1e3a8a", shoes: "#1e3a8a", socks: "#ffffff" },
    { id: "red", name: "red and charcoal", top: "#e63946", top2: "#2b2d33", where: "sleeves", trim: "#ffffff", shorts: "#2b2d33", stripe: "#e63946", waist: "#2b2d33", shoes: "#e63946", socks: "#ffffff" },
    { id: "forest", name: "forest green", top: "#1f9d55", top2: "#1f9d55", where: "", trim: "#ffffff", shorts: "#2a2f36", stripe: "#1f9d55", waist: "#2a2f36", shoes: "#1f9d55", socks: "#ffffff" },
    { id: "classic", name: "classic blue", top: "#7b9bd3", top2: "#7b9bd3", where: "", trim: null, shorts: "#2c4a84", stripe: null, waist: null, shoes: null, socks: null }
  ];
  const WHERE = { "": [0, 0, 0], sleeves: [1, 0, 0], yoke: [0, 1, 0], band: [0, 0, 1] };
  /** The openings of a garment as it was modelled (each a loop of edges only one triangle uses, once points at the same
      place are joined: a texture seam splits them), highest first. Gives each point the attribute aRing: how far it is
      from the highest opening (a neck or a waist), from the nearest of the others but the lowest (sleeves; for shorts,
      the legs, which are then the lowest too) and from the lowest (a top's hem), for trims a few millimetres wide. */
  function openings(geo, isTop) {
    const pos = geo.attributes.position, n = pos.count, ix = geo.index ? geo.index.array : null, P = [], weld = new Int32Array(n), at = new Map();
    for (let i = 0; i < n; i++) {
      const p = new T.Vector3().fromBufferAttribute(pos, i), k = Math.round(p.x * 1e4) + "," + Math.round(p.y * 1e4) + "," + Math.round(p.z * 1e4);
      P.push(p);
      if (!at.has(k)) at.set(k, i);
      weld[i] = at.get(k);
    }
    const uses = new Map(), m = ix ? ix.length : n;
    const edge = function (a, b) { const k = a < b ? a * n + b : b * n + a; uses.set(k, (uses.get(k) || 0) + 1); };
    for (let t = 0; t + 2 < m; t += 3) { const a = weld[ix ? ix[t] : t], b = weld[ix ? ix[t + 1] : t + 1], c = weld[ix ? ix[t + 2] : t + 2]; edge(a, b); edge(b, c); edge(c, a); }
    const nb = new Map();
    uses.forEach(function (c, k) {
      if (c !== 1) return;
      const a = Math.floor(k / n), b = k % n;
      if (!nb.has(a)) nb.set(a, []);
      if (!nb.has(b)) nb.set(b, []);
      nb.get(a).push(b); nb.get(b).push(a);
    });
    const loops = [], seen = new Set();
    nb.forEach(function (_, s0) {
      if (seen.has(s0)) return;
      const pts = [], stack = [s0];
      seen.add(s0);
      while (stack.length) { const v = stack.pop(); pts.push(P[v]); nb.get(v).forEach(function (u) { if (!seen.has(u)) { seen.add(u); stack.push(u); } }); }
      if (pts.length >= 8) loops.push({ pts: pts, c: pts.reduce(function (a, p) { return a.add(p); }, V(0, 0, 0)).multiplyScalar(1 / pts.length) });
    });
    loops.sort(function (a, b) { return b.c.y - a.c.y; });
    const upper = loops[0], lower = isTop && loops.length > 2 ? loops[loops.length - 1] : null, sides = loops.slice(1, lower ? loops.length - 1 : loops.length);
    const near = function (p, list) { let d = Infinity; list.forEach(function (L) { L.pts.forEach(function (q) { d = Math.min(d, p.distanceToSquared(q)); }); }); return Math.sqrt(d); };
    const ring = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      ring[i * 3] = upper ? near(P[i], [upper]) : 1;
      ring[i * 3 + 1] = sides.length ? near(P[i], sides) : 1;
      ring[i * 3 + 2] = lower ? near(P[i], [lower]) : 1;
    }
    geo.setAttribute("aRing", new T.BufferAttribute(ring, 3));
    return { upper: upper, lower: lower, sides: sides, P: P };
  }
  /** Chain a change to a material's shader after any it has (hair stops at the floor; the muscles' colours). */
  function addShader(m, key, fn) {
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = function (sh, r) { if (prev) prev.call(this, sh, r); fn(sh); };
    m.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : "") + "|" + key; };
    m.needsUpdate = true;
  }
  const GARMENT_VERT = "attribute vec3 aRing;\nvarying vec3 vRing;\nvarying vec3 vBP;\nvarying vec3 vBN;\n";
  // (the side seam of shorts, as they were modelled: a straight line on each side from the outermost point of a leg's
  //  opening to that of the waist; uSeam: y and z at the bottom, then at the top. The stripe is a band either side of it,
  //  worked out at each pixel: the garment is too coarse for one made point by point)
  const SEAM_GLSL = "uniform vec4 uSeam;\nfloat seamOff(vec3 p) { float t = clamp((p.y - uSeam.x) / max(1e-4, uSeam.z - uSeam.x), 0.0, 1.0); return abs(p.z - mix(uSeam.y, uSeam.w, t)); }\n";
  const TOP_FRAG = [
    "uniform vec3 uMain; uniform vec3 uAlt; uniform vec3 uTrim; uniform vec3 uWhere; uniform vec4 uArm; uniform vec3 uBands; uniform float uTrimW;",
    "varying vec3 vRing; varying vec3 vBP; varying vec3 vBN;",
    "vec3 topColour() {",
    "  vec2 P = vec2(abs(vBP.x), vBP.y), A = uArm.xy, E = uArm.zw - uArm.xy;",
    // raglan sleeves: outside the line from the armpit to the side of the neck
    "  float side = (E.x * (P.y - A.y) - E.y * (P.x - A.x)) / length(E);",
    "  float sleeve = smoothstep(0.0012, -0.0012, side) * smoothstep(A.y - 0.035, A.y - 0.025, P.y);",
    // a yoke across the shoulders and the tops of the sleeves; a band round the chest, on the body of the top
    "  float yoke = smoothstep(uBands.x - 0.0012, uBands.x + 0.0012, P.y);",
    "  float band = smoothstep(uBands.y - 0.0012, uBands.y + 0.0012, P.y) * smoothstep(uBands.z + 0.0012, uBands.z - 0.0012, P.y) * (1.0 - sleeve);",
    "  float alt = max(sleeve * uWhere.x, max(yoke * uWhere.y, band * uWhere.z));",
    "  float trim = uTrimW > 0.0 ? max(max(smoothstep(uTrimW + 0.0008, uTrimW, vRing.x), smoothstep(uTrimW + 0.0008, uTrimW, vRing.y)), smoothstep(uTrimW * 1.3 + 0.0008, uTrimW * 1.3, vRing.z)) : 0.0;",
    // (a stitched seam where two colours meet: a hairline a little darker, along the middle of the change)
    "  float seam = max(4.0 * alt * (1.0 - alt), 4.0 * trim * (1.0 - trim));",
    "  return mix(mix(uMain, uAlt, alt), uTrim, trim) * (1.0 - 0.22 * seam);",
    "}"].join("\n");
  const SHORTS_FRAG = [
    "uniform vec3 uShorts; uniform vec3 uStripe; uniform vec3 uWaist; uniform vec3 uOn;",
    "varying vec3 vRing; varying vec3 vBP; varying vec3 vBN;",
    "vec3 shortsColour() {",
    // a stripe down the outside of each leg (about 2 cm wide); the hems of the legs in the same colour; the waistband
    "  vec3 n = normalize(vBN);",
    "  float stripe = smoothstep(0.0064, 0.0056, seamOff(vBP)) * smoothstep(0.45, 0.6, abs(n.x)) * step(0.0, vBP.x * n.x) * uOn.x;",
    "  float hem = smoothstep(0.0042, 0.0034, vRing.y) * uOn.x;",
    "  float waist = smoothstep(0.0125, 0.0115, vRing.x) * uOn.y;",
    "  float s = max(stripe, hem), seam = max(4.0 * s * (1.0 - s), 4.0 * waist * (1.0 - waist)) * max(uOn.x, uOn.y);",
    "  return mix(mix(uShorts, uStripe, s), uWaist, waist) * (1.0 - 0.22 * seam);",
    "}"].join("\n");
  /** The materials of the clothes and the skin: cloth with a soft sheen in the outfit's colours, skin with a little warm
      sheen, and on all of them the soft shadows baked into the model (_ao: tools/3d/bake_ao.py) and a faint light round
      their edges. The outfit's colours are uniforms (body.wear). */
  function clothe(body) {
    const U = body.wearU = { main: { value: new T.Color() }, alt: { value: new T.Color() }, trim: { value: new T.Color() }, trimW: { value: 0 }, where: { value: new T.Vector3() },
      arm: { value: new T.Vector4(0.09, 0.72, 0.05, 0.87) }, bands: { value: new T.Vector3(0.77, 0.69, 0.71) },
      shorts: { value: new T.Color() }, stripe: { value: new T.Color() }, waist: { value: new T.Color() }, on: { value: new T.Vector3() },
      shoe: { value: new T.Color() }, sock: { value: new T.Color() }, shoeOn: { value: new T.Vector2() }, rim: { value: 0.22 },
      wrap: { value: new T.Vector3(0.3, 0.16, 0.1) },
      seamShorts: { value: new T.Vector4(0.37, 0.0, 0.57, 0.0) } };
    // (the outermost point of a loop of points)
    const outer = function (pts) { let b = null; (pts || []).forEach(function (p) { if (!b || Math.abs(p.x) > Math.abs(b.x)) b = p; }); return b; };
    const rim = function (m) {
      addShader(m, "rim", function (sh) {
        sh.uniforms.uRim = U.rim;
        // (the edge takes the surface's own colour, so dark cloth is not washed grey)
        sh.fragmentShader = "uniform float uRim;\n" + sh.fragmentShader.replace("#include <opaque_fragment>",
          "outgoingLight += uRim * pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), 3.0) * (0.12 + 0.88 * diffuseColor.rgb);\n#include <opaque_fragment>");
      });
    };
    const shade = function (m) {
      addShader(m, "ao", function (sh) {
        sh.vertexShader = "attribute vec4 _ao;\nvarying vec4 vAO;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvAO = _ao;");
        sh.fragmentShader = "varying vec4 vAO;\n" + sh.fragmentShader.replace("#include <aomap_fragment>",
          "#include <aomap_fragment>\n{ float aoF = vAO.x, aoN = mix(1.0, vAO.y, 0.6);\n" +
          "  reflectedLight.indirectDiffuse *= aoF; reflectedLight.indirectSpecular *= aoF * aoF;\n" +
          "  reflectedLight.directDiffuse *= aoN; reflectedLight.directSpecular *= aoN; }");
      });
    };
    body.meshes.forEach(function (o) {
      const m = o.material, ao = !!o.geometry.attributes._ao;
      if (/body$/i.test(o.name)) {
        // skin: a little softer and warmer at the edges (sheen), less of a shine
        o.material = new T.MeshPhysicalMaterial({ name: m.name, map: m.map, color: m.color, roughness: 0.56, metalness: 0, specularIntensity: 0.55,
          sheen: 0.3, sheenRoughness: 0.45, sheenColor: new T.Color(1.0, 0.66, 0.55) });
        // light goes a little way into skin and comes out again: the edge between light and shade is soft and warm,
        // not a grey line. The direct light's diffuse part wraps a little past the edge, red furthest (a cheap stand-in
        // for light scattered under the skin); where the shadow falls there is no light to wrap
        addShader(o.material, "skin", function (sh) {
          sh.uniforms.uWrap = U.wrap;
          sh.fragmentShader = "uniform vec3 uWrap;\n" + sh.fragmentShader.replace("#include <lights_physical_pars_fragment>",
            T.ShaderChunk.lights_physical_pars_fragment.replace("reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );",
              "reflectedLight.directDiffuse += clamp( ( vec3( dot( geometryNormal, directLight.direction ) ) + uWrap ) / ( 1.0 + uWrap ), 0.0, 1.0 ) * directLight.color * BRDF_Lambert( material.diffuseColor );"));
        });
        if (ao) shade(o.material);
        rim(o.material);
      } else if (/(top|bottom)$/i.test(o.name)) {
        const top = /top$/i.test(o.name), r = openings(o.geometry, top);
        if (top) {
          // where the sleeves start and the neck is, for raglan sleeves; the heights of a yoke and of a chest band
          const P = r.P, hemY = r.lower ? r.lower.c.y : Math.min.apply(null, P.map(function (p) { return p.y; }));
          let waistW = Infinity;
          for (let y = hemY + 0.03; y < hemY + 0.16; y += 0.01) {
            let w = 0;
            P.forEach(function (p) { if (p.y >= y && p.y < y + 0.01) w = Math.max(w, Math.abs(p.x)); });
            if (w > 0) waistW = Math.min(waistW, w);
          }
          let armY = Infinity;
          P.forEach(function (p) { if (Math.abs(p.x) > waistW + 0.035 && p.y > hemY + 0.05) armY = Math.min(armY, p.y); });
          let armX = 0, neckX = 0, neckY = 0;
          P.forEach(function (p) { if (p.y > armY - 0.025 && p.y < armY - 0.004) armX = Math.max(armX, Math.abs(p.x)); });
          if (r.upper) r.upper.pts.forEach(function (p) { if (Math.abs(p.x) > neckX) { neckX = Math.abs(p.x); neckY = p.y; } });
          if (isFinite(armY) && armX > 0 && neckX > 0) {
            U.arm.value.set(armX, armY, neckX, neckY);
            U.bands.value.set(armY + 0.06, armY - 0.05, armY - 0.012);
          }
        } else {
          const leg = outer([].concat.apply([], r.sides.map(function (L) { return L.pts; }))), waist = outer(r.upper && r.upper.pts);
          if (leg && waist) U.seamShorts.value.set(leg.y, leg.z, waist.y, waist.z);
        }
        const c = new T.MeshPhysicalMaterial({ name: m.name, color: 0xffffff, roughness: 0.88, metalness: 0, side: T.DoubleSide, sheen: 0.55, sheenRoughness: 0.75, sheenColor: 0xffffff });
        addShader(c, top ? "top" : "shorts", function (sh) {
          if (top) Object.assign(sh.uniforms, { uMain: U.main, uAlt: U.alt, uTrim: U.trim, uWhere: U.where, uArm: U.arm, uBands: U.bands, uTrimW: U.trimW });
          else Object.assign(sh.uniforms, { uShorts: U.shorts, uStripe: U.stripe, uWaist: U.waist, uOn: U.on, uSeam: U.seamShorts });
          sh.vertexShader = GARMENT_VERT + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvRing = aRing; vBP = position; vBN = normal;");
          sh.fragmentShader = (top ? TOP_FRAG : SEAM_GLSL + SHORTS_FRAG) + "\n" + sh.fragmentShader
            .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = " + (top ? "topColour()" : "shortsColour()") + ";")
            .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n#ifdef USE_SHEEN\nmaterial.sheenColor = min(diffuseColor.rgb * 1.5 + 0.06, vec3(1.0));\n#endif");
        });
        if (ao) shade(c);
        rim(c);
        o.material = c;
      } else if (/shoes/i.test(o.name)) {
        // the shoes' coloured parts (their dark or coloured leather, not the white, not the sole) and the socks (the
        // corner of the shoes' picture they are drawn in), in the outfit's colours
        m.roughness = 0.5;
        addShader(m, "shoes", function (sh) {
          Object.assign(sh.uniforms, { uShoe: U.shoe, uSock: U.sock, uShoeOn: U.shoeOn });
          sh.fragmentShader = "uniform vec3 uShoe; uniform vec3 uSock; uniform vec2 uShoeOn;\n" + sh.fragmentShader.replace("#include <map_fragment>",
            "#include <map_fragment>\n{ float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));\n" +
            "  float sock = step(0.75, vMapUv.x) * step(0.75, vMapUv.y), upper = step(0.29, vMapUv.y) * (1.0 - sock);\n" +
            "  float dark = 1.0 - smoothstep(0.16, 0.42, lum);\n" +
            "  diffuseColor.rgb = mix(diffuseColor.rgb, uShoe * (0.55 + 3.0 * lum), dark * upper * uShoeOn.x);\n" +
            "  diffuseColor.rgb = mix(diffuseColor.rgb, uSock * (0.62 + 0.9 * lum), sock * uShoeOn.y); }");
        });
        if (ao) shade(m);
      } else if (/hair|ponytail|short0/i.test(o.name)) {
        if (ao) shade(m);
        rim(m);
      }
    });
    hideCovered(body);
  }
  // Skin the clothes cover is drawn a little inside itself, so it cannot come through the cloth at a raised arm or a deep
  // bend (it did, at the armpit under a sleeve). Not hidden: looking into a sleeve or up the leg of the shorts must still
  // show skin. The skin under cloth within about 4.5 cm of it moves in along its normal by up to about 1.5 cm, less and
  // less nearer the garment's openings (aRing: neck, cuffs, hem, legs), none at an opening itself, so no edge shows a
  // step. (Model units: the person is about 1.03 tall, so 0.009 is about 1.5 cm.)
  const SHRINK = 0.009;
  function hideCovered(body) {
    const skin = body.meshes.filter(function (o) { return /body$/i.test(o.name); })[0];
    if (!skin) return;
    const cloth = body.meshes.filter(function (o) { return /(top|bottom)$/i.test(o.name) && o.geometry.attributes.aRing; });
    const CELL = 0.026, grid = new Map();
    const key = function (x, y, z) { return Math.floor(x / CELL) + "," + Math.floor(y / CELL) + "," + Math.floor(z / CELL); };
    cloth.forEach(function (o) {
      const pos = o.geometry.attributes.position, ring = o.geometry.attributes.aRing;
      for (let i = 0; i < pos.count; i++) {
        const k = key(pos.getX(i), pos.getY(i), pos.getZ(i));
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push([pos.getX(i), pos.getY(i), pos.getZ(i), Math.min(ring.getX(i), ring.getY(i), ring.getZ(i))]);
      }
    });
    const pos = skin.geometry.attributes.position, nrm = skin.geometry.attributes.normal, n = pos.count, inset = new Float32Array(n);
    let moved = 0;
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), nx = nrm ? nrm.getX(i) : 0, ny = nrm ? nrm.getY(i) : 0, nz = nrm ? nrm.getZ(i) : 0;
      let best = Infinity, ringAt = 0;
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), cz = Math.floor(z / CELL);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        const list = grid.get((cx + a) + "," + (cy + b) + "," + (cz + c));
        if (!list) continue;
        for (let j = 0; j < list.length; j++) {
          const q = list[j], dx = q[0] - x, dy = q[1] - y, dz = q[2] - z;
          // the cloth over this point, not behind it (a sleeve's other side, the far side of a leg)
          if (dx * nx + dy * ny + dz * nz < -0.003) continue;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < best) { best = d2; ringAt = q[3]; }
        }
      }
      if (best < 0.026 * 0.026) { inset[i] = smooth((ringAt - 0.006) / 0.024); if (inset[i] > 0.5) moved++; }
    }
    skin.geometry.setAttribute("aInset", new T.BufferAttribute(inset, 1));
    body.insetSkin = moved;
    addShader(skin.material, "covered", function (sh) {
      sh.vertexShader = "attribute float aInset;\n" + sh.vertexShader.replace("#include <skinning_vertex>",
        "#include <skinning_vertex>\ntransformed -= normalize(objectNormal) * aInset * " + SHRINK.toFixed(4) + ";");
    });
  }
  /** Drawn lighter (on a slow phone; body3d.js decides): skin and cloth without their sheen. */
  Body.prototype.lighter = function (on) {
    this.meshes.forEach(function (o) {
      const m = o.material;
      if (!m || !m.isMeshPhysicalMaterial) return;
      if (m.userData.sheen == null) m.userData.sheen = m.sheen;
      const want = on ? 0 : m.userData.sheen;
      if (m.sheen !== want) { m.sheen = want; m.needsUpdate = true; }
    });
  };
  /** Dress the body in an outfit (an id from OUTFITS, or one like them). */
  Body.prototype.wear = function (o) {
    const f = typeof o === "string" ? OUTFITS.filter(function (x) { return x.id === o; })[0] : o;
    if (!f || !this.wearU) return;
    const U = this.wearU, w = WHERE[f.where || ""] || WHERE[""];
    U.main.value.set(f.top); U.alt.value.set(f.top2 || f.top); U.trim.value.set(f.trim || f.top);
    U.trimW.value = f.trim ? 0.0042 : 0;
    U.where.value.set(w[0], w[1], w[2]);
    U.shorts.value.set(f.shorts); U.stripe.value.set(f.stripe || f.shorts); U.waist.value.set(f.waist || f.shorts);
    U.on.value.set(f.stripe ? 1 : 0, f.waist ? 1 : 0, 0);
    U.shoe.value.set(f.shoes || "#ffffff"); U.sock.value.set(f.socks || "#ffffff");
    U.shoeOn.value.set(f.shoes ? 1 : 0, f.socks ? 1 : 0);
    this.outfit = f.id || null;
  };
  /** Load a character: its model file and, beside it, what fit.py measured on it (same name, .json, unless factsUrl). */
  function load(url, factsUrl, onProgress) {
    // onProgress(fraction or null, bytes so far): the download of the model (fraction null where its size is not told)
    const progress = function (ev) { if (onProgress) onProgress(ev.lengthComputable && ev.total ? ev.loaded / ev.total : null, ev.loaded || 0); };
    const model = /\.gltf\.json$/.test(url) ? loadInline(url, progress) : new Promise(function (ok, fail) { new GLTFLoader().load(url, ok, progress, fail); });
    const facts = fetch(factsUrl || url.replace(/\.glb$/, ".json")).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
    return Promise.all([model, facts]).then(function (got) {
      const b = new Body(got[0]);
      b.info = got[1] || {};
      dress(b);
      return b;
    });
  }
  /** A model written as glTF JSON with its data inline (the preview build: its host does not serve .glb files). The
      loader would fetch that inline data, and the preview's host does not allow fetching it on a phone (2026-11-27:
      "Failed to load buffer data:..."). So the data is decoded here, the pictures in it become inline images (which a
      page may show), and the loader is handed a whole binary model, with nothing left for it to fetch. */
  function loadInline(url, progress) {
    return new Promise(function (ok, fail) {
      new T.FileLoader().setResponseType("json").load(url, function (json) {
        try {
          const buf = json.buffers && json.buffers[0], m = buf && buf.uri && buf.uri.match(/^data:[^,]*;base64,(.*)$/);
          if (!m || json.buffers.length !== 1) { new GLTFLoader().parse(JSON.stringify(json), url.replace(/[^\/]*$/, ""), ok, fail); return; }
          const bin = atob(m[1]), bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          // each picture: from its part of the data to an inline image
          (json.images || []).forEach(function (im) {
            if (im.bufferView == null) return;
            const bv = json.bufferViews[im.bufferView], part = bytes.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
            let s = "";
            for (let i = 0; i < part.length; i += 0x8000) s += String.fromCharCode.apply(null, part.subarray(i, i + 0x8000));
            im.uri = "data:" + (im.mimeType || "image/png") + ";base64," + btoa(s);
            delete im.bufferView;
          });
          delete buf.uri;
          // the binary model: a header, the description, then the data, each part a whole number of 4 bytes
          const text = new TextEncoder().encode(JSON.stringify(json)), jl = (text.length + 3) & ~3, bl = (bytes.length + 3) & ~3;
          const glb = new Uint8Array(12 + 8 + jl + 8 + bl), dv = new DataView(glb.buffer);
          dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, glb.length, true);
          dv.setUint32(12, jl, true); dv.setUint32(16, 0x4E4F534A, true);
          glb.set(text, 20); glb.fill(0x20, 20 + text.length, 20 + jl);
          dv.setUint32(20 + jl, bl, true); dv.setUint32(24 + jl, 0x004E4942, true);
          glb.set(bytes, 28 + jl);
          // pictures by an image element (not by fetching): inline images are what a page may show; where even that is
          // not allowed, decoded straight from their bytes (no address at all)
          const pictures = {
            load: function (uri, onLoad, onProgress, onError) {
              const img = new Image();
              img.onload = function () { const t = new T.Texture(img); t.needsUpdate = true; onLoad(t); };
              img.onerror = function () {
                try {
                  const mm = uri.match(/^data:([^;,]*)[^,]*,(.*)$/), raw = atob(mm[2]), arr = new Uint8Array(raw.length);
                  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
                  createImageBitmap(new Blob([arr], { type: mm[1] || "image/png" })).then(function (bm) { const t = new T.Texture(bm); t.needsUpdate = true; onLoad(t); }, onError);
                } catch (err) { onError(err); }
              };
              img.src = uri;
            },
          };
          const loader = new GLTFLoader();
          loader.register(function (parser) { parser.textureLoader = pictures; return { name: "CAL_inline_pictures" }; });
          loader.parse(glb.buffer, "", ok, fail);
        } catch (err) { fail(err); }
      }, progress, fail);
    });
  }
  /** What the pose engine should know about this body, for Figure.setBody. */
  Body.prototype.settings = function () {
    const pr = (this.info && this.info.profile) || null, tables = {};
    if (pr) Object.keys(pr).forEach(function (k) { if (Array.isArray(pr[k])) tables[k] = pr[k]; });
    return { palm: this.palm, heel: pr && pr.heel > 0.005 ? pr.heel : null, profile: pr ? tables : null };
  };

  /** Lift one moment of an exercise. */
  function lift(key, s, t, fit, body) {
    const F = root.Figure, view = F._ex[key].view, ctx = context(key, s.props || t.props, view, fit, body), seg = root.POSES.seg;
    const L = view === "side" ? liftSide(s.j, s.f, seg, ctx) : view === "back" ? liftAbove(s.j, s.f, seg, ctx, key) : liftFront(s.j, s.f, seg, ctx, key);
    if (L && body) L.bendAxis = bendAxes(body, key, t, fit);
    return L;
  }
  /** The ways each elbow bends in an exercise: for each moment in which the engine bends that arm clearly (its elbow off
      the line from shoulder to wrist by 6% of the arm's length), the way the arm points and the axis it bends about,
      both in the chest's frame ({ d, a }). An arm pointing the same way in that exercise is turned as those bends turn
      it, straight or not (bendNear): an arm whose turn at rest is the other way spun round as it straightened (the pike
      push-up's, 80 degrees in a frame at the top). Worked out once for each exercise and body. */
  function bendAxes(body, key, t, fit) {
    const memo = body.bendMemo || (body.bendMemo = {});
    if (memo[key] !== undefined) return memo[key];
    memo[key] = null;      // (lift() below asks for it too: not worked out yet)
    const F = root.Figure, X = V(1, 0, 0), acc = { l: [], r: [] };
    for (let u = 0; u < 24; u++) {
      const L = lift(key, F._at(t, u / 24), t, fit, body);
      if (!L || !L.limbs || !L.upS || !L.leftS) continue;
      const back = frameRot(body.trunkDir, X, L.upS, L.leftS).invert();
      ["l", "r"].forEach(function (s) {
        const lim = L.limbs[s], len = body.len[s];
        if (!lim || !lim.E || !lim.S || !lim.W) return;
        const d = lim.W.clone().sub(lim.S), dl = d.length();
        if (dl < 1e-6) return;
        d.multiplyScalar(1 / dl);
        const off = lim.E.clone().sub(lim.S);
        off.addScaledVector(d, -off.dot(d));
        if (off.length() < 0.06 * (len.ua + len.fa)) return;
        acc[s].push({ d: d.clone().applyQuaternion(back), a: off.normalize().cross(d).applyQuaternion(back) });
      });
    }
    return (memo[key] = acc);
  }
  /** The axis the exercise's own bends give an arm pointing along sw (in space; rC: the chest's turn), from those of its
      moments in which the arm points within about 50 degrees of that way, and how sure that is (0 to 1: none near, or
      they disagree). { ax, sure } or null. */
  function bendNear(list, sw, rC) {
    if (!list || !list.length) return null;
    const d = sw.clone().applyQuaternion(rC.clone().invert()), m = V(0, 0, 0);
    let w = 0;
    list.forEach(function (q) { const k = smooth((d.dot(q.d) - 0.65) / 0.3); if (k > 0) { m.addScaledVector(q.a, k); w += k; } });
    if (w < 1e-6) return null;
    const agree = m.length() / w, sure = smooth((agree - 0.5) / 0.3) * smooth(w / 2);
    return sure > 0 ? { ax: m.normalize().applyQuaternion(rC), sure: sure } : null;
  }
  /** The points a picture of an exercise must hold, over its whole cycle: the body with its breadth, and what it uses. */
  function extent(key, n, body) {
    const F = root.Figure, t = F._track(key), pts = [], fit = body ? body.fitOf(key) : null;
    for (let i = 0; i < (n || 8); i++) {
      const s = F._at(t, i / (n || 8)), L = lift(key, s, t, fit, body);
      momentPts(key, s, t, L, pts, true);
    }
    return pts;
  }
  /** The points one moment's picture must hold (added to pts): the body with its breadth, and what it uses
      (the mat too, if withMat). */
  function momentPts(key, s, t, L, pts, withMat) {
    const side = root.Figure._ex[key].view === "side", wide = function (q, r) { pts.push(q.clone().add(V(0, 0, r)), q.clone().add(V(0, 0, -r))); };
    pts = pts || [];
    {
      wide(L.H, 0.12); wide(L.S, 0.13);
      pts.push(L.S.clone().addScaledVector(L.headUp, 0.215));
      ["l", "r"].forEach(function (sd) {
        const lim = L.limbs[sd], z = lim.zS != null ? lim.zS : side ? (sd === "r" ? 0.1 : -0.1) : 0, zl = lim.zH != null ? lim.zH : side ? (sd === "r" ? 0.058 : -0.058) : 0;
        [lim.E, lim.W].forEach(function (q) { pts.push(q.clone().add(V(0, 0, z))); });
        pts.push(lim.W.clone().add(V(0, 0, z)).add(lim.W.clone().sub(lim.E).setLength(0.1)));
        [lim.K, lim.A].forEach(function (q) { pts.push(q.clone().add(V(0, 0, zl))); });
        const fd = lim.foot || V(0, 0, 1), fu = lim.footUp || V(0, 1, 0);
        pts.push(lim.A.clone().add(V(0, 0, zl)).addScaledVector(fd, 0.125).addScaledVector(fu, -0.046), lim.A.clone().add(V(0, 0, zl)).addScaledVector(fd, -0.04).addScaledVector(fu, -0.046));
      });
      const things = solids(s.props || t.props, withMat ? t.mat : null, s.j, L);
      things.forEach(function (b) {
        if (b.frame === false) return;
        const top = Math.min(b.c[1] + b.h[1], 1.1), cs = Math.cos(b.turn), sn = Math.sin(b.turn), hz = b.wall ? 0.25 : b.h[2];
        [-1, 1].forEach(function (ix) { [-1, 1].forEach(function (iz) {
          const lx = ix * b.h[0], lz = iz * hz, x = b.c[0] + lx * cs + lz * sn, z = b.c[2] - lx * sn + lz * cs;
          pts.push(V(x, b.c[1] - b.h[1], z), V(x, top, z));
        }); });
      });
      things.frame.forEach(function (q) { pts.push(V(q[0], q[1], q[2])); });
    }
    return pts;
  }
  /** What the lifting needs to know about the moment: the props, the engine's own helpers, and what the hands are told to do. */
  function context(key, props, view, fit, body) {
    const F = root.Figure, m = (F._motion && F._motion[key]) || {};
    return { key: key, props: props || [], side: view === "side", above: view === "back", fist: !!m.fist, rects: F._rects, fit: fit || null, body: body || null,
      ground: function (x, y) { return F._ground(props || [], x, y); } };
  }

  /** From where an exercise is best seen: degrees round to the person's front, and degrees up. */
  function viewOf(key) {
    const F = root.Figure, e = F._ex[key];
    if (SET[key] && SET[key].view) return SET[key].view;
    if (ABOVE[key]) return ABOVE[key].view;
    if (e.plane) return [14, 24];
    if (e.view === "side") {
      // a wall the person faces would stand between them and a camera in front: look from behind their shoulder instead
      const t = F._track(key), j = t.stops[0].j, facing = j.T1[0] - j.A1[0] >= 0 ? 1 : -1;
      const ahead = (t.props || []).some(function (p) { return p.k === "wall" && (p.x - j.H[0]) * facing > 0; });
      return ahead ? [-38, 12] : [24, 10];
    }
    return Math.abs(Math.sin(e.frames[0].t * RAD)) < 0.7 ? [14, 18] : [20, 9];      // lying or leaning on one side; standing, facing the viewer
  }
  root.Figure3D = { init: init, load: load, Stage: Stage, outfits: OUTFITS, pose: pose, blendFix: blendFix, momentPts: momentPts, _settle: settle, _atlas: function () { return Object.assign({ cell: CELL, cols: COLS }, atlas()); }, thingMeshes: thingMeshes, thingMesh: thingMesh, placeThing: placeThing, dropThings: dropThings, viewOf: viewOf, solids: solids, topUnder: topUnder, depthIn: depthIn, lift: lift, extent: extent, liftSide: liftSide, liftFront: liftFront, apply: apply, context: context, frameRot: frameRot, twoBone: twoBone };
})(window);
