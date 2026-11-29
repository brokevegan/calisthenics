/* The plan's rules: tiers, goals, random picks, fitting to a timeframe, the held-workout queue.
   No screen code here, so it can be tested on its own (tests/tests.html). */
(function (root) {
  "use strict";
  const WB = root.WORKBOOK;
  const DAY_MS = 86400000;

  // ------------------------------------------------------------ dates (plain "YYYY-MM-DD" strings, local time)
  function toDate(s) { const p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function fromDate(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function addDays(s, n) { const d = toDate(s); d.setDate(d.getDate() + n); return fromDate(d); }
  function daysBetween(a, b) { return Math.round((toDate(b) - toDate(a)) / DAY_MS); }
  /** Is this date the plan's rest day: the last day of each plan week (a Sunday in the workbook's own calendar; with a
      plan that begins on another weekday, the weekday before it). */
  function isSunday(s) { return ((daysBetween(WB.start, s) % 7) + 7) % 7 === 6; }

  // ------------------------------------------------------------ groups, slots and levels
  const GROUPS = { push: "Push", pull: "Pull", legs: "Legs", core: "Core", lowback: "Lower Back" };
  const GROUP_ORDER = ["push", "pull", "legs", "core", "lowback"];

  // One entry per slot of the workbook's weekly template, in the same order as program.py's DAYS.
  // main: counts toward earning the group's test. keep: never dropped to fit a timeframe. fixed: never swapped at random.
  const SLOT_META = {
    0: [{ g: "pull", role: "row", main: true, keep: true }, { g: "pull", role: "row", main: true },
      { g: "pull", role: "ytw", fixed: true, keep: true }, { g: "pull", role: "snow", fixed: true, keep: true },
      { g: "lowback", role: "lowback", main: true, keep: true }, { g: "pull", role: "hang" }],
    1: [{ g: "core", role: "oblique", main: true }, { g: "core", role: "oblique" }, { g: "core", role: "abs" }],
    2: [{ g: "legs", role: "quad", main: true }, { g: "legs", role: "quad", main: true }, { g: "legs", role: "glute", main: true },
      { g: "legs", role: "hamstring", main: true }, { g: "legs", role: "calf" }, { g: "legs", role: "adductor" }],
    3: [{ g: "lowback", role: "lowback", main: true, keep: true }, { g: "legs", role: "hip" }, { g: "legs", role: "shin" },
      { g: "legs", role: "quad" }],
    4: [{ g: "push", role: "press", main: true }, { g: "push", role: "shoulder", main: true }, { g: "push", role: "press", main: true },
      { g: "core", role: "abs", main: true }, { g: "core", role: "abs", main: true },
      { g: "pull", role: "wallangel", fixed: true, keep: true }, { g: "core", role: "conditioning" }],
  };

  function bandOfWeek(w) { return Math.max(1, Math.ceil(w / 8)); }

  const LEVELS = {};      // exercise key -> its level (start week, rep range, unit, group, role)
  const DAY_SLOTS = {};   // weekday -> slots
  Object.keys(SLOT_META).forEach(function (d) {
    DAY_SLOTS[d] = WB.days[d].slots.map(function (levels, i) {
      const meta = SLOT_META[d][i];
      const ls = levels.map(function (l) {
        const lv = Object.assign({}, l, { group: meta.g, role: meta.role, band: bandOfWeek(l.start), fixed: !!meta.fixed });
        LEVELS[l.key] = lv;
        return lv;
      });
      return { meta: meta, levels: ls, day: +d, slot: i };
    });
  });
  // In the workbook's library but in no slot: the easier push-up.
  LEVELS.incline_pushup = { key: "incline_pushup", start: 1, lo: 8, hi: 15, unit: "reps", group: "push", role: "press", band: 1, extra: true };

  // ---- gym mode (gym.js): the person's own gym, its exercises standing in for the bodyweight ones slot by slot. They
  // join the exercise library (name, directions, muscles) but not the levels: tiers and checkpoint tests stay the
  // bodyweight plan's.
  const GYM = root.GYM || { ex: {}, slots: {}, kit: {} }, GYM_EX = GYM.ex;
  Object.keys(GYM_EX).forEach(function (k) { if (!WB.exercises[k]) WB.exercises[k] = Object.assign({ cat: "gym" }, GYM_EX[k]); });
  function isGym(key) { return !!(key && GYM_EX[key]); }

  const GROUP_BANDS = {};
  GROUP_ORDER.forEach(function (g) {
    const set = {};
    Object.keys(LEVELS).forEach(function (k) { if (LEVELS[k].group === g) set[LEVELS[k].band] = true; });
    GROUP_BANDS[g] = Object.keys(set).map(Number).sort(function (a, b) { return a - b; });
  });

  const WALL_HINT = "Stand with heels, butt and shoulder blades on a wall, chin level. Measure the gap between the back of your head and the wall. Smaller is better.";
  const TESTS = {
    push: [{ id: "pushups", label: "Max push-ups", hint: "One set, good form. Stop when your form breaks.", type: "maxreps", ex: "pushup", unit: "reps" }],
    pull: [{ id: "rows", label: "Max table rows", hint: "Straight legs, or bent knees if needed. Stop when your form breaks.", type: "maxreps", ex: "row_straight", unit: "reps" },
      { id: "wall", label: "Posture wall test", hint: WALL_HINT, type: "measure", ex: "wall_angel", unit: "cm" }],
    legs: [{ id: "squats60", label: "Squats in 60 seconds", hint: "Full range, as many as you can. Count them.", type: "timedcount", seconds: 60, ex: "squat", unit: "reps" }],
    core: [{ id: "plank", label: "Forearm plank, max hold", hint: "Start the clock, stop it when your hips drop.", type: "maxhold", ex: "plank", unit: "sec" },
      { id: "sideplank_a", label: "Side plank, first side", hint: "Start the clock, stop it when your hips drop.", type: "maxhold", ex: "side_plank", unit: "sec" },
      { id: "sideplank_b", label: "Side plank, second side", hint: "Start the clock, stop it when your hips drop.", type: "maxhold", ex: "side_plank", unit: "sec" }],
    lowback: [{ id: "superman", label: "Superman hold, max time", hint: "Arms, chest and legs off the floor. Stop when they touch down.", type: "maxhold", ex: "superman", unit: "sec" }],
  };

  const WARMUP_S = [
    { key: "jumping_jack", label: "Jumping Jacks", unit: "sec", amount: 30 },
    { key: "cat_cow", label: "Cat-Cow", unit: "reps", amount: 6, note: "Slow reps" },
    { key: "squat", label: "Bodyweight Squat", unit: "reps", amount: 10, note: "Easy reps" },
    { key: "chin_tuck", label: "Chin Tuck", unit: "reps", amount: 5 },
    { key: "wall_angel", label: "Wall Angel", unit: "reps", amount: 5 },
    { key: null, label: "Arm Circles", unit: "reps", amount: 20, note: "10 forward, 10 back" },
    { key: "@first", label: "Easy set", unit: "free", note: "One easy set of your first exercise" },
  ];
  const WARMUP_SECONDS = 300;
  // in the gym the warm-up starts with easy minutes on a bike or the elliptical, in place of the jumping jacks: three in
  // a workout of 30 minutes or more, fewer in a shorter one, which would otherwise have no room left for a lift
  function gymWarmup(minutes) {
    const bike = minutes <= 10 ? 60 : minutes <= 20 ? 120 : 180;
    return { list: [{ key: null, label: "Bike or elliptical", unit: "sec", amount: bike, note: "Easy: you can still talk" }].concat(WARMUP_S.slice(1)),
      seconds: WARMUP_SECONDS - WARMUP_S[0].amount + bike };
  }
  const SNACK = [
    { key: "chin_tuck", label: "Chin Tuck", unit: "reps", amount: 10 },
    { key: "doorway_pec", label: "Doorway Chest Stretch", unit: "sec_side", amount: 30 },
    { key: "wall_angel", label: "Wall Angel", unit: "reps", amount: 5, note: "Slow reps" },
  ];
  // Two more short guided sessions, besides the snack: gentle mobility for rest days or a day too sore to train (back,
  // chest, hips and legs), and a stretch after a run (calves, hamstrings, hip flexors). The workbook's own cool-down moves
  // and doses.
  const MOBILITY = [
    { key: "cat_cow", label: "Cat-Cow", unit: "reps", amount: 8, note: "Slow reps" },
    { key: "thoracic_ext", label: "Thoracic Extension Over Chair", unit: "reps", amount: 8, note: "Slow reps" },
    { key: "doorway_pec", label: "Doorway Chest Stretch", unit: "sec_side", amount: 30, note: "Each side" },
    { key: "wall_angel", label: "Wall Angel", unit: "reps", amount: 8, note: "Slow reps" },
    { key: "hip_flexor_stretch", label: "Kneeling Hip Flexor Stretch", unit: "sec_side", amount: 30, note: "Each side" },
    { key: "hamstring_stretch", label: "Lying Hamstring Stretch", unit: "sec_side", amount: 30, note: "Each leg" },
    { key: "calf_stretch", label: "Wall Calf Stretch", unit: "sec_side", amount: 30, note: "Each leg" },
    { key: "chin_tuck", label: "Chin Tuck", unit: "reps", amount: 10 },
  ];
  const AFTER_RUN = [
    { key: "calf_stretch", label: "Wall Calf Stretch", unit: "sec_side", amount: 30, note: "Each leg" },
    { key: "hamstring_stretch", label: "Lying Hamstring Stretch", unit: "sec_side", amount: 30, note: "Each leg" },
    { key: "hip_flexor_stretch", label: "Kneeling Hip Flexor Stretch", unit: "sec_side", amount: 30, note: "Each side" },
    { key: "cat_cow", label: "Cat-Cow", unit: "reps", amount: 6, note: "Slow reps" },
  ];
  const PREP_ITEMS = [
    "Read how to do the first two days' moves (tap any exercise for its how-to).",
    "Test your table and chairs. The table must not tip or slide when you pull hard on the edge. Use a solid four-legged chair with its back against a wall.",
    "Find your spots: table, chairs, wall, a step, the couch. Use a mat or rug for floor moves, and socks or a towel on a smooth floor for slider curls.",
    "Do the posture wall test and record it on the Progress screen.",
    "Choose your running loop (flat, 1-2 miles) and lay out shoes and clothes for your first run, on day 2. Install MapMyRun if you haven't.",
    "Put your training times in your calendar: 30-45 minutes on training days, longer on long-run days ({d5}s).",
    "Take a 'before' photo from the side (optional, very motivating for posture).",
    "Tell someone your goal and pick a marathon on or near {race}.",
  ];
  const CHANGEOVER = 15;

  // ------------------------------------------------------------ state
  function newState() {
    const tiers = {};
    GROUP_ORDER.forEach(function (g) { tiers[g] = 1; });
    return {
      version: 1, tiers: tiers, goals: {}, topped: {}, pace: {}, done: {}, runs: [], tests: [], events: [], history: [],
      seeds: {}, lastPicks: {}, minutes: { strength: 30, runDay: 20 }, snacks: {}, extras: {}, prep: {}, wall: [], shoes: null, shoesPast: [], photos: [], body: [], exNotes: {}, gym: {}, gymSwaps: {},
      settings: { voice: true, beeps: true, anim: true }, lastBackup: null, active: null,
    };
  }

  // ------------------------------------------------------------ the plan
  const TOTAL_DAYS = WB.weeks.length * 7;
  const RACE_IDX = (WB.weeks.length - 1) * 7 + 5;

  // ---- the plan on the calendar
  // The plan's 364 days lie on the calendar from one date, the day its day 0 (week 1's first day) falls on: the workbook's
  // own is Monday, Nov 9, 2026. A person can lay it from any date (state.anchor): its weeks then begin on that weekday and
  // rest on the weekday before, and race day is day 362, 51 weeks and 5 days on.
  const WORKBOOK_START = WB.start;
  const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  function setAnchor(date) { WB.start = date || WORKBOOK_START; WB.race = addDays(WB.start, RACE_IDX); return WB.start; }
  /** The weekday name a day of the plan's week falls on: 0 its first day (Monday in the workbook), 5 the long run, 6 rest. */
  function planWeekday(d) { return DAY_NAMES[(toDate(WB.start).getDay() + d) % 7]; }
  /** A record (workout or run) of the plan now running, not of one restarted since (records made before plans were
      numbered belong to the first). */
  function samePlan(state, x) { return (x.plan || 1) === (state.planId || 1); }
  /** Lays the plan on the calendar and starts the person on it, or starts it again: from `start` (any date), either at
      week `week` (default 1, so `start` is day 1 of that week and race day follows), or fitted to a race on `race` (day 0
      counted back from it: with less than 52 weeks the person begins at a later day of the plan, the days before let go;
      with more, week 1 begins 52 weeks before the race and the time until then is for getting ready). `tiers` sets each
      group's tier. A plan already under way is kept apart (state.pastPlans, the days done there) and the records made
      in it stay the person's own (workouts, runs, tests, photos: Progress keeps them); they are marked with its number
      so the new plan's weeks count only their own. Returns { anchor, from, race, week }. */
  function planSetup(state, opts, today) {
    let anchor, from;
    if (opts.race) {
      anchor = addDays(opts.race, -RACE_IDX);
      from = Math.max(0, Math.min(RACE_IDX, daysBetween(anchor, opts.start)));
    } else {
      const w = Math.max(1, Math.min(WB.weeks.length, Math.round(opts.week || 1)));
      anchor = addDays(opts.start, -(w - 1) * 7);
      from = (w - 1) * 7;
    }
    const under = Object.keys(state.done || {}).length > 0;
    if (under) {
      const id = state.planId || 1;
      state.history.forEach(function (h) { if (h.plan == null) h.plan = id; delete h.undo; });   // an undo belongs to its plan
      state.runs.forEach(function (r) { if (r.plan == null) r.plan = id; });
      state.pastPlans = state.pastPlans || [];
      state.pastPlans.push({ plan: id, anchor: state.anchor || WORKBOOK_START, from: state.from || 0, done: state.done, ended: today || null });
      state.planId = id + 1;
    }
    state.done = {}; state.from = from; state.anchor = anchor; state.fromSet = today || null; state.fromAsked = null;
    state.seeds = {}; state.swaps = {}; state.gymSwaps = {}; state.active = null; state.runTimer = null;
    if (opts.tiers) GROUP_ORDER.forEach(function (g) { if (opts.tiers[g]) state.tiers[g] = Math.max(1, Math.min(maxTier(g), Math.round(opts.tiers[g]))); });
    setAnchor(anchor);
    return { anchor: anchor, from: from, race: WB.race, week: Math.floor(from / 7) + 1 };
  }
  /** The plan moved on by n days (behind, the person would rather go on from today than catch up): what is not done yet
      keeps its order from the new dates, and race day moves with it. Days done keep their own dates. */
  function shiftPlan(state, n) {
    state.anchor = addDays(state.anchor || WB.start, n);
    setAnchor(state.anchor);
    return WB.race;
  }

  function planDay(idx) {
    const w = Math.floor(idx / 7) + 1, d = idx % 7;
    const wk = WB.weeks[w - 1], spec = WB.days[d], wd = wk.days[d];
    const out = {
      idx: idx, w: w, d: d, date: addDays(WB.start, idx), title: spec.title, short: spec.short, focus: spec.focus,
      rest: d === 6, run: wd.run || null, strength: d <= 4, note: wd.note || "", finish: wd.finish || spec.finish,
      phase: wk.phase, cutback: wk.cutback, sets: wk.sets, mobilityOnly: false,
    };
    if (w === 52 && d === 4) { out.title = "Pre-Race Mobility"; out.short = "EASY"; out.mobilityOnly = true; }
    if (w === 52 && d === 5) { out.title = "Race Day: Marathon"; out.short = "RACE"; }
    return out;
  }
  function isTraining(idx) { return idx % 7 !== 6; }

  function partsNeeded(day) { return { run: !!day.run, strength: !!day.strength }; }
  function isComplete(state, idx) {
    const day = planDay(idx);
    if (day.rest) return true;
    const dn = state.done[idx] || {};
    const need = partsNeeded(day);
    return (!need.run || !!dn.run) && (!need.strength || !!dn.strength);
  }
  // Where the person's plan starts (state.from, a day of the plan; 0 is week 1's Monday). The workouts before it that
  // were not done are let go: not held, not behind, not missed. It only ever moves later (startFrom).
  function isLetGo(state, idx) { return idx < (state.from || 0) && isTraining(idx) && !isComplete(state, idx); }
  function startFrom(state, idx, today) {
    const to = Math.max(0, Math.min(TOTAL_DAYS - 1, idx));
    if (to <= (state.from || 0)) return false;
    state.from = to;
    state.fromSet = today || null;
    return true;
  }
  /** How many training days the person's plan has: all 312, less those let go. */
  function planCount(state) {
    let n = 0;
    for (let i = 0; i < TOTAL_DAYS; i++) if (isTraining(i) && !isLetGo(state, i)) n++;
    return n;
  }
  function queueHead(state) {
    for (let i = state.from || 0; i < TOTAL_DAYS; i++) if (isTraining(i) && !isComplete(state, i)) return i;
    return null;
  }
  function canStart(state, idx, today) {
    return idx === queueHead(state) && planDay(idx).date <= today;
  }

  function projection(state, today) {
    const head = queueHead(state);
    const byDate = {}, byIdx = {};
    let cursor = today < WB.start ? WB.start : today;
    let doneToday = false, partialToday = false;
    Object.keys(state.done).forEach(function (k) {
      const dn = state.done[k];
      const full = isComplete(state, +k);
      if (full && dn.date === today) doneToday = true;
      if (!full && ((dn.run && dn.run.date === today) || (dn.strength && dn.strength.date === today))) partialToday = true;
    });
    if (doneToday && !partialToday) cursor = addDays(cursor, 1);
    if (head !== null) {
      for (let i = head; i < TOTAL_DAYS; i++) {
        if (!isTraining(i) || isComplete(state, i)) continue;
        const orig = planDay(i).date;
        let date = cursor > orig ? cursor : orig;
        while (isSunday(date)) date = addDays(date, 1);
        byIdx[i] = date;
        (byDate[date] = byDate[date] || []).push(i);
        cursor = addDays(date, 1);
      }
    }
    const raceDate = WB.race;
    const raceProjected = byIdx[RACE_IDX] || null;
    return { byDate: byDate, byIdx: byIdx, raceDate: raceDate, raceProjected: raceProjected,
      daysLate: raceProjected ? Math.max(0, daysBetween(raceDate, raceProjected)) : 0 };
  }

  function status(state, today) {
    const head = queueHead(state);
    let behind = 0;
    for (let i = state.from || 0; i < TOTAL_DAYS; i++) {
      if (isTraining(i) && planDay(i).date < today && !isComplete(state, i)) behind++;
    }
    const proj = projection(state, today);
    return {
      head: head, behind: behind, projection: proj, daysLate: proj.daysLate,
      started: today >= WB.start, canStart: head !== null && canStart(state, head, today),
      heldFrom: head !== null && planDay(head).date < today ? planDay(head).date : null,
    };
  }

  // ------------------------------------------------------------ tiers and goals
  function bandOf(group, tier) { const b = GROUP_BANDS[group]; return b[Math.min(tier, b.length) - 1]; }
  function maxTier(group) { return GROUP_BANDS[group].length; }
  function isUnlocked(state, key) {
    const lv = LEVELS[key];
    return !!lv && lv.band <= bandOf(lv.group, state.tiers[lv.group]);
  }
  function unlockedIn(state, slot) { return slot.levels.filter(function (l) { return isUnlocked(state, l.key); }); }
  function goalOf(state, key) { const v = state.goals[key]; return v != null ? v : LEVELS[key].lo; }
  function isSec(unit) { return unit === "sec" || unit === "sec_side"; }
  function stepOf(unit) { return isSec(unit) ? 5 : 1; }

  function anchorOf(state, slot) {
    const open = unlockedIn(state, slot);
    for (let i = 0; i < open.length; i++) if (!state.topped[open[i].key]) return open[i];
    return open[open.length - 1] || null;
  }

  function mainSlots(group) {
    const out = [];
    Object.keys(DAY_SLOTS).forEach(function (d) {
      DAY_SLOTS[d].forEach(function (s) { if (s.meta.g === group && s.meta.main) out.push(s); });
    });
    return out;
  }

  function pushGuard(state) {
    // Push may not go more than one tier ahead of Pull, compared on the workbook's shared bands.
    const t = state.tiers.push;
    if (t >= maxTier("push")) return null;
    if (state.tiers.pull >= maxTier("pull")) return null;
    const next = bandOf("push", t + 1), pull = bandOf("pull", state.tiers.pull);
    if (next <= pull + 1) return null;
    for (let i = state.tiers.pull + 1; i <= maxTier("pull"); i++) {
      if (next <= bandOf("pull", i) + 1) return i;
    }
    return maxTier("pull");
  }

  function groupStatus(state, g) {
    const tier = state.tiers[g], top = maxTier(g);
    const needed = [];
    mainSlots(g).forEach(function (s) {
      const open = unlockedIn(state, s);
      if (open.length) {
        const lv = open[open.length - 1];
        needed.push({ key: lv.key, goal: goalOf(state, lv.key), hi: lv.hi, unit: lv.unit, topped: !!state.topped[lv.key] });
      }
    });
    const done = needed.filter(function (n) { return n.topped; }).length;
    const earned = tier < top && needed.length > 0 && done === needed.length;
    const nextBand = tier < top ? GROUP_BANDS[g][tier] : null;
    const unlocks = nextBand == null ? [] : Object.keys(LEVELS).filter(function (k) {
      return LEVELS[k].group === g && LEVELS[k].band === nextBand;
    });
    const needsPull = g === "push" && earned ? pushGuard(state) : null;
    return { group: g, name: GROUPS[g], tier: tier, maxTier: top, needed: needed, done: done, earned: earned,
      testReady: earned && needsPull == null, needsPullTier: needsPull, unlocks: unlocks, atTop: tier >= top };
  }

  function testsDue(state, day) {
    if (day.w >= 49 || !day.strength || day.mobilityOnly) return [];
    const groups = {};
    (DAY_SLOTS[day.d] || []).forEach(function (s) { if (!s.meta.fixed && unlockedIn(state, s).length) groups[s.meta.g] = true; });
    return GROUP_ORDER.filter(function (g) { return groups[g] && groupStatus(state, g).testReady; });
  }

  function addEvent(state, today, ev) { ev.date = today; state.events.push(ev); }

  function recordTest(state, group, results, today) {
    const from = state.tiers[group], last = state.tests.filter(function (t) { return t.group === group; }).pop() || null;
    state.tests.push({ group: group, date: today, results: results, from: from, to: from + 1 });
    state.tiers[group] = Math.min(maxTier(group), from + 1);
    if (results.wall != null) state.wall.push({ date: today, cm: results.wall });
    addEvent(state, today, { type: "tier", group: group, to: state.tiers[group] });
    return { group: group, to: state.tiers[group], previous: last ? last.results : null,
      unlocked: Object.keys(LEVELS).filter(function (k) {
        return LEVELS[k].group === group && LEVELS[k].band === bandOf(group, state.tiers[group]);
      }) };
  }

  // ------------------------------------------------------------ random picks
  function hash(n) { let h = (n + 1) * 2654435761; return (h ^ (h >>> 13)) >>> 0; }
  function makeRng(seed) { // small repeatable generator, so a workout stays the same until reshuffled
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function seedOf(state, idx) { return state.seeds[idx] != null ? state.seeds[idx] : hash(idx); }
  function reshuffle(state, idx) {
    state.seeds[idx] = (seedOf(state, idx) + 7919 + Date.now() % 100000) >>> 0;
    if (state.swaps) delete state.swaps[idx];
    if (state.gymSwaps) delete state.gymSwaps[idx];
  }

  const RACE_WEEK_SKIP = { jump_lunge: 1, pistol: 1, nordic: 1, pogo: 1 };

  function poolFor(state, role, taken, day) {
    return Object.keys(LEVELS).filter(function (k) {
      const lv = LEVELS[k];
      if (lv.role !== role || taken[k] || !isUnlocked(state, k)) return false;
      if (day.w === 52 && RACE_WEEK_SKIP[k]) return false;
      return true;
    });
  }

  function weightedPick(keys, weightOf, rng) {
    let total = 0;
    const w = keys.map(function (k) { const v = weightOf(k); total += v; return v; });
    let r = rng() * total;
    for (let i = 0; i < keys.length; i++) { r -= w[i]; if (r <= 0) return keys[i]; }
    return keys[keys.length - 1];
  }

  function makeItem(state, day, key, meta) {
    const lv = LEVELS[key], base = goalOf(state, key);
    let goal = base;
    if (day.w >= 50) goal = Math.max(lv.lo, Math.floor(base * 0.8));
    else if (day.cutback) goal = Math.max(lv.lo, base - stepOf(lv.unit));
    let sets = day.sets;
    if (key === "mountain_climber" || key === "burpee" || key === "wall_angel") sets = 2;
    if (day.w === 52) sets = 1;
    sets = Math.max(1, sets);
    const ex = WB.exercises[key];
    const short = ["core", "oblique", "lowback", "mobility"].indexOf(ex.cat) >= 0 || !!lv.fixed;
    return {
      key: key, name: ex.name, group: lv.group, role: lv.role, unit: lv.unit, lo: lv.lo, hi: lv.hi, baseGoal: base, goal: goal,
      eased: goal !== base, sets: sets, planSets: sets, main: !!meta.main, keep: !!meta.keep, fixed: !!lv.fixed,
      rest: restRange(state, short), logs: [],
    };
  }
  // The workbook's rests are 60-90 s between sets, 30-45 s on core and posture work. Settings can shorten or lengthen them.
  const REST_SCALE = { short: 0.75, long: 1.35 };
  function restRange(state, short) {
    const k = REST_SCALE[state.settings && state.settings.rest] || 1, r = short ? [30, 45] : [60, 90];
    return [Math.round(r[0] * k / 5) * 5, Math.round(r[1] * k / 5) * 5];
  }

  // ------------------------------------------------------------ gym mode: weights
  // Loaded gym exercises go by double progression: the reps goal rises a rep at a time (as the plan's own goals do) up
  // to the top of its range; met there on every set, the weight goes up a step and the reps start again from the
  // bottom. Dumbbells go in 5 lb steps up to the heaviest pair in the rack (Settings, 50 lb unless changed), the cable
  // stack in its own steps (10 lb unless changed). At the heaviest dumbbell the reps stay at the top. Each exercise's
  // goal and weight is state.gym[key] = { reps, w }; a cutback week, the last weeks and an easier day ease them as the
  // plan eases its own goals, without changing them.
  const DB_STEP = 5, CABLE_MAX = 300;
  function gymSet(state) {
    const s = state.settings || {};
    return { dbMax: Math.max(10, Math.min(150, +s.dbMax || 50)), cableStep: +s.cableStep === 5 ? 5 : 10 };
  }
  function weightStep(state, load) { return load === "cable" ? gymSet(state).cableStep : DB_STEP; }
  /** A weight the gym has for that kind of load: a whole number of steps, from one step to the heaviest. */
  function gymWeight(state, load, w) {
    if (load === "bw" || w == null || !isFinite(w)) return null;
    const step = weightStep(state, load), max = load === "cable" ? CABLE_MAX : gymSet(state).dbMax;
    return Math.max(step, Math.min(Math.floor(max / step) * step, Math.floor(w / step + 1e-9) * step));
  }
  /** A gym exercise's goal and weight now: { reps, w (null for body weight), top }. */
  function gymOf(state, key) {
    const g = GYM_EX[key], s = (state.gym && state.gym[key]) || {};
    return { reps: s.reps != null ? Math.max(g.lo, Math.min(g.hi, s.reps)) : g.lo, w: g.load === "bw" ? null : gymWeight(state, g.load, s.w != null ? s.w : g.start), top: !!s.top };
  }
  /** The gym's choices for slot slotNo of the plan's day d, or null where the bodyweight exercise stays. */
  function gymChoices(d, slotNo) { const s = GYM.slots[d]; return (s && s[slotNo] && s[slotNo].filter(isGym)) || null; }
  function gymItem(state, day, key, meta) {
    const g = GYM_EX[key], now = gymOf(state, key), base = now.reps, step = now.w != null ? weightStep(state, g.load) : 0;
    let goal = base, w = now.w;
    // as the plan eases its own goals: the last weeks the reps and the weight, a cutback week the weight (or, at the
    // lightest weight or with none, the reps)
    if (day.w >= 50) { goal = Math.max(g.lo, Math.floor(base * 0.8)); if (w != null) w = Math.max(step, w - step); }
    else if (day.cutback) { if (w != null && w - step >= step) w -= step; else goal = Math.max(g.lo, base - stepOf(g.unit)); }
    const sets = Math.max(1, day.w === 52 ? 1 : day.sets);
    return {
      key: key, name: g.name, group: meta.g, role: meta.role, unit: g.unit, lo: g.lo, hi: g.hi, baseGoal: base, goal: goal, eased: goal !== base || w !== now.w,
      sets: sets, planSets: sets, main: !!meta.main, keep: !!meta.keep, fixed: !!meta.fixed, rest: restRange(state, !!g.short || !!meta.fixed), logs: [],
      gym: true, load: g.load, weight: w, baseWeight: now.w,
    };
  }
  function gymPick(state, day, slotNo, taken, rng, want) {
    const choices = gymChoices(day.d, slotNo);
    if (!choices || !choices.length) return null;
    if (want && choices.indexOf(want) >= 0) return want;
    if (want && LEVELS[want]) return null;      // the person swapped a bodyweight exercise in here
    const pool = choices.filter(function (k) { return !taken[k]; });
    if (!pool.length) return null;
    const recent = state.lastPicks["g" + day.d] || [];
    return weightedPick(pool, function (k) { return (k === choices[0] ? 2 : 1) * (recent.indexOf(k) >= 0 ? 0.35 : 1); }, rng);
  }
  /** The person's own goal and weight for a gym exercise, set by hand (Yours, in its how-to): kept within its range and
      to the gym's weights, and kept as an event of the day. Returns what it is now. */
  function setGym(state, key, v, today) {
    const g = GYM_EX[key];
    if (!g) return null;
    const from = gymOf(state, key);
    const reps = v.reps != null && isFinite(v.reps) ? Math.max(g.lo, Math.min(g.hi, Math.round(v.reps / stepOf(g.unit)) * stepOf(g.unit))) : from.reps;
    const w = g.load === "bw" ? null : v.w != null ? gymWeight(state, g.load, v.w) : from.w;
    if (reps === from.reps && w === from.w) return from;
    state.gym = state.gym || {};
    state.gym[key] = w == null ? { reps: reps } : { reps: reps, w: w };
    addEvent(state, today, { type: "gym", key: key, from: { reps: from.reps, w: from.w }, to: { reps: reps, w: w } });
    return gymOf(state, key);
  }

  /** What a slot could hold instead of what it has now: the other unlocked exercises with the same job (in gym mode,
      the gym's other choices for it first, then those). */
  function swapOptions(state, idx, slotNo, mode) {
    const day = planDay(idx), slot = (DAY_SLOTS[day.d] || [])[slotNo];
    if (!slot || slot.meta.fixed) return [];
    const now = {};
    pickExercises(state, day, makeRng(seedOf(state, idx)), mode).forEach(function (it) { now[it.key] = true; });
    const body = poolFor(state, slot.meta.role, now, day), gym = mode === "gym" ? gymChoices(day.d, slotNo) : null;
    return gym ? gym.filter(function (k) { return !now[k]; }).concat(body) : body;
  }
  function setSwap(state, idx, slotNo, key, mode) {
    const name = mode === "gym" ? "gymSwaps" : "swaps";
    state[name] = state[name] || {};
    (state[name][idx] = state[name][idx] || {})[slotNo] = key;
  }
  /** The item an exercise swapped in mid-workout makes for slot slotNo of plan day idx: as the day would build it (its
      goal eased in a cutback week, the last weeks, or on an easier day), with the sets the workout already has for the
      exercise it replaces. Null if it does not fit that slot or is not open. */
  function swapInItem(state, idx, slotNo, key, old) {
    const day = planDay(idx), slot = (DAY_SLOTS[day.d] || [])[slotNo];
    if (!slot || slot.meta.fixed) return null;
    let it;
    if (isGym(key)) {
      if ((gymChoices(day.d, slotNo) || []).indexOf(key) < 0) return null;
      it = gymItem(state, day, key, slot.meta);
    } else {
      if (!LEVELS[key] || LEVELS[key].role !== slot.meta.role || !isUnlocked(state, key)) return null;
      it = makeItem(state, day, key, slot.meta);
    }
    it.slot = slotNo;
    if (old.easyDay) { it.goal = Math.max(it.lo, Math.min(it.goal, it.baseGoal - stepOf(it.unit))); it.eased = true; it.easyDay = true; }
    it.sets = old.sets; it.planSets = old.planSets != null ? old.planSets : old.sets;
    return it;
  }
  function pickExercises(state, day, rng, mode) {
    const gym = mode === "gym", taken = {}, items = [], swaps = ((gym ? state.gymSwaps : state.swaps) || {})[day.idx] || {};
    // an exercise the person swapped in is theirs: no other slot may take it first
    Object.keys(swaps).forEach(function (n) { taken[swaps[n]] = true; });
    (DAY_SLOTS[day.d] || []).forEach(function (slot, slotNo) {
      if (!unlockedIn(state, slot).length) return;
      if (day.w === 52 && slot.levels.every(function (l) { return RACE_WEEK_SKIP[l.key]; })) return;
      // in gym mode a slot with gym choices takes one of them (unless the person swapped a bodyweight one in)
      const g = gym ? gymPick(state, day, slotNo, taken, rng, swaps[slotNo]) : null;
      if (g) {
        taken[g] = true;
        const gi = gymItem(state, day, g, slot.meta);
        gi.slot = slotNo;
        items.push(gi);
        return;
      }
      const anchor = anchorOf(state, slot);
      let key;
      if (slot.meta.fixed) key = anchor.key;
      else {
        const pool = poolFor(state, slot.meta.role, taken, day);
        if (!pool.length) return;
        const recent = state.lastPicks[(gym ? "g" : "") + day.d] || [];
        key = weightedPick(pool, function (k) {
          let v = k === anchor.key && !state.topped[k] ? 3 : 1;
          if (LEVELS[k].extra) v *= 0.5;
          if (recent.indexOf(k) >= 0) v *= 0.35;
          return v;
        }, rng);
        const want = swaps[slotNo];
        if (want && LEVELS[want] && LEVELS[want].role === slot.meta.role && isUnlocked(state, want)) key = want;
      }
      taken[key] = true;
      const item = makeItem(state, day, key, slot.meta);
      item.slot = slotNo;
      items.push(item);
    });
    return items;
  }

  // ------------------------------------------------------------ fitting to the timeframe
  const REP_SECONDS = { ytw: 9, snow_angel: 6, superman: 4, back_ext: 4, bird_dog: 5, reverse_hyper: 3.5, wall_angel: 4, chin_row: 4.5,
    row_bent: 4, row_straight: 4, row_elev: 4, archer_row: 4.5, slider_curl: 4, nordic: 6 };
  function secondsPerRep(state, key) { return state.pace[key] || REP_SECONDS[key] || (isGym(key) ? 4 : 3.5); }
  function setSeconds(state, item) {
    const g = item.goal;
    switch (item.unit) {
      case "reps": return g * secondsPerRep(state, item.key) + 5;
      case "side": return g * 2 * secondsPerRep(state, item.key) * 0.9 + 5;
      case "sec": return g + 5;
      case "sec_side": return g * 2 + 10;
      default: return 30;
    }
  }
  function restAt(item, r) { return item.rest[0] + (item.rest[1] - item.rest[0]) * r; }
  // (in the gym, the next exercise takes longer to set up: dumbbells from the rack, a pulley moved, the bench set)
  const GYM_CHANGEOVER = 40;
  function changeover(next) { return next && next.gym ? GYM_CHANGEOVER : CHANGEOVER; }
  function workSeconds(state, items, r) {
    let t = 0;
    items.forEach(function (it, i) {
      const rest = restAt(it, r);
      t += setSeconds(state, it) * it.sets + rest * (it.sets - 1);
      if (i < items.length - 1) t += rest + changeover(items[i + 1]);
    });
    return t;
  }
  function lastIndexWhere(a, f) { for (let i = a.length - 1; i >= 0; i--) if (f(a[i])) return i; return -1; }

  function shrink(items) {
    let i = lastIndexWhere(items, function (it) { return !it.main && !it.keep; });
    if (i >= 0) { items.splice(i, 1); return true; }
    let most = null;
    items.forEach(function (it) { if (it.sets > 2 && (!most || it.sets > most.sets || (most.keep && !it.keep))) most = it; });
    if (most) { most.sets--; return true; }
    i = lastIndexWhere(items, function (it) { return !it.keep && it.sets > 1; });
    if (i >= 0) { items[i].sets--; return true; }
    i = lastIndexWhere(items, function (it) { return !it.keep; });
    if (i >= 0) {
      // (before the day's last lift goes, a posture move comes down to one set: a very short workout keeps both)
      const k = lastIndexWhere(items, function (it) { return it.keep && it.sets > 1; });
      if (k >= 0 && items.filter(function (it) { return !it.keep; }).length === 1) { items[k].sets--; return true; }
      items.splice(i, 1); return true;
    }
    i = lastIndexWhere(items, function (it) { return it.sets > 1; });
    if (i >= 0) { items[i].sets--; return true; }
    return false;
  }

  function fitToTime(state, day, items, budget, rng, easy, gym) {
    while (workSeconds(state, items, 0) > budget && shrink(items)) { /* keep shrinking */ }
    const tooTight = workSeconds(state, items, 0) > budget;
    let extras = 0;
    // (an easier day adds nothing back to fill the time: it finishes sooner)
    for (let guard = 0; guard < 60 && !easy; guard++) {
      const full = workSeconds(state, items, 1);
      if (full >= budget) break;
      let target = null;
      items.forEach(function (it) {
        if (it.sets < Math.min(4, it.planSets + 1) && (!target || it.sets < target.sets || (it.sets === target.sets && it.main && !target.main))) target = it;
      });
      if (target && full + setSeconds(state, target) + target.rest[1] <= budget) { target.sets++; continue; }
      if (extras < 2 && day.w < 50) {
        const taken = {};
        items.forEach(function (it) { taken[it.key] = true; });
        const roles = {}, pool = [], metaOf = {};
        if (gym) {
          // in the gym, more of the day's gym choices not in the workout (from slots open at the person's tier)
          (DAY_SLOTS[day.d] || []).forEach(function (s, n) {
            if (s.meta.fixed || !unlockedIn(state, s).length) return;
            (gymChoices(day.d, n) || []).forEach(function (k) { if (!taken[k] && !metaOf[k]) { metaOf[k] = s.meta; pool.push(k); } });
          });
        } else {
          (DAY_SLOTS[day.d] || []).forEach(function (s) { if (!s.meta.fixed) roles[s.meta.role] = s.meta; });
          Object.keys(roles).forEach(function (role) { poolFor(state, role, taken, day).forEach(function (k) { pool.push(k); }); });
        }
        if (pool.length) {
          const key = pool[Math.floor(rng() * pool.length)];
          const extra = gym ? gymItem(state, day, key, { g: metaOf[key].g, role: metaOf[key].role, main: false, keep: false }) : makeItem(state, day, key, { main: false, keep: false });
          const cost = setSeconds(state, extra) * extra.sets + extra.rest[1] * extra.sets + changeover(extra);
          if (full + cost <= budget) { items.push(extra); extras++; continue; }
        }
      }
      break;
    }
    const lowest = workSeconds(state, items, 0), highest = workSeconds(state, items, 1);
    const r = highest > lowest ? Math.max(0, Math.min(1, (budget - lowest) / (highest - lowest))) : 0.5;
    return { r: r, seconds: workSeconds(state, items, r), tooTight: tooTight };
  }

  function parseDose(f) {
    const ex = WB.exercises[f.key];
    const label = ex ? ex.name : f.key;
    const m = /^(\d+)s\/(side|leg)$/.exec(f.dose);
    if (m) return { key: f.key, label: label, unit: "sec_side", amount: +m[1], note: m[2] === "leg" ? "Each leg" : "Each side" };
    if (/^\d+$/.test(f.dose)) return { key: f.key, label: label, unit: "reps", amount: +f.dose };
    return { key: f.key, label: label, unit: "sec_side", amount: 20, note: "Gentle" };
  }
  function guideSeconds(g) {
    if (g.unit === "sec") return g.amount + 5;
    if (g.unit === "sec_side") return g.amount * 2 + 10;
    if (g.unit === "reps") return g.amount * 3.5 + 5;
    return 40;
  }
  /** About how long a list of guided moves takes, in whole minutes. */
  function guideMinutes(list) { return Math.max(1, Math.round(list.reduce(function (t, g) { return t + guideSeconds(g); }, 0) / 60)); }

  /** A day's workout. opts: warmup (false: none, a run came first), easy (the easier day), practice, mode ("gym": the
      person's gym, gym.js; anything else the bodyweight plan). */
  function buildWorkout(state, idx, minutes, opts) {
    opts = opts || {};
    const day = planDay(idx), rng = makeRng(seedOf(state, idx)), gym = opts.mode === "gym" && !opts.practice;
    const cool = day.finish.map(parseDose);
    const coolSec = cool.reduce(function (t, g) { return t + guideSeconds(g); }, 0);
    const out = { idx: idx, title: day.title, week: day.w, minutes: minutes, note: day.note, items: [], warmup: [], cool: cool,
      tests: [], restR: 0.5, estSeconds: coolSec, tooTight: false, maxedOut: false, mobilityOnly: day.mobilityOnly };
    if (gym) out.mode = "gym";
    if (day.mobilityOnly) return out;
    const gw = gym ? gymWarmup(minutes) : null;
    if (opts.warmup !== false) out.warmup = (gym ? gw.list : WARMUP_S).map(function (g) { return Object.assign({}, g); });
    const warmSec = out.warmup.length ? (gym ? gw.seconds : WARMUP_SECONDS) : 0;
    // (an easier day, chosen when tired: no checkpoint test; a tired max would say little, and the test waits. A gym
    // workout too: the tests are the bodyweight plan's, done in a bodyweight workout)
    if (!opts.practice && !opts.easy && !gym) out.tests = testsDue(state, day);
    if (gym && !opts.easy) out.testsWait = testsDue(state, day);
    let testSec = 0;
    out.tests.forEach(function (g) { TESTS[g].forEach(function () { testSec += 150; }); });
    const budget = minutes * 60 - warmSec - coolSec - testSec;
    const items = pickExercises(state, day, rng, gym ? "gym" : null);
    // an easier day (the person said they are tired): each goal a step lower and one set fewer, and like a cutback
    // week's goals they do not raise anything (eased), so the next normal day picks up where the goals were
    if (opts.easy) {
      items.forEach(function (it) {
        it.goal = Math.max(it.lo, Math.min(it.goal, it.baseGoal - stepOf(it.unit)));
        it.sets = it.planSets = Math.max(1, it.sets - 1);
        it.eased = true; it.easyDay = true;
      });
      out.easy = true;
    }
    const fit = fitToTime(state, day, items, budget, rng, !!opts.easy, gym);
    out.items = items;
    out.restR = fit.r;
    out.tooTight = fit.tooTight;
    out.estSeconds = warmSec + coolSec + testSec + fit.seconds;
    out.maxedOut = !opts.easy && out.estSeconds < minutes * 60 - 120;
    return out;
  }

  // ------------------------------------------------------------ finishing a workout
  function markPart(state, idx, part, rec, today) {
    const dn = state.done[idx] = state.done[idx] || {};
    dn[part] = rec;
    if (isComplete(state, idx) && !dn.date) {
      // a day is done on the later of its parts' days (a run can be logged afterwards, on the day it was run)
      const when = [dn.run && dn.run.date, dn.strength && dn.strength.date, today].filter(Boolean).sort().pop();
      dn.date = when;
      const day = planDay(idx);
      const first = (day.w - 1) * 7;
      let weekDone = true;
      for (let i = first; i < first + 6; i++) if (!isComplete(state, i)) weekDone = false;
      if (weekDone) {
        addEvent(state, when, { type: "week", w: day.w });
        const ph = WB.phases.filter(function (p) { return p.b === day.w; })[0];
        if (ph) addEvent(state, when, { type: "phase", name: ph.name });
      }
      return true;
    }
    return false;
  }

  function roundFive(n) { return Math.floor(n / 5) * 5; }

  /** Learns the person's pace from sets they counted themselves (not to the app's count). */
  function learnPace(state, item, logs) {
    logs.forEach(function (l) {
      if ((item.unit === "reps" || item.unit === "side") && l.ms && l.actual && !l.paced) {
        const rate = l.ms / 1000 / l.actual / (item.unit === "side" ? 2 : 1);
        if (rate >= 1.5 && rate <= 15) {
          const was = state.pace[item.key];
          state.pace[item.key] = was ? was * 0.7 + rate * 0.3 : rate;
        }
      }
    });
  }
  /** A gym exercise's sets: its record (the weight with it, and each set's weight where one differed) and its goal and
      weight for next time, by double progression. A weight the person changed on the day is theirs from then on, the
      reps goal starting from what they did at it. */
  function applyGymGoal(state, item, report) {
    const g = GYM_EX[item.key], logs = (item.logs || []).filter(Boolean), planned = item.sets;
    const rec = { key: item.key, name: item.name, goal: item.goal, unit: item.unit, gym: true, group: item.group, load: item.load, sets: [] };
    if (item.weight != null) rec.weight = item.weight;
    const cur = gymOf(state, item.key);
    if (item.skipped || !logs.length) {
      rec.result = "skipped";
      if (!item.skipped) rec.notDone = true;
      rec.next = cur.reps;
      if (cur.w != null) rec.nextWeight = cur.w;
      report.push(rec);
      return;
    }
    const actuals = logs.map(function (l) { return l.actual; });
    const ws = logs.map(function (l) { return l.w != null ? l.w : item.weight; });
    const used = ws[ws.length - 1];
    rec.sets = actuals;
    if (used != null) rec.weight = used;
    if (item.weight != null && ws.some(function (w) { return w !== used; })) rec.ws = ws;
    const allDone = logs.length >= planned;
    const allMet = allDone && actuals.every(function (a) { return a >= item.goal; });
    rec.result = allMet ? "met" : "short";
    rec.topped = false;
    if (!allDone) rec.planned = planned;
    const base = item.baseGoal, baseW = item.baseWeight != null ? item.baseWeight : null, step = stepOf(g.unit);
    const next = { reps: cur.reps, w: cur.w, top: cur.top };
    if (item.weight != null && used !== item.weight) {
      const at = actuals.filter(function (a, i) { return ws[i] === used; });
      next.w = gymWeight(state, g.load, used);
      next.reps = Math.max(g.lo, Math.min(g.hi, Math.min.apply(null, at)));
      next.top = false;
      rec.chose = true;
    } else if (allMet && !item.eased) {
      const low = Math.min.apply(null, actuals);
      if (low >= g.hi) {
        const up = baseW != null ? gymWeight(state, g.load, baseW + weightStep(state, g.load)) : null;
        if (up != null && up > baseW && !(g.max && up > g.max)) { next.w = up; next.reps = g.lo; next.top = false; rec.heavier = true; }
        else { next.reps = g.hi; next.top = true; rec.topped = true; }     // body weight, or the heaviest there is
      } else {
        let n = base + step;
        if (low >= base + 2 * step) n = isSec(g.unit) ? roundFive(low) : low;
        next.reps = Math.min(g.hi, n);
      }
    }
    state.gym = state.gym || {};
    const keep = { reps: next.reps };
    if (next.w != null) keep.w = next.w;
    if (next.top) keep.top = true;
    state.gym[item.key] = keep;
    rec.next = next.reps;
    if (next.w != null) rec.nextWeight = next.w;
    learnPace(state, item, logs);
    report.push(rec);
  }

  function applyGoal(state, item, report) {
    if (item.gym && isGym(item.key)) { applyGymGoal(state, item, report); return; }
    const logs = (item.logs || []).filter(Boolean);
    const planned = item.sets;
    if (item.skipped || !logs.length) {
      // skipped by the person, or not reached in a workout finished early (notDone): both repeat their goal next time
      const rec0 = { key: item.key, name: item.name, result: "skipped", goal: item.goal, unit: item.unit, next: goalOf(state, item.key), sets: [] };
      if (!item.skipped) rec0.notDone = true;
      report.push(rec0);
      return;
    }
    const actuals = logs.map(function (l) { return l.actual; });
    const allDone = logs.length >= planned;
    const allMet = allDone && actuals.every(function (a) { return a >= item.goal; });
    const rec = { key: item.key, name: item.name, goal: item.goal, unit: item.unit, sets: actuals, result: allMet ? "met" : "short", topped: false };
    if (!allDone) rec.planned = planned;   // finished early: how many sets there were to do
    const step = stepOf(item.unit), base = item.baseGoal;
    if (allMet && !item.eased) {
      const low = Math.min.apply(null, actuals);
      if (low >= item.hi) { state.goals[item.key] = item.hi; state.topped[item.key] = true; rec.topped = true; }
      else {
        let next = base + step;
        if (low >= base + 2 * step) next = isSec(item.unit) ? roundFive(low) : low;
        state.goals[item.key] = Math.min(item.hi, next);
      }
    }
    // (a set done to the app's count says nothing about the person's own pace)
    learnPace(state, item, logs);
    rec.next = goalOf(state, item.key);
    report.push(rec);
  }

  function finishWorkout(state, session, extra, today) {
    extra = extra || {};
    const items = [];
    if (session.practice) {
      session.items.forEach(function (it) { items.push({ key: it.key, name: it.name, goal: it.goal, unit: it.unit, sets: (it.logs || []).filter(Boolean).map(function (l) { return l.actual; }), result: "practice", next: it.goal }); });
      return { items: items, practice: true, newlyEarned: [], dayComplete: false };
    }
    const before = {};
    GROUP_ORDER.forEach(function (g) { before[g] = groupStatus(state, g).earned; });
    // what this workout changes, kept with it until the next one so it can be taken back (undoLastWorkout)
    const undo = { goals: {}, topped: {}, pace: {} }, was = function (v) { return v != null ? v : null; };
    session.items.forEach(function (it) {
      undo.goals[it.key] = was(state.goals[it.key]); undo.topped[it.key] = was(state.topped[it.key]); undo.pace[it.key] = was(state.pace[it.key]);
      if (it.gym) { undo.gym = undo.gym || {}; undo.gym[it.key] = state.gym && state.gym[it.key] ? Object.assign({}, state.gym[it.key]) : null; }
    });
    session.items.forEach(function (it) { applyGoal(state, it, items); });
    if (session.kind === "workout") {
      // (the gym's workouts keep their own list of recent picks, so a week in the gym doesn't change the bodyweight ones')
      const gym = session.mode === "gym", pk = (gym ? "g" : "") + planDay(session.idx).d;
      undo.picks = was(state.lastPicks[pk]);
      state.lastPicks[pk] = session.items.map(function (it) { return it.key; });
      state.history.forEach(function (h) { delete h.undo; });
      state.history.push({ idx: session.idx, date: today, minutes: session.minutes, effort: extra.effort || null, activeSec: extra.activeSec || null, items: items, undo: undo, plan: state.planId || 1 });
      if (gym) state.history[state.history.length - 1].mode = "gym";
      if (session.feel) state.history[state.history.length - 1].feel = session.feel;
      if (extra.note) state.history[state.history.length - 1].note = String(extra.note).slice(0, 500);
      const met = items.filter(function (i) { return i.result === "met"; }).length;
      var dayComplete = markPart(state, session.idx, "strength", { date: today, effort: extra.effort || null, met: met, total: items.length }, today);
    }
    const newlyEarned = GROUP_ORDER.filter(function (g) { return !before[g] && groupStatus(state, g).earned; });
    return { items: items, practice: false, newlyEarned: newlyEarned, dayComplete: !!dayComplete };
  }

  // ------------------------------------------------------------ runs
  function evaluateRun(state, day, log) {
    const run = day.run, out = { verdict: "recorded", pct: null, target: "", line: "" };
    const previous = state.runs.filter(function (r) { return r.durationSec && r.distanceMi; }).pop();
    if (log.paceSec && previous && previous.paceSec) {
      const diff = Math.round(previous.paceSec - log.paceSec);
      if (Math.abs(diff) >= 5) out.line = fmtClock(Math.abs(diff)) + "/mi " + (diff > 0 ? "faster" : "slower") + " than your last run.";
    }
    if (run.test) {
      out.target = "Mile test";
      const past = state.runs.filter(function (r) { return r.test && r.durationSec; }).pop();
      if (past && log.durationSec) {
        const d = past.durationSec - log.durationSec;
        out.line = fmtClock(Math.abs(d)) + (d >= 0 ? " faster" : " slower") + " than your last mile test (" + fmtClock(past.durationSec) + ").";
      } else if (!past) out.line = "First mile test recorded. Later ones are compared with it.";
      return out;
    }
    if (run.race) { out.target = "26.2 mi"; out.line = "You did it."; return out; }
    if (run.miles != null) {
      out.target = run.miles + " mi";
      if (log.distanceMi != null) { out.pct = log.distanceMi / run.miles; }
    } else if (run.minutes != null) {
      out.target = run.minutes + " min";
      if (log.durationSec != null) { out.pct = log.durationSec / 60 / run.minutes; }
    }
    if (out.pct != null) out.verdict = out.pct >= 0.9 ? "met" : "short";
    return out;
  }
  function completeRun(state, idx, log, today) {
    const day = planDay(idx);
    const ev = evaluateRun(state, day, log);
    const rec = Object.assign({ idx: idx, date: today, week: day.w, title: day.run.title, test: !!day.run.test, race: !!day.run.race }, log,
      { verdict: ev.verdict, pct: ev.pct, target: ev.target, plan: state.planId || 1 });
    state.runs.push(rec);
    const dayComplete = markPart(state, idx, "run", { date: today, verdict: ev.verdict }, today);
    return { run: rec, evaluation: ev, dayComplete: dayComplete };
  }
  /** A goal the person sets themself (clearly too easy or too hard, or eased after a niggle): rounded to the exercise's
      step and kept within its range. Below the top it is no longer "topped" (the top is not being met), so a test it
      had earned waits until it is met again; at the top it still has to be met to count. Kept as an event of the day.
      Returns the goal now. */
  function setGoal(state, key, value, today) {
    const lv = LEVELS[key];
    if (!lv || !isFinite(value)) return null;
    const step = stepOf(lv.unit), from = goalOf(state, key);
    const v = Math.max(lv.lo, Math.min(lv.hi, Math.round(value / step) * step));
    if (v === from) return v;
    state.goals[key] = v;
    if (v < lv.hi) delete state.topped[key];
    addEvent(state, today, { type: "goal", key: key, from: from, to: v });
    return v;
  }

  // ---- mistakes put right
  /** A part of a day taken back (a workout undone, a run deleted): the day waits again, and the week's "complete" (and
      its phase's) go when the week no longer is. */
  function unmarkPart(state, idx, part) {
    const dn = state.done[idx];
    if (!dn || !dn[part]) return;
    const was = isComplete(state, idx), day = planDay(idx);
    delete dn[part];
    if (!dn.run && !dn.strength) delete state.done[idx];
    else delete dn.date;
    if (was) {
      const ph = WB.phases.filter(function (p) { return p.b === day.w; })[0];
      state.events = state.events.filter(function (e) { return !(e.type === "week" && e.w === day.w) && !(ph && e.type === "phase" && e.name === ph.name); });
    }
  }
  /** Takes back the latest workout (saved by mistake, or with numbers wrong): its record goes, the day's strength part
      waits again, and the goals, paces and picks it changed go back to what they were. Only the latest, and only one
      saved with its undo note (older versions kept none): otherwise null. Returns the record taken off. */
  function undoLastWorkout(state) {
    const h = state.history[state.history.length - 1];
    if (!h || !h.undo) return null;
    const u = h.undo, put = function (map, from) { Object.keys(from).forEach(function (k) { if (from[k] == null) delete map[k]; else map[k] = from[k]; }); };
    put(state.goals, u.goals); put(state.topped, u.topped); put(state.pace, u.pace);
    if (u.gym) { state.gym = state.gym || {}; put(state.gym, u.gym); }
    if (h.idx != null) {
      const d = (h.mode === "gym" ? "g" : "") + planDay(h.idx).d;
      if (u.picks == null) delete state.lastPicks[d]; else state.lastPicks[d] = u.picks;
      unmarkPart(state, h.idx, "strength");
    }
    state.history.pop();
    return h;
  }
  /** Whether a run is the one its plan day counts as done (a run of this plan, not of one restarted since). */
  function runCounts(state, r) { const dn = state.done[r.idx]; return samePlan(state, r) && !!dn && !!dn.run && dn.run.date === r.date; }
  /** The run at position `at` in the records put right afterwards (a typo, a misread screenshot, the wrong day): its
      numbers, effort, note and day, judged again against its plan day's target. The day it can move to is the caller's
      to keep in order. */
  function editRun(state, at, log, date) {
    const r = state.runs[at];
    if (!r || r.idx == null) return null;
    const idx = r.idx, counts = runCounts(state, r);
    const ev = evaluateRun(state, planDay(idx), log);
    ["distanceMi", "durationSec", "paceSec", "effort", "note"].forEach(function (k) { if (log[k] == null || log[k] === "") delete r[k]; else r[k] = log[k]; });
    r.date = date; r.verdict = ev.verdict; r.pct = ev.pct; r.target = ev.target;
    const dn = state.done[idx];
    if (counts && dn && dn.run) {
      dn.run.date = date; dn.run.verdict = ev.verdict;
      if (dn.date) dn.date = [dn.run.date, dn.strength && dn.strength.date].filter(Boolean).sort().pop();
    }
    return r;
  }
  /** The run at position `at` deleted: its record goes, and if its plan day counted it, that day's run waits again.
      Returns the record (its screenshot is the caller's to delete), or null. */
  function deleteRun(state, at) {
    const r = state.runs[at];
    if (!r) return null;
    const counts = r.idx != null && runCounts(state, r);
    state.runs.splice(at, 1);
    if (counts) unmarkPart(state, r.idx, "run");
    return r;
  }

  // ---- the person's own running
  /** What kind of run a planned run is: "walkrun", "test", "easy", "long", "extended", "hills", "intervals", "tempo",
      "half", "marathon" (marathon-pace work) or "race". */
  function runKind(run) {
    if (!run) return null;
    if (run.test) return "test";
    if (run.race) return "race";
    const tag = String(run.short || "").split(" ")[0];
    return { "R/W": "walkrun", RUN: "easy", EASY: "easy", SHAKE: "easy", LONG: "long", "MED-LONG": "extended", HILLS: "hills", INTV: "intervals",
      TEMPO: "tempo", HALF: "half", MP: "marathon" }[tag] || "easy";
  }
  /** A marathon goal typed as hours and minutes ("4:30", "4:30:00", "4"): seconds, or null if it is not a time between
      2 and 8 hours. */
  function parseGoal(text) {
    const m = /^\s*(\d{1,2})(?::(\d{1,2}))?(?::(\d{1,2}))?\s*$/.exec(String(text == null ? "" : text));
    if (!m) return null;
    const mins = +(m[2] || 0), secs = +(m[3] || 0);
    if (mins > 59 || secs > 59) return null;
    const total = +m[1] * 3600 + mins * 60 + secs;
    return total >= 2 * 3600 && total <= 8 * 3600 ? total : null;
  }
  /** What the records say about the person's running. Nothing here is a prescription: every figure is their own.
      tests   mile tests in order: [{date, week, sec}]
      easy    {sec, n}: the middle pace (seconds a mile) of their latest easy outings (up to 5), once there are two
      goal    {sec, pace}: their marathon goal time and the pace it means, if they set one
      next    the next mile test in the plan from day `from` on: {idx, week, date}, or null */
  function runFacts(state, from) {
    const kind = function (r) { return r.idx == null ? null : runKind(planDay(r.idx).run); };
    // a run in the heat counts as the time it would have taken on a cool day (heatAdjust)
    const tests = state.runs.filter(function (r) { return r.test && r.durationSec; })
      .map(function (r) { return { date: r.date, week: r.week, sec: cooled(r.durationSec, r.heat), ran: r.durationSec, hot: r.heat || null }; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    const EASY = { easy: 1, long: 1, walkrun: 1 };      // not the extended runs: they have a faster stretch in the middle
    const paces = state.runs.filter(function (r) { return r.paceSec && r.distanceMi && EASY[kind(r)]; }).slice(-5)
      .map(function (r) { return cooled(r.paceSec, r.heat); }).sort(function (a, b) { return a - b; });
    const mid = paces.length % 2 ? paces[(paces.length - 1) / 2] : (paces[paces.length / 2 - 1] + paces[paces.length / 2]) / 2;
    const goalSec = state.settings && state.settings.goalSec;
    let next = null;
    for (let i = Math.max(0, from || 0); i < TOTAL_DAYS && !next; i++) {
      const d = planDay(i);
      if (d.run && d.run.test && !(state.done && state.done[i] && state.done[i].run)) next = { idx: i, week: d.w, date: d.date };
    }
    return { tests: tests, easy: paces.length >= 2 ? { sec: Math.round(mid), n: paces.length } : null,
      goal: goalSec ? { sec: goalSec, pace: Math.round(goalSec / 26.2188) } : null, next: next };
  }
  // ------------------------------------------------------------ running in the heat
  // A runners' rule of thumb: add the temperature and the dew point (°F) and slow every pace by the share the sum calls
  // for: 100 or less none, 120 about 1%, 150 about 4.5%, 170 about 8%; over 180, hard running is better left for a
  // cooler time. Without a dew point, a middling one (20 °F below the temperature) is taken.
  const HEAT_STEPS = [[100, 0], [110, 0.5], [120, 1], [130, 2], [140, 3], [150, 4.5], [160, 6], [170, 8], [180, 10]];
  function heatAdjust(tempF, dewF) {
    if (typeof tempF !== "number" || !isFinite(tempF)) return null;
    const guessed = typeof dewF !== "number" || !isFinite(dewF), dew = guessed ? tempF - 20 : Math.min(dewF, tempF), sum = Math.round(tempF + dew);
    let pct = sum >= 180 ? 10 : 0;
    for (let i = 1; i < HEAT_STEPS.length && sum < 180; i++) {
      const a = HEAT_STEPS[i - 1], b = HEAT_STEPS[i];
      if (sum <= b[0]) { pct = sum <= a[0] ? a[1] : a[1] + (b[1] - a[1]) * (sum - a[0]) / (b[0] - a[0]); break; }
    }
    return { sum: sum, pct: Math.round(pct * 10) / 10, dewGuessed: guessed, tooHot: sum > 180 };
  }
  /** Seconds run in the heat (pct slower, kept with the run) as they would have been on a cool day. */
  function cooled(sec, pct) { return pct ? Math.round(sec / (1 + pct / 100)) : sec; }

  // ------------------------------------------------------------ running shoes
  // The miles on the pair in use: what it had on it when the person entered it, plus every run since. Most running shoes
  // last 300 to 500 miles, so the app suggests a look at a limit (400 unless changed). The plan runs about 820 miles, so
  // a pair or two will wear out on the way.
  const SHOE_LIMIT = 400;
  function shoeMiles(state) {
    const sh = state.shoes || {};
    let skip = +sh.skip || 0;     // runs already logged on the day a new pair began were run in the old one
    const runs = state.runs.filter(function (r) {
      if (!r.distanceMi || (sh.since && r.date < sh.since)) return false;
      if (r.date === sh.since && skip > 0) { skip--; return false; }
      return true;
    });
    const miles = Math.round(((+sh.before || 0) + runs.reduce(function (t, r) { return t + r.distanceMi; }, 0)) * 10) / 10;
    return { miles: miles, since: sh.since || null, before: +sh.before || 0, name: sh.name || "", limit: +sh.limit || SHOE_LIMIT, runs: runs.length };
  }
  /** A new pair from today; the old one is kept in the list of past pairs with its miles. */
  function newShoes(state, today, name) {
    const cur = shoeMiles(state);
    if (cur.miles > 0) {
      const first = state.runs.filter(function (r) { return r.distanceMi; }).map(function (r) { return r.date; }).sort()[0];
      (state.shoesPast = state.shoesPast || []).push({ name: cur.name, since: cur.since || first || today, until: today, miles: cur.miles });
    }
    state.shoes = { since: today, before: 0, name: name || "", limit: cur.limit, skip: state.runs.filter(function (r) { return r.date === today && r.distanceMi; }).length };
  }
  /** The plan's miles from day a to day b, both included. */
  function plannedMiles(a, b) {
    let m = 0;
    for (let i = Math.max(0, a); i <= Math.min(b, TOTAL_DAYS - 1); i++) { const d = planDay(i); if (d.run && d.run.miles) m += d.run.miles; }
    return Math.round(m * 10) / 10;
  }

  // ------------------------------------------------------------ personal records
  /** The person's bests, each with its date: the best set of every exercise done (most reps, or the longest hold), each
      checkpoint test's best (the wall test's smallest gap, from every wall measurement), and running's: the fastest mile
      test, the fastest run of 3 miles or more, the longest run by distance and by time, the most miles in a plan week,
      the half-marathon trial and the marathon. */
  function personalRecords(state) {
    const better = function (a, b, lower) { return !b || (lower ? a < b : a > b); };
    const sets = {};
    state.history.forEach(function (h) {
      h.items.forEach(function (it) {
        const b = bestSet(it);
        if (b && (!sets[it.key] || b.score > sets[it.key].score)) {
          sets[it.key] = { key: it.key, name: it.name, unit: it.unit, best: b.n, score: b.score, date: h.date, group: LEVELS[it.key] ? LEVELS[it.key].group : it.group || null };
          if (b.w != null) { sets[it.key].weight = b.w; sets[it.key].load = it.load || null; }
          if (it.gym) sets[it.key].gym = true;
        }
      });
    });
    const tests = [];
    GROUP_ORDER.forEach(function (g) {
      TESTS[g].forEach(function (test) {
        let best = null;
        const lower = test.type === "measure";
        const seen = test.id === "wall" ? (state.wall || []).map(function (x) { return { v: x.cm, date: x.date }; })
          : state.tests.filter(function (t) { return t.results && t.results[test.id] != null; }).map(function (t) { return { v: t.results[test.id], date: t.date }; });
        seen.forEach(function (x) { if (better(x.v, best && best.value, lower)) best = { value: x.v, date: x.date }; });
        if (best) tests.push({ id: test.id, group: g, label: test.label, unit: test.unit, lower: lower, value: best.value, date: best.date });
      });
    });
    const run = {};
    const keep = function (name, r, v, lower) { if (v && better(v, run[name] && run[name].value, lower)) run[name] = { value: v, date: r.date, week: r.week }; };
    const weeks = {};
    state.runs.forEach(function (r) {
      const kind = r.idx != null ? runKind(planDay(r.idx).run) : null;
      if (r.test) keep("mile", r, r.durationSec, true);
      else {
        if (r.distanceMi >= 3 && r.paceSec) keep("pace3", r, r.paceSec, true);
        keep("time", r, r.durationSec, false);
      }
      keep("distance", r, r.distanceMi, false);
      if (kind === "half") keep("half", r, r.durationSec, true);
      if (kind === "race") keep("marathon", r, r.durationSec, true);
      if (r.week && r.distanceMi) weeks[r.week] = (weeks[r.week] || 0) + r.distanceMi;
    });
    Object.keys(weeks).forEach(function (w) {
      const v = Math.round(weeks[w] * 10) / 10;
      if (better(v, run.week && run.week.value, false)) run.week = { value: v, week: +w };
    });
    return { sets: Object.keys(sets).map(function (k) { return sets[k]; }), tests: tests, run: run };
  }

  // Race times, predicted with Riegel's formula, T2 = T1 x (D2 / D1)^1.06, from the half-marathon trial (week 31) once it
  // is run, else the latest mile test. The formula assumes training for the longer race; first marathons tend to come
  // out slower, the more so from a short test, so the marathon is a range: exponents 1.06 to 1.10 from the mile, 1.06 to
  // 1.15 from the half.
  const RACES = [["5K", 3.10686], ["10K", 6.21371], ["Half marathon", 13.1094], ["Marathon", 26.2188]];
  function predictRaces(state) {
    // the half-marathon trial counts only when it was (about) the whole distance: one cut short, or logged with a slip,
    // would read as a half run at that pace and promise far too fast a marathon; then the mile test speaks
    const half = state.runs.filter(function (r) { return r.idx != null && runKind(planDay(r.idx).run) === "half" && r.durationSec && (r.distanceMi == null || r.distanceMi > 12.5); }).pop();
    const tests = runFacts(state, 0).tests, mile = tests[tests.length - 1];
    if (!half && !mile) return null;
    const src = half ? { from: "half", date: half.date, week: half.week, sec: cooled(half.durationSec, half.heat), ran: half.durationSec, hot: half.heat || null, miles: half.distanceMi && half.distanceMi > 12.5 && half.distanceMi < 14 ? half.distanceMi : 13.1094 }
      : { from: "mile", date: mile.date, week: mile.week, sec: mile.sec, ran: mile.ran, hot: mile.hot, miles: 1 };
    const slow = half ? 1.15 : 1.10;
    src.races = RACES.map(function (r) {
      const out = { name: r[0], miles: r[1], sec: Math.round(src.sec * Math.pow(r[1] / src.miles, 1.06)) };
      if (r[0] === "Marathon") out.slow = Math.round(src.sec * Math.pow(r[1] / src.miles, slow));
      return out;
    });
    return src;
  }
  /** A race-day plan for a marathon target time, in the workbook's words ("start slower than you think ... run the
      first half with your head, the second with your heart"): the first 3 miles 15 s a mile slower than the target
      pace, the rest at the pace that still makes the target; clock times at the usual markers; and carbs every 40
      minutes (the workbook says every 30 to 45, as practised), each with the mile it falls near. */
  function racePlan(targetSec) {
    const MI = 26.2188, pace = targetSec / MI, start = pace + 15, rest = (targetSec - 3 * start) / (MI - 3);
    const at = function (m) { return Math.round(m <= 3 ? m * start : 3 * start + (m - 3) * rest); };
    const mileAt = function (sec) { return sec <= 3 * start ? sec / start : 3 + (sec - 3 * start) / rest; };
    const splits = [[3, "Mile 3"], [5, "Mile 5"], [10, "Mile 10"], [MI / 2, "Halfway"], [15, "Mile 15"], [20, "Mile 20"], [MI, "Finish"]].map(function (x) {
      return { mi: x[0], label: x[1], at: at(x[0]) };
    });
    const fuel = [];
    for (let s = 40 * 60; s < targetSec - 15 * 60; s += 40 * 60) fuel.push({ at: s, mi: Math.round(mileAt(s) * 10) / 10 });
    return { target: targetSec, pace: Math.round(pace), start: Math.round(start), rest: Math.round(rest), splits: splits, fuel: fuel };
  }
  function fmtClock(sec) {
    sec = Math.max(0, Math.round(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
  }

  /** A saved exercise left part-way: every set done met its goal, but not all its sets were done (a workout finished
      early). It counts as short for the goal (the goal repeats), but did not fall short. */
  function partDone(it) {
    return !!it && it.result === "short" && !!it.planned && it.sets.length > 0 && it.sets.length < it.planned &&
      it.sets.every(function (v) { return v >= it.goal; });
  }
  function weekSummary(state, w) {
    let done = 0, total = 0;
    const first = (w - 1) * 7;
    for (let i = first; i < first + 6; i++) { total++; if (isComplete(state, i)) done++; }
    const runs = state.runs.filter(function (r) { return r.week === w && samePlan(state, r); });
    const miles = runs.reduce(function (t, r) { return t + (r.distanceMi || 0); }, 0);
    const longest = runs.reduce(function (t, r) { return Math.max(t, r.distanceMi || 0); }, 0);
    let shorts = 0, gym = 0;
    const felt = [];   // "How hard was it?", 1 to 10, where the person answered it
    state.history.forEach(function (h) {
      if (h.idx == null || Math.floor(h.idx / 7) + 1 !== w || !samePlan(state, h)) return;
      h.items.forEach(function (it) { if (it.result === "short" && !partDone(it)) shorts++; });
      if (h.effort) felt.push(h.effort);
      if (h.mode === "gym") gym++;
    });
    runs.forEach(function (r) { if (r.effort) felt.push(r.effort); });
    const effort = felt.length ? Math.round(felt.reduce(function (t, v) { return t + v; }, 0) / felt.length * 10) / 10 : null;
    return { w: w, done: done, total: total, miles: miles, longest: longest, shorts: shorts, planned: WB.weeks[w - 1].miles, effort: effort, rated: felt.length, gym: gym };
  }

  // ------------------------------------------------------------ training load
  // How much training: each workout's or run's minutes times how hard it felt (the person's own 1 to 10, "How hard was
  // it?"; a 5 where there is no answer). This is the session-effort measure coaches use. What matters is the change: far
  // more in the last 7 days than in a usual week of the 3 weeks before is when aches and injuries tend to start (catching
  // up on missed days, or coming back after a break). Following the plan as written, a week is 0.76 to 1.31 times the
  // usual (cutback weeks are the low ones, race week the high one).
  const LOAD_EFFORT = 5;
  function sessionLoads(state) {
    const out = [];
    state.history.forEach(function (h) {
      if (!h.date) return;
      const min = h.activeSec ? h.activeSec / 60 : h.minutes || 30;
      out.push({ date: h.date, kind: "strength", min: min, effort: h.effort || null, load: min * (h.effort || LOAD_EFFORT) });
    });
    state.runs.forEach(function (r) {
      if (!r.date) return;
      const min = r.durationSec ? r.durationSec / 60 : r.distanceMi ? r.distanceMi * (r.paceSec ? r.paceSec / 60 : 12) : 30;
      out.push({ date: r.date, kind: "run", min: min, effort: r.effort || null, load: min * (r.effort || LOAD_EFFORT) });
    });
    return out;
  }
  function loadIn(loads, from, to) { return loads.reduce(function (t, x) { return x.date >= from && x.date <= to ? t + x.load : t; }, 0); }
  /** The last 7 days (to day t) against a usual week, the average of the 3 weeks before: { week, usual, ratio, level }.
      level: "none" (nothing yet), "baseline" (under 4 weeks of training to compare with; daysLeft), "break" (little
      or nothing in the 3 weeks before), "low" (under 0.8), "steady", "high" (over 1.3) or "jump" (over 1.5). */
  function trainingLoad(state, t) {
    const loads = sessionLoads(state);
    const week = loadIn(loads, addDays(t, -6), t), usual = loadIn(loads, addDays(t, -27), addDays(t, -7)) / 3;
    const first = loads.reduce(function (m, x) { return x.date <= t && (!m || x.date < m) ? x.date : m; }, null);
    const out = { week: Math.round(week), usual: Math.round(usual), ratio: null, level: "none", rated: loads.filter(function (x) { return x.effort && x.date >= addDays(t, -6) && x.date <= t; }).length,
      sessions: loads.filter(function (x) { return x.date >= addDays(t, -6) && x.date <= t; }).length };
    if (!first) return out;
    const days = daysBetween(first, t);
    if (days < 27) { out.level = "baseline"; out.daysLeft = 27 - days; return out; }
    if (usual < 30) { out.level = week > 0 ? "break" : "none"; return out; }
    out.ratio = Math.round(week / usual * 100) / 100;
    out.level = out.ratio > 1.5 ? "jump" : out.ratio > 1.3 ? "high" : out.ratio < 0.8 ? "low" : "steady";
    return out;
  }
  /** Back after a break: two weeks or more with no workout or run, and today is the first day back or within a week
      of it. (A plan with only Sundays off never has such a gap; the start of the plan is not a return.) */
  function backAfterBreak(state, t) {
    const dates = sessionLoads(state).map(function (x) { return x.date; }).filter(function (d) { return d < t; }).sort();
    if (!dates.length) return false;
    if (daysBetween(dates[dates.length - 1], t) >= 14) return true;
    for (let i = dates.length - 1; i > 0 && daysBetween(dates[i], t) <= 7; i--) {
      if (daysBetween(dates[i - 1], dates[i]) >= 14) return true;
    }
    return false;
  }
  /** Each plan week's load (Monday to Sunday), weeks a to b: [{ w, load, sessions }]. */
  function weeklyLoads(state, a, b) {
    const loads = sessionLoads(state), out = [];
    for (let w = a; w <= b; w++) {
      const from = addDays(WB.start, (w - 1) * 7), to = addDays(from, 6);
      out.push({ w: w, load: Math.round(loadIn(loads, from, to)), sessions: loads.filter(function (x) { return x.date >= from && x.date <= to; }).length });
    }
    return out;
  }

  /** The bests of plan week w, for Sunday's review: each exercise whose best set beat every set in the weeks before,
      and running's longest run, fastest mile and most miles in a week when they beat the weeks before. A first time is
      not a best (there is nothing to beat). [{ name, text }] */
  function weekBests(state, w) {
    const weekOf = function (idx) { return Math.floor(idx / 7) + 1; }, before = {}, inWeek = {}, out = [];
    state.history.forEach(function (h) {
      if (h.idx == null || !samePlan(state, h)) return;
      const hw = weekOf(h.idx);
      h.items.forEach(function (it) {
        const b = bestSet(it);
        if (!b) return;
        if (hw < w) before[it.key] = Math.max(before[it.key] || 0, b.score);
        else if (hw === w && (!inWeek[it.key] || b.score > inWeek[it.key].v)) inWeek[it.key] = { v: b.score, name: it.name, text: b.text };
      });
    });
    Object.keys(inWeek).forEach(function (k) { if (before[k] != null && inWeek[k].v > before[k]) out.push({ name: inWeek[k].name, text: inWeek[k].text }); });
    const runsIn = state.runs.filter(function (r) { return r.week === w; }), runsBefore = state.runs.filter(function (r) { return r.week && r.week < w; });
    const longest = function (rs) { return rs.reduce(function (m, r) { return Math.max(m, r.distanceMi || 0); }, 0); };
    const mile = function (rs) { return rs.reduce(function (m, r) { return r.test && r.durationSec ? Math.min(m, r.durationSec) : m; }, Infinity); };
    const miles = {};
    state.runs.forEach(function (r) { if (r.week && r.distanceMi) miles[r.week] = (miles[r.week] || 0) + r.distanceMi; });
    const most = Object.keys(miles).filter(function (k) { return +k < w; }).reduce(function (m, k) { return Math.max(m, miles[k]); }, 0);
    if (runsBefore.length && longest(runsIn) > longest(runsBefore) && longest(runsIn) > 1) out.push({ name: "Longest run", text: (Math.round(longest(runsIn) * 10) / 10) + " mi" });
    if (mile(runsBefore) < Infinity && mile(runsIn) < mile(runsBefore)) out.push({ name: "Fastest mile", text: fmtClock(mile(runsIn)) });
    if (most > 0 && (miles[w] || 0) > most) out.push({ name: "Most miles in a week", text: (Math.round(miles[w] * 10) / 10) + " mi" });
    return out;
  }

  function fmtDose(n, unit) {
    return { reps: n + " reps", side: n + " / side", sec: n + " s", sec_side: n + " s / side" }[unit] || String(n);
  }
  /** A weight in words: "25 lb" (each hand where a dumbbell is held in each). */
  function fmtWeight(w, load) { return w == null ? "" : w + " lb" + (load === "db2" ? " each" : ""); }
  /** The best set of a saved exercise: { n, w, score, text } (with a weight, the heaviest first and then the most at it),
      or null if no set was done. */
  function bestSet(it) {
    const sets = it.sets || [];
    if (it.gym && it.weight != null) {
      const ws = it.ws || sets.map(function () { return it.weight; });
      let b = null;
      sets.forEach(function (v, i) { if (v > 0 && ws[i] != null && (!b || ws[i] * 1000 + v > b.score)) b = { n: v, w: ws[i], score: ws[i] * 1000 + v }; });
      if (b) b.text = fmtDose(b.n, it.unit) + " at " + fmtWeight(b.w, it.load);
      return b;
    }
    const top = sets.reduce(function (m, v) { return Math.max(m, v || 0); }, 0);
    return top > 0 ? { n: top, w: null, score: top, text: fmtDose(top, it.unit) } : null;
  }

  // ------------------------------------------------------------ the run timer: the day's run as timed steps
  // Read from the workbook's own words for that run, so it follows the plan. A step: { k: "warm" | "run" | "walk" |
  // "cool" | "hard" | "easy" | "mile" | "down", sec (null: it lasts until Next is tapped), est (seconds, for the progress
  // bar), label, sub, round, rounds }. Runs set by distance alone (easy, long, tempo, marathon pace) have none: MapMyRun
  // measures those. The last walk of a run/walk joins the cool-down (it is all walking).
  function milesSay(x) {
    const one = { "0.5": "half a mile", "1": "a mile", "1.5": "a mile and a half" };
    const word = ["", "one", "two", "three", "four", "five", "six", "seven", "eight"];
    return String(x).split("-").map(function (v) {
      if (one[v]) return one[v];
      const n = Math.floor(+v), half = +v - n === 0.5;
      return word[n] ? word[n] + (half ? " and a half" : "") + " miles" : v + " miles";
    }).join(" to ");
  }
  function runSteps(run) {
    if (!run || !run.detail) return null;
    const d = run.detail, steps = [];
    let m;
    const cool = /Walk (\d+) min to cool down/i.exec(d), coolSec = cool ? +cool[1] * 60 : 0;
    if ((m = /(\d+)-min brisk walk warm-up, then (\d+) rounds of (\d+) min easy running \+ (\d+) min walking/i.exec(d))) {
      const n = +m[2], runSec = +m[3] * 60, walkSec = +m[4] * 60;
      steps.push({ k: "warm", sec: +m[1] * 60, label: "Warm up", sub: "Brisk walk" });
      for (let r = 1; r <= n; r++) {
        steps.push({ k: "run", sec: runSec, label: "Run", sub: "Easy: you can talk", round: r, rounds: n });
        if (r < n) steps.push({ k: "walk", sec: walkSec, label: "Walk", sub: "Round " + r + " of " + n, round: r, rounds: n });
      }
      steps.push({ k: "cool", sec: walkSec + coolSec, label: "Cool down", sub: "Walk" });
      return { kind: "walkrun", steps: steps, measure: { from: 1, to: steps.length - 1, extra: walkSec } };
    }
    if ((m = /(\d+)-min brisk walk, then run (\d+) minutes without stopping/i.exec(d))) {
      steps.push({ k: "warm", sec: +m[1] * 60, label: "Warm up", sub: "Brisk walk" },
        { k: "run", sec: +m[2] * 60, label: "Run", sub: "Easy, without stopping" }, { k: "cool", sec: coolSec || 300, label: "Cool down", sub: "Walk" });
      return { kind: "continuous", steps: steps, measure: { from: 1, to: 2 } };
    }
    if (run.test && (m = /(\d+)-min easy warm-up/i.exec(d))) {
      const c = /Cool down (\d+) min/i.exec(d);
      steps.push({ k: "warm", sec: +m[1] * 60, label: "Warm up", sub: "Easy walk or jog, with 4 strides near the end", say: "Warm up, " + m[1] + " minutes: an easy walk or jog, with 4 strides near the end." },
        { k: "mile", sec: null, est: 600, label: "Mile", sub: "As fast as you can hold evenly. Tap Done at one mile." },
        { k: "cool", sec: c ? +c[1] * 60 : 600, label: "Cool down", sub: "Easy" });
      return { kind: "test", steps: steps, mile: 1 };
    }
    // timed intervals: "4 x 400 m (or 2 min) at hard effort with 2 min easy jog/walk between"
    if ((m = /(\d+) x (\d+) m(?: \(or (\d+) min\))? at ([^,]+?) effort with (\d+) min (?:easy )?(jog\/walk|jog) between/i.exec(d))) {
      const n = +m[1], hardSec = (m[3] ? +m[3] : +m[2] / 200) * 60, easySec = +m[5] * 60, effort = m[4];
      const w = /^(\d+(?:\.\d+)?) mi easy/i.exec(d), c = /(\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?) mi easy(?: cool-down)?\.?(?: About| *$)/i.exec(d);
      steps.push({ k: "warm", sec: null, est: 720, label: "Warm up", sub: (w ? w[1] : "1") + " mi easy. Tap Next when done.", say: "Warm up: " + milesSay(w ? w[1] : "1") + ", easy. Tap Next when you are done." });
      for (let r = 1; r <= n; r++) {
        steps.push({ k: "hard", sec: hardSec, label: effort === "hard" ? "Hard" : "Fast", sub: effort.charAt(0).toUpperCase() + effort.slice(1) + " effort · " + r + " of " + n, round: r, rounds: n });
        if (r < n) steps.push({ k: "easy", sec: easySec, label: "Easy", sub: m[6] === "jog" ? "Easy jog" : "Easy jog or walk", round: r, rounds: n });
      }
      steps.push({ k: "cool", sec: null, est: 480, label: "Cool down", sub: (c ? c[1] : "0.5") + " mi easy. Tap Done when done.", say: "Cool down: " + milesSay(c ? c[1] : "0.5") + ", easy. Tap Done when you finish." });
      return { kind: "intervals", steps: steps };
    }
    // tempo and marathon-pace runs: "1 mi easy, 2 mi at goal marathon pace (steady, controlled), 0.5 mi easy". Set by
    // distance, so each part ends with a tap (MapMyRun says the miles); its time, and so its pace, is kept
    if ((m = /^(\d+(?:\.\d+)?) mi easy, (\d+(?:\.\d+)?) mi at (tempo|goal marathon pace)(?:\s*\([^)]*\))?, (\d+(?:\.\d+)?) mi easy/i.exec(d))) {
      const a = +m[1], b = +m[2], c = +m[4], tempo = /tempo/i.test(m[3]);
      steps.push({ k: "warm", sec: null, miles: a, est: a * 660, label: "Easy", sub: a + " mi easy. Tap Next at the end of it.",
        say: "Easy for " + milesSay(a) + ". Tap Next at the end of it." });
      steps.push({ k: "hard", sec: null, miles: b, est: b * 600, pace: tempo ? "tempo" : "marathon", label: tempo ? "Tempo" : "Marathon pace",
        sub: (tempo ? "Comfortably hard: a few words at a time" : "Steady and controlled") + ", " + b + " mi. Tap Next at the end of it.",
        say: (tempo ? "Tempo for " + milesSay(b) + ": comfortably hard, a few words at a time." : "Marathon pace for " + milesSay(b) + ": steady and controlled.") + " Tap Next at the end of it." });
      steps.push({ k: "cool", sec: null, miles: c, est: c * 660, label: "Cool down", sub: c + " mi easy. Tap Done when done.",
        say: "Cool down: " + milesSay(c) + ", easy. Tap Done when you finish." });
      return { kind: tempo ? "tempo" : "pace", steps: steps, miles: a + b + c };
    }
    // hill repeats: "4 x 30 sec uphill at hard effort, walk/jog back down"
    if ((m = /(\d+) x (\d+) sec uphill at hard effort, walk\/jog back down/i.exec(d))) {
      const n = +m[1];
      steps.push({ k: "warm", sec: null, est: 720, label: "Warm up", sub: "1 mi easy to a moderate hill. Tap Next at the bottom.", say: "Warm up: an easy mile to a moderate hill. Tap Next at the bottom of it." });
      for (let r = 1; r <= n; r++) {
        steps.push({ k: "hard", sec: +m[2], label: "Uphill", sub: "Hard effort · " + r + " of " + n, round: r, rounds: n });
        if (r < n) steps.push({ k: "down", sec: null, est: 90, label: "Back down", sub: "Walk or jog down. Tap Next at the bottom.", round: r, rounds: n });
      }
      steps.push({ k: "cool", sec: null, est: 720, label: "Cool down", sub: "1 mi easy home. Tap Done when home.", say: "Cool down: an easy mile home. Tap Done when you are home." });
      return { kind: "hills", steps: steps };
    }
    return null;
  }
  /** Where a run timer is now: kept by the clock, so a locked screen or a reopened app finds the right step. t: { i, stepStart,
      startedAt, pausedAt, pausedMs } (stepStart: active ms at which step i began). Timed steps run on by themselves;
      an untimed one waits for timerNext. */
  function timerAt(t, steps, now) {
    const active = Math.max(0, (t.pausedAt || now) - t.startedAt - (t.pausedMs || 0));
    let i = t.i || 0, start = t.stepStart || 0;
    while (i < steps.length && steps[i].sec != null && active - start >= steps[i].sec * 1000) { start += steps[i].sec * 1000; i++; }
    const s = steps[i];
    return { i: i, stepStart: start, active: active, inStep: active - start, done: i >= steps.length,
      left: s && s.sec != null ? s.sec * 1000 - (active - start) : null };
  }
  /** The current step done by a tap: an untimed one ends, or a timed one is cut short. Each step's own time is kept
      (t.took[i], ms), so the mile's time is known. */
  function timerNext(t, steps, now) {
    const at = timerAt(t, steps, now);
    if (at.done) return at;
    t.took = t.took || {};
    // timed steps passed by the clock: their full time
    for (let j = t.i || 0; j < at.i; j++) if (t.took[j] == null) t.took[j] = steps[j].sec * 1000;
    t.took[at.i] = at.inStep;
    t.i = at.i + 1; t.stepStart = at.active;
    return timerAt(t, steps, now);
  }
  function timerPause(t, now) { if (!t.pausedAt) t.pausedAt = now; }
  function timerResume(t, now) { if (t.pausedAt) { t.pausedMs = (t.pausedMs || 0) + (now - t.pausedAt); t.pausedAt = null; } }
  /** How far through, 0 to 1, untimed steps counted at their estimate (an untimed step under way counts as half done
      once past its estimate). */
  function timerProgress(steps, at) {
    let all = 0, done = 0;
    steps.forEach(function (s, j) {
      const len = (s.sec != null ? s.sec : s.est || 60) * 1000;
      all += len;
      if (j < at.i) done += len;
      else if (j === at.i) done += s.sec != null ? Math.min(len, at.inStep) : Math.min(len * 0.9, at.inStep);
    });
    return all ? Math.min(1, done / all) : 0;
  }

  // ------------------------------------------------------------ reminders as a calendar file (iCalendar, RFC 5545)
  // A web app cannot remind anyone while it is closed; the phone's Calendar can. opts: { now: Date, train, snack,
  // review: "HH:MM" or null (off), minutes: the usual workout's length }. Each reminder is ONE repeating event up to the
  // race, so one tap ("Delete All Future Events") removes it, and it never goes stale when workouts are held: it says
  // only that it is time, and the app says what is next. Times are floating (the phone's own clock, wherever it is).
  // Each kind keeps the same UID, so a file made again can replace the old one where the Calendar matches them.
  const REMINDERS = {
    train: { days: "plan", title: "Training", text: "Time for today's training. Open the app for today's workout or run; a missed one waits for you there." },
    snack: { days: null, title: "Posture snack (2 min)", text: "Chin tucks, the doorway chest stretch and wall angels. It is on Today in the app.", minutes: 5 },
    review: { days: "rest", title: "Weekly review and backup", text: "The week's review is on Today. Then back up your records (Settings, Back up records): they are only on your phone.", minutes: 10 },
  };
  function icsText(s) { return String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); }
  // lines of more than 75 bytes are folded: CRLF and a space, never inside a character
  function icsFold(line) {
    let out = "", n = 0;
    for (const ch of line) {
      const cp = ch.codePointAt(0), b = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
      if (n + b > 75) { out += "\r\n "; n = 1; }
      out += ch; n += b;
    }
    return out;
  }
  function icsDay(s) { return s.replace(/-/g, ""); }
  function icsClock(hm) { return hm.replace(":", "") + "00"; }
  function icsAt(day, hm, plusMin) {      // a floating local date-time, minutes added
    const p = hm.split(":"), d = toDate(day);
    d.setHours(+p[0], +p[1] + (plusMin || 0), 0, 0);
    return icsDay(fromDate(d)) + "T" + String(d.getHours()).padStart(2, "0") + String(d.getMinutes()).padStart(2, "0") + "00";
  }
  function icsUtc(d) { return d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, ""); }
  const BYDAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  function reminderIcs(opts) {
    const now = opts.now || new Date();
    const today = fromDate(now), last = addDays(WB.race, -1);
    const stamp = icsUtc(now), seq = Math.max(0, Math.floor((now - Date.UTC(2026, 0, 1)) / 60000));
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Calisthenics to Marathon//Reminders//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
    const alarm = function (trigger, text) { return ["BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsText(text), "TRIGGER:" + trigger, "END:VALARM"]; };
    const made = [];
    // the plan's training weekdays and its rest day, as the calendar's two-letter days
    const first = toDate(WB.start).getDay(), byday = function (ds) { return ds.map(function (d) { return BYDAY[(first + d) % 7]; }).join(","); };
    const daysOf = { plan: byday([0, 1, 2, 3, 4, 5]), rest: byday([6]) };
    Object.keys(REMINDERS).forEach(function (kind) {
      const hm = opts[kind], r = Object.assign({}, REMINDERS[kind], { days: REMINDERS[kind].days ? daysOf[REMINDERS[kind].days] : null });
      if (!hm || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hm)) return;
      // the first day it applies: today if that time is still ahead, else the next; not before the plan starts
      const ahead = now.getHours() * 60 + now.getMinutes() < +hm.slice(0, 2) * 60 + +hm.slice(3);
      let day = ahead ? today : addDays(today, 1);
      if (day < WB.start) day = WB.start;
      for (let i = 0; i < 7 && r.days && r.days.split(",").indexOf(BYDAY[toDate(day).getDay()]) < 0; i++) day = addDays(day, 1);
      if (day > last) return;
      const mins = r.minutes || Math.max(10, Math.min(120, opts.minutes || 30));
      lines.push("BEGIN:VEVENT", "UID:calisthenics-to-marathon-" + kind, "SEQUENCE:" + seq, "DTSTAMP:" + stamp,
        "DTSTART:" + icsDay(day) + "T" + icsClock(hm), "DTEND:" + icsAt(day, hm, mins),
        "RRULE:FREQ=" + (r.days ? "WEEKLY;BYDAY=" + r.days : "DAILY") + ";UNTIL=" + icsDay(last) + "T235959",
        "SUMMARY:" + icsText(r.title), "DESCRIPTION:" + icsText(r.text), "TRANSP:TRANSPARENT");
      Array.prototype.push.apply(lines, alarm("PT0S", r.title));
      lines.push("END:VEVENT");
      made.push(kind);
    });
    // race day itself: the whole day, with a reminder at 7 pm the evening before
    if (today <= WB.race) {
      const next = addDays(WB.race, 1);
      lines.push("BEGIN:VEVENT", "UID:calisthenics-to-marathon-race", "SEQUENCE:" + seq, "DTSTAMP:" + stamp,
        "DTSTART;VALUE=DATE:" + icsDay(WB.race), "DTEND;VALUE=DATE:" + icsDay(next), "SUMMARY:Marathon race day",
        "DESCRIPTION:" + icsText("The day the whole year built up to. Lay out your kit the evening before, and good luck."), "TRANSP:TRANSPARENT");
      Array.prototype.push.apply(lines, alarm("-PT5H", "Marathon tomorrow"));
      lines.push("END:VEVENT");
      made.push("race");
    }
    lines.push("END:VCALENDAR");
    return { text: lines.map(icsFold).join("\r\n") + "\r\n", kinds: made };
  }

  root.Engine = {
    WB: WB, GROUPS: GROUPS, GROUP_ORDER: GROUP_ORDER, LEVELS: LEVELS, DAY_SLOTS: DAY_SLOTS, GROUP_BANDS: GROUP_BANDS, TESTS: TESTS, SNACK: SNACK, MOBILITY: MOBILITY, AFTER_RUN: AFTER_RUN, guideMinutes: guideMinutes,
    sessionLoads: sessionLoads, trainingLoad: trainingLoad, weeklyLoads: weeklyLoads, LOAD_EFFORT: LOAD_EFFORT, backAfterBreak: backAfterBreak, predictRaces: predictRaces, personalRecords: personalRecords, racePlan: racePlan, weekBests: weekBests,
    shoeMiles: shoeMiles, newShoes: newShoes, plannedMiles: plannedMiles, SHOE_LIMIT: SHOE_LIMIT,
    PREP_ITEMS: PREP_ITEMS, WARMUP_S: WARMUP_S, CHANGEOVER: CHANGEOVER, TOTAL_DAYS: TOTAL_DAYS, RACE_IDX: RACE_IDX,
    GYM: GYM, isGym: isGym, gymOf: gymOf, gymChoices: gymChoices, gymWeight: gymWeight, weightStep: weightStep, gymSet: gymSet, setGym: setGym,
    fmtWeight: fmtWeight, bestSet: bestSet, changeover: changeover, GYM_CHANGEOVER: GYM_CHANGEOVER,
    toDate: toDate, fromDate: fromDate, addDays: addDays, daysBetween: daysBetween, isSunday: isSunday, isRestDay: isSunday,
    setAnchor: setAnchor, planWeekday: planWeekday, samePlan: samePlan, planSetup: planSetup, shiftPlan: shiftPlan, WORKBOOK_START: WORKBOOK_START, runCounts: runCounts,
    newState: newState, planDay: planDay, isTraining: isTraining, isComplete: isComplete, queueHead: queueHead, canStart: canStart,
    undoLastWorkout: undoLastWorkout, editRun: editRun, deleteRun: deleteRun, setGoal: setGoal, stepOf: stepOf, heatAdjust: heatAdjust, cooled: cooled,
    isLetGo: isLetGo, startFrom: startFrom, planCount: planCount,
    projection: projection, status: status, groupStatus: groupStatus, testsDue: testsDue, recordTest: recordTest, isUnlocked: isUnlocked,
    goalOf: goalOf, isSec: isSec, pushGuard: pushGuard, reshuffle: reshuffle, swapOptions: swapOptions, setSwap: setSwap, swapInItem: swapInItem, buildWorkout: buildWorkout, setSeconds: setSeconds, secondsPerRep: secondsPerRep,
    guideSeconds: guideSeconds, restAt: restAt, finishWorkout: finishWorkout, evaluateRun: evaluateRun, completeRun: completeRun,
    weekSummary: weekSummary, partDone: partDone, fmtClock: fmtClock, fmtDose: fmtDose, makeRng: makeRng, runKind: runKind, parseGoal: parseGoal, runFacts: runFacts,
    reminderIcs: reminderIcs, REMINDERS: REMINDERS, icsFold: icsFold,
    runSteps: runSteps, timerAt: timerAt, timerNext: timerNext, timerPause: timerPause, timerResume: timerResume, timerProgress: timerProgress,
  };
})(window);
