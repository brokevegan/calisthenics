/* The muscle map: the front and the back of the body, with each muscle drawn where it lies on a real person.

   Everything is drawn in code on a figure in the anatomical position (standing, arms a little out, palms forward).
   The body is 194 units tall, from y = 3 at the crown to y = 197 at the floor, and x = 50 is its midline. Only the
   half to the right of the midline is listed; the other half is its mirror image.

   Heights follow measured adults (the 2012 US Army survey, as fractions of stature): chin 0.125 down (a head an eighth of the height), pit of the
   neck 0.18, armpit 0.26, nipple 0.27, middle of the kneecap 0.715, widest calf 0.80, ankle bones 0.96. The hips are
   set a little higher than measured, as drawn figures usually are, so the legs do not look short: navel and top of
   the hip bone 0.39, front point of the hip bone 0.44, crotch 0.51 (measured: 0.40, 0.45, 0.525). Breadths: head
   0.085, across the shoulders 0.29, chest 0.19, waist 0.16, hips 0.2, knee 0.055, calf 0.065, ankle 0.04.

   A muscle is { k: which of the workbook's muscles lights it, p: its outline }. Several pieces can share one k (the
   three heads of the quadriceps, the two bellies of the calf). k may list alternatives: the front of the deltoid
   lights for "frontdelts" or for "delts". A piece without k is drawn but never lit: a muscle the plan does not
   track, or bone and tendon. deep: 1 marks a muscle that lies under another one; it is drawn with a broken edge.
   on: the part of a moving figure the piece rides on (see "the same muscles on a moving figure" below). */
(function () {
  "use strict";

  /** A frame along a limb: at(s, t) is s along it from o towards e and t out to the side (+ is away from the body). */
  function frame(o, e) {
    const L = Math.hypot(e[0] - o[0], e[1] - o[1]), ux = (e[0] - o[0]) / L, uy = (e[1] - o[1]) / L;
    return function (pts) { return pts.map(function (p) { const q = [o[0] + ux * p[0] + uy * p[1], o[1] + uy * p[0] - ux * p[1]]; if (p[2]) q.push(p[2]); return q; }); };
  }
  const SHOULDER = [71, 41.5], ELBOW = [78.5, 74], WRIST = [85.2, 100.3];
  const UA = frame(SHOULDER, ELBOW), FA = frame(ELBOW, WRIST), HA = frame(WRIST, [88.33, 120.05]);

  // ------------------------------------------------------------------ the body
  const HAND = HA([[0.3, 3.4], [3.0, 4.7], [6.2, 6.5], [9.0, 7.5], [10.6, 8.0], [11.5, 7.5], [11.0, 6.5], [9.4, 5.7], [8.4, 4.9, 1],
    [10.5, 4.7], [14.5, 4.6], [18.3, 4.3], [19.5, 3.4], [19.4, 2.3], [20.5, 1.9], [20.9, 0.9], [20.5, -0.1], [19.6, -0.4],
    [19.8, -1.3], [19.3, -2.3], [17.0, -2.6], [17.1, -3.5], [16.3, -4.3], [13.0, -4.6], [9.0, -4.7], [5.0, -4.3], [1.5, -3.6]]);
  const OUTLINE = [[50, 21], [55.6, 22.4], [56.0, 27], [57.0, 30.4], [60.5, 32.9], [65.5, 34.8], [70, 36.4], [73.2, 37.4],
    // over the shoulder and down the outside of the arm
    [76.2, 39.6], [78.3, 45.0], [79.2, 48.9], [79.8, 52.8], [80.3, 57.3], [81.5, 61.7], [82.2, 66.6], [82.6, 70.7],
    [83.3, 72.8], [85.1, 76.4], [86.15, 81.3], [86.8, 87.4], [87.4, 93.4], [88.1, 98.4]]
    .concat(HAND)
    // up the inside of the arm to the armpit
    .concat([[81.7, 100.0], [80.0, 95.3], [77.65, 89.7], [75.3, 84.1], [73.8, 79.3], [73.6, 75.8], [72.97, 71.8], [70.75, 66.2], [69.3, 60.4], [68.6, 55.9],
      [68.5, 54.2, 1],
      // the side of the trunk, the hip, the outside of the leg
      [68.4, 57.5], [67.9, 62], [67.0, 67.2], [66.0, 71.9], [65.5, 75.8], [65.8, 79.9], [66.8, 84.3], [68.0, 89.2], [68.9, 95], [69.1, 100.8],
      [68.6, 109.4], [67.8, 120.3], [66.6, 131.2], [65.3, 138.8], [64.5, 143.5], [64.3, 147], [64.6, 151], [65.3, 156], [65.4, 161],
      [64.7, 169], [63.1, 178], [62.0, 184.5], [62.3, 189.5],
      // the foot, then up the inside of the leg to the crotch
      [63.6, 193], [63.7, 195.6], [62.8, 197], [60.5, 197.5], [58, 197.6], [56.2, 197.3], [55.0, 195.8], [55.1, 192], [54.6, 188],
      [55.2, 184], [54.2, 177], [52.8, 168], [52.6, 162], [53.0, 155], [53.8, 149.5], [53.6, 144], [53.2, 139.3], [52.6, 133.3],
      [51.6, 122.5], [50.9, 111.6], [50.5, 104], [50, 102, 1]]);
  const HEAD_FRONT = [[50, 3], [53.4, 3.5], [56.2, 5.5], [57.7, 8.9], [58.1, 13], [57.8, 16.8], [57.1, 20.2], [55.8, 23.2], [53.6, 25.9], [51.5, 27.1], [50, 27.3]];
  const HEAD_BACK = [[50, 3], [53.6, 3.5], [56.5, 5.7], [57.9, 9.2], [58.1, 13.3], [57.5, 17.1], [56.2, 20.3], [54.1, 22.6], [51.9, 23.6], [50, 23.8]];

  // ------------------------------------------------------------------ the front
  const FRONT = [
    // neck: the strap from behind the ear to the collarbone, and the thin muscles over the throat
    { k: "neck", n: "sternocleidomastoid", p: [[55.0, 23.9], [56.2, 25.4], [55.6, 30], [54.3, 34.5], [53.6, 37.4], [51.0, 37.8], [51.6, 34], [53.2, 29.2]] },
    { k: "neck", n: "throat", p: [[50, 28.6], [51.3, 29.2], [51.0, 36.6], [50, 36.9]], mid: 1 },
    { k: "traps", n: "trapezius", on: "torso", p: [[56.4, 26.6], [57.4, 30.6], [61.5, 33.4], [66.5, 35.3], [71.2, 37.0], [67, 37.3], [62.6, 37.0], [60.2, 35.4], [58.3, 32.6], [56.8, 30.2]] },
    { n: "collarbone", bone: 1, p: [[51.4, 38.3], [56, 38.0], [61, 37.6], [66.5, 37.5], [72.2, 37.3], [72.3, 38.3], [66.5, 38.5], [61, 38.7], [56, 39.1], [51.5, 39.4]] },
    // shoulder: the front head and the outer head of the deltoid
    { k: ["frontdelts", "delts"], n: "deltoid, front", on: "ua", p: [[64.0, 39.5], [68.4, 39.2], [72.0, 39.3], [74.3, 43.0], [75.9, 47.7], [77.2, 53.2], [78.2, 57.6], [76.9, 56.4], [74.6, 53.0], [71.4, 48.4], [67.6, 43.8], [64.3, 40.6]] },
    { k: "delts", n: "deltoid, side", on: "ua", p: [[73.3, 38.2], [76.0, 39.9], [77.9, 44.6], [78.8, 48.9], [79.4, 52.8], [79.9, 57.2], [79.0, 57.9], [77.9, 53], [76.6, 47.5], [75.0, 43.0], [73.1, 39.8]] },
    // chest: the two heads of pectoralis major, converging on the arm
    { k: "chest", n: "pectoralis major, upper", on: "torso", p: [[51.6, 40.5], [57, 40.3], [63.0, 40.8], [66.6, 44.8], [70.4, 49.4], [72.4, 52.0], [68.6, 50.4], [62.5, 47.5], [56.2, 45.6], [51.6, 45.0]] },
    { k: "chest", n: "pectoralis major, lower", on: "torso", p: [[51.5, 46.1], [56.2, 46.8], [62.3, 48.6], [68.2, 51.4], [72.2, 53.2], [71.1, 55.2], [69.0, 57.3], [65.6, 59.4], [60.6, 60.5], [55.6, 60.2], [52.3, 59.0], [51.5, 54.5]] },
    // the saw-edged muscle on the ribs under the arm (not tracked by the plan)
    { n: "serratus", on: "torso", p: [[65.8, 59.7], [66.9, 60.5], [66.1, 62.6], [64.8, 62.0]] },
    { n: "serratus", on: "torso", p: [[65.3, 63.0], [66.4, 63.9], [65.6, 66.1], [64.3, 65.5]] },
    { n: "serratus", on: "torso", p: [[64.9, 66.7], [66.0, 67.6], [65.4, 69.6], [64.3, 69.0]] },
    // the edge of the big back muscle shows beside the ribs
    { k: "lats", n: "latissimus dorsi", on: "torso", p: [[67.6, 59.3], [68.0, 60.4], [67.7, 63], [67.0, 66.4], [66.5, 67.4], [66.7, 64.6], [67.2, 61.6]] },
    // abdominals: four blocks each side, divided by the tendon bands and the line down the middle
    { k: "abs", n: "rectus abdominis 1", on: "torso", p: [[50.8, 62.1], [54, 61.6], [57.2, 62.6], [57.6, 66.0], [50.8, 66.0]] },
    { k: "abs", n: "rectus abdominis 2", on: "torso", p: [[50.8, 67.2], [57.7, 67.2], [57.9, 71.4], [50.8, 71.4]] },
    { k: "abs", n: "rectus abdominis 3", on: "torso", p: [[50.8, 72.6], [57.9, 72.6], [57.8, 77.0], [50.8, 77.0]] },
    { k: "abs", n: "rectus abdominis 4", on: "torso", p: [[50.8, 78.2], [57.7, 78.2], [57.2, 83.6], [55.6, 90.2], [53.4, 96.2], [50.8, 98.9]] },
    { k: "obliques", n: "external oblique", on: "torso", p: [[58.9, 63.0], [61.0, 62.8], [62.4, 65.0], [63.4, 68.2], [64.4, 70.6], [65.7, 72.4], [65.4, 75.0], [65.2, 77.6], [65.6, 80.6], [66.1, 83.0], [65.0, 85.2], [63.0, 86.6], [61.0, 85.6], [59.8, 81], [59.4, 74], [59.0, 68]] },
    // hip: the flexors that can be seen at the surface, and the outer hip
    { k: "glutemed", n: "gluteus medius", on: "torso", p: [[66.5, 85.3], [67.5, 87.2], [68.2, 90.6], [68.6, 94.6], [68.3, 97.2], [67.1, 96.0], [66.6, 92.5], [66.2, 89.0], [65.7, 86.8]] },
    { k: "hipflex", n: "tensor fasciae latae", on: "th", p: [[63.8, 88.6], [65.1, 88.1], [65.8, 91.6], [66.3, 96.5], [66.6, 100.6], [66.3, 104.6], [65.5, 102.6], [65.0, 97], [64.5, 92.5]] },
    { k: "hipflex", n: "sartorius", on: "th", p: [[62.1, 88.3], [63.7, 88.7], [62.8, 96], [61.3, 104], [59.7, 112], [58.0, 120], [56.5, 128], [55.4, 135], [55.0, 141], [55.3, 146], [55.8, 149.2], [54.5, 149.6], [53.8, 146], [53.5, 141], [53.8, 135], [54.7, 128], [56.0, 120], [57.7, 112], [59.5, 104], [61.0, 96]] },
    { k: "hipflex", n: "iliopsoas", on: "th", p: [[60.6, 91.2], [60.7, 94.5], [59.6, 100.5], [58.6, 104.2], [57.7, 101.2], [58.2, 96.4], [59.2, 92.4]] },
    { k: "adductors", n: "pectineus", on: "th", p: [[57.4, 94.9], [57.8, 97.2], [57.0, 101.6], [55.9, 105.2], [54.2, 102.6], [55.4, 98.2], [56.4, 95.4]] },
    { k: "adductors", n: "adductor longus", on: "th", p: [[52.4, 100.6], [54.0, 103.4], [56.0, 107.2], [57.1, 111], [56.9, 113.4], [55.6, 118.4], [54.7, 122.6], [53.9, 118], [53.2, 111.5], [52.5, 105.6]] },
    { k: "adductors", n: "gracilis", on: "th", p: [[50.9, 104.6], [51.9, 104.9], [52.6, 111], [53.4, 118], [53.9, 124], [53.6, 130], [53.0, 134.5], [52.7, 131.6], [51.9, 122.5], [51.2, 111.6]] },
    // thigh: three of the four heads of the quadriceps show at the front
    { k: "quads", n: "rectus femoris", on: "th", p: [[63.2, 100.4], [64.5, 104], [64.4, 112], [63.5, 120], [62.2, 128], [60.9, 134.4], [59.2, 135.4], [58.5, 130], [58.7, 122], [59.6, 114], [61.2, 106.6], [62.2, 102.2]] },
    { k: "quads", n: "vastus lateralis", on: "th", p: [[66.9, 106.4], [68.3, 108.8], [68.2, 113], [67.5, 120.3], [66.3, 131.2], [65.0, 138.4], [63.9, 141.4], [62.6, 140.2], [61.8, 136.4], [62.9, 130], [64.1, 122], [65.0, 113], [65.5, 108.4]] },
    { k: "quads", n: "vastus medialis", on: "th", p: [[58.3, 122.4], [58.2, 128], [58.5, 133.4], [58.4, 137.0], [57.2, 139.4], [56.1, 140.6], [55.6, 138.6], [55.9, 134.6], [56.8, 129.0], [57.8, 124.5]] },
    { n: "kneecap", bone: 1, p: [[59.2, 138.8], [60.9, 139.7], [61.4, 142.0], [60.5, 144.4], [59.2, 145.0], [57.9, 144.4], [57.0, 142.0], [57.5, 139.7]] },
    // lower leg: the shin muscle beside the bone, the muscles of the outer edge, the calf showing on the inside
    { k: "shins", n: "tibialis anterior", on: "sh", p: [[59.9, 149.6], [61.6, 150.2], [62.6, 155], [62.7, 162], [61.9, 169], [60.5, 175], [59.4, 179.5], [59.0, 173], [59.2, 164], [59.5, 156]] },
    { n: "peroneals", on: "sh", p: [[63.0, 151.0], [64.4, 152.6], [65.0, 158], [64.9, 164], [64.1, 171], [62.9, 178.5], [62.2, 183.5], [61.6, 178.5], [62.6, 170], [63.3, 162], [63.3, 155]] },
    { k: "calves", n: "gastrocnemius, inner head", on: "sh", p: [[54.3, 150.4], [55.9, 152.6], [56.6, 158], [56.4, 164], [55.5, 169.4], [54.2, 171.6], [53.2, 167.6], [52.9, 161.5], [53.3, 155]] },
    { k: "calves", n: "soleus", on: "sh", p: [[54.4, 172.9], [55.6, 170.9], [56.2, 175.5], [56.0, 181], [55.4, 184.4], [54.8, 180], [54.4, 176]] },
    // arm, palm forward: biceps in the middle, the inner edge of the triceps behind it
    { k: "biceps", n: "biceps brachii", on: "ua", p: UA([[14.4, -2.6], [13.4, -0.4], [14.6, 1.2], [17.2, 2.6], [19.6, 3.6], [24, 3.7], [28.5, 2.9], [31.5, 1.2], [32.2, -0.6], [30.6, -2.4], [26.5, -3.6], [21, -4.0], [16.5, -3.7]]) },
    { k: "biceps", n: "brachialis", on: "ua", p: UA([[22, 4.4], [25, 5.0], [27.6, 4.6], [28.2, 3.6], [26.5, 4.0], [24, 4.2]]) },
    { k: "triceps", n: "triceps, inner edge", on: "ua", p: UA([[15, -4.5], [20, -4.6], [25, -4.5], [29.5, -3.7], [30.2, -4.4], [25.5, -5.4], [20, -5.5], [15.2, -5.2]]) },
    // forearm: the thumb-side muscle, the pronator and wrist flexor from the inner elbow, the flexors of the little-finger side
    { k: "forearms", n: "brachioradialis", on: "fa", p: FA([[-4.5, 3.4], [-1.5, 4.6], [2, 5.3], [6, 5.4], [10, 5.0], [14, 4.3], [17.5, 3.6], [18.2, 2.9], [14.5, 2.3], [10, 2.2], [5.5, 2.3], [1.5, 2.0], [-2, 2.2]]) },
    { k: "forearms", n: "pronator and radial flexor", on: "fa", p: FA([[0.4, -3.6], [2.4, -1.0], [5.5, 1.0], [9.5, 1.6], [14, 1.5], [18.5, 1.4], [19, 0.3], [15, -0.4], [11, -0.9], [7.5, -1.9], [4.5, -3.4], [2, -4.6]]) },
    { k: "forearms", n: "ulnar flexors", on: "fa", p: FA([[3.2, -5.2], [6, -3.5], [9.5, -2.0], [13, -1.2], [17, -0.6], [19.6, -0.6], [20.2, -2.0], [19.4, -3.4], [15, -4.2], [10.5, -5.0], [6.5, -5.4]]) },
  ];

  // ------------------------------------------------------------------ the back
  const BACK = [
    // trapezius: upper fibres to the shoulder, middle fibres across to the shoulder blade, lower fibres up from the mid-back
    { k: "traps", n: "trapezius, upper", on: "torso", p: [[50.5, 22.0], [52.6, 22.3], [54.6, 23.6], [56.0, 26.6], [57.4, 30.5], [61.5, 33.4], [66.5, 35.3], [71.2, 36.9], [72.0, 37.8], [67.5, 37.8], [62, 37.0], [57.2, 35.2], [53.4, 32.6], [50.5, 31.6]] },
    { k: "traps", n: "trapezius, middle", on: "torso", p: [[50.5, 32.2], [53.3, 33.2], [57.1, 35.8], [62, 37.6], [67.5, 38.4], [72.3, 38.4], [71.2, 40.3], [66.8, 41.0], [62.2, 41.3], [58.4, 41.7], [54.6, 41.5], [50.5, 40.8]] },
    { k: "traps", n: "trapezius, lower", on: "torso", p: [[50.5, 41.4], [54.6, 42.1], [58.6, 42.3], [59.5, 43.4], [57.8, 47.2], [55.2, 52.2], [52.7, 58.0], [51.1, 62.6], [50.5, 63.4]] },
    // shoulder
    { k: ["reardelts", "delts"], n: "deltoid, rear", on: "ua", p: [[63.2, 42.0], [67.5, 41.6], [71.4, 40.9], [73.6, 42.6], [75.6, 47.2], [77.1, 53], [78.2, 57.6], [76.4, 55.6], [73.0, 51.8], [69.2, 47.9], [65.6, 44.6]] },
    { k: "delts", n: "deltoid, side", on: "ua", p: [[73.3, 38.2], [76.0, 39.9], [77.9, 44.6], [78.8, 48.9], [79.4, 52.8], [79.9, 57.2], [79.0, 57.9], [77.9, 53], [76.6, 47.5], [74.9, 42.6], [72.9, 39.9]] },
    // on and around the shoulder blade
    { k: "upperback", n: "infraspinatus", on: "torso", p: [[59.9, 44.8], [62.8, 43.6], [65.2, 45.6], [68.3, 48.9], [69.6, 50.6], [67.0, 50.9], [63.8, 50.7], [61.4, 50.6], [60.0, 48.0]] },
    { k: "lats", n: "teres major", on: "torso", p: [[60.9, 52.0], [63.8, 52.4], [66.6, 52.2], [69.0, 51.9], [69.6, 53.0], [67.6, 54.6], [65.0, 55.4], [62.4, 55.0], [60.8, 53.6]] },
    { k: "lats", n: "latissimus dorsi", on: "torso", p: [[56.3, 53.4], [60.4, 56.6], [64.6, 57.4], [68.1, 56.3], [68.2, 60], [67.6, 64.6], [66.6, 68.9], [65.7, 73.2], [64.4, 75.0], [60.8, 72.8], [57.4, 69.0], [54.6, 65.0], [53.2, 61.4], [54.5, 57.6]] },
    { k: "obliques", n: "external oblique", on: "torso", p: [[64.5, 76.4], [65.2, 77.4], [65.7, 80.6], [64.4, 82.4], [62.6, 80.4], [62.9, 77.4]] },
    { k: "lowerback", n: "erector spinae", on: "torso", p: [[50.9, 64.2], [52.4, 63.8], [54.0, 66.6], [54.9, 71.4], [55.1, 77.4], [54.4, 82.6], [52.6, 85.8], [50.9, 86.6]] },
    // hip
    { k: "glutemed", n: "gluteus medius", on: "torso", p: [[58.4, 82.4], [62.4, 81.8], [65.6, 83.8], [67.5, 87.2], [68.3, 92.0], [67.4, 94.4], [64.8, 91.0], [61.6, 87.4], [58.6, 84.8]] },
    { k: "glutes", n: "gluteus maximus", on: "torso", p: [[50.9, 88.3], [53.6, 86.1], [57.6, 85.7], [61.2, 88.7], [64.4, 92.1], [67.0, 95.8], [68.3, 99.4], [67.6, 103.4], [64.4, 106.6], [59.6, 107.6], [54.6, 106.8], [51.3, 104.4], [50.9, 96.9]] },
    // thigh: the hamstrings, with the big adductor inside them and the outer quadriceps outside
    { k: "hamstrings", n: "biceps femoris", on: "th", p: [[58.9, 109.6], [62.0, 109.0], [63.7, 114], [64.5, 122], [64.7, 130], [64.6, 137], [64.2, 143.5], [63.6, 146.6], [62.4, 145.6], [62.2, 139], [61.2, 131], [60.2, 123], [59.3, 115.5]] },
    { k: "hamstrings", n: "semitendinosus", on: "th", p: [[54.2, 108.9], [57.6, 109.4], [58.6, 115], [59.0, 123], [58.8, 131], [57.8, 138], [56.6, 143.4], [55.2, 145.6], [54.4, 141], [54.3, 133], [54.2, 124], [53.9, 115.5]] },
    { k: "adductors", n: "adductor magnus", on: "th", p: [[51.2, 106.4], [52.9, 108.6], [53.3, 115], [53.6, 122], [53.9, 128.5], [53.4, 131.5], [52.6, 127], [51.9, 119], [51.3, 111.6]] },
    { k: "quads", n: "vastus lateralis", on: "th", p: [[66.6, 106.0], [68.2, 109.4], [67.5, 120.3], [66.3, 131.2], [65.2, 137.8], [65.2, 131], [65.3, 123], [65.0, 114.5], [64.9, 110.5]] },
    // calf: two bellies of the gastrocnemius, the soleus showing below them
    { k: "calves", n: "gastrocnemius, inner head", on: "sh", p: [[55.6, 146.5], [57.8, 147.5], [58.7, 153], [58.8, 160], [58.4, 166], [56.8, 170.0], [54.6, 169.0], [53.2, 164], [53.0, 157], [53.7, 151]] },
    { k: "calves", n: "gastrocnemius, outer head", on: "sh", p: [[60.4, 147.5], [62.6, 146.5], [64.4, 151], [65.0, 157], [64.7, 163], [63.2, 167.0], [60.9, 167.4], [59.7, 163], [59.6, 155], [59.7, 150]] },
    { k: "calves", n: "soleus, inner", on: "sh", p: [[53.5, 170.8], [55.4, 171.8], [56.4, 175], [56.2, 180.5], [55.5, 184], [54.6, 180], [53.8, 175]] },
    { k: "calves", n: "soleus, outer", on: "sh", p: [[64.4, 166.4], [64.5, 170], [63.7, 176], [62.6, 181], [61.6, 184], [61.5, 179.5], [62.3, 173], [63.2, 168.8]] },
    // arm from behind: the long and outer heads of the triceps and the small inner head by the elbow
    { k: "triceps", n: "triceps, long head", on: "ua", p: UA([[10.5, -3.0], [13.5, -4.8], [18.5, -5.5], [23.5, -5.2], [27.5, -4.2], [28.4, -2.2], [26.5, -0.6], [22, -0.3], [17.5, -0.4], [13.5, -1.2]]) },
    { k: "triceps", n: "triceps, outer head", on: "ua", p: UA([[15.6, 0.6], [17.2, 2.6], [19.6, 4.6], [23, 5.3], [26.5, 4.9], [28.6, 3.4], [28.2, 1.4], [26, 0.6], [22, 0.5], [18.5, 0.5]]) },
    { k: "triceps", n: "triceps, inner head", on: "ua", p: UA([[28.6, -4.4], [30.8, -4.2], [31.6, -2.8], [30, -1.9], [28.8, -2.6]]) },
    { n: "point of the elbow", bone: 1, p: UA([[31.8, -0.6], [32.6, 0.6], [34.0, 0.5], [34.6, -0.7], [33.6, -1.8], [32.3, -1.6]]) },
    // forearm from behind: the thumb-side group, the finger extensors, the two muscles of the little-finger edge
    { k: "forearms", n: "brachioradialis", on: "fa", p: FA([[-4.5, 3.2], [-1.5, 4.6], [2, 5.3], [6, 5.4], [10, 5.0], [13.5, 4.3], [15, 3.4], [12, 2.9], [8, 3.0], [4, 3.1], [0.5, 2.9], [-2.5, 2.5]]) },
    { k: "forearms", n: "finger extensors", on: "fa", p: FA([[1.2, 1.2], [3.5, 2.3], [8, 2.4], [12.5, 2.2], [17, 1.7], [19.4, 1.2], [19.6, 0.0], [15.5, -0.4], [11, -0.5], [6.5, -0.4], [3, 0.0]]) },
    { k: "forearms", n: "extensor carpi ulnaris", on: "fa", p: FA([[3.0, -1.2], [6.5, -1.3], [11, -1.4], [15.5, -1.3], [19.4, -0.9], [19.6, -2.2], [15.5, -2.8], [11, -3.1], [6.5, -3.2], [3.5, -2.6]]) },
    { k: "forearms", n: "flexor carpi ulnaris", on: "fa", p: FA([[1.5, -4.0], [3.6, -5.4], [7, -5.3], [11, -5.0], [15.5, -4.2], [19.2, -3.5], [19.3, -2.9], [15.5, -3.4], [11, -3.7], [6.5, -3.8], [3.6, -3.4]]) },
    // the rhomboids lie under the trapezius, between the spine and the shoulder blade
    { k: "upperback", n: "rhomboids", on: "torso", deep: 1, p: [[50.8, 31.0, 1], [54.6, 35.6], [58.2, 40.6, 1], [59.5, 50.2, 1], [55.2, 47.0], [50.8, 44.0, 1]] },
  ];

  // Thin lines that finish the drawing: finger gaps, toes, the shin bone, tendons, the navel, the spine.
  const FINGERS = [HA([[10.8, 2.3], [19.2, 2.3]]), HA([[10.9, 0.0], [19.5, -0.2]]), HA([[10.4, -2.4], [16.9, -2.5]])];
  const LINES = {
    front: FINGERS.concat([[[57.4, 194.4], [57.3, 197.2]], [[59.4, 194.2], [59.4, 197.4]], [[61.3, 194.4], [61.5, 197.2]],
      [[59.3, 152], [58.9, 168], [58.6, 184]], FA([[20.5, 1.0], [26, 0.9]]), FA([[21, -1.5], [26, -1.0]])]),
    back: FINGERS.concat([[[58.4, 171.5], [58.6, 184.5], [58.7, 193.5]], [[55.6, 146.8], [62.4, 146.4]]]),
    frontMid: [[[50, 77.2], [50, 78.5]], [[50, 39.8], [50, 60.6]]],
    backMid: [[[50, 31.5], [50, 86.8]], [[50, 89.6], [50, 102.8]]],
  };

  // ------------------------------------------------------------------ the same muscles on a moving figure
  // The figure that demonstrates the exercises is built from parts: trunk, neck, upper arms, forearms, thighs, shins.
  // Each piece above is restated along the part it rides on: u runs from one joint (0) to the next (1) and v across
  // the part, from one edge (-1) to the other (+1). The figure then draws the piece on its own limb, wherever it is.
  //   trunk: u from the hips (0) to the shoulders (1); v from the midline (0) out to the side (1); drawn on both sides.
  //   limbs seen from the front or the back: v = -1 is the outer edge, +1 the inner edge.
  //   seen from the side: v = -1 is the back edge, +1 the front edge.
  const BODY_PTS = whole(OUTLINE);
  /** How far it is from a point inside the body to its outline, going in direction d. */
  function reach(p, d) {
    let best = Infinity;
    for (let i = 0; i < BODY_PTS.length; i++) {
      const a = BODY_PTS[i], b = BODY_PTS[(i + 1) % BODY_PTS.length], ex = b[0] - a[0], ey = b[1] - a[1], den = d[0] * ey - d[1] * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((a[0] - p[0]) * ey - (a[1] - p[1]) * ex) / den, w = ((a[0] - p[0]) * d[1] - (a[1] - p[1]) * d[0]) / den;
      if (t > 1e-6 && w >= 0 && w <= 1 && t < best) best = t;
    }
    return best;
  }
  const HIP = [59.5, 95], KNEE = [59.05, 142], ANKLE = [58.45, 188.5], TRUNK = [95, 41.5];      // the trunk runs from y = 95 up to y = 41.5
  // above the armpit the trunk's edge is not the body's outline (the arm is in the way): it runs up past the shoulder joint and in along the slope to the neck
  const TRUNK_EDGE = [[27, 6], [30.4, 7], [32.9, 10.5], [34.8, 15.5], [36.4, 20], [37.4, 23.2], [38.5, 22.8], [41.5, 22.6], [45, 21.6], [50, 20], [54.2, 18.5]];
  function trunkWidth(y) {
    if (y > 101.5) return HIP[0] - 50 + reach([HIP[0], y], [1, 0]);      // below the crotch: out to the outside of the thigh
    if (y >= 54.2) return reach([50, y], [1, 0]);
    if (y <= TRUNK_EDGE[0][0]) return TRUNK_EDGE[0][1];
    for (let i = 0; i < TRUNK_EDGE.length - 1; i++) {
      const a = TRUNK_EDGE[i], b = TRUNK_EDGE[i + 1];
      if (y <= b[0]) return a[1] + (b[1] - a[1]) * (y - a[0]) / (b[0] - a[0]);
    }
    return 18.5;
  }
  function onTrunk(p) { return [Math.min(1.14, (TRUNK[0] - p[1]) / (TRUNK[0] - TRUNK[1])), (p[0] - 50) / trunkWidth(p[1])]; }
  /** Restates points along a limb from o to e. inner(s, at): the most the limb's inner half-width can be at s along it. */
  function onLimb(o, e, inner) {
    const L = Math.hypot(e[0] - o[0], e[1] - o[1]), ux = (e[0] - o[0]) / L, uy = (e[1] - o[1]) / L;
    return function (p) {
      const s = (p[0] - o[0]) * ux + (p[1] - o[1]) * uy, t = (p[0] - o[0]) * uy - (p[1] - o[1]) * ux, at = [o[0] + ux * s, o[1] + uy * s];
      let w = t > 0 ? reach(at, [uy, -ux]) : reach(at, [-uy, ux]);
      if (t <= 0 && inner) w = Math.min(w, inner(s, at));
      if (!isFinite(w)) w = 5;
      return [s / L, -t / w];
    };
  }
  const ALONG = {
    torso: onTrunk,
    ua: onLimb(SHOULDER, ELBOW, function (s) { return s < 14 ? 5.6 : Infinity; }),      // above the armpit the arm runs into the trunk
    fa: onLimb(ELBOW, WRIST),
    th: onLimb(HIP, KNEE, function (s, at) { return at[1] < 102 ? at[0] - 50 : Infinity; }),      // above the crotch the thigh runs to the midline
    sh: onLimb(KNEE, ANKLE),
  };
  const LIMIT = { torso: [-0.2, 1.14, 1], ua: [-0.15, 1.02, 0.97], fa: [-0.03, 1, 0.97], th: [-0.16, 1.03, 0.97], sh: [-0.03, 1, 0.97] };      // [first u, last u, widest v]
  function toLimbs(list) {
    const out = [];
    list.forEach(function (m) {
      if (!m.on) return;
      // a piece stays on its own part: it may not run past the joint (it would stick out of a bent knee or elbow) or over the edge
      const lim = LIMIT[m.on], pts = m.p.map(ALONG[m.on]).map(function (q) { return [Math.max(lim[0], Math.min(lim[1], q[0])), Math.max(-lim[2], Math.min(lim[2], q[1]))]; });
      out.push({ keys: m.k ? [].concat(m.k) : [], name: m.n, part: m.on, sym: m.on === "torso" ? 1 : 0, deep: m.deep ? 1 : 0, pts: pts });
    });
    return out;
  }
  function lp(k, n, on, pts, o) { const m = { keys: k ? [].concat(k) : [], name: n, part: on, sym: 0, deep: 0, pts: pts }; if (o) Object.keys(o).forEach(function (q) { m[q] = o[q]; }); return m; }
  // The neck is listed along the figure's neck directly (u = 1.4 is its base, 2.3 is under the jaw).
  const NECK_FRONT = [
    lp("neck", "sternocleidomastoid", "neck", [[1.42, 0.12], [1.46, 0.46], [1.85, 0.74], [2.25, 0.96], [2.3, 0.7], [1.9, 0.42], [1.6, 0.1]], { sym: 1 }),
    lp("neck", "throat", "neck", [[1.5, -0.1], [1.5, 0.1], [2.15, 0.16], [2.15, -0.16]]),
  ];
  const NECK_BACK = [lp("traps", "trapezius, on the neck", "neck", [[1.1, -0.86], [1.1, 0.86], [1.7, 0.74], [2.25, 0.6], [2.3, 0], [2.25, -0.6], [1.7, -0.74]])];

  // From the side the pieces are listed along the parts directly. far: 1 marks what shows on the inside of the far
  // limb only, far: 0 what shows on the outside of the near limb only.
  // also: the piece is attached to a second part as well, and is drawn as one shape round its points on both.
  const SIDE = [
    // trunk
    lp("chest", "pectoralis major, upper", "torso", [[0.93, 0.28], [0.945, 0.62], [0.91, 0.88], [0.855, 0.95], [0.845, 0.6], [0.86, 0.24]]),
    lp("chest", "pectoralis major, lower", "torso", [[0.835, 0.22], [0.825, 0.6], [0.835, 0.96], [0.74, 0.97], [0.675, 0.86], [0.665, 0.6], [0.7, 0.36], [0.775, 0.22]]),
    lp(null, "serratus", "torso", [[0.69, 0.3], [0.67, 0.12], [0.63, 0.14], [0.65, 0.32]]),
    lp(null, "serratus", "torso", [[0.64, 0.36], [0.62, 0.18], [0.58, 0.2], [0.6, 0.38]]),
    lp("abs", "rectus abdominis 1", "torso", [[0.635, 0.6], [0.635, 0.93], [0.545, 0.94], [0.545, 0.58]]),
    lp("abs", "rectus abdominis 2", "torso", [[0.53, 0.58], [0.53, 0.94], [0.44, 0.95], [0.44, 0.58]]),
    lp("abs", "rectus abdominis 3", "torso", [[0.425, 0.58], [0.425, 0.95], [0.335, 0.95], [0.335, 0.58]]),
    lp("abs", "rectus abdominis 4", "torso", [[0.32, 0.58], [0.32, 0.95], [0.2, 0.95], [0.08, 0.9], [0.06, 0.68], [0.16, 0.6]]),
    lp("obliques", "external oblique", "torso", [[0.57, 0.5], [0.48, 0.5], [0.3, 0.5], [0.15, 0.5], [0.12, 0.12], [0.14, -0.26], [0.3, -0.3], [0.44, -0.3], [0.52, -0.08], [0.56, 0.22]]),
    lp("lats", "latissimus dorsi", "torso", [[0.81, -0.04], [0.8, -0.42], [0.72, -0.72], [0.58, -0.8], [0.44, -0.74], [0.37, -0.52], [0.46, -0.38], [0.58, -0.22], [0.7, -0.02]]),
    lp("upperback", "shoulder blade", "torso", [[0.945, -0.42], [0.955, -0.78], [0.88, -0.95], [0.77, -0.94], [0.745, -0.62], [0.83, -0.42]]),
    lp("traps", "trapezius", "torso", [[1.13, -0.1], [1.12, -0.8], [1.02, -0.97], [0.975, -0.9], [0.97, -0.45], [1.03, -0.12]]),
    lp("lowerback", "erector spinae", "torso", [[0.42, -0.58], [0.34, -0.92], [0.2, -0.97], [0.07, -0.94], [0.06, -0.6], [0.2, -0.5], [0.32, -0.5]]),
    lp("glutemed", "gluteus medius", "torso", [[0.13, -0.5], [0.15, -0.1], [0.12, 0.26], [0.03, 0.32], [-0.04, 0.16], [-0.03, -0.28], [0.04, -0.52]]),
    lp("hipflex", "iliopsoas", "torso", [[0.1, 0.42], [0.1, 0.92], [0.0, 0.95], [-0.09, 0.9], [-0.08, 0.5], [0.0, 0.38]]),
    // thigh, seen from outside
    // the big muscle of the seat runs from the back of the pelvis to the thigh: it is drawn round both, so it stretches as the hip bends
    lp("glutes", "gluteus maximus", "th", [[0.02, -1], [0.17, -0.92], [0.2, -0.55], [0.1, -0.16], [-0.02, -0.1]], { also: { part: "torso", pts: [[0.1, -0.5], [0.09, -0.93], [0.0, -1], [-0.12, -0.94]] } }),
    lp("hipflex", "tensor fasciae latae", "th", [[-0.06, 0.3], [-0.08, 0.86], [0.04, 0.95], [0.16, 0.9], [0.22, 0.56], [0.12, 0.24], [0.02, 0.18]]),
    lp("quads", "rectus femoris", "th", [[0.2, 0.5], [0.24, 0.93], [0.5, 0.96], [0.78, 0.92], [0.9, 0.74], [0.86, 0.46], [0.6, 0.44], [0.36, 0.44]], { far: 0 }),
    lp("quads", "vastus lateralis", "th", [[0.2, 0.26], [0.5, 0.32], [0.82, 0.34], [0.93, 0.2], [0.92, -0.08], [0.7, -0.14], [0.42, -0.12], [0.24, -0.06]], { far: 0 }),
    lp("hamstrings", "biceps femoris", "th", [[0.2, -0.3], [0.24, -0.9], [0.5, -0.96], [0.8, -0.92], [0.96, -0.72], [0.93, -0.3], [0.62, -0.26], [0.4, -0.24]], { far: 0 }),
    // thigh, seen from inside (the far leg)
    lp("quads", "rectus femoris", "th", [[0.2, 0.56], [0.24, 0.93], [0.5, 0.96], [0.74, 0.92], [0.8, 0.7], [0.56, 0.6], [0.36, 0.56]], { far: 1 }),
    lp("quads", "vastus medialis", "th", [[0.52, 0.46], [0.74, 0.56], [0.9, 0.78], [0.97, 0.5], [0.94, 0.16], [0.76, 0.1], [0.58, 0.18]], { far: 1 }),
    lp("adductors", "adductors", "th", [[0.04, 0.44], [0.3, 0.44], [0.5, 0.34], [0.7, 0.0], [0.6, -0.2], [0.36, -0.22], [0.14, -0.3], [0.03, -0.1]], { far: 1 }),
    lp("hamstrings", "semitendinosus", "th", [[0.2, -0.42], [0.24, -0.9], [0.5, -0.96], [0.8, -0.92], [0.96, -0.72], [0.93, -0.36], [0.72, -0.2], [0.62, -0.34], [0.4, -0.36]], { far: 1 }),
    // shin, seen from outside
    lp("calves", "gastrocnemius", "sh", [[0.02, -0.3], [0.05, -0.9], [0.24, -0.98], [0.44, -0.93], [0.52, -0.62], [0.46, -0.26], [0.25, -0.16]]),
    lp("calves", "soleus", "sh", [[0.3, -0.06], [0.5, -0.16], [0.57, -0.6], [0.72, -0.84], [0.8, -0.5], [0.62, -0.04], [0.45, 0.02]]),
    lp(null, "peroneals", "sh", [[0.06, -0.06], [0.28, 0.04], [0.6, 0.1], [0.86, -0.1], [0.86, 0.14], [0.6, 0.34], [0.3, 0.3], [0.08, 0.22]], { far: 0 }),
    lp("shins", "tibialis anterior", "sh", [[0.07, 0.4], [0.1, 0.9], [0.3, 0.96], [0.6, 0.9], [0.82, 0.76], [0.8, 0.5], [0.5, 0.46], [0.25, 0.42]]),
    // upper arm: the three heads of the deltoid over the shoulder, biceps in front, triceps behind
    lp(["frontdelts", "delts"], "deltoid, front", "ua", [[-0.13, 0.26], [-0.1, 0.8], [0.04, 0.96], [0.18, 0.8], [0.3, 0.34], [0.2, 0.26], [0.04, 0.3]]),
    lp("delts", "deltoid, side", "ua", [[-0.16, -0.18], [-0.16, 0.18], [0.04, 0.22], [0.2, 0.18], [0.36, 0.02], [0.2, -0.18], [0.04, -0.22]]),
    lp(["reardelts", "delts"], "deltoid, rear", "ua", [[-0.13, -0.26], [0.04, -0.3], [0.2, -0.26], [0.3, -0.34], [0.18, -0.8], [0.04, -0.96], [-0.1, -0.8]]),
    lp("biceps", "biceps brachii", "ua", [[0.3, 0.42], [0.34, 0.86], [0.55, 0.96], [0.8, 0.9], [0.95, 0.62], [0.9, 0.3], [0.62, 0.18], [0.42, 0.24]]),
    lp("biceps", "brachialis", "ua", [[0.52, 0.06], [0.8, 0.14], [0.96, 0.2], [0.93, -0.1], [0.72, -0.14], [0.54, -0.08]]),
    lp("triceps", "triceps, outer head", "ua", [[0.26, -0.42], [0.32, -0.86], [0.52, -0.96], [0.72, -0.88], [0.8, -0.52], [0.62, -0.26], [0.42, -0.26]]),
    lp("triceps", "triceps, by the elbow", "ua", [[0.76, -0.9], [0.95, -0.82], [0.98, -0.42], [0.84, -0.3]]),
    // forearm: the thumb-side muscles on top, the finger extensors along the back, the flexors underneath
    lp("forearms", "brachioradialis", "fa", [[-0.02, 0.36], [0.05, 0.9], [0.3, 0.96], [0.6, 0.82], [0.68, 0.48], [0.4, 0.32], [0.15, 0.28]]),
    lp("forearms", "finger extensors", "fa", [[0.05, -0.02], [0.3, 0.12], [0.62, 0.26], [0.72, 0.02], [0.6, -0.2], [0.3, -0.28], [0.08, -0.32]]),
    lp("forearms", "flexors", "fa", [[0.04, -0.5], [0.3, -0.48], [0.62, -0.4], [0.72, -0.62], [0.5, -0.9], [0.25, -0.96], [0.06, -0.86]]),
    // neck
    lp("neck", "sternocleidomastoid", "neck", [[0.6, 0.12], [0.7, 0.76], [1.3, 0.6], [2.0, 0.2], [2.1, -0.24], [1.6, -0.1], [1.0, 0.0]]),
    lp("traps", "trapezius, on the neck", "neck", [[0.4, -0.14], [0.4, -0.9], [1.2, -0.93], [1.9, -0.86], [1.8, -0.42], [1.0, -0.2]]),
  ];
  // A figure lying on its side and drawn from above and in front shows, as well as its front, the side that faces up:
  // the outer hip, with the gluteus medius under the rim of the pelvis and the edge of the gluteus maximus behind it.
  // (Lying with the head to the right, the side that faces up is v = -1 on the trunk.)
  const UPSIDE = [
    lp("glutemed", "gluteus medius, outer hip", "torso", [[0.15, -0.6], [0.165, -0.86], [0.1, -0.985], [0.0, -0.98], [-0.03, -0.74], [0.04, -0.54]]),
    lp("glutes", "gluteus maximus, outer hip", "torso", [[-0.045, -0.66], [-0.035, -0.95], [-0.1, -0.985], [-0.165, -0.86], [-0.16, -0.62], [-0.1, -0.52]]),
  ];
  const LIMBS = { front: toLimbs(FRONT).concat(NECK_FRONT), back: toLimbs(BACK).concat(NECK_BACK), side: SIDE, upside: UPSIDE };

  // ------------------------------------------------------------------ drawing
  const r1 = function (v) { return Math.round(v * 10) / 10; };
  /** A smooth closed curve through the points; a point marked [x, y, 1] is a sharp corner. */
  function smoothD(pts) {
    const n = pts.length, k = 1 / 6;
    let d = "M" + r1(pts[0][0]) + " " + r1(pts[0][1]);
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      const c1 = p1[2] ? p1 : [p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k];
      const c2 = p2[2] ? p2 : [p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k];
      d += "C" + r1(c1[0]) + " " + r1(c1[1]) + " " + r1(c2[0]) + " " + r1(c2[1]) + " " + r1(p2[0]) + " " + r1(p2[1]);
    }
    return d + "Z";
  }
  function mirror(pts) { return pts.map(function (p) { const q = [100 - p[0], p[1]]; if (p[2]) q.push(p[2]); return q; }); }
  /** Both halves of a shape that is listed for one side; a shape that starts on the midline becomes one piece. */
  function whole(half) { return half.concat(mirror(half).reverse().slice(1, -1)); }
  function lineD(pts) { return "M" + pts.map(function (p) { return r1(p[0]) + " " + r1(p[1]); }).join("L"); }

  // each piece is turned into its path once, when the page loads
  function prepare(list) {
    return list.map(function (m) {
      const keys = m.k ? [].concat(m.k) : [];
      return { keys: keys, name: m.n, deep: !!m.deep, bone: !!m.bone, d: m.mid ? [smoothD(whole(m.p))] : [smoothD(m.p), smoothD(mirror(m.p))] };
    });
  }
  const VIEWS = {
    front: { parts: prepare(FRONT), head: smoothD(whole(HEAD_FRONT)), lines: LINES.front, mid: LINES.frontMid },
    back: { parts: prepare(BACK), head: smoothD(whole(HEAD_BACK)), lines: LINES.back, mid: LINES.backMid },
  };
  const BODY = smoothD(whole(OUTLINE));
  const INK = { body: "#dde2ea", edge: "#aeb6c3", rest: "#cbd2dc", restEdge: "#b4bdca", bone: "#e9edf2", line: "#aeb6c3", m1: "#d93a40", m2: "#e2857f" };
  const RANK = { m1: 2, m2: 1 };

  /** The front and the back of the body. level(key) says how a muscle is shown: "m1" (main), "m2" (helper), a number
      0..1 (how much it was worked; opts.heat turns it into a colour) or nothing. opts.tap makes each muscle a button. */
  function map(level, opts) {
    opts = opts || {};
    function one(view) {
      const v = VIEWS[view];
      let out = '<figure><svg viewBox="4 0 92 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + view + ' of the body">';
      out += '<ellipse cx="41.6" cy="15.6" rx="1.3" ry="2.7" fill="' + INK.body + '" stroke="' + INK.edge + '" stroke-width=".7"/><ellipse cx="58.4" cy="15.6" rx="1.3" ry="2.7" fill="' + INK.body + '" stroke="' + INK.edge + '" stroke-width=".7"/>';
      out += '<path d="' + BODY + '" fill="' + INK.body + '" stroke="' + INK.edge + '" stroke-width=".8" stroke-linejoin="round"/>';
      let over = "";
      v.parts.forEach(function (m) {
        // the strongest of the muscles this piece stands for decides its colour, and is what a tap opens
        let best = null, key = m.keys[0];
        m.keys.forEach(function (k) {
          const lv = level(k);
          if (lv == null || lv === 0) return;
          const rank = typeof lv === "number" ? lv : RANK[lv] || 0;
          if (best == null || rank > best.rank) { best = { lv: lv, rank: rank }; key = k; }
        });
        let fill = m.bone ? INK.bone : INK.rest, stroke = m.bone ? INK.edge : INK.restEdge, lit = false;
        if (best) {
          fill = typeof best.lv === "number" ? (opts.heat ? opts.heat(best.lv) : INK.m1) : INK[best.lv];
          lit = !!fill;
          if (!fill) fill = INK.rest;
        }
        const tap = opts.tap && key ? ' data-a="muscle" data-key="' + key + '"' : "";
        const cls = m.keys.length ? ' data-m="' + m.keys.join(" ") + '"' : "";
        m.d.forEach(function (d) {
          if (m.deep) {
            over += '<path d="' + d + '" fill="' + (lit ? fill : "none") + '" stroke="' + (lit ? "#fff" : INK.restEdge) + '" stroke-width=".45" stroke-dasharray="1.3 1"' + (lit ? "" : ' pointer-events="none"') + cls + tap + "/>";
          } else {
            out += '<path d="' + d + '" fill="' + fill + '" stroke="' + (lit ? "none" : stroke) + '" stroke-width=".35"' + cls + tap + "/>";
          }
        });
      });
      out += over;
      let ln = "";
      v.lines.forEach(function (l) { ln += lineD(l) + lineD(mirror(l)); });
      v.mid.forEach(function (l) { ln += lineD(l); });
      out += '<path d="' + ln + '" fill="none" stroke="' + INK.line + '" stroke-width=".35" stroke-linecap="round" pointer-events="none"/>';
      out += '<path d="' + v.head + '" fill="' + INK.body + '" stroke="' + INK.edge + '" stroke-width=".8"/>';
      if (view === "front") {
        const h = level("heart");
        if (h != null && h !== 0) {
          const c = typeof h === "number" ? (opts.heat ? opts.heat(h) : INK.m1) : INK[h];
          out += '<path d="M54.6 52.2c-2.6-1.9-3.6-3.3-3.6-4.7a1.9 1.9 0 0 1 3.6-.9 1.9 1.9 0 0 1 3.6.9c0 1.4-1 2.8-3.6 4.7z" fill="' + c + '" stroke="#fff" stroke-width=".5"' + (opts.tap ? ' data-a="muscle" data-key="heart"' : "") + ' data-m="heart"/>';
        }
      }
      return out + "</svg><figcaption>" + (view === "front" ? "Front" : "Back") + "</figcaption></figure>";
    }
    return '<div class="map">' + one("front") + one("back") + "</div>";
  }

  window.Anatomy = { map: map, front: FRONT, back: BACK, outline: OUTLINE, limbs: LIMBS, smooth: smoothD, _views: VIEWS };
})();
