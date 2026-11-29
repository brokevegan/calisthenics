/* The screens. Plan rules are in engine.js, the workout clock is in session.js. */
(function () {
  "use strict";
  const E = window.Engine, RUNNER = window.Session, WB = E.WB;
  let st = Store.load();
  E.setAnchor(st.anchor);   // the plan laid from the person's own day 1, or the workbook's
  Cues.setSettings(st.settings);
  /** The weekday a day of the plan's week falls on, by name: 0 its first day, 5 the long run, 6 the rest day. */
  function wd(d) { return E.planWeekday(d); }

  const query = new URLSearchParams(location.search);
  function today() { return query.get("today") || E.fromDate(new Date()); }

  const ui = { tab: "today", month: null, run: null, stepper: null, effort: null, backup: null, restore: null };
  const $ = function (s) { return document.querySelector(s); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function save() { if (!Store.save(st)) toast("Could not save on this phone. Storage may be full."); }
  function dateLong(s) { return E.toDate(s).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }); }
  function dateFull(s) { return E.toDate(s).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }); }
  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
  let toastTimer = null;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
  }

  // ------------------------------------------------------------ drawings
  // figure.js draws each exercise from the workbook's poses and animates it. The still drawings in figures.json
  // are only a fallback for an exercise it cannot draw, and are loaded only if one is needed.
  const FIG = window.Figure;
  if (FIG) { FIG.setOn(st.settings.anim !== false); FIG.setStyle(st.settings.figure); }
  // larger text: everything on screen an eighth bigger (the sizes are set in pixels, so the whole is scaled)
  function textSize() { document.documentElement.classList.toggle("bigtext", !!st.settings.bigText); }
  textSize();
  // the realistic 3D person, if one is chosen (body3d.js): loaded in the background, the drawing until then
  const B3 = window.Body3D || null;
  // what the 3D woman and man wear (Settings, Your figure): { woman: id, man: id }; the drawing has its own shirt colour
  if (B3) B3.setOutfits((st.settings.figure && st.settings.figure.outfit) || {});
  // (once it has loaded, the screen is drawn again so the key positions and list pictures show the person too)
  if (B3 && st.settings.body && st.settings.body !== "drawing") {
    B3.choose(st.settings.body).then(function (ok) { if (ok && typeof render === "function") render(); });
    // the small pictures wait empty too (thumb); if the person is not ready by the end of the wait, the drawings
    if (B3.waitMs) setTimeout(function () { if (!real3d() && typeof render === "function") render(); }, B3.waitMs + 60);
  }
  const BODY_CHOICES = [["woman", "Woman"], ["man", "Man"], ["drawing", "Drawing"]];
  function bodyButtons() {
    const on = st.settings.body || "drawing";
    return '<div class="seg" role="group" aria-label="Figure">' + BODY_CHOICES.map(function (o) {
      return '<button class="' + (on === o[0] ? "on" : "") + '" data-a="figBody" data-v="' + o[0] + '" aria-pressed="' + (on === o[0]) + '">' + o[1] + "</button>";
    }).join("") + "</div>";
  }
  let figs = null, figsAsked = false;
  function hasFig(key) { return !!(FIG && key && FIG.has(key)); }
  function figSrc(key) { return figs && figs[key] ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(figs[key]) : ""; }
  function figImg(key) { return key ? '<img data-fig="' + esc(key) + '" alt="">' : ""; }
  function lookNow() { return st.settings.muscles ? "muscles" : ""; }
  /** The exercise moving (at tempo seconds per rep when it follows the person's pace). */
  function figMove(key, tempo) {
    if (!hasFig(key)) return figImg(key);
    return '<span class="anim" data-anim="' + esc(key) + '"' + (tempo ? ' data-tempo="' + tempo.toFixed(2) + '"' : "") + ' data-look="' + lookNow() + '"></span>';
  }
  /** The figure on its light stage, with the switch between the person and the muscles the exercise works.
      tap: the stage opens the how-to sheet when touched. */
  function stage(key, tempo, tap, small, slow) {
    if (E.isGym(key) && !hasFig(key)) return gymStage(key, tap, small);
    const on = !!st.settings.muscles && !small, inner = small && hasFig(key) ? '<span class="anim" data-anim="' + esc(key) + '" data-look=""></span>' : figMove(key, tempo);
    const called = esc(WB.exercises[key] ? WB.exercises[key].name : "Exercise");
    let h = '<div class="stage' + (small ? " sm" : "") + '">' + (tap ? '<button class="stage-fig" data-a="howto" data-key="' + esc(key) + '" aria-label="' + called + ': how to do it">' + inner + "</button>"
      : '<div class="stage-fig" role="img" aria-label="' + called + ', shown moving">' + inner + "</div>");
    if (hasFig(key) && !small) {
      h += '<button class="stage-chip' + (on ? " on" : "") + '" data-a="looks" aria-pressed="' + on + '"><i></i>Muscles</button>' +
        '<div class="stage-key"' + (on ? "" : " hidden") + '><span><i class="m1"></i>Main</span><span><i class="m2"></i>Also</span></div>';
    }
    // in a workout the figure opens the how-to; this says so (it was only in the figure's spoken label)
    if (tap && !small && hasFig(key)) h += '<button class="stage-chip howchip" data-a="howto" data-key="' + esc(key) + '" aria-hidden="true" tabindex="-1">How to</button>';
    // half speed, to watch how a movement goes (in the how-to sheet)
    if (slow && hasFig(key) && FIG.moving()) h += '<button class="stage-chip speed' + (ui.slow ? " on" : "") + '" data-a="slowmo" aria-pressed="' + !!ui.slow + '">&frac12; speed</button>';
    return h + "</div>";
  }
  /** A long list's first three items, and a button for the rest (what's new after an update fills a phone's screen). */
  function firstOf(items) {
    const all = items.split(/(?=<li>)/);
    if (all.length <= 4 || ui.introMore) return all.join("");
    return all.slice(0, 3).join("") + '<li class="more"><button class="link" data-a="introMore">Show ' + (all.length - 3) + " more</button></li>";
  }
  /** Whether figures are the chosen 3D person now (they are the drawing until it has loaded). */
  function real3d() { return !!(B3 && B3.ready && B3.ready()); }
  function thumb(key) {
    if (E.isGym(key) && !hasFig(key)) return '<span class="thumb gthumb">' + gymIcon(key) + "</span>";
    if (hasFig(key) && real3d()) return '<span class="thumb"><canvas data-still="' + esc(key) + '" data-tight></canvas></span>';
    if (hasFig(key) && B3 && B3.waiting && B3.waiting()) return '<span class="thumb"></span>';
    if (hasFig(key)) return '<span class="thumb">' + FIG.still(key, 0, { plain: true }) + "</span>";
    return '<img class="thumb" data-fig="' + esc(key) + '" alt="">';
  }
  function repPace(item) { return item && (item.unit === "reps" || item.unit === "side") ? E.secondsPerRep(st, item.key) : 0; }
  /** An exercise's workbook positions side by side, labelled (the drawing, or stills of the chosen 3D person). */
  function stripHtml(key) {
    const look = lookNow(), e = FIG._ex[key];
    if (!real3d()) return FIG.strip(key, look);
    return '<div class="strip3d">' + e.frames.map(function (f, i) {
      const lab = e.labels ? e.labels[i] : e.frames.length > 1 ? String(i + 1) : "";
      return '<div class="strip3d-cell"><canvas data-still="' + esc(key) + '" data-i="' + i + '" data-look="' + look + '"></canvas>' + (lab ? '<span class="fig3d-chip' + (/AVOID/.test(lab) ? " bad" : "") + '">' + esc(lab) + "</span>" : "") + "</div>";
    }).join("") + "</div>";
  }
  function fillFigs() {
    if (FIG) FIG.scan(document);
    if (FIG && ui.slow) FIG.speed($("#sheet"), 2);
    if (B3) B3.paint(document);
    const imgs = document.querySelectorAll("img[data-fig]");
    if (imgs.length && !figs && !figsAsked) {
      figsAsked = true;
      fetch("figures.json").then(function (r) { return r.json(); }).then(function (d) { figs = d; fillFigs(); }).catch(function () { /* drawings are optional */ });
    }
    imgs.forEach(function (img) {
      if (!img.getAttribute("src") && figs) { const src = figSrc(img.getAttribute("data-fig")); if (src) img.src = src; }
    });
  }
  /** Figures stand still while a workout is paused. */
  function syncFigures() {
    if (FIG) FIG.pause(!!(st.active && st.active.pausedAt != null && !$("#session").hidden));
  }

  /** Front and back of the body with muscles coloured (drawn by anatomy.js). level(key) gives "m1", "m2" or nothing
      for a muscle; a number 0..1 instead colours it by how much it was worked. */
  function bodyMap(level, opts) {
    return Anatomy.map(level, { tap: !!(opts && opts.tap), heat: heatOf });
  }
  function muscleMap(prim, sec) {
    const P = {}, S = {};
    prim.forEach(function (k) { P[k] = 1; });
    sec.forEach(function (k) { S[k] = 1; });
    return bodyMap(function (key) { return P[key] ? "m1" : S[key] ? "m2" : null; });
  }

  // ------------------------------------------------------------ sheets
  // (a moving figure under an open sheet, or under the workout screen, is not drawn: figure.js asks)
  if (FIG && FIG.setCovered) FIG.setCovered(function (box) {
    const sheet = $("#sheet"), session = $("#session"), inSheet = !sheet.hidden && sheet.contains(box), timer = $("#runtimer");
    if (timer && !timer.hidden) return true;
    if (!sheet.hidden && !inSheet) return true;
    return !session.hidden && !session.contains(box) && !inSheet;
  });
  function openSheet(html, opts) {
    const box = $("#sheet");
    box.innerHTML = '<div class="sheet">' + html + "</div>";
    box.hidden = false;
    box.dataset.locked = opts && opts.locked ? "1" : "";
    fillFigs();
  }
  function closeSheet() { const box = $("#sheet"); box.hidden = true; box.innerHTML = ""; ui.slow = false; ui.goalEdit = null; ui.gymEdit = null; }

  // ------------------------------------------------------------ tabs
  const ICONS = {
    today: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 10h18M8 2.5v4M16 2.5v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    progress: '<path d="M4 18l6-6 4 4 7-9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    settings: '<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  };
  function tabsHtml() {
    return '<nav class="tabs">' + [["today", "Today"], ["calendar", "Calendar"], ["progress", "Progress"], ["settings", "Settings"]].map(function (t) {
      return '<button class="tab' + (ui.tab === t[0] ? " on" : "") + '" data-a="tab" data-v="' + t[0] + '"><svg viewBox="0 0 24 24">' + ICONS[t[0]] + "</svg>" + t[1] + "</button>";
    }).join("") + "</nav>";
  }
  function render() {
    if ($("#tlock") && $("#runtimer").hidden) hideLock();   // a lock outlives no run timer
    const views = { today: viewToday, calendar: viewCalendar, progress: viewProgress, settings: viewSettings };
    $("#app").innerHTML = views[ui.tab]() + tabsHtml();
    fillFigs();
    if (document.querySelector("#app img[data-photo]")) fillPhotos();
    const fresh = newAwards();
    if (fresh.length && $("#sheet").hidden && $("#session").hidden) {
      Cues.done();
      openSheet('<div class="eyebrow good">' + (fresh.length === 1 ? "Award earned" : fresh.length + " awards earned") + "</div>" + fresh.map(function (x) {
        return '<div class="awardrow"><i><svg viewBox="0 0 24 24">' + AWARD_ICONS[x.icon] + "</svg></i><div><b>" + esc(x.name) + "</b><span>" + esc(x.how) + "</span></div></div>";
      }).join("") + '<button class="btn primary" style="margin-top:14px" data-a="closeSheet">Nice</button>');
    }
  }

  // ------------------------------------------------------------ today
  function minutesFor(day) { return day.run ? st.minutes.runDay : st.minutes.strength; }
  function setMinutes(day, m) {
    m = Math.max(10, Math.min(90, m));
    if (day.run) st.minutes.runDay = m; else st.minutes.strength = m;
    save(); render();
  }
  function ranToday(idx) { const dn = st.done[idx]; return !!(dn && dn.run && dn.run.date === today()); }
  function doneTodayCount() {
    let n = 0;
    Object.keys(st.done).forEach(function (k) { if (st.done[k].date === today()) n++; });
    return n;
  }

  /** Dates on which something was finished: { "2026-11-09": [plan day, ...] }. */
  function doneDates() {
    const by = {};
    Object.keys(st.done).forEach(function (k) {
      const dn = st.done[k], when = {};
      if (dn.run) when[dn.run.date] = 1;
      if (dn.strength) when[dn.strength.date] = 1;
      Object.keys(when).forEach(function (d) { (by[d] = by[d] || []).push(+k); });
    });
    return by;
  }
  /** Days in a row with training done. Sundays are rest and never break it; today doesn't break it until it's over. */
  function streakDays(t, by) {
    let n = 0;
    for (let d = t, i = 0; i < 400 && d >= WB.start; d = E.addDays(d, -1), i++) {
      if (by[d]) n++;
      else if (!E.isSunday(d) && d !== t) break;
    }
    return n;
  }
  const DASH = '<svg viewBox="0 0 16 16"><path d="M4 8h8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  const CHECK = '<svg viewBox="0 0 16 16"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const FLAME = '<svg viewBox="0 0 20 20"><path d="M10 1.5c.6 3-1.2 4.300-2.600 6C6 9.200 5 10.800 5 12.800 5 15.700 7.200 18 10 18s5-2.300 5-5.200c0-1.500-.5-2.800-1.300-4-.4 1-1 1.600-1.900 1.900.5-3.200-.4-6.400-1.800-9.200z" fill="currentColor"/></svg>';
  /** The plan's week around today, from its first day (Monday in the workbook's calendar): what was done, what was missed,
      what is still to come. */
  function weekStrip(t, by) {
    const mon = E.addDays(t, -(((E.daysBetween(WB.start, t) % 7) + 7) % 7));
    let h = '<div class="week">';
    for (let i = 0; i < 7; i++) {
      const d = E.addDays(mon, i), off = E.daysBetween(WB.start, d), inPlan = off >= 0 && off < E.TOTAL_DAYS;
      let cls = "", mark = String(+d.slice(8)), word = "";
      if (by[d]) { cls = "done"; mark = CHECK; word = ", done"; }
      else if (i === 6) { cls = "rest"; word = ", rest day"; }
      else if (d < t && inPlan && E.isLetGo(st, off)) { cls = "gone"; word = ", before your start"; }
      else if (d < t && inPlan) { cls = "miss"; word = ", missed"; }
      if (d === t) cls += " today";
      h += '<button class="wd ' + cls + '" data-a="day" data-v="' + d + '" aria-label="' + dateLong(d) + word + '"><span>' + "SMTWTFS".charAt(E.toDate(d).getDay()) + "</span><i>" + mark + "</i></button>";
    }
    return h + "</div>";
  }

  // A preview build (tools/make_preview.py) sets window.CAL_PREVIEW. It says so on Today, and can fill the app with
  // sample records, marked as such, so every screen has something to show. The real site never sets it.
  const PREVIEW = window.CAL_PREVIEW || null;
  const INTRO = 9; // raise this when there is something new worth telling people about once (9: what came after the 2026-11-28 publish)
  function adopt(fresh) {
    fresh.settings = Object.assign(fresh.settings, st.settings);
    fresh.previewSeen = true;
    st = fresh;
    Cues.setSettings(st.settings);
    save(); render();
  }
  function previewBanner() {
    if (!PREVIEW) return "";
    return '<div class="banner act"><b>Preview build' + (st.sample ? ", showing sample records" : "") + "</b>" +
      (st.sample ? "These records are made up so you can see every screen. " : "") + "Nothing here touches the real app. Backup, offline use and screenshot reading are switched off in the preview." +
      '<div class="row" style="margin-top:10px"><button class="btn" data-a="previewSeed">' + (st.sample ? "Reload samples" : "Load sample records") + '</button><button class="btn" data-a="previewClear">Start empty</button></div></div>';
  }
  /** Behind the plan: when the marathon workout would come, and how to win days back; after a week far bigger than
      usual (big), one a day instead, the advice the training load gives. */
  function behindBanner(s, big) {
    if (!s.behind) return "";
    const late = s.daysLate;
    return '<button class="banner held" data-a="tab" data-v="calendar"><b>' + plural(s.behind, "workout") + " behind</b>" +
      (late ? "At one a day you'd reach the marathon workout on " + dateFull(s.projection.raceProjected) + ", " + plural(late, "day") + " after race day. " +
        (big ? "This week was already big, so catch up one a day." : "Two in a day or a " + wd(6) + " wins days back.") : "Still on course for race day.") + "</button>" +
      (s.heldFrom ? '<button class="fixlink" data-a="shiftAsk">Rather go on from today? Move your plan</button>' : "");
  }
  /** The plan week the person's plan started from (1, or later after "Start from"): weekly charts begin there, so
      weeks let go are not drawn as empty ones. */
  function firstWeek() { return st.from ? Math.floor(st.from / 7) + 1 : 1; }
  /** The plan finished: the marathon's time when it was run, and the year in numbers. */
  function finishCard() {
    const race = st.runs.filter(function (r) { return r.race || (r.idx != null && E.runKind(E.planDay(r.idx).run) === "race"); }).pop();
    const miles = st.runs.reduce(function (t, r) { return t + (r.distanceMi || 0); }, 0);
    const secs = st.history.reduce(function (t, h) { return t + (h.activeSec || 0); }, 0) + st.runs.reduce(function (t, r) { return t + (r.durationSec || 0); }, 0);
    const tiers = E.GROUP_ORDER.reduce(function (t, g) { return t + (st.tiers[g] - 1); }, 0), streak = bestStreak(), pr = E.personalRecords(st);
    let html = '<div class="card hero"><div class="eyebrow good">Plan complete</div><h2>' + (race ? "You ran the marathon" : "52 weeks. All done.") + "</h2>";
    if (race && race.durationSec) html += '<div class="finishtime">' + E.fmtClock(race.durationSec) + "</div>" + '<p class="small" style="margin-bottom:8px">' + dateFull(race.date) + (race.distanceMi ? ", " + race.distanceMi + " mi" : "") + ".</p>";
    html += '<div class="listrow"><span>Workouts done</span><span>' + st.history.length + "</span></div>" +
      '<div class="listrow"><span>Miles run</span><span>' + Math.round(miles).toLocaleString("en-US") + "</span></div>" +
      (secs ? '<div class="listrow"><span>Hours of training</span><span>' + Math.round(secs / 3600) + "</span></div>" : "") +
      (pr.run.mile ? '<div class="listrow"><span>Fastest mile</span><span>' + E.fmtClock(pr.run.mile.value) + "</span></div>" : "") +
      (streak.days > 1 ? '<div class="listrow"><span>Most days in a row</span><span>' + streak.days + "</span></div>" : "") +
      (tiers ? '<div class="listrow"><span>Tiers climbed</span><span>' + tiers + "</span></div>" : "") +
      '<p class="small" style="margin-top:8px">Every workout in the plan is finished. Recover first: easy walks, sleep, mobility. The posture snack still keeps your shoulders back, ' +
      "and Progress keeps every record.</p></div>";
    return html;
  }
  /** Nothing recorded yet: a first open (a new phone, or the plan begun late). */
  function fresh() {
    return !st.history.length && !st.runs.length && !Object.keys(st.done).length && !st.tests.length && !st.wall.length &&
      !(st.photos || []).length && !(st.body || []).length && !Object.keys(st.snacks).length && !Object.keys(st.extras || {}).length;
  }
  /** A start chosen for a coming Monday, with nothing done yet: that Monday's date, else null. */
  function pendingStart(t) { return st.from != null && !Object.keys(st.done).length && E.planDay(st.from).date > t ? E.planDay(st.from).date : null; }
  /** A first open, nothing recorded and no plan laid yet: when does it start? Day 1 can be today or any day picked (the
      plan's weeks then begin on that weekday), and the marathon is 52 weeks on, or its date is picked and the plan fits. */
  function freshStartCard(t) {
    if (!fresh() || st.anchor || st.from != null || t > E.addDays(E.WORKBOOK_START, E.TOTAL_DAYS + 400)) return "";
    return '<div class="card"><div class="eyebrow good">Welcome</div><h3>When does your plan start?</h3>' +
      '<p class="small" style="margin-bottom:10px">Day 1 can be today or any day you pick, and your weeks begin on that weekday. The marathon is 52 weeks ' +
      "after it (" + dateFull(E.addDays(t, E.RACE_IDX)) + " if you start today), or pick its date and the plan fits to it.</p>" +
      '<div class="stack"><button class="btn primary" data-a="planToday">Start today</button><button class="btn ghost" data-a="planAsk">Choose day 1, the marathon and your level</button></div></div>';
  }
  function backupBanner() {
    const hasData = Object.keys(st.done).length > 0;
    if (!hasData) return "";
    if (st.lastBackup && E.daysBetween(st.lastBackup, today()) < 7) return "";
    // the first one waits for a week's records (the welcome card says to back up weekly)
    const first = [st.history[0] && st.history[0].date, st.runs[0] && st.runs[0].date].filter(Boolean).sort()[0];
    if (!st.lastBackup && first && E.daysBetween(first, today()) < 6) return "";
    return '<button class="banner act" data-a="tab" data-v="settings"><b>Time to back up</b>Your records are only on this phone. Save a copy to Google Drive.</button>';
  }

  const SWAP = '<svg viewBox="0 0 20 20"><path d="M4 7h11l-3-3M16 13H5l3 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  /** The other exercises that could fill one slot of a day's workout. */
  function swapSheet(idx, slot) {
    const day = E.planDay(idx), w = E.buildWorkout(st, idx, minutesFor(day), { warmup: !ranToday(idx), mode: modeOpt() });
    const cur = w.items.filter(function (it) { return it.slot === slot; })[0], opts = E.swapOptions(st, idx, slot, w.mode);
    if (!cur || !opts.length) return;
    openSheet("<h2>Swap " + esc(cur.name) + "</h2><p>These do the same job" + (w.mode ? ": the gym's first, then the bodyweight ones open at your tier" : " and are open at your tier") +
      ". Your pick stays until you shuffle.</p>" + '<div class="exlist">' + opts.map(function (k) {
        return '<button class="exrow" data-a="swapPick" data-idx="' + idx + '" data-slot="' + slot + '" data-key="' + k + '">' + thumb(k) + '<span class="nm">' + esc(WB.exercises[k].name) +
          "<small>Goal " + esc(goalWords(k)) + '</small></span><span class="chev">&rsaquo;</span></button>';
      }).join("") + '</div><button class="btn" style="margin-top:8px" data-a="closeSheet">Keep ' + esc(cur.name) + "</button>");
  }
  /** How the person feels before today's workout (Today's strength card; for this day, until the app closes): "ready",
      "tired" (the easier day) or "sore" (rest or mobility suggested; the workout waits, held). */
  function feelOf(idx) { return (ui.feel && ui.feel.idx === idx && ui.feel.v) || (comeback() ? "tired" : "ready"); }
  /** In the first week back after two weeks or more off, a workout starts as the easier day (Ready gives the full one). */
  function comeback() { return E.backAfterBreak(st, today()); }
  function mobilityButton() { return '<button class="btn" style="margin-top:10px" data-a="extra" data-v="mobility">Mobility, about ' + E.guideMinutes(E.MOBILITY) + " minutes</button>"; }
  function feelRow(day) {
    const f = feelOf(day.idx);
    return '<div class="seglabel">How do you feel?</div><div class="seg feel" role="group" aria-label="How do you feel?">' +
      [["ready", "Ready"], ["tired", "A bit tired"], ["sore", "Sore or unwell"]].map(function (o) {
        return '<button class="' + (f === o[0] ? "on" : "") + '" data-a="feel" data-idx="' + day.idx + '" data-v="' + o[0] + '" aria-pressed="' + (f === o[0]) + '">' + o[1] + "</button>";
      }).join("") + "</div>" +
      (f === "tired" ? '<p class="small feelnote">' + (!(ui.feel && ui.feel.idx === day.idx) && comeback() ? "You are back after a break, so this starts as an easier day. Ready gives the full workout. " : "") +
        "An easier day: each goal a step lower and one set fewer. It counts as done, and your goals stay where they are for next time.</p>" : "") +
      (f === "sore" ? '<div class="banner held feelnote"><b>Rest is training too</b>Sore muscles, a cold or an ache that sharpens are reasons to rest. This workout waits for you: missed days are held, not lost. ' +
        "If it is only stiffness from training, gentle mobility helps." + mobilityButton() + "</div>" : "");
  }
  /** The exercises the person has done before (any set logged): an exercise not in it is new to them, and the workout
      list and the set screen say so, with the way to its how-to. */
  function doneKeys() {
    const out = {};
    st.history.forEach(function (h) { h.items.forEach(function (it) { if (it.sets && it.sets.length) out[it.key] = true; }); });
    return out;
  }
  /** What each exercise needs set out, from its directions (a floor, and a door frame or wall held only for balance at
      first, are left out). In the order they are listed. */
  const KIT = {
    table_hang: ["table"], row_bent: ["table"], row_straight: ["table"], row_elev: ["table", "chair"], archer_row: ["table"], chin_row: ["table"],
    reverse_hyper: ["table"], incline_pushup: ["chair", "wall"], decline_pushup: ["chair"], elevated_pike: ["chair"], wall_handstand: ["wall"],
    chair_dip: ["chair", "wall"], chair_dip_straight: ["chair", "wall"], counter_dip: ["counter"], lsit: ["chairs2"], chair_squat: ["chair"],
    pistol_chair: ["chair"], bulgarian: ["chair"], step_up: ["chair", "wall"], sl_hip_thrust: ["couch"], slider_curl: ["towel"], sl_slider_curl: ["towel"],
    nordic: ["couch", "cushion"], calf_raise: ["step", "wall"], sl_calf_raise: ["step", "wall"], copenhagen: ["bench"], copenhagen_long: ["bench"],
    ytw: ["towel"], toe_raise: ["wall"], wall_angel: ["wall"], thoracic_ext: ["chair"], hip_flexor_stretch: ["cushion"], calf_stretch: ["wall"],
    hamstring_stretch: ["towel"],
  };
  const KIT_ORDER = ["table", "chairs2", "chair", "bench", "couch", "step", "counter", "towel", "cushion", "wall"];
  const KIT_WORDS = { table: "a sturdy table", chairs2: "two sturdy chairs", chair: "a sturdy chair", bench: "a bench, couch or chair", couch: "a heavy couch or a bed",
    step: "a step", counter: "a kitchen counter's corner", towel: "a towel", cushion: "a cushion", wall: "a clear stretch of wall" };
  function andList(words) { return words.length > 1 ? words.slice(0, -1).join(", ") + " and " + words[words.length - 1] : words[0] || ""; }
  /** "Set out a sturdy table and a towel." for a workout's exercises and cool-down, or nothing; in the gym, what it
      uses there first ("You'll use dumbbells and the cable tower."). */
  function kitLine(moves) {
    const want = {}, keys = moves.map(function (m) { return m.key; }), inGym = keys.some(isGym), also = [];
    moves.forEach(function (m) { (KIT[m.key] || []).forEach(function (k) { want[k] = true; }); });
    if (want.chairs2) delete want.chair;
    // (in the gym, its bench stands in for a chair or the couch, and a mat for a cushion)
    if (inGym) ["chair", "chairs2", "bench", "couch", "cushion"].forEach(function (k) { if (want[k]) { also.push(k === "cushion" ? "mat" : "bench"); delete want[k]; } });
    const words = KIT_ORDER.filter(function (k) { return want[k]; }).map(function (k) { return KIT_WORDS[k]; });
    // the dumbbells by their weights, to take from the rack at the start ("the 15, 20 and 25 lb dumbbells")
    const dbs = [];
    moves.forEach(function (m) { if (m.gym && m.weight != null && (m.load === "db1" || m.load === "db2") && dbs.indexOf(m.weight) < 0) dbs.push(m.weight); });
    const gym = gymKitWords(keys, also, dbs.sort(function (a, b) { return a - b; }));
    if (!words.length && !gym) return "";
    return '<p class="small kitline">' + (gym ? "<b>You'll use</b> " + esc(gym) + "." + (words.length ? " " : "") : "") +
      (words.length ? "<b>Set out</b> " + esc(andList(words)) + "." : "") + "</p>";
  }

  // ------------------------------------------------------------ gym mode
  // A workout can be done in the person's gym instead (gym.js: their dumbbells, bench, cable tower, pull-up bar and
  // stability balls): Today's strength card switches between the two, and the choice stays for the next workout.
  function gymMode() { return st.settings.mode === "gym"; }
  function modeOpt() { return gymMode() ? "gym" : null; }
  function isGym(key) { return E.isGym(key); }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  /** How a gym exercise is loaded, in words: "25 lb dumbbells", "one 25 lb dumbbell", "40 lb on the cable" or "body weight". */
  function weightWords(w, load) {
    if (w == null) return "body weight";
    return load === "db2" ? w + " lb dumbbells" : load === "db1" ? "one " + w + " lb dumbbell" : w + " lb on the cable";
  }
  /** The same, spoken: "25 pound dumbbells", "40 pounds on the cable". */
  function sayWeight(w, load) { return load === "cable" ? w + " pounds on the cable" : weightWords(w, load).replace(" lb", " pound"); }
  /** An exercise's goal now, in words (a gym one's with its weight). */
  function goalWords(k) {
    if (isGym(k)) { const g = E.gymOf(st, k), x = E.GYM.ex[k]; return E.fmtDose(g.reps, x.unit) + (g.w != null ? " at " + E.fmtWeight(g.w, x.load) : ""); }
    return E.fmtDose(E.goalOf(st, k), E.LEVELS[k].unit);
  }
  const GYM_KIT_ORDER = ["db", "bench", "cable", "bar", "ball", "mat", "boxer"];
  /** What gym exercises use, in words: "dumbbells and the adjustable bench" (nothing for none). */
  function gymKitWords(keys, also, dbs) {
    const want = {};
    keys.forEach(function (k) { if (isGym(k)) E.GYM.ex[k].kit.forEach(function (x) { want[x] = true; }); });
    (also || []).forEach(function (x) { want[x] = true; });
    return andList(GYM_KIT_ORDER.filter(function (k) { return want[k]; }).map(function (k) {
      return k === "db" && dbs && dbs.length ? "the " + andList(dbs.map(String)) + " lb dumbbells" : E.GYM.kit[k];
    }));
  }
  // the gym's kit as small pictures, for its exercises in lists (there are no figures of them)
  const KIT_ICONS = {
    db: '<svg viewBox="0 0 48 32" aria-hidden="true"><g fill="#334155"><rect x="13" y="14" width="22" height="4" rx="2"/><path d="M5 8h6l2 3v10l-2 3H5l-2-3V11z"/><path d="M43 8h-6l-2 3v10l2 3h6l2-3V11z"/></g></svg>',
    cable: '<svg viewBox="0 0 48 32" aria-hidden="true"><g fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3v27M4 30h11"/><circle cx="15" cy="8" r="3.5"/><path d="M18 10l15 12"/><path d="M30 25a5 5 0 0 1 8-6"/></g><rect x="5" y="15" width="8" height="9" rx="1.5" fill="#334155"/></svg>',
    bar: '<svg viewBox="0 0 48 32" aria-hidden="true"><g fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round"><path d="M4 7h40M9 7v23M39 7v23"/><path d="M19 7v6M29 7v6"/></g><circle cx="24" cy="18" r="4" fill="#334155"/></svg>',
    ball: '<svg viewBox="0 0 48 32" aria-hidden="true"><circle cx="24" cy="16" r="13" fill="#334155"/><path d="M13 10c7 3 15 3 22 0M12 20c8 4 16 4 24 0" fill="none" stroke="#e9edf3" stroke-width="2" stroke-linecap="round"/></svg>',
    boxer: '<svg viewBox="0 0 48 32" aria-hidden="true"><path d="M17 6h12a7 7 0 0 1 7 7v5a6 6 0 0 1-6 6H18a6 6 0 0 1-6-6v-7a5 5 0 0 1 5-5z" fill="#334155"/><path d="M14 13a4 4 0 0 1 4-4h2v8h-2a4 4 0 0 1-4-4z" fill="#56637a"/><rect x="16" y="24" width="15" height="4" rx="1.5" fill="#56637a"/></svg>',
  };
  function gymIcon(key) { const k = E.GYM.ex[key].kit; return KIT_ICONS[k.indexOf("cable") >= 0 ? "cable" : k.indexOf("bar") >= 0 ? "bar" : k.indexOf("db") >= 0 ? "db" : k.indexOf("boxer") >= 0 ? "boxer" : "ball"]; }
  /** A gym exercise on the stage: the muscles it works, and what it uses. */
  function gymStage(key, tap, small) {
    const x = E.GYM.ex[key], inner = muscleMap(x.prim, x.sec), called = esc(x.name);
    return '<div class="stage gymstage' + (small ? " sm" : "") + '">' + (tap ? '<button class="stage-fig" data-a="howto" data-key="' + esc(key) + '" aria-label="' + called + ': how to do it">' + inner + "</button>"
      : '<div class="stage-fig" role="img" aria-label="' + called + ': the muscles it works">' + inner + "</div>") +
      '<span class="gymkit">' + gymIcon(key) + esc(cap(gymKitWords([key]))) + "</span>" +
      '<div class="stage-key"><span><i class="m1"></i>Main</span><span><i class="m2"></i>Also</span></div>' +
      (tap && !small ? '<button class="stage-chip howchip" data-a="howto" data-key="' + esc(key) + '" aria-hidden="true" tabindex="-1">How to</button>' : "") + "</div>";
  }
  /** Said once, the first time Gym is chosen (until a gym workout is saved or it is put away): how the weights work. */
  function gymTip() {
    if (!gymMode() || st.gymTip || st.history.some(function (h) { return h.mode === "gym"; })) return "";
    return '<div class="banner gymtip"><b>New to gym mode?</b>Every weight starts light. On a set, &minus; and + change it, and the app keeps your choice. ' +
      "Met at the top of its reps on every set, it goes up by itself. Your heaviest dumbbells: Settings, Your gym (" + E.gymSet(st).dbMax + " lb)." +
      '<button class="link" data-a="gymTipDone">Got it</button></div>';
  }
  /** Calisthenics or Gym, for the next workout (Today's strength card). */
  function modeRow() {
    const gym = gymMode();
    return '<div class="seg mode" role="group" aria-label="Train with">' + [["cal", "Calisthenics"], ["gym", "Gym"]].map(function (o) {
      const on = (o[0] === "gym") === gym;
      return '<button class="' + (on ? "on" : "") + '" data-a="mode" data-v="' + o[0] + '" aria-pressed="' + on + '">' + o[1] + "</button>";
    }).join("") + "</div>";
  }
  function strengthBlock(day) {
    const minutes = minutesFor(day), easy = feelOf(day.idx) !== "ready";
    const w = E.buildWorkout(st, day.idx, minutes, { warmup: !ranToday(day.idx), easy: easy, mode: modeOpt() });
    const sets = w.items.reduce(function (t, it) { return t + it.sets; }, 0);
    const est = Math.round(w.estSeconds / 60);
    let html = (w.mobilityOnly ? "" : modeRow() + gymTip()) + (w.items.length ? stage(w.items[0].key, 0, false, true) : "");
    if (w.mobilityOnly) {
      html += '<p class="fitline">Gentle mobility only, about ' + est + " minutes.</p>";
    } else {
      html += '<div class="timepick"><button data-a="minus" data-idx="' + day.idx + '" aria-label="Less time">&minus;</button>' +
        '<div class="val">' + minutes + "<small>min</small></div>" +
        '<button data-a="plus" data-idx="' + day.idx + '" aria-label="More time">+</button></div><div class="quick">' +
        [10, 20, 30, 45, 60].map(function (m) { return '<button class="' + (m === minutes ? "on" : "") + '" data-a="quick" data-idx="' + day.idx + '" data-v="' + m + '">' + m + "</button>"; }).join("") + "</div>";
      let line = "<b>" + plural(w.items.length, "exercise") + ", " + plural(sets, "set") + "</b>, about " + est + " min";
      if (w.easy) line += ", an easier day.";
      else if (w.tooTight) line += ". This is the least that keeps your posture work, and it runs over.";
      else if (w.maxedOut) line += ". That's all this tier has for today, so you'd finish early.";
      else line += " with warm-up and cool-down.";
      html += '<p class="fitline">' + line + "</p>";
    }
    if (!w.mobilityOnly) html += feelRow(day);
    w.tests.forEach(function (g) {
      const gs = E.groupStatus(st, g);
      html += '<div class="banner act"><b>Test first: ' + esc(gs.name) + "</b>You earned it. Record the test to reach Tier " + (gs.tier + 1) + ".</div>";
    });
    (w.testsWait || []).forEach(function (g) {
      const gs = E.groupStatus(st, g);
      html += '<div class="banner"><b>' + esc(gs.name) + " test earned</b>It is a bodyweight test, so it waits for a Calisthenics workout: switch above to take it today.</div>";
    });
    html += '<div class="exlist">';
    const known = doneKeys(), anyDone = st.history.length > 0;
    w.items.forEach(function (it) {
      const others = it.fixed ? 0 : E.swapOptions(st, day.idx, it.slot, w.mode).length, isNew = anyDone && !known[it.key];
      html += '<div class="exrow"><button class="exmain" data-a="howto" data-key="' + it.key + '">' + thumb(it.key) + '<span class="nm">' + esc(it.name) +
        (it.fixed ? '<span class="tag">POSTURE</span>' : "") + (isNew ? '<span class="tag new">NEW</span>' : "") + "<small>" + esc(E.GROUPS[it.group]) + " &middot; " +
        (it.gym ? esc(cap(weightWords(it.weight, it.load))) : "Tier " + st.tiers[it.group]) + (isNew ? " &middot; tap for how to" : "") + "</small></span>" +
        '<span class="dose">' + it.sets + " &times; " + esc(E.fmtDose(it.goal, it.unit)) + "</span></button>" +
        (others ? '<button class="swapbtn" data-a="swap" data-idx="' + day.idx + '" data-slot="' + it.slot + '" aria-label="Swap ' + esc(it.name) + ' for another exercise">' + SWAP + "</button>" : "") + "</div>";
    });
    html += "</div>";
    w.cool.length && w.mobilityOnly && (html += '<div class="exlist">' + w.cool.map(function (g) {
      return '<button class="exrow" data-a="howto" data-key="' + g.key + '"><span class="nm">' + esc(g.label) + '</span><span class="dose">' + esc(E.fmtDose(g.amount, g.unit)) + "</span></button>";
    }).join("") + "</div>");
    if (!w.mobilityOnly) html += kitLine(w.items.concat(w.cool));
    html += '<div class="stack"><button class="btn primary" data-a="start" data-idx="' + day.idx + '">Start workout</button>';
    if (!w.mobilityOnly) html += '<button class="btn ghost" data-a="shuffle" data-idx="' + day.idx + '">Shuffle exercises</button>';
    html += "</div>";
    if (!w.mobilityOnly && !st.active && E.canStart(st, day.idx, today())) html += '<button class="linkbtn" data-a="logAsk" data-idx="' + day.idx + '">Did it without the app? Log it</button>';
    return html;
  }

  function runBlock(day) {
    const r = day.run;
    let target = "";
    if (r.test) target = "Record your mile time.";
    else if (r.miles != null) target = "Target " + r.miles + " mi. Within 10% counts as met.";
    else if (r.minutes != null) target = "Target " + r.minutes + " minutes of run/walk. Within 10% counts as met.";
    const last = st.runs.filter(function (x) { return x.distanceMi && x.durationSec; }).pop();
    const lastLine = last ? '<p class="small" style="margin-bottom:8px">Your last run: ' + last.distanceMi + " mi in " + E.fmtClock(last.durationSec) +
      (last.paceSec ? ", " + E.fmtClock(last.paceSec) + " a mile" : "") + ", on " + dateLong(last.date) + ".</p>" : "";
    const guide = runGuide(day), h = heatToday();
    const heatLink = E.runKind(r) === "walkrun" ? "" : '<button class="fixlink" data-a="heatAsk">' + (h ? "Heat today: " +
      (h.pct ? "paces about " + h.pct + "% slower" : "no change needed") + ". Change" : "Hot or humid? Adjust today's paces") + "</button>";
    const mill = gymMode() && !r.race ? '<p class="small kitline"><b>On a treadmill?</b> Set a 1% incline: it feels closer to running outside.' +
      (E.runKind(r) === "hills" ? " For the hill repeats, raise the incline for each uphill." : "") + " Then type in the distance and time from its screen (No screenshot? Type it in).</p>" : "";
    return '<div class="eyebrow">Run</div>' + stage("running", 0, false, true) + "<h3>" + esc(r.title) + '</h3><p class="small" style="margin-bottom:8px">' + esc(r.detail) + "</p>" + lastLine + mill +
      (guide ? '<p class="small" style="margin-bottom:8px">' + esc(guide) + "</p>" : "") + heatLink +
      '<p class="fitline"><b>' + esc(target) + "</b> Record it in MapMyRun, then upload the summary screenshot." +
      (E.runSteps(r) ? " The timer calls out each part as you go." : "") + "</p>" +
      '<div class="stack">' + timerButton(day) + '<button class="btn primary" data-a="shot" data-idx="' + day.idx + '">Upload MapMyRun screenshot</button>' +
      '<button class="btn ghost" data-a="typeRun" data-idx="' + day.idx + '">No screenshot? Type it in</button></div>';
  }

  function dayCard(day, eyebrow, cls) {
    const dn = st.done[day.idx] || {};
    const toRace = Math.max(0, E.daysBetween(today(), WB.race));
    let html = '<div class="card hero"><div class="eyebrow ' + (cls || "") + '">' + esc(eyebrow) + "</div><h2>" + esc(day.title) + "</h2>";
    html += '<div class="chips"><span class="chip">' + esc(day.focus) + '</span><span class="chip">' + esc(day.phase) + "</span>" + (day.cutback ? '<span class="chip">Cutback week</span>' : "") + "</div>";
    if (day.note) html += '<p class="small" style="margin-bottom:12px">' + esc(day.note) + "</p>";
    html += '<div class="planbar"><i style="width:' + Math.max(2, Math.round(day.idx / E.TOTAL_DAYS * 100)) + '%"></i></div>' +
      '<div class="planline"><span>Week ' + day.w + " of 52</span><span>" + plural(toRace, "day") + " to the marathon</span></div>";
    html += "</div>";
    if (day.run) {
      html += '<div class="card">' + (dn.run ? '<div class="eyebrow good">Run done</div><p class="small" style="margin-top:4px">' + esc(day.run.title) + "</p>" : runBlock(day)) + "</div>";
    }
    if (day.strength) {
      html += '<div class="card">' + (dn.strength ? '<div class="eyebrow good">Strength done</div>' : (day.run ? '<div class="eyebrow">Strength</div><div style="height:8px"></div>' : "") + strengthBlock(day)) + "</div>";
    }
    return html;
  }

  /** The short guided sessions besides the day's workout: the daily posture snack, gentle mobility (rest days, or a day
      too sore to train) and a stretch after a run. Each is a list of guided moves, done like a cool-down. */
  const EXTRAS = {
    snack: { title: "Posture snack", list: "SNACK", done: "Posture snack done" },
    mobility: { title: "Mobility", list: "MOBILITY", done: "Mobility done" },
    stretch: { title: "Stretch after your run", list: "AFTER_RUN", done: "Stretch done" },
  };
  function extraDone(kind, t) { return kind === "snack" ? !!st.snacks[t] : (st.extras[t] || []).indexOf(kind) >= 0; }
  function markExtra(kind, t) {
    if (kind === "snack") { st.snacks[t] = true; return; }
    const list = st.extras[t] = st.extras[t] || [];
    if (list.indexOf(kind) < 0) list.push(kind);
  }
  function startExtra(kind) {
    const x = EXTRAS[kind];
    if (!x) return;
    if (st.active) { toast("Finish or discard your paused workout first."); return; }
    const moves = E[x.list].map(function (g) { return Object.assign({}, g, { phase: kind }); });
    startSession({ idx: null, title: x.title, minutes: E.guideMinutes(moves) + 1, items: [], warmup: [], tests: [], cool: moves }, { kind: kind });
    renderSession();
  }
  /** The bottom of Today: the short things beside the plan, as one checklist. The posture snack always; with rich (the
      plan under way), the stretch once a run is logged today, mobility on Sundays, the posture photo on a Sunday it is
      due (once there is a first one), and any of them done today. The rest are a tap away underneath. */
  function alsoToday(t, rich) {
    const rows = [], has = {}, sunday = E.isSunday(t), photos = st.photos || [];
    const row = function (a, v, title, sub, done, right) {
      return '<button class="also' + (done ? " on" : "") + '" data-a="' + a + '"' + (v ? ' data-v="' + v + '"' : "") + '><i aria-hidden="true"></i><span class="nm">' + title +
        "<small>" + sub + '</small></span><span class="r">' + (done ? "Done" : right) + "</span></button>";
    };
    if (rich && (st.runs.some(function (r) { return r.date === t; }) || extraDone("stretch", t))) {
      has.stretch = true;
      rows.push(row("extra", "stretch", "Stretch after your run", "Calves, hamstrings and hip flexors, gently", extraDone("stretch", t), E.guideMinutes(E.AFTER_RUN) + " min"));
    }
    if (rich && (sunday || extraDone("mobility", t))) {
      has.mobility = true;
      rows.push(row("extra", "mobility", sunday ? "Rest-day mobility" : "Mobility", "Optional: back, chest, hips and legs", extraDone("mobility", t), E.guideMinutes(E.MOBILITY) + " min"));
    }
    const shotToday = photos.some(function (p) { return p.date === t; });
    if (rich && (shotToday || (sunday && photos.length && photoDue(t)))) {
      rows.push(row(shotToday ? "photos" : "photoAdd", "", "Posture photo", shotToday ? "Kept on this phone" : "4 weeks on: from the side, same spot and distance", shotToday, "Due"));
    }
    const snack = !!st.snacks[t];
    rows.push(row("snack", "", "Posture snack", snack ? "Nice. Back at it tomorrow." : "Every day: chin tucks, chest stretch, wall angels", snack, "2 min"));
    const links = [["mobility", "Mobility", E.MOBILITY], ["stretch", "Stretch after a run", E.AFTER_RUN]].filter(function (x) { return !has[x[0]]; }).map(function (x) {
      return '<button class="linkbtn" data-a="extra" data-v="' + x[0] + '">' + x[1] + ", " + E.guideMinutes(x[2]) + " min" + (extraDone(x[0], t) ? " &#10003;" : "") + "</button>";
    });
    return '<div class="card alsocard"><div class="eyebrow">Also today</div>' + rows.join("") + (links.length ? '<div class="extras">' + links.join("") + "</div>" : "") + "</div>";
  }

  /** In the first week of each phase of the plan, a card on Today saying what the phase is about (the workbook's own
      words), until "Got it". */
  function phaseCard(t) {
    if (t < WB.start || t > WB.race) return "";
    const w = Math.floor(E.daysBetween(WB.start, t) / 7) + 1, ph = (WB.phases || []).filter(function (p) { return p.a === w; })[0];
    if (!ph || (st.phaseSeen && st.phaseSeen[ph.name])) return "";
    return '<div class="card"><div class="eyebrow good">' + (w === 1 ? "The first phase" : "A new phase") + " &middot; weeks " + ph.a + " to " + ph.b + "</div><h3>" + esc(ph.name) + "</h3>" +
      '<p class="small" style="margin-bottom:10px">' + esc(ph.desc) + '</p><button class="btn" data-a="phaseDone" data-v="' + esc(ph.name) + '">Got it</button></div>';
  }
  // Opened in a Safari tab on an iPhone or iPad (not from the Home Screen): a word on adding it there, once. From the
  // Home Screen it fills the screen and works offline, and Safari does not clear its records after a week or so unused,
  // as it may for a website. The Home Screen app keeps its own records, so a backup carries any made in the tab.
  function homeScreenCard() {
    if (PREVIEW || st.homeHint) return "";
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (!ios || navigator.standalone !== false) return "";
    return '<div class="card"><div class="eyebrow">Tip</div><h3>Add it to your Home Screen</h3>' +
      '<p class="small">In Safari, tap Share, then <b>Add to Home Screen</b>. Opened from there it fills the screen, works offline ' +
      "and keeps your records: Safari may clear a website's saved data if it goes unused for a week or so, but not an app on " +
      "the Home Screen.</p>" +
      '<p class="small" style="margin-bottom:10px">The Home Screen app keeps records of its own. If you have some here already, ' +
      "back them up first (Settings, Back up records) and restore that file in the Home Screen app.</p>" +
      '<button class="btn" data-a="homeHintDone">Got it</button></div>';
  }

  function viewToday() {
    const t = today(), s = E.status(st, t);
    const by = doneDates(), run = s.started ? streakDays(t, by) : 0;
    let html = '<div class="head"><div><div class="eyebrow">' + dateLong(t) + "</div><h1>Today</h1></div>" +
      (run > 1 ? '<div class="streak" aria-label="' + run + ' days in a row">' + FLAME + "<b>" + run + "</b>in a row</div>" : "") + "</div>";
    // a first open: the choice of start comes first, and no week of the workbook's own dates (nothing is missed yet)
    const welcome = freshStartCard(t);
    if (s.started && s.head !== null && !welcome) html += weekStrip(t, by);
    html += previewBanner();
    // a workout left part-way comes first: it is what the person was doing
    if (st.active) html += '<button class="banner act" data-a="resumeSession"><b>Resume your workout</b>' + esc(st.active.title) + " is paused where you left it.</button>";
    html += welcome;
    // the welcome or what's-new card stays a week from the day it is first shown, or until "Got it"
    if ((st.intro || 0) < INTRO) {
      // a later card counts its own week; whether it greets someone new is settled when it is first shown, so a record made
      // that day keeps "What the app does", and someone updating with records reads what is new
      if (st.introFor !== INTRO || !st.introSince) { st.introFor = INTRO; st.introSince = t; st.introNew = fresh(); save(); }
      else if (E.daysBetween(st.introSince, t) >= 7) { st.intro = INTRO; save(); }
    }
    if ((st.intro || 0) < INTRO) {
      // someone new gets the essentials, in the order they'll meet them; someone updating gets what is new
      if (st.introNew) html += '<div class="card tipscard"><div class="eyebrow good">What the app does</div><ul class="tips">' +
        "<li><b>Today</b> gives you the day's workout and run. Tap an exercise to see how it's done; Start counts your sets and rests and cues you by voice.</li>" +
        "<li><b>How do you feel?</b> before a workout: a bit tired makes an easier day; sore or unwell suggests rest or gentle mobility.</li>" +
        "<li><b>Runs</b>: record each in MapMyRun, then upload its summary screenshot, or type the numbers. The run timer calls out each part as you go.</li>" +
        "<li><b>Missed a day?</b> Nothing is skipped: the workout waits and the later ones move back. Trained without the app? Log it afterwards.</li>" +
        "<li><b>Progress</b> keeps your records, your training load, your race times predicted, and posture photos if you take them.</li>" +
        "<li><b>Back up</b> once a week (Settings) to Google Drive: your records are only on this phone.</li>" +
        "<li><b>How the plan works</b>, in Settings, says the rules in short.</li></ul>" +
        '<button class="btn" data-a="introDone">Got it</button></div>';
      else html += '<div class="card tipscard"><div class="eyebrow good">New in this version</div><ul class="tips">' + firstOf(
        "<li><b>Gym mode</b>: switch any workout to Gym on Today, for exercises with your gym's dumbbells, bench, cable tower, pull-up bar, stability balls and boxing trainer, " +
        "each one shown moving, with its equipment. Weights go up by themselves (Settings, Your gym).</li>" +
        "<li><b>A new name</b>: Strong to 26.2.</li>" +
        "<li><b>Your plan, your dates</b>: day 1 on any day, a marathon date the plan fits to, a starting tier for each group, and a restart (Settings, Your plan). " +
        "Behind? Today can move the plan to today instead.</li>" +
        "<li><b>Trained without the app?</b> Under a workout on Today: Did it without the app? Log it. A run or a workout can go on the day you did it.</li>" +
        "<li><b>A slip put right</b>: change or delete a run (under it in the day's sheet on the Calendar, or in Your runs), or undo the latest workout. " +
        "Numbers that look like a slip get a word before they are saved.</li>" +
        "<li><b>Yours</b>, in each how-to: change an exercise's goal by hand, and keep a note that shows each time you do it.</li>" +
        "<li><b>Skip or swap</b>: on an exercise's first set, swap it for another that does the same job.</li>" +
        "<li><b>Running in the heat</b>: on a run's card, the temperature and dew point slow that day's paces to match.</li>" +
        "<li><b>Set out</b>: Today's workout says what to have ready, and marks the exercises <b>new</b> to you.</li>" +
        "<li><b>A pocket lock</b> on the run timer: taps are ignored until you hold to unlock.</li>") + "</ul>" +
        '<button class="btn" data-a="introDone">Got it</button></div>';
    }
    html += homeScreenCard() + phaseCard(t);
    if (B3 && B3.can() && st.settings.body == null) {
      html += '<div class="card"><div class="eyebrow good">New</div><h3>A realistic figure</h3><p class="small" style="margin-bottom:10px">' +
        "Each exercise can now be shown by a realistic 3D woman or man instead of the drawing. You can change this any time in Settings.</p>" + bodyButtons() + "</div>";
    }
    if (s.head === null) {
      html += finishCard();
      return html + alsoToday(t, false);
    }
    html += backupBanner();
    const pending = pendingStart(t);
    if (!s.started || pending) {
      html += '<div class="card"><div class="eyebrow">Training starts ' + dateLong(pending || WB.start) + "</div><h2>Get ready</h2>" +
        '<p class="small" style="margin-bottom:6px">Marathon: ' + dateFull(WB.race) + ". Tick these off before day 1, " + dateLong(pending || WB.start) + ".</p>";
      E.PREP_ITEMS.map(planText).forEach(function (text, i) {
        html += '<button class="check' + (st.prep[i] ? " on" : "") + '" data-a="prep" data-v="' + i + '"><i></i><span>' + esc(text) + "</span></button>";
      });
      html += "</div>";
      html += '<div class="card"><h3>Try the app first</h3><p class="small" style="margin-bottom:10px">Practice with your first workout. Nothing is saved.</p><button class="btn" data-a="practice">Practice a workout</button></div>';
      return html + alsoToday(t, false);
    }
    // only a real jump changes the catch-up advice: "higher than usual" comes every few weeks with real training, often
    // the week after a cutback, and is fine for a while
    const load = E.trainingLoad(st, t), big = load.level === "jump";
    // (a first open: the choice, above, without the workouts held since the plan began)
    if (welcome) return html + alsoToday(t, false);
    html += raceWeekBanner(t) + behindBanner(s, big) + loadBanner(t) + shoeBanner(t);
    const head = E.planDay(s.head);
    if (!s.canStart) {
      // Nothing is waiting: today is finished, or it's the rest day.
      const sunday = E.isSunday(t);
      const summary = E.weekSummary(st, Math.max(1, Math.floor(E.daysBetween(WB.start, t) / 7) + 1));
      html += '<div class="card"><div class="eyebrow good">' + (sunday ? "Rest day" : "Done for today") + "</div><h2>" + (sunday ? "Recovery is when you get stronger" : "Nice work") + "</h2>";
      html += (sunday ? "" : todayRecap(t)) + nextDayBlock(head, t) + "</div>";
      if (sunday) {
        html += '<div class="card"><div class="eyebrow">Week ' + summary.w + " review</div>" +
          '<div class="listrow"><span>Workouts done</span><span>' + summary.done + " of " + summary.total + (summary.gym ? "<small>&middot; " + summary.gym + " in the gym</small>" : "") + "</span></div>" +
          '<div class="listrow"><span>Miles run</span><span>' + summary.miles.toFixed(1) + (summary.planned ? " of " + summary.planned : "") + "</span></div>" +
          '<div class="listrow"><span>Longest run</span><span>' + summary.longest.toFixed(1) + " mi</span></div>" +
          '<div class="listrow"><span>Exercises that fell short</span><span>' + summary.shorts + "</span></div>" + feltRow(summary) + loadRow(t) + bestsRow(summary.w) + "</div>";
        html += weekAheadCard(summary.w + 1);
      }
      return html + alsoToday(t, true);
    }
    let eyebrow = "Today's workout", cls = "";
    if (s.heldFrom) { eyebrow = "Held from " + dateLong(s.heldFrom); cls = "held"; }
    if (E.isSunday(t)) html += '<div class="banner"><b>Today is your rest day</b>' + (big ? "After a week this big, resting is the better choice. The held workouts wait for you."
      : "You\'re behind, so you can catch up today if you feel up to it. Resting is fine too.") + "</div>";
    else if (doneTodayCount() > 0) html += '<div class="banner good"><b>Today\'s workout is done</b>' + (big ? "This next one can wait for tomorrow: after a week this big, one a day is enough."
      : "This next one is optional, to win a day back. Only if you feel good.") + "</div>";
    html += dayCard(head, eyebrow, cls);
    return html + alsoToday(t, true);
  }

  // ------------------------------------------------------------ the run timer (run/walk, timed runs, intervals, hills, the mile)
  // The day's run as timed steps (E.runSteps), called out by voice and bells, kept by the clock in st.runTimer
  // ({ idx, date, startedAt, i, stepStart, pausedAt, pausedMs, took, spoken, marks, ended }) so a locked screen or a
  // reopened app finds the right step. Shown in #runtimer, over everything. An iPhone stops sounds while locked, so the
  // screen is kept on; whatever was missed is said on coming back.
  const TIMER_NAME = { walkrun: "Run/walk timer", continuous: "Run timer", test: "Mile test timer", intervals: "Interval timer", hills: "Hill repeats timer", tempo: "Tempo run timer", pace: "Marathon-pace timer" };
  /** The goal marathon pace, a mile, in words for the voice and as m:ss, when a goal time is set (Settings, Running). */
  function goalPace() { return st.settings.goalSec ? Math.round(st.settings.goalSec / 26.2188 * heatK()) : null; }
  /** Today's heat as the person gave it (Hot or humid? on a run card): { date, t, dp (°F), sum, pct, dewGuessed }, or
      null on any other day. */
  function heatToday() { const h = st.heat; return h && h.date === today() ? h : null; }
  /** How much today's paces slow for the heat: 1 on a cool day, 1.045 for 4.5%. */
  function heatK() { const h = heatToday(); return h && h.pct ? 1 + h.pct / 100 : 1; }
  /** A tempo part's target, from the latest prediction: between the 10K and half-marathon paces ([fast, slow] seconds a
      mile), or null with no prediction yet. */
  function tempoPace() { const rp = racePaces(), k = heatK(); return rp ? [Math.round(rp.k10 * k), Math.round(rp.half * k)] : null; }
  let timerTick = null;
  function timerSteps(t) { const rs = E.runSteps(E.planDay(t.idx).run); return rs ? rs : { kind: "", steps: [] }; }
  function durWords(sec) {
    const m = Math.floor(sec / 60), s = Math.round(sec % 60);
    return (m ? m + (m === 1 ? " minute" : " minutes") : "") + (m && s ? " " : "") + (s || !m ? s + " seconds" : "");
  }
  // a count down rounds up (it reads 0:01 until the second is out), a stopwatch down, a result to the nearest second
  function clockOf(ms) { return E.fmtClock(Math.max(0, Math.ceil(ms / 1000))); }
  function clockUp(ms) { return E.fmtClock(Math.max(0, Math.floor(ms / 1000))); }
  function clockRound(ms) { return E.fmtClock(Math.max(0, Math.round(ms / 1000))); }
  /** What the voice says as a step starts (fresh), or on coming back to one already under way. */
  function stepWords(s, kind, fresh, leftMs) {
    if (!fresh) return s.label + (s.sec != null ? ", " + durWords(Math.ceil(leftMs / 1000)) + " left." : ". " + (s.say || s.sub));
    if (s.say) return s.say + (s.pace === "marathon" && goalPace() ? " Your goal pace: " + durWords(goalPace()) + " a mile." : "") +
      (s.pace === "tempo" && tempoPace() ? " About " + durWords(tempoPace()[0]) + " to " + durWords(tempoPace()[1]) + " a mile." : "");
    const last = s.round && s.round === s.rounds && s.rounds > 1;
    switch (s.k) {
      case "warm": return "Warm up. " + s.sub + ", " + durWords(s.sec) + ".";
      case "run": return kind === "continuous" ? "Run " + durWords(s.sec) + " without stopping, at an easy, chatty pace." :
        (last ? "Last round. " : "") + "Run, " + durWords(s.sec) + ", easy." + (!last && s.round ? " Round " + s.round + " of " + s.rounds + "." : "");
      case "walk": case "easy": return s.sub.replace(/ · .*/, "").replace(/^Round .*/, "Walk") + ", " + durWords(s.sec) + ".";
      case "hard": return (last ? "Last one. " : "") + s.label + ", " + durWords(s.sec) + "." + (!last ? " " + (kind === "hills" ? "Repeat " : "Interval ") + s.round + " of " + s.rounds + "." : "");
      case "down": return "Walk or jog back down. Tap Next at the bottom.";
      case "mile": return "Mile. Go! As fast as you can hold evenly. Tap Done at one mile.";
      case "cool": return "Cool down. " + s.sub + ", " + durWords(s.sec) + ".";
    }
    return s.label + ".";
  }
  /** The run's own measure from the timer: run/walk minutes (rounds), the continuous run's minutes, the mile's time. */
  function timerMeasure(t, rs, at) {
    const took = function (j) { return t.took && t.took[j] != null ? t.took[j] : j < at.i ? rs.steps[j].sec * 1000 : j === at.i ? at.inStep : 0; };
    if (rs.kind === "test") { const j = rs.steps.findIndex(function (s) { return s.k === "mile"; }); return t.took && t.took[j] != null ? t.took[j] : null; }
    if (rs.kind === "tempo" || rs.kind === "pace") return at.done ? at.active : null;
    if (!rs.measure) return null;
    let ms = 0;
    for (let j = rs.measure.from; j < rs.measure.to; j++) ms += took(j);
    if (rs.measure.extra && at.i >= rs.measure.to) ms += Math.min(rs.measure.extra * 1000, took(rs.measure.to));
    return ms;
  }
  function timerStrip(rs, at) {
    const segs = rs.steps.map(function (s, j) {
      const len = s.sec != null ? s.sec : s.est || 60, cls = "k-" + s.k + (j < at.i ? " past" : j === at.i ? " now" : "");
      return '<i class="' + cls + '" style="flex-grow:' + len + '"></i>';
    }).join("");
    return '<div class="t-strip" aria-hidden="true">' + segs + "</div>";
  }
  function renderTimer() {
    const t = st.runTimer, box = $("#runtimer");
    if (!t) return;
    const rs = timerSteps(t), now = Date.now(), at = E.timerAt(t, rs.steps, now), day = E.planDay(t.idx);
    if (at.done || t.ended) { box.innerHTML = timerEndHtml(t, rs, at, day); return; }
    const s = rs.steps[at.i], next = rs.steps[at.i + 1], paused = t.pausedAt != null;
    let html = '<div class="s-top"><button class="pausebtn" data-a="' + (paused ? "timerResume" : "timerPause") + '">' + (paused ? "Resume" : "Pause") + "</button>" +
      '<div class="s-bar"><i id="tBar" style="width:' + Math.round(E.timerProgress(rs.steps, at) * 100) + '%"></i></div><div class="s-clock" id="tClock">' + clockUp(at.active) + "</div>" +
      '<button class="lockbtn" data-a="timerLock" aria-label="Lock against pocket taps">' + LOCK + "</button></div>";
    html += '<div class="t-body' + (paused ? " paused" : "") + '"><div class="eyebrow">' + esc(TIMER_NAME[rs.kind] || "Run timer") + " &middot; Week " + day.w + "</div>" +
      '<div class="t-main"><div class="t-phase k-' + s.k + '" id="tPhase">' + (paused ? "Paused" : esc(s.label)) + "</div>" +
      '<div class="t-sub">' + esc(s.sub) + (s.pace === "marathon" && goalPace() ? " Goal pace " + E.fmtClock(goalPace()) + " a mile." : "") +
        (s.pace === "tempo" && tempoPace() ? " About " + E.fmtClock(tempoPace()[0]) + " to " + E.fmtClock(tempoPace()[1]) + " a mile." : "") + "</div>" +
      '<div class="t-count" id="tCount" aria-live="off">' + (s.sec != null ? clockOf(at.left) : clockUp(at.inStep)) + "</div>" +
      '<div class="t-countlabel">' + (s.sec != null ? "left" : s.k === "mile" ? "your mile so far" : "so far") + "</div>" +
      timerStrip(rs, at) +
      '<div class="t-next">' + (next ? "Next: " + esc(next.label) + (next.sec != null ? " " + E.fmtClock(next.sec) : "") : "Last step") + "</div></div>" +
      '<div class="stack t-buttons">' + (paused ? '<button class="btn primary" data-a="timerResume">Resume</button>' :
        s.sec == null ? '<button class="btn primary" data-a="timerNext">' + (next ? (s.k === "mile" ? "Done: one mile" : "Next") : "Done") + "</button>" : "") +
      '<button class="btn ghost" data-a="timerEndAsk">End</button></div>' +
      '<p class="small t-note">Keep the app open and the screen on: the iPhone stops sounds while it is locked. The timer keeps time anyway, and says where you are when you come back. ' +
      "In a pocket? The lock at the top ignores taps until you hold to unlock.</p></div>";
    box.innerHTML = html;
  }
  function timerEndHtml(t, rs, at, day) {
    const ms = timerMeasure(t, rs, at), all = at.active, finished = at.done;
    const parts = rs.kind === "tempo" || rs.kind === "pace" ? rs.steps.map(function (s, j) {
      const took = t.took && t.took[j];
      if (took == null || !s.miles) return "";
      return '<div class="listrow"><span>' + esc(s.label) + "<small> &middot; " + s.miles + " mi</small></span><span>" + clockRound(took) + " &middot; " + E.fmtClock(Math.round(took / 1000 / s.miles)) + "/mi</span></div>";
    }).join("") : "";
    const what = parts ? parts + (rs.kind === "pace" && goalPace() ? '<p class="small" style="margin-top:8px">Goal pace ' + E.fmtClock(goalPace()) + " a mile.</p>" : "")
      : rs.kind === "test" ? (ms != null ? "Your mile: <b>" + clockRound(ms) + "</b>, by the timer." : "The mile was not timed.")
      : rs.kind === "walkrun" || rs.kind === "continuous" ? (ms != null ? "<b>" + clockRound(ms) + "</b> of " + (rs.kind === "walkrun" ? "run/walk" : "running") + " (the plan: " + day.run.minutes + " min), " + clockRound(all) + " in all." : "")
      : clockRound(all) + " in all.";
    const canSave = ms != null && ms >= 1000 && !(st.done[t.idx] || {}).run;
    return '<div class="t-body t-end"><div class="eyebrow good">' + (finished ? "Done" : "Ended") + "</div><h2>" + esc(day.run.title) + "</h2>" +
      (parts ? '<div style="margin-bottom:16px">' + what + "</div>" : "<p>" + what + "</p>") +
      '<div class="stack">' + (canSave ? '<button class="btn primary" data-a="timerSave">Save this run</button>' : "") +
      (!(st.done[t.idx] || {}).run ? '<button class="btn' + (canSave ? "" : " primary") + '" data-a="timerShot">Upload MapMyRun screenshot</button>' : "") +
      '<button class="btn ghost" data-a="timerClose">Close</button></div>' +
      (canSave ? '<p class="small t-note">' + (rs.kind === "test" ? "Save this run records the timer's time for the mile." : rs.miles ? "Save this run records the timer's time for the " + rs.miles + " miles planned; change the distance if MapMyRun says otherwise." : "Save this run records the timer's time; you can add the distance from MapMyRun.") + "</p>" : "") + "</div>";
  }
  function showTimer() {
    const box = $("#runtimer");
    box.hidden = false;
    document.body.style.overflow = "hidden";
    renderTimer();
    clearInterval(timerTick);
    timerTick = setInterval(tickTimer, 250);
    const t = st.runTimer, rs = timerSteps(t);
    if (t.ended || E.timerAt(t, rs.steps, Date.now()).done) return;
    Cues.keepAwake().then(function (ok) {
      if (!ok && !ui.lockWarned) { ui.lockWarned = true; toast("Screen may sleep. Set Auto-Lock to Never while running."); }
    });
  }
  /** The run timer locked against pocket taps: a see-through layer over everything that takes every tap, and a button
      held for most of a second to take it away. The timer runs and speaks on underneath. */
  const LOCK = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="9" width="12" height="8.5" rx="2" fill="currentColor"/><path d="M6.5 9V6.5a3.5 3.5 0 0 1 7 0V9" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  const UNLOCK_MS = 800;
  function showLock() {
    if ($("#tlock")) return;
    const el = document.createElement("div");
    el.id = "tlock"; el.className = "tlock";
    el.innerHTML = '<div class="tlock-box">' + LOCK + "<b>Locked</b><span>Taps are ignored, so a pocket can't pause or skip.</span>" +
      '<button class="tlock-btn" id="tUnlock" aria-label="Hold to unlock"><i></i><em>Hold to unlock</em></button></div>';
    document.body.appendChild(el);
    let timer = null;
    const btn = el.querySelector("#tUnlock"), stop = function () { clearTimeout(timer); timer = null; btn.classList.remove("holding"); };
    btn.addEventListener("pointerdown", function (ev) { ev.preventDefault(); btn.classList.add("holding"); timer = setTimeout(function () { stop(); hideLock(); Cues.tick(); }, UNLOCK_MS); });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (t) { btn.addEventListener(t, stop); });
    btn.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });
    // for a screen reader, a double tap held, or a keyboard: the same hold, as a plain press of the button
    btn.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); hideLock(); } });
    el.addEventListener("click", function (ev) { ev.stopPropagation(); ev.preventDefault(); }, true);
  }
  function hideLock() { const el = $("#tlock"); if (el) el.remove(); }
  function hideTimer() {
    hideLock();
    clearInterval(timerTick); timerTick = null;
    const box = $("#runtimer");
    box.hidden = true; box.innerHTML = "";
    document.body.style.overflow = st.active && !$("#session").hidden ? "hidden" : "";
    Cues.letSleep(); Cues.hush();
  }
  /** Each quarter second: the step by the clock, its bells and words, the numbers on the screen. */
  function tickTimer(comingBack) {
    const t = st.runTimer;
    if (!t || $("#runtimer").hidden) return;
    const rs = timerSteps(t), now = Date.now(), at = E.timerAt(t, rs.steps, now);
    if (t.ended) return;
    if (at.done) {
      if (t.spoken !== "end") { t.spoken = "end"; Cues.letSleep(); Cues.cheer(); Cues.say(rs.kind === "test" && timerMeasure(t, rs, at) != null ? "Done. Your mile: " + durWords(Math.round(timerMeasure(t, rs, at) / 1000)) + ". Well done!" : "Done. Well done!"); save(); renderTimer(); }
      return;
    }
    if (t.pausedAt != null) return;
    const s = rs.steps[at.i];
    if (t.spoken !== at.i) {
      const fresh = at.inStep < 2500 && !comingBack;
      t.spoken = at.i; t.marks = {};
      if (fresh) Cues.go();
      Cues.say(stepWords(s, rs.kind, fresh, at.left));
      save(); renderTimer();
      return;
    }
    // the last three seconds of a timed step: a count; along the way, a word at halfway and a minute out on long ones
    if (s.sec != null) {
      const left = Math.ceil(at.left / 1000);
      t.marks = t.marks || {};
      if (left <= 3 && left >= 1 && !t.marks["c" + left]) { t.marks["c" + left] = 1; Cues.tick(); }
      if ((s.k === "run" || s.k === "hard") && s.sec >= 360 && at.inStep >= s.sec * 500 && !t.marks.half) { t.marks.half = 1; Cues.say("Halfway."); }
      if (s.sec >= 180 && left <= 60 && left > 55 && !t.marks.min) { t.marks.min = 1; Cues.say("One minute left."); }
    }
    if (comingBack && t.spoken === at.i) Cues.say(stepWords(s, rs.kind, false, at.left));
    const c = $("#tCount"), k = $("#tClock"), b = $("#tBar");
    if (c) c.textContent = s.sec != null ? clockOf(at.left) : clockUp(at.inStep);
    if (k) k.textContent = clockUp(at.active);
    if (b) b.style.width = Math.round(E.timerProgress(rs.steps, at) * 100) + "%";
    if (now - (t.savedAt || 0) > 5000) { t.savedAt = now; save(); }
  }
  /** Run day card: the timer button, when the day's run is one the timer can call out. */
  function timerButton(day) {
    const rs = E.runSteps(day.run);
    if (!rs) return "";
    const on = st.runTimer && st.runTimer.idx === day.idx && !st.runTimer.ended;
    return '<button class="btn" data-a="timerStart" data-idx="' + day.idx + '">' + (on ? "Back to the timer" : esc(TIMER_NAME[rs.kind])) + "</button>";
  }

  // ------------------------------------------------------------ reminders in the phone's Calendar
  // The app cannot remind while it is closed; Calendar can. Settings makes a calendar file (E.reminderIcs) of the
  // reminders picked here, kept in st.settings.remind ({ train: { on, at: "HH:MM" }, ... }) for next time.
  const REMIND_AT = { train: "07:00", snack: "12:30", review: "18:00" };
  const REMIND_ROWS = [["train", "Training", "plan"], ["snack", "Posture snack", "Every day, 2 minutes"], ["review", "Weekly review and backup", "rest"]];
  /** A reminder row's days, in the plan's own weekdays. */
  function remindDays(r) { return r[2] === "plan" ? wd(0) + " to " + wd(5) : r[2] === "rest" ? wd(6) + "s" : r[2]; }
  /** {d0} to {d6}: the plan's weekdays by name; {race}: the marathon's date (the workbook's get-ready list says them). */
  function planText(text) { return String(text).replace(/\{d(\d)\}/g, function (m, d) { return wd(+d); }).replace(/\{race\}/g, dateFull(WB.race)); }
  function remindOf(kind) {
    const r = (st.settings.remind || {})[kind] || {};
    return { on: r.on !== false, at: /^\d\d:\d\d$/.test(r.at || "") ? r.at : REMIND_AT[kind] };
  }
  function clock12(hm) { const h = +hm.slice(0, 2), m = hm.slice(3); return (h % 12 || 12) + (m === "00" ? "" : ":" + m) + (h < 12 ? " am" : " pm"); }
  function remindSheet() {
    openSheet("<h2>Reminders in Calendar</h2><p>The app cannot remind you while it is closed, but your iPhone's Calendar can. " +
      "Pick the times and the app makes a calendar file of them. Each reminder repeats until race day, with an alert.</p>" +
      '<div class="remind">' + REMIND_ROWS.map(function (r) {
        const o = remindOf(r[0]);
        return '<div class="remrow"><button class="switch" data-a="remToggle" data-v="' + r[0] + '" aria-pressed="' + o.on + '"><span>' + r[1] + "<small>" + remindDays(r) + "</small></span>" +
          '<em class="' + (o.on ? "on" : "") + '">' + (o.on ? "On" : "Off") + "</em></button>" +
          '<input type="time" id="rem_' + r[0] + '" value="' + o.at + '" aria-label="' + r[1] + ' reminder time"' + (o.on ? "" : " disabled") + "></div>";
      }).join("") + "</div>" +
      '<p class="small">Race day, ' + dateFull(E.WB.race) + ", is added as well, with an alert at 7 pm the evening before.</p>" +
      '<p class="small">Next, in the share menu: <b>Save to Files</b>, then open the file in the Files app and tap <b>Add All</b>. ' +
      "Mailing it to yourself works too: tap the file in the email. To stop them later, open one in Calendar, tap Delete Event, then Delete All Future Events" +
      (st.settings.remindMade ? ". If you added a file before, delete those first, so they are not there twice." : ".") + "</p>" +
      '<div class="stack"><button class="btn primary" data-a="ics">Make calendar file</button><button class="btn ghost" data-a="closeSheet">Cancel</button></div>');
  }

  // ------------------------------------------------------------ about this app: its version, and phone details for Claude
  // Nothing on this phone has been seen by Claude, so when something does not work there, these details (what the
  // phone and browser are, what the 3D, voice, sound, screen and storage can do, and any errors kept by errors.js) can
  // be copied into the chat. No workouts, runs or notes go in them.
  if (window.caches && caches.keys) caches.keys().then(function (keys) {
    const k = keys.filter(function (x) { return /^calisthenics-/.test(x); })[0];
    if (k) ui.version = k.replace("calisthenics-", "");
  }).catch(function () { /* no offline copy */ });
  function mbOf(n) { return n == null ? "?" : n >= 1073741824 ? (n / 1073741824).toFixed(1) + " GB" : (n / 1048576).toFixed(1) + " MB"; }
  async function phoneDetails() {
    const L = ["Strong to 26.2: phone details (no workouts, runs or notes)"];
    L.push("Version: " + (ui.version ? ui.version + " (saved for offline use)" : "no offline copy") + (PREVIEW ? ", preview build" : ""));
    L.push("Phone: " + navigator.userAgent);
    const standalone = navigator.standalone === true || (window.matchMedia && matchMedia("(display-mode: standalone)").matches);
    L.push("Opened: " + (standalone ? "from the Home Screen" : "in a browser tab"));
    L.push("Screen: " + screen.width + "x" + screen.height + " at " + (window.devicePixelRatio || 1) + "x, window " + innerWidth + "x" + innerHeight +
      (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches ? ", Reduce Motion on" : ""));
    let gfx = "no WebGL";
    try {
      const c = document.createElement("canvas"), gl = c.getContext("webgl2") || c.getContext("webgl");
      if (gl) {
        gfx = (typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext ? "WebGL 2" : "WebGL 1") + ", " + gl.getParameter(gl.RENDERER) + ", textures up to " + gl.getParameter(gl.MAX_TEXTURE_SIZE);
        const lose = gl.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
      }
    } catch (e) { gfx = "WebGL error: " + e.message; }
    L.push("Graphics: " + gfx);
    L.push("3D figure: " + (!B3 ? "not loaded" : "chosen " + (st.settings.body || "not yet") + ", showing " + B3.showing() + (B3.loading() ? ", loading" : "") +
      (B3.why() ? ", " + B3.why() + (B3.error() ? " (" + B3.error() + ")" : "") : "") + ", drawn lighter: " + (B3.lighter && B3.lighter() ? "yes" : "no")));
    L.push("Voice: " + (st.settings.voice ? "on" : "off") + ", " + ("speechSynthesis" in window ? Cues.voiceList().length + " English voices, chosen: " + (Cues.voiceName() || "the phone's default") + ", speed " + (st.settings.voiceRate || "normal") : "no speech on this browser"));
    L.push("Sound: beeps " + (st.settings.beeps ? "on" : "off") + ", audio " + Cues.audioState());
    L.push("Keep screen on: " + ("wakeLock" in navigator ? "supported" : "not supported"));
    const kb = (localStorage.getItem("calisthenics.v1") || "").length / 1024;
    let storage = "records " + (kb < 1 ? "under 1 KB" : Math.round(kb) + " KB");
    try { if (navigator.storage && navigator.storage.estimate) { const est = await navigator.storage.estimate(); storage += ", this app uses " + mbOf(est.usage) + " of " + mbOf(est.quota); } } catch (e) { /* not told */ }
    try { if (navigator.storage && navigator.storage.persisted) storage += ", kept for good: " + ((await navigator.storage.persisted()) ? "yes" : "no"); } catch (e) { /* not told */ }
    L.push("Storage: " + storage + (st.lastBackup ? ", last backup " + st.lastBackup : ", no backup yet"));
    const s = E.status(st, today()), head = s.head != null ? E.planDay(s.head) : null;
    L.push("Plan: today " + today() + (head ? ", next workout week " + head.w + " (" + head.short + ")" : "") + ", " + s.behind + " behind" +
      (st.from ? ", started from day " + st.from : "") + (st.active ? ", a workout part-way" : "") + (st.runTimer ? ", the run timer going" : ""));
    const errs = window.CalErrors ? CalErrors.list() : [];
    L.push("Errors kept: " + (errs.length ? errs.length : "none"));
    errs.forEach(function (x) { L.push("  " + String(x.t).replace("T", " ").slice(0, 19) + "  " + x.m + (x.w ? "  at " + x.w : "") + (x.n > 1 ? "  (" + x.n + " times)" : "")); });
    return L.join("\n");
  }
  async function detailsSheet() {
    openSheet("<h2>Phone details for Claude</h2><p>Gathering&hellip;</p>");
    ui.details = await phoneDetails();
    openSheet("<h2>Phone details for Claude</h2><p>If something in the app does not work, copy this and paste it into your chat with Claude. " +
      "It holds no workouts, runs or notes: only what the phone is, what it can do, and any errors the app met.</p>" +
      '<pre class="diag" id="diagText">' + esc(ui.details) + "</pre>" +
      '<div class="stack"><button class="btn primary" data-a="diagCopy">Copy</button>' +
      (window.CalErrors && CalErrors.list().length ? '<button class="btn" data-a="diagClear">Clear the errors kept</button>' : "") +
      '<button class="btn ghost" data-a="closeSheet">Done</button></div>');
  }

  // ------------------------------------------------------------ how the plan works (Settings; Calendar): the rules in short
  // Written from the rules in engine.js and the user's own answers (HANDOFF.md); change it with them.
  const GUIDE = [
    ["week", "Your week", function () {
      return "<p>" + wd(0) + ": upper back, biceps and lower back. " + wd(1) + ": a run, then obliques and abs. " + wd(2) + ": legs and glutes. " +
        wd(3) + ": a run, then hips, shins and lower back. " + wd(4) + ": chest, shoulders, triceps and abs. " + wd(5) + ": the long run. " +
        wd(6) + ": rest, and the week's review on Today.</p><p>Your plan's weeks begin on the weekday of its day 1" + (wd(0) === "Monday" ? ", a Monday" : "") +
        ". Settings, Your plan, can start it again from any day.</p>";
    }],
    ["plan", "Your plan's dates and level", "<p>Day 1 can be any day: today, or one you pick (Settings, Your plan). Your plan's weeks then begin on that weekday, " +
      "and the marathon is 52 weeks after it. Or pick the marathon's date and the plan fits to the time there is: with less than 52 weeks you start at a later " +
      "week, the days before it let go and nothing behind; with more, week 1 begins 52 weeks before the race, and until then you get ready.</p>" +
      "<p>Starting level: a tier for each group. Back after a break, or already strong? Start each group where you can do its exercises well.</p>" +
      "<p>Restart any time, from the same place: your records stay (workouts, runs, personal records, photos and notes), the plan's days so far are set aside, " +
      "and the new plan counts its own weeks.</p>"],
    ["missed", "Missed a day?", "<p>Nothing is skipped. The oldest workout you have not done stays first, and the later ones move back. " +
      "Two in a day, or training on your rest day, wins days back. Today says how many you are behind, and when, at one a day, you would reach the marathon workout.</p>" +
      "<p>Rather go on than catch up? Today can move your plan to today: the waiting workout becomes today's, and the days after it and the marathon move later by as much.</p>" +
      "<p>Back after two weeks or more off, your first week's workouts start as the easier day (Ready, before you start, gives the full one). " +
      "After a week far bigger than usual, Today says to catch up one a day.</p>" +
      "<p>Trained without the app, or logging a day late? Under a workout on Today, Did it without the app? takes the sets you did, " +
      "and a run or a workout logged afterwards can go on the day it was done, up to a week back.</p>"],
    ["picks", "Which exercises", "<p>Each part of a workout is picked at random from the exercises for that muscle group at or below your tier, " +
      "keeping the workbook's balance: always a row, a lower-back move, and posture work on pull and push days. " +
      "A workout stays as it is until you shuffle it, and you can swap any one exercise for another that does the same job: " +
      "before you start, or in the workout on its first set (Skip or swap), if it hurts or the furniture isn't there.</p>"],
    ["gym", "Gym mode", "<p>Each workout can be done in your gym instead: switch Calisthenics to Gym on Today, before you start. The day keeps its job and its " +
      "balance, and each part that the gym does well is done there: rows on the cable or with dumbbells, goblet squats, Romanian deadlifts, dumbbell presses, " +
      "face pulls and the Pallof press, chin-ups on the bar, rollouts on the ball, rounds on the boxing trainer. Posture moves such as wall angels, and moves the gym has nothing better for, stay as they are.</p>" +
      "<p>Each gym exercise has a weight and a reps goal. Meet the goal on every set and it rises a rep; at the top of its range the weight goes up " +
      "(5 lb on dumbbells, one step on the cable) and the reps start again. On a set, - and + change the weight for the sets still to come, and the weight you finish on is yours from then on. " +
      "Cutback weeks and the last weeks go a step lighter. Your heaviest dumbbells and the cable's steps: Settings, Your gym. " +
      "The warm-up starts with three easy minutes on a bike or the elliptical (one or two in a 10 or 20 minute workout).</p>" +
      "<p>The tiers and their tests come from the Calisthenics workouts: a test that is due waits for one. Runs are the same in either mode; on a treadmill, set a 1% incline.</p>"],
    ["time", "How long it takes", "<p>Pick the minutes before you start. The app adds or drops exercises and sets to fit, never the posture work, " +
      "and stretches or trims the rests within the workbook's ranges: 60 to 90 seconds between sets, 30 to 45 on core and posture work. " +
      "Shorter or longer rests: Settings, Workout. Short on time part-way? Pause, then Short on time, or Finish early.</p>"],
    ["goals", "Goals", "<p>Every exercise has a goal: reps, or seconds held. Meet it on every set and it rises next time, by one rep or 5 seconds, " +
      "or straight to your lowest set if you beat it by more. Fall short and the goal stays until you meet it; the workout still counts, " +
      "and the shortfall is kept.</p><p>Cutback weeks make goals a step easier, and the last three weeks lighter still, so you arrive fresh. " +
      "Those easier goals do not raise them.</p><p>A goal clearly too easy or too hard can be changed by hand: tap the exercise for its how-to, " +
      "then Yours. There too, a note of your own for the exercise, shown each time you do it.</p>"],
    ["tiers", "Tiers and tests", "<p>Each muscle group has its own tier: Push, Pull, Legs, Core and Lower Back. When you reach the top goal on all " +
      "of a group's main exercises, it has earned its test, and its next workout opens with it: as many push-ups as you can, for one. " +
      "Record it and the group moves up a tier, and harder exercises join the mix. Each test is compared with your last; there is no pass mark.</p>" +
      "<p>Push may not get more than one tier ahead of Pull, for your posture. There are no tests in the last four weeks.</p>"],
    ["runs", "Runs", function () { return "<p>" + wd(1) + ", " + wd(3) + " and " + wd(5) + ". Record each in MapMyRun, then upload its summary screenshot (it is read on this phone, " +
      "and you can correct any number) or type it in. Within 10% of the target counts as met; a shorter run still counts, and the shortfall is kept.</p>" +
      "<p>On days set in minutes (run/walk, the mile test, intervals, hill repeats) the run timer calls out each part, and can save the run at its time. " +
      "Running with the phone in a pocket? Its lock (top right) ignores taps until you hold to unlock. " +
      "On tempo and marathon-pace runs it calls each part too; you tap at the end of each, and it shows each part's pace (and your goal pace, if you set a goal time).</p>" +
      "<p>Progress predicts your race times from the latest mile test, and from the half-marathon trial once you have run it. The marathon is a range: " +
      "first marathons often come out slower than the formula says. Settings counts the miles on your running shoes.</p>" +
      "<p>Hot or humid? On the run's card, give the temperature and the dew point from the Weather app: today's paces slow to match. " +
      "A run saved that day keeps it, so its time counts as a cool day's in your predictions and your easy pace.</p>"; }],
    ["load", "Training load", "<p>Each workout's and run's minutes, times how hard it felt (your answer from 1 to 10 at the end; a 5 if you skip it). " +
      "Progress compares the last 7 days with a usual week, the average of the 3 weeks before. Following the plan keeps it steady. " +
      "A big jump, more than one and a half times your usual week, usually comes from catching up on missed days or coming back after a break; " +
      "Today says so then. Keep the next few days easy, and choose A bit tired before a workout if you are.</p>" +
      "<p>For race day, Progress has a race-day plan (Race times): the pace for the first miles and after, the clock at each marker, " +
      "when to take carbs, and the race week's checklist. In race week it is at the top of Today.</p>"],
    ["posture", "Posture", "<p>The posture snack takes 2 minutes a day: chin tucks, the doorway chest stretch and wall angels. " +
      "The wall test, on Progress and in the Pull test, measures the gap between the back of your head and the wall: smaller is better. The workbook's rule is to do at least as much " +
      "pull work as push work; Progress shows how this week compares.</p>"],
    ["mobility", "Mobility and stretching", "<p><b>Mobility</b> (about 7 minutes) is gentle moves for your back, chest, hips and legs: for the rest day, or a day " +
      "you feel sore or unwell (How do you feel?, before a workout). <b>Stretch after a run</b> (about 4 minutes) is calves, hamstrings and hip flexors. " +
      "Both are under the posture snack on Today any day, are optional and don't change your plan. Stretch gently, never into pain.</p>"],
    ["records", "Your records", "<p>They are kept only on this phone. Back up once a week (Settings, Back up records) to Google Drive through the " +
      "share menu, and restore that file on a new phone. The training table is for reading, not for restoring.</p>" +
      "<p>A slip can be put right. A run: tap Change or delete under it in the day's sheet on the Calendar, or tap it in Your runs (Progress). " +
      "The latest workout: Undo this workout in its day's sheet takes it off and puts its goals back as they were, and the workout waits again.</p>"],
    ["sound", "Sound and the screen", "<p>The voice and bells need the silent switch off and the volume up. An iPhone stops a web app's sounds while it is " +
      "locked, so keep the app open with the screen on during a workout or the run timer; both keep time anyway. " +
      "Which voice, and how fast: Settings, Cues.</p>"],
    ["updates", "Updates", "<p>A new version downloads by itself when the app is open with internet. A bar at the top then says it is ready: tap it. " +
      "If no bar shows, close the app fully and open it again. Your records stay.</p>"],
  ];
  function guideSheet(open) {
    openSheet("<h2>How the plan works</h2><p>The rules of your plan, in short. Tap a question.</p><div class=\"guide\">" +
      GUIDE.map(function (g) {
        return '<details id="guide-' + g[0] + '"' + (g[0] === open ? " open" : "") + "><summary>" + esc(g[1]) + "</summary>" + (typeof g[2] === "function" ? g[2]() : g[2]) + "</details>";
      }).join("") + '</div><div class="stack"><button class="btn" data-a="closeSheet">Done</button></div>');
    if (open) { const el = $("#guide-" + open); if (el) el.scrollIntoView({ block: "start" }); }
  }

  // ------------------------------------------------------------ the voice (Settings, Cues): which of the phone's voices, how fast
  function voiceSheet() {
    const list = Cues.voiceList(), now = st.settings.voiceURI || "", rate = st.settings.voiceRate || "normal";
    const known = !now || list.some(function (v) { return v.uri === now; });
    const row = function (uri, name, small) {
      const on = uri === now || (!uri && !known);
      return '<button class="vrow' + (on ? " on" : "") + '" data-a="voiceSet" data-v="' + esc(uri) + '" aria-pressed="' + on + '"><span>' + esc(name) + "<small>" + esc(small) + "</small></span>" + (on ? "<em>Chosen</em>" : "") + "</button>";
    };
    const main = list.filter(function (v) { return !v.more; }), more = list.filter(function (v) { return v.more; });
    openSheet("<h2>Which voice</h2><p>The voice that calls out your sets, rests and runs. Tap one to hear it.</p>" +
      '<div class="seglabel">Speed</div><div class="seg">' + [["slow", "Slower"], ["normal", "Normal"], ["fast", "Faster"]].map(function (o) {
        return '<button class="' + (rate === o[0] ? "on" : "") + '" data-a="voiceRate" data-v="' + o[0] + '">' + o[1] + "</button>";
      }).join("") + "</div>" +
      '<div class="voices">' + row("", "Phone's default", "Whatever the iPhone uses") +
      main.map(function (v) { return row(v.uri, v.name, v.accent + (v.quality ? " · " + v.quality : "") + (v.isDefault ? " · the phone's default" : "")); }).join("") +
      (more.length ? (ui.voiceMore ? more.map(function (v) { return row(v.uri, v.name, v.accent + " · an older kind of voice"); }).join("")
        : '<button class="vrow more" data-a="voiceMore"><span>' + plural(more.length, "more voice") + "<small>An older, more robotic kind</small></span></button>") : "") +
      (list.length ? "" : '<p class="small">This phone has not listed its voices yet. Close this and open it again in a moment.</p>') + "</div>" +
      '<p class="small">For a more natural voice: on the iPhone, open Settings, then Accessibility, Spoken Content, Voices, English, and download one marked <b>Enhanced</b> or <b>Premium</b>. It then shows here, at the top.</p>' +
      '<div class="stack"><button class="btn" data-a="closeSheet">Done</button></div>');
  }

  /** Every workout (a row for each exercise), run, checkpoint test and wall test, oldest first, as a spreadsheet's rows. */
  function trainingCsv() {
    const head = ["Date", "Week", "Kind", "What", "Goal or target", "Done", "Time", "Pace per mile", "Result", "How hard (1-10)", "Details", "Note"], all = [];
    const feltWord = { back: "an easier day: back after a break", tired: "an easier day: a bit tired", sore: "an easier day: sore or unwell" };
    const word = function (it) {
      if (it.result === "met") return "Met";
      if (it.result === "short") return (E.partDone(it) ? "Part done" : "Short") + (it.planned ? " (" + it.sets.length + " of " + it.planned + " sets)" : "");
      if (it.result === "skipped") return it.notDone ? "Not done" : "Skipped";
      return "";
    };
    st.history.forEach(function (h) {
      const w = h.idx != null ? E.planDay(h.idx).w : "";
      h.items.forEach(function (it, i) {
        const details = i === 0 ? [h.mode === "gym" ? "In the gym" : "", h.logged ? "Logged afterwards" : "", feltWord[h.feel] || ""].filter(Boolean).join("; ") : "";
        const at = it.weight != null ? " at " + E.fmtWeight(it.weight, it.load) : "";
        const done = it.ws ? it.sets.map(function (v, n) { return v + " at " + E.fmtWeight(it.ws[n], it.load); }).join(" / ") : it.sets.join(" / ") + (it.sets.length ? at : "");
        all.push({ date: h.date, n: 0, row: [h.date, w, "Strength", it.name, E.fmtDose(it.goal, it.unit) + at, done, i === 0 && h.activeSec ? E.fmtClock(h.activeSec) : "", "", word(it),
          i === 0 && h.effort ? h.effort : "", details.charAt(0).toUpperCase() + details.slice(1), i === 0 && h.note ? h.note : ""] });
      });
    });
    st.runs.forEach(function (r) {
      all.push({ date: r.date, n: 1, row: [r.date, r.week || "", r.test ? "Mile test" : "Run", r.title || "Run", r.target || "", r.distanceMi != null ? r.distanceMi + " mi" : "",
        r.durationSec ? E.fmtClock(r.durationSec) : "", r.paceSec && !r.test ? E.fmtClock(r.paceSec) : "", { met: "Met", short: "Short", recorded: "Recorded" }[r.verdict] || "", r.effort || "",
        r.heat ? "In the heat: paces " + r.heat + "% slower" : "", r.note || ""] });
    });
    st.tests.forEach(function (x) {
      const vals = Object.keys(x.results).filter(function (k) { return x.results[k] != null; }).map(function (k) { return k + " " + x.results[k] + (k === "wall" ? " cm" : ""); }).join(", ");
      all.push({ date: x.date, n: 2, row: [x.date, "", "Checkpoint test", E.GROUPS[x.group] + " to Tier " + x.to, "", vals, "", "", "", "", "", ""] });
    });
    st.wall.forEach(function (x) { all.push({ date: x.date, n: 3, row: [x.date, "", "Wall test", "Gap from the back of the head to the wall", "Smaller is better", x.cm + " cm", "", "", "", "", "", ""] }); });
    // goals changed by hand (an exercise's how-to, Yours)
    st.events.forEach(function (e) {
      if (e.type === "goal" && WB.exercises[e.key]) all.push({ date: e.date, n: 5, row: [e.date, "", "Goal set by hand", WB.exercises[e.key].name, E.fmtDose(e.to, E.LEVELS[e.key].unit), "", "", "", "", "",
        e.from != null ? "Was " + E.fmtDose(e.from, E.LEVELS[e.key].unit) : "", ""] });
    });
    st.events.forEach(function (e) {
      if (e.type === "gym" && E.isGym(e.key)) {
        const x = E.GYM.ex[e.key], f = function (v) { return E.fmtDose(v.reps, x.unit) + (v.w != null ? " at " + E.fmtWeight(v.w, x.load) : ""); };
        all.push({ date: e.date, n: 5, row: [e.date, "", "Goal set by hand", x.name, f(e.to), "", "", "", "", "", e.from ? "Was " + f(e.from) : "", ""] });
      }
    });
    // the short guided sessions besides the plan: mobility and the stretch after a run (the daily snacks are left out)
    Object.keys(st.extras || {}).forEach(function (d) {
      (st.extras[d] || []).forEach(function (k) {
        if (k === "mobility" || k === "stretch") all.push({ date: d, n: 4, row: [d, "", k === "mobility" ? "Mobility" : "Stretch after a run", k === "mobility" ? "Back, chest, hips and legs" : "Calves, hamstrings and hip flexors",
          "About " + E.guideMinutes(k === "mobility" ? E.MOBILITY : E.AFTER_RUN) + " min", "Done", "", "", "", "", "", ""] });
      });
    });
    all.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.n - b.n; });
    return [head].concat(all.map(function (r) { return r.row; })).map(function (row) { return row.map(csvCell).join(","); }).join("\r\n") + "\r\n";
  }
  /** One cell: quoted where it holds a comma, a quote or a new line; text that a spreadsheet would read as a formula
      (starting with = + - or @) gets a space in front. */
  function csvCell(v) {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@]/.test(s) && isNaN(+s)) s = " " + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  /** An optional note for the person themself, kept with the workout or run (on this phone and in backups). */
  function noteField(id, value) {
    return '<label class="field note"><span>A note for yourself (optional)</span><textarea id="' + id + '" rows="2" maxlength="500" placeholder="How it went, anything sore, what to change">' + esc(value || "") + "</textarea></label>";
  }
  /** Every note, newest first: { date, what, note }. */
  function allNotes() {
    const out = [];
    st.history.forEach(function (h) { if (h.note) out.push({ date: h.date, what: h.idx != null ? E.planDay(h.idx).title : "Workout", note: h.note }); });
    st.runs.forEach(function (r) { if (r.note) out.push({ date: r.date, what: KIND_WORDS[r.idx != null ? E.runKind(E.planDay(r.idx).run) : ""] || "Run", note: r.note }); });
    return out.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  }
  function noteRow(n) {
    return '<div class="noterow"><small>' + dateLong(n.date) + " &middot; " + esc(n.what) + "</small><p>" + esc(n.note) + "</p></div>";
  }
  function notesCard() {
    const list = allNotes();
    if (!list.length) return "";
    return '<div class="card"><div class="eyebrow">Your notes</div>' + list.slice(0, 3).map(noteRow).join("") +
      (list.length > 3 ? '<button class="link" style="margin-top:6px" data-a="notesAll">All ' + list.length + " notes</button>" : "") + "</div>";
  }
  function notesAllSheet() {
    openSheet("<h2>Your notes</h2>" + allNotes().map(noteRow).join("") + '<button class="btn" style="margin-top:14px" data-a="closeSheet">Close</button>');
  }
  /** How hard the week felt, from the "How hard was it?" answers, beside the week before's. */
  function feltRow(sum) {
    if (sum.effort == null) return "";
    const before = sum.w > 1 ? E.weekSummary(st, sum.w - 1) : null;
    return '<div class="listrow"><span>How hard it felt<small> &middot; ' + plural(sum.rated, "answer") + (before && before.effort != null ? ", " + before.effort + " the week before" : "") +
      "</small></span><span>" + sum.effort + " of 10</span></div>";
  }
  /** What was done today, on the "Done for today" card: the workout and the run, any new best, and the way into the
      day's sets (the calendar's day sheet). */
  function todayRecap(t) {
    const hs = st.history.filter(function (h) { return h.date === t; }), rs = st.runs.filter(function (r) { return r.date === t; });
    if (!hs.length && !rs.length) return "";
    let html = '<div style="margin-top:8px">';
    hs.forEach(function (h) {
      const met = h.items.filter(function (it) { return it.result === "met"; }).length, mins = h.activeSec ? Math.round(h.activeSec / 60) : 0;
      html += '<div class="listrow"><span>Strength</span><span>' + met + " of " + h.items.length + " met" + (mins ? " &middot; " + mins + " min" : "") + "</span></div>";
    });
    rs.forEach(function (r) {
      const bits = [];
      if (r.distanceMi) bits.push(r.distanceMi + " mi");
      if (r.durationSec) bits.push(E.fmtClock(r.durationSec));
      if (r.paceSec && !r.test) bits.push(perMile(r.paceSec));
      html += '<div class="listrow"><span>' + (r.test ? "Mile test" : "Run") + "</span><span>" + esc(bits.join(" · ") || "Done") + "</span></div>";
    });
    // a new best: more in one set than on any earlier day
    const bests = [];
    hs.forEach(function (h) {
      h.items.forEach(function (it) {
        const top = it.sets.reduce(function (m, v) { return Math.max(m, v); }, 0);
        let before = -1;
        st.history.forEach(function (o) { if (o.date < t) o.items.forEach(function (x) { if (x.key === it.key) x.sets.forEach(function (v) { before = Math.max(before, v); }); }); });
        if (top && before >= 0 && top > before) bests.push(it.name + " " + E.fmtDose(top, it.unit));
      });
    });
    if (bests.length === 1) html += '<div class="listrow"><span>New best</span><span class="ok">' + esc(bests[0]) + "</span></div>";
    else if (bests.length) html += '<div class="listrow"><span>New bests</span><span class="ok">' + bests.length + '</span></div><p class="small" style="margin:0 0 4px">' + esc(bests.join(", ")) + ".</p>";
    return html + '<button class="link" style="margin-top:4px" data-a="day" data-v="' + t + '">' + (hs.length ? "See today\'s sets" : "See the day") + "</button></div>";
  }
  /** The next plan day, under "Done for today" and the rest day: when, what, and for a run its plan; for strength its
      focus and the time it is set to take. */
  function nextDayBlock(day, t) {
    const when = day.date === E.addDays(t, 1) ? "Tomorrow" : "Next", what = day.run ? day.run.title : day.focus + " &middot; about " + minutesFor(day) + " min";
    return '<div class="nextday"><div class="eyebrow">' + when + " &middot; " + dateLong(day.date) + "</div><b>" + esc(day.title) + '</b><p class="small">' + (day.run ? esc(what) : what) + "</p></div>";
  }
  /** The week ahead, under Sunday's review: what kind of week it is, its runs (the long one marked), and any muscle
      group whose test is ready (it opens that group's next workout). */
  function weekAheadCard(w) {
    if (w > 52) return "";
    const days = [];
    for (let d = 0; d < 6; d++) days.push(E.planDay((w - 1) * 7 + d));
    const ready = E.GROUP_ORDER.filter(function (g) { return E.groupStatus(st, g).testReady; }).map(function (g) { return E.GROUPS[g]; });
    let html = '<div class="card"><div class="eyebrow">Week ' + w + " ahead</div>" +
      '<p class="small" style="margin-bottom:8px">' + esc(days[0].phase) + (days[0].cutback ? ": an easier week, to recover" : "") + "</p>";
    const f = E.runFacts(st, (w - 1) * 7);
    days.forEach(function (x) {
      if (!x.run) return;
      const day = E.toDate(x.date).toLocaleDateString("en-US", { weekday: "short" }), takes = runTakes(x.run, f);
      html += '<div class="listrow ahead"><b>' + day + "</b><span>" + esc(x.run.title) + (takes ? '<small class="takes">' + takes + "</small>" : "") + "</span>" +
        (x.d === 5 && !x.run.race && !/^long run/i.test(x.run.title) ? "<small>Long run</small>" : "") + "</div>";
    });
    if (ready.length) html += '<div class="listrow ahead"><b>Test</b><span>' + esc(ready.join(", ")) + ": ready, it opens the next workout for " + (ready.length > 1 ? "each" : "it") + "</span></div>";
    return html + "</div>";
  }

  // ------------------------------------------------------------ calendar
  function viewCalendar() {
    const t = today();
    if (!ui.month) ui.month = (t < WB.start ? WB.start : t).slice(0, 7);
    const parts = ui.month.split("-").map(Number);
    const first = new Date(parts[0], parts[1] - 1, 1);
    const count = new Date(parts[0], parts[1], 0).getDate();
    const proj = E.projection(st, t);
    const doneBy = doneDates();
    const eventsBy = {};
    st.events.forEach(function (e) { (eventsBy[e.date] = eventsBy[e.date] || []).push(e); });
    const s = E.status(st, t);
    let html = '<div class="head"><div><div class="eyebrow">Marathon ' + dateFull(WB.race) + "</div><h1>Calendar</h1></div></div>";
    html += behindBanner(s);
    html += yearCard(t);
    html += '<div class="calhead"><button data-a="month" data-v="-1" aria-label="Previous month">&lsaquo;</button><b>' +
      first.toLocaleDateString("en-US", { month: "long", year: "numeric" }) + '</b><button data-a="month" data-v="1" aria-label="Next month">&rsaquo;</button></div>';
    html += '<div class="grid">' + ["S", "M", "T", "W", "T", "F", "S"].map(function (d) { return '<div class="dow">' + d + "</div>"; }).join("");
    for (let i = 0; i < first.getDay(); i++) html += '<div class="cell out"></div>';
    for (let n = 1; n <= count; n++) {
      const date = ui.month + "-" + String(n).padStart(2, "0"), done = doneBy[date] || [];
      const offset = E.daysBetween(WB.start, date);
      const planned = offset >= 0 && offset < E.TOTAL_DAYS ? E.planDay(offset) : null;
      // one look for the whole app: the same circles as the week strip on Today
      let cls = "", mark = String(n), label = "", word = "";
      if (done.length) {
        const fell = done.some(function (idx) {
          const dn = st.done[idx];
          return (dn.strength && dn.strength.total && dn.strength.met < dn.strength.total) || (dn.run && dn.run.verdict === "short");
        });
        cls = fell ? "short" : "done";
        mark = fell ? DASH : CHECK;
        label = done.map(function (idx) { return E.planDay(idx).short; }).join("+");
        word = fell ? ", done, some goals missed" : ", done";
      } else if (date >= t) {
        const up = proj.byDate[date] || [];
        if (up.length) { label = E.planDay(up[0]).short + (up.length > 1 ? "+" : ""); if (date === t) cls = "next"; }
        else if (planned && planned.rest) { cls = "rest"; label = "REST"; }
      } else if (planned) {
        if (planned.rest) { cls = "rest"; label = "REST"; }
        else if (E.isLetGo(st, offset)) { cls = "gone"; label = planned.short; word = ", before your start"; }
        else { cls = "miss"; label = "MISS"; word = ", missed"; }
      }
      if (date === WB.race) { cls = "race"; label = "RACE"; }
      html += '<button class="cell ' + cls + (date === t ? " today" : "") + '" data-a="day" data-v="' + date + '" aria-label="' + dateLong(date) + word + '"><i>' + mark + "</i><span>" + esc(label) + "</span>" +
        ((eventsBy[date] || []).length ? '<em class="mark"></em>' : "") + "</button>";
    }
    html += "</div>";
    html += '<div class="legend"><span><i class="k done">' + CHECK + '</i>Goals met</span><span><i class="k short">' + DASH + '</i>Done, fell short</span><span><i class="k miss"></i>Missed, held</span><span><em class="mark"></em>Level up or block finished</span></div>';
    html += '<button class="linkbtn" data-a="guide" data-v="missed">How missed days work</button>';
    return html;
  }

  /** The whole plan on one line: a bar for each week, as tall as the miles it plans (the run/walk weeks, planned in
      minutes, a stub), the five phases under it, the mile tests, the half-marathon trial and the race over it. Weeks
      finished are lime, weeks gone by with a workout still to do amber, this week white. A finger drawn along it reads
      each week out; letting go shows that week's month below (`yearAt`, with the other pointer handlers). */
  const YEAR = { W: 330, H: 112, T: 20, B: 24 };
  function yearMarks() {
    if (YEAR.marks) return YEAR.marks;
    const m = {};
    for (let i = 0; i < E.TOTAL_DAYS; i++) {
      const d = E.planDay(i);
      if (d.run) { const k = E.runKind(d.run); if (k === "test" || k === "half" || k === "race") m[d.w] = k; }
    }
    return (YEAR.marks = m);
  }
  /** A week gone by: "done" (every workout of it done, or let go), "gone" (all of it before the person's start) or "open". */
  function weekState(w) {
    let done = 0, open = 0;
    for (let i = (w - 1) * 7; i < w * 7 && i < E.TOTAL_DAYS; i++) {
      if (!E.isTraining(i)) continue;
      if (E.isComplete(st, i)) done++; else if (!E.isLetGo(st, i)) open++;
    }
    return open ? "open" : done ? "done" : "gone";
  }
  function phaseOf(w) { return (WB.phases || []).filter(function (p) { return w >= p.a && w <= p.b; })[0] || null; }
  function yearWords(w, now) {
    const wk = WB.weeks[w - 1], mk = yearMarks()[w], bits = ["Week " + w, wk.phase];
    bits.push(wk.miles ? wk.miles + " mi planned" : "run/walk, planned in minutes");
    if (wk.cutback) bits.push("an easier week");
    if (mk) bits.push(mk === "test" ? "mile test" : mk === "half" ? "half-marathon trial" : "the marathon");
    return bits.join(" &middot; ") + (w === now ? " &middot; <b>this week</b>" : "");
  }
  function yearCard(t) {
    if (t < WB.start || t > WB.race) return "";
    const now = Math.max(1, Math.min(52, Math.floor(E.daysBetween(WB.start, t) / 7) + 1)), sel = ui.yearSel || now;
    const W = YEAR.W, H = YEAR.H, T = YEAR.T, B = YEAR.B, plotH = H - T - B, band = W / 52, bw = band - 1.6;
    const top = Math.max.apply(null, WB.weeks.map(function (x) { return x.miles || 0; })), marks = yearMarks();
    let svg = "";
    for (let w = 1; w <= 52; w++) {
      const mi = WB.weeks[w - 1].miles || 0, h = mi ? Math.max(5, mi / top * plotH) : 5, x = (w - 1) * band + 0.8, y = T + plotH - h;
      const ws = w < now ? weekState(w) : "", fill = w === now ? "#f4f3ee" : w > now ? "rgba(255,255,255,.2)" : ws === "done" ? "#c9f24d" : ws === "gone" ? "rgba(255,255,255,.1)" : "#ffb648";
      svg += '<rect x="' + x.toFixed(2) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(2) + '" height="' + h.toFixed(1) + '" rx="1.2" fill="' + fill + '"/>';
      const mk = marks[w], cx = (x + bw / 2).toFixed(1);
      if (mk === "test") svg += '<circle cx="' + cx + '" cy="' + (y - 5).toFixed(1) + '" r="1.8" fill="#a9b1ab"/>';
      else if (mk) svg += '<text x="' + cx + '" y="' + (y - 4).toFixed(1) + '" text-anchor="' + (w > 49 ? "end" : "middle") + '" class="tick">' + (mk === "half" ? "Half" : "Race") + "</text>";
    }
    // the five phases, each a thin line with its name, under the bars
    (WB.phases || []).forEach(function (p) {
      const x0 = (p.a - 1) * band + 1, x1 = p.b * band - 1, name = { "Marathon Prep": "Marathon prep", "Taper & Race": "Taper" }[p.name] || p.name;
      svg += '<path d="M' + x0.toFixed(1) + " " + (H - B + 6) + "H" + x1.toFixed(1) + '" stroke="rgba(255,255,255,.22)" stroke-width="2" stroke-linecap="round"/>' +
        '<text x="' + (p.b === 52 ? x1 : x0).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="' + (p.b === 52 ? "end" : "start") + '" class="tick ph">' + esc(name) + "</text>";
    });
    // the week read out: a small mark under its bar
    svg += '<path id="yearSel" transform="translate(' + ((sel - 0.5) * band).toFixed(2) + ' 0)" d="M0 ' + (T + plotH + 1.5) + 'l3.2 4.6h-6.4z" fill="#f4f3ee"/>';
    const label = "The plan's miles each week: run/walk to week 8, then up to " + top + " miles in week " + (WB.weeks.findIndex(function (x) { return x.miles === top; }) + 1) +
      ", a half-marathon trial in week 31 and the marathon in week 52. This is week " + now + ".";
    const ph = phaseOf(sel);
    return '<div class="card year"><div class="eyebrow">Your year</div><p class="small yearread" id="yearRead" aria-live="polite">' + yearWords(sel, now) + "</p>" +
      '<p class="small yearphase" id="yearPhase">' + (ph ? "<b>" + esc(ph.name) + ":</b> " + esc(ph.desc) : "") + "</p>" +
      '<div class="chart" id="yearChart"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(label) + '">' + svg + "</svg></div>" +
      '<p class="small" style="margin-top:6px">Bar height: miles planned. Lime: done. Dots: mile tests. Slide a finger along it to read each week.</p></div>';
  }
  function yearAt(ev, el) {
    const r = el.getBoundingClientRect();
    return Math.max(1, Math.min(52, Math.floor((ev.clientX - r.left) / r.width * 52) + 1));
  }
  function yearShow(w) {
    if (w === ui.yearSel) return;
    ui.yearSel = w;
    const t = today(), now = Math.max(1, Math.min(52, Math.floor(E.daysBetween(WB.start, t) / 7) + 1));
    const read = $("#yearRead"), box = $("#yearSel"), phase = $("#yearPhase"), ph = phaseOf(w);
    if (read) read.innerHTML = yearWords(w, now);
    if (phase && ph) phase.innerHTML = "<b>" + esc(ph.name) + ":</b> " + esc(ph.desc);
    if (box) box.setAttribute("transform", "translate(" + ((w - 0.5) * YEAR.W / 52).toFixed(2) + " 0)");
  }
  function dayDetail(date) {
    const t = today(), proj = E.projection(st, t);
    let html = "<h2>" + dateLong(date) + "</h2>";
    const offset = E.daysBetween(WB.start, date);
    const planned = offset >= 0 && offset < E.TOTAL_DAYS ? E.planDay(offset) : null;
    let any = false;
    Object.keys(st.done).forEach(function (k) {
      const dn = st.done[k], day = E.planDay(+k);
      const hit = (dn.run && dn.run.date === date) || (dn.strength && dn.strength.date === date);
      if (!hit) return;
      any = true;
      html += '<div class="listrow"><span><b>Done</b> ' + esc(day.title) + "</span><span>Week " + day.w + "</span></div>";
      st.history.filter(function (h) { return h.idx === +k && h.date === date; }).forEach(function (h) {
        if (h.mode === "gym") html += '<p class="small" style="margin:2px 0 4px">In the gym.</p>';
        if (h.logged) html += '<p class="small" style="margin:2px 0 4px">Logged afterwards, without the app\'s timer.</p>';
        if (h.feel) html += '<p class="small" style="margin:2px 0 4px">An easier day: ' + (h.feel === "back" ? "back after a break." : (h.feel === "sore" ? "sore or unwell" : "a bit tired") + " beforehand.") + "</p>";
        if (h.effort) html += '<p class="small" style="margin:2px 0 4px">How hard it felt: ' + h.effort + " of 10.</p>";
        if (h.note) html += '<div class="noterow"><p>' + esc(h.note) + "</p></div>";
        html += '<div class="exlist">' + h.items.map(function (it) {
          const word = it.result === "met" ? '<span class="ok">Met</span>' : E.partDone(it) ? '<span class="part">Part done</span>' : it.result === "short" ? '<span class="bad">Short</span>' : it.notDone ? "Not done" : "Skipped";
          return '<button class="exrow" data-a="howto" data-key="' + esc(it.key) + '">' + thumb(it.key) + '<span class="nm">' + esc(it.name) + "<small>" + word + (it.sets.length ? " &middot; goal " + esc(E.fmtDose(it.goal, it.unit)) : "") +
            (it.weight != null ? " at " + esc(E.fmtWeight(it.weight, it.load)) : "") +
            (it.planned ? " &middot; " + it.sets.length + " of " + plural(it.planned, "set") : "") + "</small></span>" +
            '<span class="dose">' + esc(it.sets.join(" · ")) + "</span></button>";
        }).join("") + "</div>";
        if (h === st.history[st.history.length - 1] && h.undo) html += '<button class="fixlink" data-a="undoAsk">Undo this workout</button>';
      });
      st.runs.filter(function (r) { return r.idx === +k && r.date === date; }).forEach(function (r) {
        html += '<div class="listrow"><span>' + esc(r.title) + (r.effort ? "<small> &middot; felt " + r.effort + " of 10</small>" : "") + (r.heat ? "<small> &middot; in the heat, " + r.heat + "% slower</small>" : "") + "</span><span>" + (r.distanceMi != null ? r.distanceMi + " mi " : "") + (r.durationSec ? E.fmtClock(r.durationSec) : "") + "</span></div>" +
          (r.note ? '<div class="noterow"><p>' + esc(r.note) + "</p></div>" : "") + '<button class="fixlink" data-a="runFix" data-v="' + st.runs.indexOf(r) + '">Change or delete this run</button>';
      });
    });
    st.events.filter(function (e) { return e.date === date; }).forEach(function (e) {
      any = true;
      html += '<div class="listrow"><span><b>' + esc(eventText(e)) + "</b></span><span></span></div>";
    });
    (proj.byDate[date] || []).forEach(function (idx) {
      any = true;
      const day = E.planDay(idx);
      html += '<div class="listrow"><span><b>' + (date === t ? "Up next" : "Planned") + "</b> " + esc(day.title) + "</span><span>Week " + day.w + "</span></div>";
      if (day.run) html += '<p class="small" style="margin:6px 0 0">' + esc(day.run.title) + "</p>";
      if (day.strength) html += '<p class="small" style="margin:6px 0 0">' + (day.run ? "Then strength" : "Strength: " + esc(day.focus)) + ", about " + minutesFor(day) + " min.</p>";
      if (day.date < date) html += '<p class="small" style="margin:6px 0 0;color:var(--held)">Moved back from ' + dateLong(day.date) + ".</p>";
    });
    if (!any && planned && planned.rest) html += "<p>Rest day.</p>";
    html += alsoDone(date);
    if (!any && planned && !planned.rest && date < t) html += "<p>" + esc(planned.title) + " was planned here. " + (E.isComplete(st, planned.idx) ? "It was done on a later day."
      : E.isLetGo(st, planned.idx) ? "Your plan starts from " + dateLong(E.planDay(st.from).date) + ", so it was let go." : "It is held until you do it.") + "</p>";
    if (!any && !planned) html += "<p>Outside the plan.</p>";
    html += '<button class="btn" style="margin-top:14px" data-a="closeSheet">Close</button>';
    openSheet(html);
  }
  /** The day sheet's other things done that day: the posture snack, mobility, the stretch, a wall test, a posture photo,
      measurements. */
  function alsoDone(date) {
    const rows = [];
    if (st.snacks[date]) rows.push(["Posture snack", "Done"]);
    (st.extras[date] || []).forEach(function (k) { if (EXTRAS[k]) rows.push([EXTRAS[k].title, "Done"]); });
    st.wall.filter(function (w) { return w.date === date; }).forEach(function (w) { rows.push(["Posture wall test", w.cm + " cm"]); });
    (st.photos || []).filter(function (p) { return p.date === date; }).forEach(function () { rows.push(["Posture photo", '<button class="linkbtn" style="display:inline;margin:0;padding:0 2px;min-height:0" data-a="photos">See it</button>']); });
    (st.body || []).filter(function (r) { return r.date === date; }).forEach(function (r) {
      rows.push(["Measurements", [r.kg != null ? fmtWeight(r.kg) : "", r.waist != null ? "waist " + fmtWaist(r.waist) : ""].filter(Boolean).join(" &middot; ")]);
    });
    if (!rows.length) return "";
    return '<div class="eyebrow" style="margin-top:12px">Also</div>' + rows.map(function (r) { return '<div class="listrow"><span>' + r[0] + "</span><span>" + r[1] + "</span></div>"; }).join("");
  }
  function eventText(e) {
    if (e.type === "tier") return E.GROUPS[e.group] + " reached Tier " + e.to;
    if (e.type === "week") return "Week " + e.w + " complete";
    if (e.type === "phase") return e.name + " phase complete";
    if (e.type === "goal" && WB.exercises[e.key]) return WB.exercises[e.key].name + ": goal set to " + E.fmtDose(e.to, E.LEVELS[e.key].unit);
    if (e.type === "gym" && E.isGym(e.key)) { const x = E.GYM.ex[e.key]; return x.name + ": set to " + E.fmtDose(e.to.reps, x.unit) + (e.to.w != null ? " at " + E.fmtWeight(e.to.w, x.load) : ""); }
    return "Milestone";
  }

  // ------------------------------------------------------------ progress
  /** The plan's week around t (from its first day, Monday in the workbook's calendar, to its rest day). */
  function inWeekOf(t) {
    const mon = E.addDays(t, -(((E.daysBetween(WB.start, t) % 7) + 7) % 7)), sun = E.addDays(mon, 6);
    return function (d) { return d >= mon && d <= sun; };
  }
  /** One ratio against its limit: a name, a thin bar and the figure, lined up row under row. */
  function meterRow(name, value, limit) {
    const pct = limit ? Math.min(100, Math.round(value / limit * 100)) : 0;
    return '<div class="meter" role="img" aria-label="' + esc(name) + ": " + value + " of " + limit + '"><span class="nm">' + esc(name) + '</span><span class="track"><i style="width:' + pct + '%"></i></span>' +
      '<span class="fig">' + value + " of " + limit + "</span></div>";
  }
  function weekMeters(t) {
    const hit = inWeekOf(t);
    const strength = st.history.filter(function (h) { return hit(h.date); }).length;
    const runs = st.runs.filter(function (r) { return hit(r.date); }).length;
    const snacks = Object.keys(st.snacks).filter(function (d) { return st.snacks[d] && hit(d); }).length;
    // the workbook's posture rule: pull at least as much as push (if something must be skipped, skip push work)
    let pull = 0, push = 0;
    st.history.forEach(function (h) {
      if (!hit(h.date)) return;
      h.items.forEach(function (it) { const lv = E.LEVELS[it.key], g = lv ? lv.group : it.group, n = (it.sets || []).length; if (g === "pull") pull += n; else if (g === "push") push += n; });
    });
    const balance = pull + push ? '<p class="small" style="margin:10px 0 0">Pull ' + plural(pull, "set") + ", push " + plural(push, "set") + ". " +
      (pull >= push ? '<span class="ok">Pull at least matches push</span>, as the posture rule asks.' : '<span class="bad">Push is ahead of pull.</span> The posture rule: pull at least as much as push.') + "</p>" : "";
    return '<div class="card"><div class="eyebrow">This week</div><div class="meters">' + meterRow("Strength", strength, 5) + meterRow("Runs", runs, 3) + meterRow("Posture snacks", snacks, 7) + "</div>" + balance + "</div>";
  }

  /** Sets done for each muscle since a date: { muscle: { main, also, from: { exercise name: sets } } }. A run counts as three sets. */
  function muscleWork(since) {
    const out = {};
    function add(muscles, kind, sets, name) {
      muscles.forEach(function (m) {
        if (m === "heart") return;
        const o = out[m] = out[m] || { main: 0, also: 0, from: {} };
        o[kind] += sets;
        o.from[name] = (o.from[name] || 0) + sets;
      });
    }
    st.history.forEach(function (h) {
      if (h.date < since) return;
      h.items.forEach(function (x) {
        const e = WB.exercises[x.key];
        if (!e || !x.sets.length) return;
        add(e.prim, "main", x.sets.length, e.name);
        add(e.sec, "also", x.sets.length, e.name);
      });
    });
    st.runs.forEach(function (r) {
      if (r.date < since) return;
      add(WB.exercises.running.prim, "main", 3, "Running");
      add(WB.exercises.running.sec, "also", 3, "Running");
    });
    return out;
  }
  function muscleScore(o) { return o ? o.main + o.also * 0.5 : 0; }
  const HEAT = ["#e2857f", "#d85b5e", "#c2333b", "#8e1722"]; // light to dark: one hue, checked against the body colour
  function heatOf(v) { return v > 0 ? HEAT[Math.min(HEAT.length - 1, Math.floor(v * HEAT.length - 1e-9))] : null; }
  function musclesCard(t) {
    const since = E.addDays(t, -6), work = muscleWork(since);
    const keys = Object.keys(work).sort(function (a, b) { return muscleScore(work[b]) - muscleScore(work[a]); });
    let html = '<div class="card"><div class="eyebrow">Muscles worked, last 7 days</div>';
    if (!keys.length) return html + '<p class="small" style="margin-top:6px">Nothing yet. After a workout, this shows which muscles did the work and which are being left out.</p></div>';
    const top = muscleScore(work[keys[0]]);
    // on the chosen 3D person, front and back (the flat map, with a muscle to tap, one tap away)
    if (real3d() && !ui.flatMap) {
      const levels = {};
      keys.forEach(function (k) { levels[k] = muscleScore(work[k]) / top; });
      B3.setHeat(levels, HEAT);
      const names = keys.slice(0, 3).map(function (k) { return (WB.muscles[k] || k).replace(/ \(.*\)$/, ""); }).join(", ");
      html += '<div class="stage heat3d" role="img" aria-label="Your figure from the front and the back, the muscles coloured by how much they worked in the last 7 days. Most: ' + esc(names) + '">' +
        '<canvas data-still="squat" data-i="0" data-look="heat" data-az="90" data-tight aria-hidden="true"></canvas><canvas data-still="squat" data-i="0" data-look="heat" data-az="-90" data-tight aria-hidden="true"></canvas></div>' +
        '<button class="link" data-a="flatMap" data-v="1">Flat map, to tap a muscle</button>';
    } else {
      html += bodyMap(function (key) { return work[key] ? muscleScore(work[key]) / top : null; }, { tap: true });
      if (real3d()) html += '<button class="link" data-a="flatMap" data-v="">On your 3D figure</button>';
    }
    html += '<div class="scale" aria-hidden="true"><span>Less</span>' + HEAT.map(function (c) { return '<i style="background:' + c + '"></i>'; }).join("") + "<span>More</span></div>";
    html += '<p class="small" style="margin:8px 0 0">Most worked. Sets as a main muscle, plus sets as a helper.</p><div class="meters">' + keys.slice(0, 5).map(function (k) {
      const o = work[k], pct = Math.round(muscleScore(o) / top * 100);
      return '<button class="meter" data-a="muscle" data-key="' + k + '"><span class="nm">' + esc((WB.muscles[k] || k).replace(/ \(.*\)$/, "")) + '</span><span class="track heat"><i style="width:' + pct + '%"></i></span><span class="fig">' + o.main + " + " + o.also + "</span></button>";
    }).join("") + "</div>";
    if (keys.length > 5) html += '<button class="link" data-a="muscleAll">All ' + keys.length + " muscles</button>";
    return html + "</div>";
  }
  function muscleSheet(key) {
    const work = muscleWork(E.addDays(today(), -6)), o = work[key] || work[{ delts: "frontdelts" }[key]] || work.reardelts && key === "delts" && work.reardelts;
    let html = "<h2>" + esc(WB.muscles[key] || key) + "</h2>";
    if (!o) html += "<p>Not worked in the last 7 days.</p>";
    else {
      html += "<p>" + plural(o.main, "set") + " as a main muscle and " + o.also + " as a helper in the last 7 days.</p>";
      html += Object.keys(o.from).sort(function (a, b) { return o.from[b] - o.from[a]; }).map(function (n) { return '<div class="listrow"><span>' + esc(n) + "</span><span>" + plural(o.from[n], "set") + "</span></div>"; }).join("");
    }
    openSheet(html + '<button class="btn" style="margin-top:14px" data-a="closeSheet">Close</button>');
  }
  function muscleAllSheet() {
    const work = muscleWork(E.addDays(today(), -6));
    const keys = Object.keys(work).sort(function (a, b) { return muscleScore(work[b]) - muscleScore(work[a]); });
    openSheet("<h2>Muscles worked, last 7 days</h2>" + keys.map(function (k) {
      return '<div class="listrow"><span>' + esc(WB.muscles[k] || k) + "</span><span>" + work[k].main + " main, " + work[k].also + " helper</span></div>";
    }).join("") + '<button class="btn" style="margin-top:14px" data-a="closeSheet">Close</button>');
  }

  /** Miles run in each of the last eight plan weeks, with the plan marked on each bar. */
  // ---- running: the person's own figures. Nothing here prescribes a pace; it shows what their records say.
  const perMile = function (sec) { return E.fmtClock(sec) + " a mile"; };
  /** One line for a run day, from the person's own records: their recent easy pace, their last mile test, or the pace
      their marathon goal means. Empty until there is something of theirs to show. */
  /** About how long an easy or long run of the plan takes at the person's own easy pace, in words ("about 40 minutes",
      "about 1 h 25 min"), or "" without a pace yet or for other kinds of run. */
  function runTakes(run, f) {
    const kind = E.runKind(run);
    if (!run || run.miles == null || !f.easy || (kind !== "easy" && kind !== "long")) return "";
    const min = Math.max(5, Math.round(run.miles * f.easy.sec / 60 / 5) * 5);
    return "about " + (min < 60 ? min + " minutes" : Math.floor(min / 60) + " h" + (min % 60 ? " " + (min % 60) + " min" : ""));
  }
  function runGuide(day) {
    const line = runGuidePaces(day), h = heatToday();
    return line && h && h.pct && /\d:\d\d/.test(line) && E.runKind(day.run) !== "test" ? line + " Paces here are about " + h.pct + "% slower for today's heat." : line;
  }
  function runGuidePaces(day) {
    const kind = E.runKind(day.run), k = heatK();
    let f = E.runFacts(st, day.idx);
    if (k > 1) f = Object.assign({}, f, { easy: f.easy && { sec: Math.round(f.easy.sec * k), n: f.easy.n }, goal: f.goal && { sec: f.goal.sec, pace: Math.round(f.goal.pace * k) } });
    const easy = f.easy ? "Your easy pace lately is about " + perMile(f.easy.sec) + " (the middle of your last " + f.easy.n + " easy outings)." : "";
    const goal = f.goal ? "Your goal marathon pace is " + perMile(f.goal.pace) + " (" + E.fmtClock(f.goal.sec) + " for the marathon)." : "";
    if (kind === "test") {
      const last = f.tests[f.tests.length - 1];
      return last ? "Your last mile test: " + ranWords(last) + ", on " + dateLong(last.date) + "." : "";
    }
    // the hard parts' target paces, from the latest prediction (the workbook sets them by effort)
    let rp = racePaces();
    if (rp && k > 1) rp = Object.assign({}, rp, { k5: rp.k5 * k, k10: rp.k10 * k, half: rp.half * k, mar: rp.mar * k, marSlow: rp.marSlow * k });
    const src = rp ? (rp.from === "half" ? "your half-marathon trial" : "your latest mile test") : "", d = day.run.detail || "";
    const easyParts = easy ? " " + easy + " Keep the easy parts at that pace or slower." : "";
    const marPace = goal || (rp ? "From " + src + ", marathon pace would be about " + E.fmtClock(rp.mar) + " to " + perMile(rp.marSlow) + ". A goal time (Progress, Your running) gives one pace." : "");
    const tempo = rp ? "Tempo is comfortably hard: about " + E.fmtClock(rp.k10) + " to " + perMile(rp.half) + ", between your 10K and half-marathon paces (from " + src + ")." : "";
    if (kind === "marathon" || kind === "race") return marPace || "Set a marathon goal time in Settings to see your goal pace here.";
    if (kind === "half") return goal;
    if (kind === "intervals" && rp) {
      const tenK = /10K effort/i.test(d), p = tenK ? rp.k10 : rp.k5, rep = /800 m/.test(d) ? [800, 0.4971] : /400 m/.test(d) ? [400, 0.2485] : null;
      return "Hard parts: about your " + (tenK ? "10K" : "5K") + " pace, " + perMile(p) + (rep ? " (" + rep[0] + "\u00a0m in about " + E.fmtClock(p * rep[1]) + ")" : "") + ", from " + src + "." + easyParts;
    }
    if (kind === "tempo" && rp) return tempo + easyParts;
    if (kind === "extended" && /tempo effort/i.test(d) && rp) return tempo.replace("Tempo is", "The tempo stretch is") + easyParts;
    if (kind === "extended" && /goal marathon pace/i.test(d) && marPace) return marPace + easyParts;
    if (kind === "hills") return "Hills go by effort, not pace: hard going up, easy coming down." + easyParts;
    if (kind === "tempo" || kind === "intervals" || kind === "extended") return easyParts.trim();
    const takes = runTakes(day.run, f);
    return easy ? easy + " Today should feel that easy, or easier." + (takes ? " At that pace, " + day.run.miles + " mi takes " + takes + "." : "") : "";
  }
  /** Race paces a mile from the latest prediction (Riegel, as on the race times card): 5K, 10K, half marathon, and the
      marathon's range. */
  function racePaces() {
    const pr = E.predictRaces(st);
    if (!pr) return null;
    const by = {};
    pr.races.forEach(function (r) { by[r.name] = r; });
    return { from: pr.from, k5: by["5K"].sec / 3.10686, k10: by["10K"].sec / 6.21371, half: by["Half marathon"].sec / 13.1094,
      mar: by.Marathon.sec / 26.2188, marSlow: by.Marathon.slow / 26.2188 };
  }
  /** Mile tests (and the half-marathon trial) over the year, the person's easy pace, their goal pace, and the way into the
      list of every run. */
  function runsCard(t) {
    if (!st.runs.length) return "";
    const f = E.runFacts(st, Math.max(0, E.daysBetween(WB.start, t))), tests = f.tests;
    let html = '<div class="card"><div class="eyebrow">Your running</div>';
    if (tests.length >= 2) {
      // one series: the mile time at each checkpoint. Faster is higher, as "better" is on every other chart here.
      const lo = Math.min.apply(null, tests.map(function (q) { return q.sec; })), hi = Math.max.apply(null, tests.map(function (q) { return q.sec; })), span = Math.max(1, hi - lo);
      const W = 320, H = 118, L = 22, R = 40, T = 20, B = 24, w0 = tests[0].week, w1 = tests[tests.length - 1].week;
      const x = function (q, i) { return L + (W - L - R) * (w1 > w0 ? (q.week - w0) / (w1 - w0) : tests.length === 1 ? 0.5 : i / (tests.length - 1)); };
      const y = function (v) { return hi === lo ? T + (H - T - B) / 2 : T + (H - T - B) * ((v - lo) / span); };   // (all level: across the middle)
      const first = tests[0], last = tests[tests.length - 1], band = (W - L - R) / Math.max(1, tests.length - 1);
      const label = "Mile test times from week " + first.week + " to week " + last.week + ": " + E.fmtClock(first.sec) + " to " + E.fmtClock(last.sec);
      html += '<div class="chart" style="margin-top:6px"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(label) + '">' +
        '<path d="M' + L + " " + y(hi) + "H" + (W - R) + '" stroke="rgba(255,255,255,.09)" stroke-width="1"/>' +
        '<path d="' + tests.map(function (q, i) { return (i ? "L" : "M") + x(q, i).toFixed(1) + " " + y(q.sec).toFixed(1); }).join("") + '" fill="none" stroke="#c9f24d" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
      tests.forEach(function (q, i) {
        const cx = x(q, i), cy = y(q.sec), tip = "Week " + q.week + ": " + E.fmtClock(q.sec) + " for the mile, " + dateLong(q.date);
        html += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (i === tests.length - 1 ? 5 : 4.5) + '" fill="#c9f24d" stroke="#171d1a" stroke-width="2"/>' +
          '<text x="' + cx.toFixed(1) + '" y="' + (H - 7) + '" text-anchor="middle" class="tick">W' + q.week + "</text>" +
          '<rect x="' + (cx - Math.max(14, band / 2)).toFixed(1) + '" y="0" width="' + Math.max(28, band).toFixed(1) + '" height="' + H + '" fill="transparent" data-a="tip" data-v="' + esc(tip) + '"><title>' + esc(tip) + "</title></rect>";
      });
      html += '<text x="' + x(first, 0).toFixed(1) + '" y="' + (y(first.sec) - 9).toFixed(1) + '" text-anchor="middle" class="tick">' + E.fmtClock(first.sec) + "</text>" +
        '<text x="' + (x(last, tests.length - 1) + 9).toFixed(1) + '" y="' + (y(last.sec) + 4).toFixed(1) + '" class="val">' + E.fmtClock(last.sec) + "</text></svg></div>";
      const gain = first.sec - last.sec;
      html += '<p class="small" style="margin:2px 0 6px">Your mile test at each checkpoint. Higher is faster. ' + (tests.some(function (q) { return q.hot; }) ? "Tests run in the heat are drawn at their cool-day time. " : "") +
        (gain > 0 ? E.fmtClock(gain) + " faster than your first." : gain < 0 ? E.fmtClock(-gain) + " slower than your first." : "Level with your first.") + "</p>";
    }
    html += tests.slice().reverse().map(function (q, i, all) {
      const before = all[i + 1], d = before ? before.sec - q.sec : 0;
      return '<div class="listrow"><span>Mile test, week ' + q.week + "<small> &middot; " + dateLong(q.date) + (q.hot ? " &middot; in the heat, about " + E.fmtClock(q.sec) + " on a cool day" : "") +
        "</small></span><span>" + E.fmtClock(q.ran || q.sec) +
        (before && d ? ' <small class="' + (d > 0 ? "ok" : "bad") + '">' + (d > 0 ? "&minus;" : "+") + E.fmtClock(Math.abs(d)) + "</small>" : "") + "</span></div>";
    }).join("");
    const half = st.runs.filter(function (r) { return r.idx != null && E.runKind(E.planDay(r.idx).run) === "half" && r.durationSec; }).pop();
    if (half) html += '<div class="listrow"><span>Half-marathon trial<small> &middot; ' + dateLong(half.date) + "</small></span><span>" + E.fmtClock(half.durationSec) + "</span></div>";
    if (f.easy) html += '<div class="listrow"><span>Easy pace lately</span><span>' + perMile(f.easy.sec) + "</span></div>";
    html += '<button class="listrow" data-a="goal"><span>Marathon goal</span><span>' + (f.goal ? E.fmtClock(f.goal.sec) + " &middot; " + perMile(f.goal.pace) : "Set a goal time") + "</span></button>";
    if (f.next) html += '<div class="listrow"><span>Next mile test</span><span>Week ' + f.next.week + ", " + dateLong(f.next.date) + "</span></div>";
    return html + '<button class="link" style="margin-top:6px" data-a="runsAll">All ' + plural(st.runs.length, "run") + "</button></div>";
  }
  /** Race times predicted from the half-marathon trial or the latest mile test, the marathon as a range, and how the
      goal time compares. */
  function hoursMin(sec) { const m = Math.round(sec / 60); return Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0"); }
  /** A time run in the heat, as run, with what it counts as: "8:46 in the heat (about 8:22 on a cool day)". */
  function ranWords(q) { return E.fmtClock(q.ran || q.sec) + (q.hot ? " in the heat (about " + E.fmtClock(q.sec) + " on a cool day)" : ""); }
  function predictCard(t) {
    const pr = E.predictRaces(st), f = E.runFacts(st, Math.max(0, E.daysBetween(WB.start, t)));
    if (!pr) return "";
    const mar = pr.races[pr.races.length - 1];
    let html = '<div class="card"><div class="eyebrow">Race times, predicted</div><p class="small" style="margin:4px 0 4px">From your ' +
      (pr.from === "half" ? "half-marathon trial" : "mile test") + " in week " + pr.week + ", " + ranWords(pr) + ".</p>";
    html += pr.races.filter(function (r) { return Math.abs(r.miles / pr.miles - 1) > 0.05; }).map(function (r) {
      return '<div class="listrow"><span>' + r.name + "</span><span>" + (r.slow ? hoursMin(r.sec) + " to " + hoursMin(r.slow) : E.fmtClock(r.sec)) + "</span></div>";
    }).join("");
    html += '<p class="small muted" style="margin-top:4px">Riegel\'s formula, which assumes you have trained for the distance. First marathons are often slower than it says, ' +
      (pr.from === "half" ? "so the marathon is a range." : "so the marathon is a range. The half-marathon trial in week 31 will narrow it.") + "</p>";
    if (f.goal) {
      const g = f.goal.sec, where = g < mar.sec ? "is faster than this predicts." + (pr.from === "mile" ? " The training ahead may close the gap, and the half-marathon trial will tell more." : "")
        : g <= mar.slow ? "is within this range." : "is slower than this predicts: room to spare.";
      html += '<p class="small" style="margin-top:4px">Your marathon goal, ' + hoursMin(g) + ", " + where + "</p>";
    }
    return html + '<button class="btn" style="margin-top:10px" data-a="racePlan">Race-day plan</button></div>';
  }
  /** The marathon's target: the goal time if there is one, else the slower end of the predicted range (where first
      marathons often finish), else none. */
  function raceTarget() {
    if (st.settings.goalSec) return { sec: st.settings.goalSec, why: "your goal time" };
    const pr = E.predictRaces(st), mar = pr && pr.races[pr.races.length - 1];
    return mar ? { sec: mar.slow, why: "the slower end of your predicted range, where first marathons often finish" } : null;
  }
  /** Race-day plan: pacing in the workbook's words, the clock at the markers, carbs every 40 minutes, and the race
      week's checklist from the plan's own days. */
  function racePlanSheet() {
    const tg = raceTarget();
    let html = "<h2>Race-day plan</h2>";
    if (!tg) {
      openSheet(html + "<p>Set a goal time (Progress, Your running, Marathon goal), or run a mile test, and the plan is worked out from it.</p>" +
        '<div class="stack"><button class="btn primary" data-a="goal">Set a goal time</button><button class="btn ghost" data-a="closeSheet">Close</button></div>');
      return;
    }
    const r = E.racePlan(tg.sec), sm = E.shoeMiles(st);
    html += "<p>Aimed at " + hoursMin(tg.sec) + ", " + tg.why + '. In your workbook\'s words: start slower than you think; run the first half with your head, the second with your heart.</p>' +
      '<div class="listrow"><span>Miles 1 to 3<small> &middot; slower than you think</small></span><span>' + perMile(r.start) + "</span></div>" +
      '<div class="listrow"><span>Then to the finish<small> &middot; steady; strong after mile 20? let it go</small></span><span>' + perMile(r.rest) + "</span></div>" +
      '<div class="eyebrow" style="margin-top:14px">On the clock</div>' + r.splits.map(function (x) {
        return '<div class="listrow"><span>' + x.label + "</span><span>" + E.fmtClock(x.at) + "</span></div>";
      }).join("") +
      '<div class="eyebrow" style="margin-top:14px">Fuel and water</div><p class="small" style="margin:4px 0 4px">Carbs every 30 to 45 minutes, as practised on your long runs: about every 40 minutes. ' +
      "Drink early, at the first aid stations, and walk through each one.</p>" + r.fuel.map(function (x) {
        return '<div class="listrow"><span>' + E.fmtClock(x.at) + "</span><span>near mile " + Math.round(x.mi) + "</span></div>";
      }).join("") +
      '<div class="eyebrow" style="margin-top:14px">Race week</div><ul class="tips">' +
      "<li><b>" + wd(1) + ":</b> lay out your race kit: shoes, clothes, socks and fuel you have used on long runs" + (sm.miles ? " (your shoes have " + Math.round(sm.miles) + " miles on them; 50 to 100 is best)" : "") + ".</li>" +
      "<li><b>" + wd(3) + ":</b> eat well, drink, and sleep early on " + wd(4) + ".</li>" +
      "<li><b>" + wd(4) + ":</b> 15 minutes of gentle mobility only; drink, and a carb-rich dinner.</li>" +
      "<li><b>Race morning:</b> the breakfast you had before your long runs. Nothing new on race day.</li></ul>" +
      '<p class="small muted" style="margin-top:8px">On a hot day or a hilly course, aim slower.</p>' +
      '<button class="btn" style="margin-top:12px" data-a="closeSheet">Close</button>';
    openSheet(html);
  }
  /** In race week, a word at the top of Today with the way to the plan. */
  function raceWeekBanner(t) {
    const left = E.daysBetween(t, WB.race);
    if (left < 0 || left > 6) return "";
    return '<button class="banner act" data-a="racePlan"><b>' + (left === 0 ? "Race day" : "Race week: " + plural(left, "day") + " to go") + "</b>" +
      (left === 0 ? "Start slower than you think. Your plan: pacing, the clock and when to fuel." : "Your race-day plan: pacing, the clock, when to fuel and this week's checklist.") + "</button>";
  }
  /** Personal records: running's, the checkpoint tests', the longest streak and the best set of every exercise. The
      main ones on Progress, every one in a sheet. */
  function bestStreak() {
    const by = doneDates(), t = today();
    let best = { days: 0, end: null }, run = 0;
    for (let d = WB.start; d <= t; d = E.addDays(d, 1)) {
      if (by[d]) { run++; if (run > best.days) best = { days: run, end: d }; } else if (!E.isSunday(d) && d !== t) run = 0;
    }
    return best;
  }
  function recRow(label, value, when, key) {
    const inner = "<span>" + label + (when ? "<small> &middot; " + when + "</small>" : "") + "</span><span>" + value + "</span>";
    return key ? '<button class="listrow" data-a="howto" data-key="' + esc(key) + '">' + inner + "</button>" : '<div class="listrow">' + inner + "</div>";
  }
  function runRecordRows(r, all) {
    const mi = function (v) { return (Math.round(v * 10) / 10) + " mi"; };
    let html = "";
    if (r.mile) html += recRow("Fastest mile", E.fmtClock(r.mile.value), dateLong(r.mile.date));
    if (all && r.pace3) html += recRow("Fastest run of 3 mi or more", perMile(r.pace3.value), dateLong(r.pace3.date));
    if (r.distance && r.distance.value > 1) html += recRow("Longest run", mi(r.distance.value), dateLong(r.distance.date));
    if (all && r.time) html += recRow("Longest time running", E.fmtClock(r.time.value), dateLong(r.time.date));
    if (r.week) html += recRow("Most miles in a week", mi(r.week.value), "week " + r.week.week);
    if (r.half) html += recRow("Half-marathon trial", E.fmtClock(r.half.value), dateLong(r.half.date));
    if (r.marathon) html += recRow("Marathon", E.fmtClock(r.marathon.value), dateLong(r.marathon.date));
    return html;
  }
  function testRecordRows(tests) {
    return tests.map(function (x) {
      return recRow(x.id === "wall" ? "Posture wall test, smallest gap" : esc(x.label), x.unit === "cm" ? x.value + " cm" : x.unit === "sec" ? E.fmtDose(x.value, "sec") : x.value + (x.id === "squats60" ? " squats" : " reps"), dateLong(x.date));
    }).join("");
  }
  /** Posture photos: side-on, every 4 weeks, kept only on this phone (with the run screenshots, so a backup with
      screenshots carries them). Progress shows the first and the latest side by side. */
  const PHOTO_EVERY = 28;
  const photoSrc = {};
  function photoImg(p) { return '<img class="pphoto" data-photo="' + esc(p.id) + '" alt="Posture photo, ' + esc(dateLong(p.date)) + '">'; }
  async function fillPhotos() {
    const imgs = document.querySelectorAll("img[data-photo]");
    for (let i = 0; i < imgs.length; i++) {
      const img = imgs[i], id = img.getAttribute("data-photo");
      if (photoSrc[id] == null) {
        try { const blob = await Store.getShot(id); photoSrc[id] = blob ? await Store.blobToDataUrl(blob) : ""; } catch (e) { photoSrc[id] = ""; }
      }
      if (photoSrc[id]) img.src = photoSrc[id]; else img.classList.add("missing");
    }
  }
  function photoDue(t) { const ps = st.photos || [], last = ps[ps.length - 1]; return !last || E.daysBetween(last.date, t) >= PHOTO_EVERY; }
  function photosCard(t) {
    const ps = st.photos || [], last = ps[ps.length - 1];
    let html = '<div class="card"><div class="eyebrow">Posture photos</div>';
    if (ps.length >= 2) {
      const a = ps[0], weeks = Math.round(E.daysBetween(a.date, last.date) / 7);
      html += '<div class="photopair"><figure>' + photoImg(a) + "<figcaption>First &middot; " + dateLong(a.date) + "</figcaption></figure><figure>" + photoImg(last) +
        "<figcaption>Latest &middot; " + dateLong(last.date) + "</figcaption></figure></div>" + (weeks ? '<p class="small" style="margin:6px 0 0">' + plural(weeks, "week") + " apart.</p>" : "");
    } else if (last) html += '<div class="photopair one"><figure>' + photoImg(last) + "<figcaption>" + dateLong(last.date) + "</figcaption></figure></div>";
    html += '<p class="small" style="margin:8px 0 10px">' + (!last ? "" : photoDue(t) ? "<b>A new one is due.</b> " : "Next one from " + dateLong(E.addDays(last.date, PHOTO_EVERY)) + ". ") +
      "Every 4 weeks, from the side: stand as you naturally do, in the same spot and light, the phone at chest height and the same distance away " +
      "(its timer, or someone else, takes it). They stay on this phone.</p>";
    return html + '<div class="stack">' + (ps.length >= 2 ? '<button class="btn" data-a="compare">Compare, one over the other</button>' : "") + '<button class="btn" data-a="photoAdd">Add a photo</button>' +
      (ps.length ? '<button class="btn ghost" data-a="photos">All photos (' + ps.length + ")</button>" : "") + "</div></div>";
  }
  /** The latest photo with an earlier one laid over it, faded by a slider: a change in how the head and shoulders sit
      shows as a second outline. */
  function compareSheet(withId) {
    const ps = st.photos || [], b = ps[ps.length - 1];
    if (ps.length < 2) return;
    const a = ps.filter(function (p) { return p.id === withId; })[0] || ps[0];
    let html = "<h2>Compare</h2><p>Your latest photo with an earlier one laid over it. Slide to fade from one to the other; " +
      "the same spot and distance each time make the outlines line up.</p>";
    if (ps.length > 2) html += '<div class="chips" role="group" aria-label="Earlier photo">' + ps.slice(0, -1).map(function (p) {
      return '<button class="' + (p.id === a.id ? "on" : "") + '" data-a="compare" data-v="' + esc(p.id) + '" aria-pressed="' + (p.id === a.id) + '">' + dateLong(p.date) + "</button>";
    }).join("") + "</div>";
    html += '<div class="ghost">' + photoImg(b) + '<img id="ghostImg" class="pphoto over" data-photo="' + esc(a.id) + '" alt="Earlier photo, ' + esc(dateLong(a.date)) + '" style="opacity:.5"></div>' +
      '<input id="ghostAmt" type="range" min="0" max="100" value="50" aria-label="How much of the earlier photo shows">' +
      '<div class="ghostscale"><span>Latest &middot; ' + dateLong(b.date) + "</span><span>" + dateLong(a.date) + "</span></div>" +
      '<button class="btn" style="margin-top:14px" data-a="closeSheet">Close</button>';
    openSheet(html);
    fillPhotos();
  }
  function photosSheet() {
    const ps = (st.photos || []).slice().reverse();
    openSheet("<h2>Posture photos</h2><p>Newest first. They are kept only on this phone; a backup with screenshots carries them.</p>" +
      '<div class="photogrid">' + ps.map(function (p) {
        return "<figure>" + photoImg(p) + "<figcaption>" + dateLong(p.date) + '<button class="linkbtn" data-a="photoDelAsk" data-v="' + esc(p.id) + '" aria-label="Delete the photo of ' + esc(dateLong(p.date)) + '">Delete</button></figcaption></figure>';
      }).join("") + '</div><button class="btn" style="margin-top:14px" data-a="closeSheet">Close</button>');
    fillPhotos();
  }
  async function onPhoto(file) {
    try {
      const small = await RunRead.shrink(file, 1000);
      const t = today(), id = "photo-" + t + "-" + Date.now();
      await Store.putShot(id, small);
      (st.photos = st.photos || []).push({ id: id, date: t });
      st.photos.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      save(); render();
      toast("Photo kept on this phone.");
    } catch (e) {
      console.error(e);
      toast("That photo could not be kept. Try another.");
    }
  }

  /** Body measurements, optional: weight and waist, each a line over time. Kept in kilograms and centimetres, shown in
      pounds and inches unless the person picks metric. */
  function metric() { return st.settings.units === "metric"; }
  function fmtWeight(kg) { return metric() ? (Math.round(kg * 10) / 10) + " kg" : (Math.round(kg * 2.20462 * 10) / 10) + " lb"; }
  function fmtWaist(cm) { return metric() ? (Math.round(cm * 10) / 10) + " cm" : (Math.round(cm / 2.54 * 10) / 10) + " in"; }
  function lineChart(pts, label, fmt) {
    const W = 320, H = 110, L = 10, R = 54, T = 16, B = 22;
    const vs = pts.map(function (p) { return p.v; }), lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs), span = Math.max(hi - lo, Math.abs(hi) * 0.02, 0.1);
    const d0 = pts[0].date, days = Math.max(1, E.daysBetween(d0, pts[pts.length - 1].date));
    const x = function (p) { return L + (W - L - R) * (E.daysBetween(d0, p.date) / days); }, y = function (v) { return T + (H - T - B) * (1 - (v - (lo - span * 0.1)) / (span * 1.2)); };
    let svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(label) + '">' +
      '<path d="' + pts.map(function (p, i) { return (i ? "L" : "M") + x(p).toFixed(1) + " " + y(p.v).toFixed(1); }).join("") + '" fill="none" stroke="#c9f24d" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
    pts.forEach(function (p, i) {
      const last = i === pts.length - 1, tip = dateLong(p.date) + ": " + fmt(p.v);
      svg += '<circle cx="' + x(p).toFixed(1) + '" cy="' + y(p.v).toFixed(1) + '" r="' + (last ? 5 : 3.5) + '" fill="#c9f24d" stroke="#171d1a" stroke-width="2"/>' +
        '<rect x="' + (x(p) - 12).toFixed(1) + '" y="0" width="24" height="' + H + '" fill="transparent" data-a="tip" data-v="' + esc(tip) + '"><title>' + esc(tip) + "</title></rect>";
    });
    const a = pts[0], z = pts[pts.length - 1];
    svg += '<text x="' + x(a).toFixed(1) + '" y="' + (H - 6) + '" class="tick">' + esc(dateLong(a.date)) + "</text>" +
      '<text x="' + x(a).toFixed(1) + '" y="' + Math.max(10, y(a.v) - 9).toFixed(1) + '" class="tick">' + esc(fmt(a.v)) + "</text>" +
      '<text x="' + (x(z) + 9).toFixed(1) + '" y="' + (y(z.v) + 4).toFixed(1) + '" class="val">' + esc(fmt(z.v)) + "</text></svg>";
    return '<div class="chart">' + svg + "</div>";
  }
  function bodyCard() {
    const rows = st.body || [];
    let html = '<div class="card"><div class="eyebrow">Body measurements</div>';
    if (!rows.length) return html + '<p class="small" style="margin:4px 0 10px">Optional: your weight and waist now and then, each as a line over the year. Kept only on this phone.</p>' +
      '<button class="btn" data-a="bodyAdd">Add measurements</button></div>';
    [["kg", "Weight", fmtWeight], ["waist", "Waist", fmtWaist]].forEach(function (m) {
      const pts = rows.filter(function (r) { return r[m[0]] != null; }).map(function (r) { return { date: r.date, v: r[m[0]] }; });
      if (!pts.length) return;
      const first = pts[0], last = pts[pts.length - 1], d = last.v - first.v;
      html += '<h3 style="margin-top:10px">' + m[1] + "</h3>" + (pts.length >= 2 ? lineChart(pts, m[1] + " from " + m[2](first.v) + " to " + m[2](last.v), m[2]) : "") +
        '<div class="listrow"><span>Latest<small> &middot; ' + dateLong(last.date) + "</small></span><span>" + m[2](last.v) + "</span></div>" +
        (pts.length >= 2 ? '<div class="listrow"><span>Since ' + dateLong(first.date) + "</span><span>" + (Math.abs(d) < 0.05 ? "the same" : (d > 0 ? "+" : "&minus;") + m[2](Math.abs(d))) + "</span></div>" : "");
    });
    return html + '<div class="stack" style="margin-top:10px"><button class="btn" data-a="bodyAdd">Add measurements</button>' +
      '<button class="btn ghost" data-a="bodyAll">All measurements (' + rows.length + ")</button></div></div>";
  }
  function bodySheet(note) {
    const m = metric();
    openSheet("<h2>Body measurements</h2><p>Either or both. Weigh at the same time of day; measure the waist at the navel, relaxed.</p>" +
      (note ? '<p class="bad">' + esc(note) + "</p>" : "") +
      '<div class="seg" role="group" aria-label="Units"><button class="' + (m ? "" : "on") + '" data-a="units" data-v="imperial" aria-pressed="' + !m + '">Pounds, inches</button>' +
      '<button class="' + (m ? "on" : "") + '" data-a="units" data-v="metric" aria-pressed="' + m + '">Kilograms, cm</button></div>' +
      '<label class="field"><span>Weight (' + (m ? "kg" : "lb") + ')</span><input id="bodyKg" inputmode="decimal" type="text" autocomplete="off"></label>' +
      '<label class="field"><span>Waist (' + (m ? "cm" : "inches") + ')</span><input id="bodyWaist" inputmode="decimal" type="text" autocomplete="off"></label>' +
      '<div class="stack"><button class="btn primary" data-a="bodySave">Save</button><button class="btn ghost" data-a="closeSheet">Cancel</button></div>');
  }
  function bodyAllSheet() {
    const rows = (st.body || []).slice().reverse();
    openSheet("<h2>All measurements</h2>" + rows.map(function (r, i) {
      return '<div class="listrow"><span>' + dateLong(r.date) + "</span><span>" + [r.kg != null ? fmtWeight(r.kg) : "", r.waist != null ? fmtWaist(r.waist) : ""].filter(Boolean).join(" &middot; ") +
        ' <button class="linkbtn" style="display:inline;margin:0 0 0 6px;padding:0 4px;min-height:0" data-a="bodyDel" data-v="' + (rows.length - 1 - i) + '" aria-label="Delete the measurements of ' + esc(dateLong(r.date)) + '">Delete</button></span></div>';
    }).join("") + '<button class="btn" style="margin-top:14px" data-a="closeSheet">Close</button>');
  }

  /** Running shoes: the miles on the pair in use, a sheet to set it up or start a new pair, and a word on Today at the
      limit (again every 50 miles if not yet), and in weeks 44 to 48 when the pair would pass it by race day. */
  function shoeLine() { const sm = E.shoeMiles(st); return (Math.round(sm.miles * 10) / 10) + " mi" + (sm.name ? ", " + esc(sm.name) : ""); }
  function shoesSheet(note) {
    const sm = E.shoeMiles(st), past = st.shoesPast || [];
    let html = "<h2>Running shoes</h2><p>The miles on the pair you run in: what they had on them when you started counting, plus every run since. " +
      "Most running shoes last 300 to 500 miles; when they feel flat, or your legs ache more after runs, it is time for a new pair.</p>" +
      '<div class="listrow"><span>' + (sm.name ? esc(sm.name) : "This pair") + "<small> &middot; " + (sm.since ? "since " + dateLong(sm.since) : "every run so far") + "</small></span><span>" + (Math.round(sm.miles * 10) / 10) + " mi</span></div>" +
      (note ? '<p class="bad">' + esc(note) + "</p>" : "") +
      '<label class="field"><span>Name (optional)</span><input id="shoeName" type="text" autocomplete="off" maxlength="40" value="' + esc(sm.name) + '"></label>' +
      '<label class="field"><span>Started running in them</span><input id="shoeSince" type="date" max="' + today() + '" value="' + esc(sm.since || "") + '"></label>' +
      '<label class="field"><span>Miles on them before that</span><input id="shoeBefore" inputmode="decimal" type="text" autocomplete="off" value="' + (sm.before || "") + '"></label>' +
      '<label class="field"><span>Look at them at (miles)</span><input id="shoeLimit" inputmode="numeric" type="text" autocomplete="off" value="' + sm.limit + '"></label>' +
      '<div class="stack"><button class="btn primary" data-a="shoesSave">Save</button><button class="btn" data-a="shoesNew">New pair from today</button><button class="btn ghost" data-a="closeSheet">Cancel</button></div>';
    if (past.length) html += '<div class="eyebrow" style="margin-top:14px">Past pairs</div>' + past.slice().reverse().map(function (x) {
      return '<div class="listrow"><span>' + (x.name ? esc(x.name) : "A pair") + "<small> &middot; " + dateLong(x.since) + " to " + dateLong(x.until) + "</small></span><span>" + x.miles + " mi</span></div>";
    }).join("");
    html += '<p class="small" style="margin-top:12px">For race day, a pair with 50 to 100 miles on it is best: broken in, not worn out. Start one 4 to 6 weeks before.</p>';
    openSheet(html);
  }
  function shoeBanner(t) {
    const sm = E.shoeMiles(st), sh = st.shoes || {}, idx = E.daysBetween(WB.start, t), w = Math.floor(idx / 7) + 1;
    const miles = Math.round(sm.miles);
    if (sm.miles >= sm.limit && sm.miles - (sh.nudged || 0) >= 50) {
      return '<div class="banner held"><b>New running shoes soon?</b>Your shoes have ' + miles + " miles on them. Most last 300 to 500: if they feel flat, or your legs ache more after runs, it is time." +
        '<div class="row" style="margin-top:10px"><button class="btn" data-a="shoesNew">New pair today</button><button class="btn ghost" data-a="shoesLater">Not yet</button></div></div>';
    }
    if (w >= 44 && w <= 48 && !st.raceShoes && sm.miles < sm.limit) {
      const by = Math.round(sm.miles + E.plannedMiles(idx, E.RACE_IDX - 1));
      if (by > sm.limit) return '<div class="banner"><b>Shoes for race day</b>Your pair will have about ' + by + " miles on it by the marathon. A new pair started now has time to break in " +
        "(50 to 100 miles) before race day." + '<div class="row" style="margin-top:10px"><button class="btn" data-a="shoesNew">New pair today</button><button class="btn ghost" data-a="raceShoesOk">Got it</button></div></div>';
    }
    return "";
  }
  /** Running records this run broke (not the first of each: a record needs one to beat). */
  function newRunRecords(was, now) {
    const out = [], mi = function (v) { return (Math.round(v * 10) / 10) + " mi"; };
    if (was.mile && now.mile.value < was.mile.value) out.push("fastest mile (" + E.fmtClock(now.mile.value) + ")");
    if (was.distance && now.distance.value > was.distance.value && now.distance.value > 1) out.push("longest run (" + mi(now.distance.value) + ")");
    if (was.pace3 && now.pace3.value < was.pace3.value) out.push("fastest run of 3 mi or more (" + perMile(now.pace3.value) + ")");
    if (was.week && now.week.value > was.week.value) out.push("most miles in a week (" + mi(now.week.value) + ")");
    return out;
  }
  function recordsCard() {
    const pr = E.personalRecords(st), streak = bestStreak();
    const runRows = runRecordRows(pr.run, false), testRows = testRecordRows(pr.tests);
    if (!runRows && !testRows && !pr.sets.length) return "";
    let html = '<div class="card"><div class="eyebrow">Personal records</div><div style="height:4px"></div>' + runRows;
    if (streak.days > 1) html += recRow("Most days in a row", streak.days + " days", "to " + dateLong(streak.end));
    html += testRows;
    return html + '<button class="link" style="margin-top:6px" data-a="records">All records' + (pr.sets.length ? ", with your best set of " + plural(pr.sets.length, "exercise") : "") + "</button></div>";
  }
  function recordsSheet() {
    const pr = E.personalRecords(st), streak = bestStreak(), runRows = runRecordRows(pr.run, true);
    let html = "<h2>Personal records</h2>";
    if (runRows) html += '<div class="eyebrow" style="margin-top:10px">Running</div>' + runRows;
    if (streak.days > 1) html += '<div class="eyebrow" style="margin-top:14px">Habit</div>' + recRow("Most days in a row", streak.days + " days", "to " + dateLong(streak.end));
    if (pr.tests.length) html += '<div class="eyebrow" style="margin-top:14px">Checkpoint tests</div>' + testRecordRows(pr.tests);
    E.GROUP_ORDER.forEach(function (g) {
      const list = pr.sets.filter(function (x) { return x.group === g; }).sort(function (a, b) { return a.name < b.name ? -1 : 1; });
      if (!list.length) return;
      html += '<div class="eyebrow" style="margin-top:14px">Best set: ' + esc(E.GROUPS[g]) + "</div>" + list.map(function (x) {
        return recRow(esc(x.name), esc(E.fmtDose(x.best, x.unit) + (x.weight != null ? " at " + E.fmtWeight(x.weight, x.load) : "")), dateLong(x.date), x.key);
      }).join("");
    });
    if (!runRows && !pr.tests.length && !pr.sets.length) html += "<p>Records appear here as you train.</p>";
    openSheet(html + '<button class="btn" style="margin-top:14px" data-a="closeSheet">Close</button>');
  }
  const KIND_WORDS = { walkrun: "Run/walk", test: "Mile test", easy: "Easy run", long: "Long run", extended: "Extended run", hills: "Hills", intervals: "Intervals",
    tempo: "Tempo run", half: "Half-marathon trial", marathon: "Marathon-pace run", race: "Marathon" };
  function runsAllSheet() {
    const runs = st.runs.slice().reverse(), miles = st.runs.reduce(function (m, r) { return m + (r.distanceMi || 0); }, 0), secs = st.runs.reduce(function (m, r) { return m + (r.durationSec || 0); }, 0);
    let html = "<h2>Your runs</h2><p>" + plural(st.runs.length, "run") + ", " + miles.toFixed(1) + " miles" + (secs ? ", " + E.fmtClock(secs) + " on your feet" : "") + ".</p>";
    html += runs.map(function (r) {
      const kind = r.idx != null ? E.runKind(E.planDay(r.idx).run) : null, bits = [];
      if (r.distanceMi) bits.push(r.distanceMi + " mi");
      if (r.durationSec) bits.push(E.fmtClock(r.durationSec));
      if (r.paceSec && !r.test) bits.push(E.fmtClock(r.paceSec) + "/mi");
      return '<button class="listrow" data-a="runFix" data-v="' + st.runs.indexOf(r) + '" aria-label="' + esc((KIND_WORDS[kind] || r.title || "Run") + ", " + dateLong(r.date) + ", " + bits.join(", ") + ". Change or delete") + '"><span>' + esc(KIND_WORDS[kind] || r.title || "Run") + "<small> &middot; " + dateLong(r.date) + '</small></span><span class="' + (r.verdict === "short" ? "bad" : "") + '">' + esc(bits.join(" · ")) + "</span></button>";
    }).join("");
    openSheet(html + (st.runs.length ? '<p class="small" style="margin-top:8px">Tap a run to change or delete it.</p>' : "") + '<button class="btn" style="margin-top:14px" data-a="closeSheet">Close</button>');
  }
  function goalSheet(note) {
    const g = st.settings.goalSec;
    openSheet("<h2>Marathon goal</h2><p>Your goal time for the marathon, if you have one. The app then shows the pace it means on marathon-pace days. It changes nothing else in the plan.</p>" +
      (note ? '<p class="bad">' + esc(note) + "</p>" : "") +
      '<label class="field"><span>Goal time (hours:minutes)</span><input id="goalTime" inputmode="text" type="text" autocomplete="off" placeholder="4:30" value="' + (g ? esc(E.fmtClock(g)) : "") + '"></label>' +
      '<div class="stack"><button class="btn primary" data-a="goalSave">Save</button>' + (g ? '<button class="btn ghost" data-a="goalClear">No goal time</button>' : "") +
      '<button class="btn ghost" data-a="closeSheet">Cancel</button></div>');
  }

  /** Weekly bars: rows [{ w, v, plan, tip }], each bar the week's value in the accent, the plan a white line across it,
      the latest week's value written over it. Tapping a week tells its numbers. */
  function weekBars(rows, label) {
    const top = Math.max.apply(null, rows.map(function (r) { return Math.max(r.v, r.plan || 0); }).concat([1]));
    const nice = function (x) { const p = Math.pow(10, Math.floor(Math.log10(x))), f = x / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; };
    const step = top <= 4 ? 1 : top <= 10 ? 2 : top <= 20 ? 5 : top <= 50 ? 10 : nice(top / 4), max = Math.max(step, Math.ceil(top / step) * step);
    const tick = function (v) { return v >= 1000 ? Math.round(v / 100) / 10 + "k" : v; };
    const W = 320, H = 150, L = 26, B = 22, T = 14, plotW = W - L - 6, plotH = H - B - T, band = plotW / rows.length, bw = Math.min(24, band * 0.5);
    const y = function (v) { return T + plotH - v / max * plotH; }, every = rows.length > 8 ? 2 : 1;
    let svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(label) + '">';
    for (let v = 0; v <= max; v += step) {
      svg += '<path d="M' + L + " " + y(v) + "H" + (W - 6) + '" stroke="rgba(255,255,255,.09)" stroke-width="1"/><text x="' + (L - 6) + '" y="' + (y(v) + 3.5) + '" text-anchor="end" class="tick">' + tick(v) + "</text>";
    }
    rows.forEach(function (r, i) {
      const cx = L + band * (i + 0.5), x0 = cx - bw / 2, h = r.v / max * plotH, last = i === rows.length - 1;
      if (h > 0.5) { const rr = Math.min(4, h); svg += '<path d="M' + x0 + " " + y(0) + "V" + (y(r.v) + rr) + "q0-" + rr + " " + rr + "-" + rr + "h" + (bw - 2 * rr) + "q" + rr + " 0 " + rr + " " + rr + "V" + y(0) + 'Z" fill="#c9f24d"/>'; }
      if (r.plan) svg += '<path d="M' + (x0 - 4) + " " + y(r.plan) + "h" + (bw + 8) + '" stroke="#f4f3ee" stroke-width="2" stroke-linecap="round"/>';
      if (last || (rows.length - 1 - i) % every === 0) svg += '<text x="' + cx + '" y="' + (H - 6) + '" text-anchor="middle" class="tick">W' + r.w + "</text>";
      if (last && r.v) svg += '<text x="' + cx + '" y="' + (Math.min(y(r.v), r.plan ? y(r.plan) : H) - 6) + '" text-anchor="middle" class="val">' + (r.v >= 1000 ? Math.round(r.v).toLocaleString("en-US") : Math.round(r.v * 10) / 10) + "</text>";
      svg += '<rect x="' + (cx - band / 2) + '" y="' + T + '" width="' + band + '" height="' + (plotH + B) + '" fill="transparent" data-a="tip" data-v="' + esc(r.tip) + '"><title>' + esc(r.tip) + "</title></rect>";
    });
    return '<div class="chart">' + svg + "</svg></div>";
  }
  /** Training load: each week's minutes times how hard they felt, and the last 7 days against a usual week (the 3 weeks
      before). The words say what the comparison means; a sudden jump is the one to heed. */
  const LOAD_WORDS = {
    steady: ["Steady", "ok", "About your usual week. This is how fitness builds."],
    low: ["Lighter than usual", "muted", "Fine when you need rest. Missed days are held, not lost."],
    high: ["Higher than usual", "held-ink", "More than a usual week. Fine for a short while; sleep, food and easy days matter more now."],
    jump: ["A big jump", "bad", "Much more than a usual week. Sudden jumps are when aches and injuries tend to start: keep the next few days easy, and don't catch up on everything at once."],
    break: ["Back after a break", "held-ink", "Little training in the 3 weeks before. Ease back in: choosing A bit tired before a workout makes it easier."],
  };
  function fmtLoad(n) { return Math.round(n).toLocaleString("en-US"); }
  function loadWords(L, t) {
    const idx = Math.max(0, Math.min(E.TOTAL_DAYS - 1, E.daysBetween(WB.start, t)));
    const raced = st.runs.some(function (r) { return (r.race || (r.idx != null && E.runKind(E.planDay(r.idx).run) === "race")) && r.date <= t && E.daysBetween(r.date, t) < 7; });
    if (raced && (L.level === "jump" || L.level === "high")) return ["Race week", "ok", "The marathon itself. Recover now: walks, sleep and easy days for the next week or two."];
    if (L.level === "low" && E.planDay(idx).cutback) return ["Lighter than usual", "muted", "A cutback week, as planned: lighter, so the work of the weeks before can sink in."];
    if (L.level === "high" && idx >= 7 && E.planDay(idx - 7).cutback) return ["Higher than usual", "held-ink", "The week after a cutback, as planned: back to the plan's usual work. Sleep and easy days matter now."];
    return LOAD_WORDS[L.level] || null;
  }
  function loadCard(t) {
    if (t < WB.start || (!st.history.length && !st.runs.length)) return "";
    const L = E.trainingLoad(st, t), now = Math.max(1, Math.min(52, Math.floor(E.daysBetween(WB.start, t) / 7) + 1)), from = Math.min(now, Math.max(firstWeek(), now - 7));
    // each week's usual, the average of the 3 weeks before it, once there were 3 weeks of training before it
    const firstDate = E.sessionLoads(st).reduce(function (m, x) { return !m || x.date < m ? x.date : m; }, null);
    const firstW = firstDate ? Math.floor(E.daysBetween(WB.start, firstDate) / 7) + 1 : 99, byW = {};
    E.weeklyLoads(st, Math.max(1, from - 3), now).forEach(function (x) { byW[x.w] = x; });
    const rows = [];
    for (let w = from; w <= now; w++) {
      const x = byW[w], usual = w - 3 >= firstW ? Math.round((byW[w - 1].load + byW[w - 2].load + byW[w - 3].load) / 3) : 0;
      rows.push({ w: w, v: x.load, plan: usual, tip: "Week " + w + (w === now ? " so far" : "") + ": load " + fmtLoad(x.load) + " from " + x.sessions + (x.sessions === 1 ? " workout or run" : " workouts and runs") +
        (usual ? ", usual " + fmtLoad(usual) : "") });
    }
    const lined = rows.filter(function (r) { return r.plan; }).length;
    const words = loadWords(L, t);
    let html = '<div class="card"><div class="eyebrow">Training load</div><p class="small" style="margin:4px 0 8px">Bars are each week\'s load: the minutes of every workout and run, times how hard it felt (1 to 10).' +
      (lined ? (lined === rows.length ? " The white line on each" : " Where a week has a white line, it") + " is your usual week then: the average of the 3 weeks before it." : "") + "</p>" +
      weekBars(rows, "Training load each week, weeks " + rows[0].w + " to " + rows[rows.length - 1].w);
    if (L.level === "baseline") html += '<p class="small" style="margin-top:8px"><b>Building your baseline.</b> After 4 weeks of training the app compares each week with your usual one: ' + plural(L.daysLeft, "day") + " to go.</p>";
    else if (words) {
      html += '<div class="listrow" style="margin-top:8px"><span>Last 7 days</span><span>' + fmtLoad(L.week) + "</span></div>" +
        (L.level !== "break" ? '<div class="listrow"><span>A usual week<small> &middot; the 3 weeks before</small></span><span>' + fmtLoad(L.usual) + "</span></div>" : "") +
        '<p class="small" style="margin-top:6px"><b class="' + words[1] + '">' + words[0] + (L.ratio ? " &middot; " + (Math.round(L.ratio * 10) / 10) + "&times;" : "") + "</b> " + words[2] + "</p>";
    }
    return html + '<p class="small muted" style="margin-top:6px">A workout or run with no answer to How hard was it? counts as a ' + E.LOAD_EFFORT + ".</p></div>";
  }
  /** Sunday's review: the bests set this week, if any (the first six, and how many more). */
  function bestsRow(w) {
    const list = E.weekBests(st, w);
    if (!list.length) return "";
    const shown = list.slice(0, 6).map(function (b) { return esc(b.name) + " " + esc(b.text); }).join(", ") + (list.length > 6 ? ", and " + (list.length - 6) + " more" : "");
    return '<div class="listrow"><span>New bests</span><span class="ok">' + list.length + '</span></div><p class="small" style="margin:0 0 4px">' + shown + ".</p>";
  }
  /** Sunday's review: the week's load against a usual week. */
  function loadRow(t) {
    const L = E.trainingLoad(st, t), words = loadWords(L, t);
    if (!words) return "";
    return '<div class="listrow"><span>Training load<small> &middot; ' + (L.level === "break" ? "after a break" : "usual " + fmtLoad(L.usual)) + "</small></span><span><span class=\"" + words[1] + '">' + words[0] + "</span> " + fmtLoad(L.week) + "</span></div>";
  }
  /** On Today, before training: a word when the last 7 days jumped far above a usual week, or after a break. */
  function loadBanner(t) {
    const L = E.trainingLoad(st, t);
    if (L.level === "jump") return '<div class="banner held"><b>A big jump in training</b>The last 7 days were ' + (Math.round(L.ratio * 10) / 10) + " times your usual week. " +
      "If anything aches, take the next few days easy: A bit tired makes a workout easier, and a run can be slower or shorter.</div>";
    if (L.level === "break" || E.backAfterBreak(st, t)) return '<div class="banner held"><b>Welcome back</b>After a break, ease back in: this week a workout starts as an easier day ' +
      "(Ready, before you start, gives the full one), and a run can be slower or shorter.</div>";
    return "";
  }
  /** A chart's caption: what the bars are, and what the white line is only where there is one. */
  function planWords(rows, bars, all, none, some) {
    const n = rows.filter(function (r) { return r.plan; }).length;
    return bars + " " + (n === rows.length ? all : !n ? none : some);
  }
  function milesCard(t) {
    const now = Math.max(1, Math.min(52, Math.floor(E.daysBetween(WB.start, t) / 7) + 1)), rows = [];
    for (let w = Math.min(now, Math.max(firstWeek(), now - 7)); w <= now; w++) {
      const done = st.runs.filter(function (r) { return r.week === w; }).reduce(function (s, r) { return s + (r.distanceMi || 0); }, 0), plan = WB.weeks[w - 1].miles || 0;
      rows.push({ w: w, v: done, plan: plan, tip: "Week " + w + ": " + done.toFixed(1) + " mi run" + (plan ? ", " + plan + " planned" : "") });
    }
    if (!st.runs.length) return "";
    const longest = st.runs.reduce(function (m, x) { return x.distanceMi && (!m || x.distanceMi > m.distanceMi) ? x : m; }, null);
    const from = WB.weeks.findIndex(function (x) { return x.miles; }) + 1;
    return '<div class="card"><div class="eyebrow">Miles each week</div><p class="small" style="margin:4px 0 8px">' + planWords(rows, "Bars are miles run.", "The white line on each is the plan.",
      "The plan counts minutes, not miles, until week " + from + ", so it has no line here yet.", "The white line is the plan's miles, from week " + from + ".") + "</p>" +
      weekBars(rows, "Miles run each week") +
      (longest ? '<div class="listrow" style="margin-top:8px"><span>Longest run so far</span><span>' + longest.distanceMi + " mi, " + dateLong(longest.date) + "</span></div>" : "") + "</div>";
  }
  /** The long run, week by week: the longest run of each week against the plan's long run that week, and the next one. */
  function longRunsCard(t) {
    const today0 = Math.max(0, E.daysBetween(WB.start, t)), now = Math.max(1, Math.min(52, Math.floor(today0 / 7) + 1)), longest = {};
    st.runs.forEach(function (r) { if (r.distanceMi && r.week) longest[r.week] = Math.max(longest[r.week] || 0, r.distanceMi); });
    if (Object.keys(longest).length < 2) return "";
    const isLong = function (d) { return d.run && (d.short === "LONG" || E.runKind(d.run) === "long"); };
    const planLong = function (w) {
      let m = 0;
      for (let i = (w - 1) * 7; i < w * 7 && i < E.TOTAL_DAYS; i++) { const d = E.planDay(i); if (isLong(d) && d.run.miles) m = Math.max(m, d.run.miles); }
      return m;
    };
    let from = 1;
    while (from < 52 && !planLong(from)) from++;
    const rows = [];
    for (let w = Math.min(now, Math.max(firstWeek(), now - 11)); w <= now; w++) {
      const v = longest[w] || 0, plan = planLong(w);
      rows.push({ w: w, v: v, plan: plan, tip: "Week " + w + ": " + (v ? "longest run " + (Math.round(v * 10) / 10) + " mi" : "no run with a distance") + (plan ? ", plan " + plan + " mi" : "") });
    }
    let next = null;
    for (let i = today0; i < E.TOTAL_DAYS && !next; i++) { const d = E.planDay(i); if (isLong(d) && !(st.done[i] && st.done[i].run)) next = d; }
    const best = rows.reduce(function (m, r) { return Math.max(m, r.v); }, 0);
    const nextWhat = !next ? "" : next.run.miles ? next.run.miles + " mi" : next.run.minutes ? next.run.minutes + " min" + (E.runKind(next.run) === "walkrun" ? " run/walk" : "") : esc(next.run.short);
    return '<div class="card"><div class="eyebrow">Long run each week</div><p class="small" style="margin:4px 0 8px">' + planWords(rows, "Bars are your longest run each week.", "The white line is the plan's long run.",
      "Until week " + from + " the plan sets the long run in minutes, so there is no plan line yet.", "The white line is the plan's long run, from week " + from + ".") + "</p>" +
      weekBars(rows, "Longest run each week, weeks " + rows[0].w + " to " + rows[rows.length - 1].w + ": the most " + (Math.round(best * 10) / 10) + " miles") +
      (next ? '<div class="listrow" style="margin-top:8px"><span>Next long run<small> &middot; ' + dateLong(next.date) + "</small></span><span>" + nextWhat + "</span></div>" : "") + "</div>";
  }

  /** Awards, worked out from the records each time, so nothing extra has to be saved or can fall out of step. */
  function awardList() {
    const by = doneDates(), t = today();
    let best = 0, run = 0;
    for (let d = WB.start; d <= t; d = E.addDays(d, 1)) {
      if (by[d]) { run++; if (run > best) best = run; } else if (!E.isSunday(d) && d !== t) run = 0;
    }
    const workouts = st.history.length, miles = st.runs.reduce(function (s, r) { return s + (r.distanceMi || 0); }, 0);
    const snacks = Object.keys(st.snacks).filter(function (d) { return st.snacks[d]; }).length;
    const tiers = E.GROUP_ORDER.map(function (g) { return st.tiers[g]; });
    const perfect = st.history.some(function (h) { return h.items.length && h.items.every(function (i) { return i.result === "met"; }); });
    const weeks = st.events.filter(function (e) { return e.type === "week"; }).length;
    const doneAll = Object.keys(st.done).filter(function (k) { return E.isComplete(st, +k); }).length;
    function a(id, icon, name, how, have, need) { return { id: id, icon: icon, name: name, how: how, have: Math.min(have, need), need: need, earned: have >= need }; }
    return [
      a("first", "check", "First workout", "Finish a workout", workouts, 1),
      a("run1", "road", "First run", "Record a run", st.runs.length, 1),
      a("streak3", "flame", "3 in a row", "Train 3 days in a row (rest days don't break it)", best, 3),
      a("streak7", "flame", "7 in a row", "Train 7 days in a row", best, 7),
      a("streak21", "flame", "21 in a row", "Train 21 days in a row", best, 21),
      a("perfect", "star", "Clean sheet", "Meet every goal in one workout", perfect ? 1 : 0, 1),
      a("tier", "up", "Level up", "Reach Tier 2 in any muscle group", Math.max.apply(null, tiers) - 1, 1),
      a("tiers", "up", "All-rounder", "Reach Tier 2 in every muscle group", tiers.filter(function (x) { return x >= 2; }).length, tiers.length),
      a("week", "check", "Full week", "Finish every workout of a plan week", weeks, 1),
      a("w25", "check", "25 workouts", "Finish 25 workouts", workouts, 25),
      a("w100", "check", "100 workouts", "Finish 100 workouts", workouts, 100),
      a("m10", "road", "10 miles", "Run 10 miles in total", Math.floor(miles), 10),
      a("m100", "road", "100 miles", "Run 100 miles in total", Math.floor(miles), 100),
      a("snack7", "posture", "Posture habit", "Do 7 posture snacks", snacks, 7),
      a("race", "flag", "Marathon ready", "Finish every workout of your plan", doneAll, E.planCount(st)),
    ];
  }
  const AWARD_ICONS = {
    check: '<path d="M6 12.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
    road: '<path d="M9 3L5 21M15 3l4 18M12 5v3M12 11v3M12 17v3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    flame: '<path d="M12 2.5c.7 3.400-1.400 5-3 7C7.400 11.400 6.500 13 6.500 15c0 3.300 2.500 6 5.500 6s5.500-2.700 5.500-6c0-1.700-.6-3.200-1.500-4.600-.5 1.200-1.200 1.900-2.200 2.200.6-3.700-.4-7.200-1.800-10.100z" fill="currentColor"/>',
    star: '<path d="M12 3l2.700 5.600 6.100.8-4.500 4.200 1.200 6-5.500-3-5.500 3 1.200-6L3.200 9.400l6.100-.8z" fill="currentColor"/>',
    up: '<path d="M12 20V5M5.500 11.500L12 5l6.500 6.500" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
    posture: '<circle cx="12" cy="5" r="2.600" fill="currentColor"/><path d="M12 9v7M12 16l-3 5M12 16l3 5M8 11.500h8" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/>',
    flag: '<path d="M6 21V4M6 5h11l-2.500 3.500L17 12H6" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/>',
  };
  function awardsCard() {
    const list = awardList(), got = list.filter(function (x) { return x.earned; }).length;
    return '<div class="card"><div class="eyebrow">Awards</div><p class="small" style="margin:4px 0 12px">' + got + " of " + list.length + ' earned.</p><div class="awards">' + list.map(function (x) {
      return '<button class="award' + (x.earned ? " on" : "") + '" data-a="award" data-v="' + x.id + '"><i><svg viewBox="0 0 24 24">' + AWARD_ICONS[x.icon] + "</svg></i><b>" + esc(x.name) + "</b>" +
        (x.earned ? "" : "<span>" + x.have + " of " + x.need + "</span>") + "</button>";
    }).join("") + "</div></div>";
  }
  /** Tell the person about awards earned since the last look. The first time this runs, what is already earned is taken as known. */
  function newAwards() {
    const earned = awardList().filter(function (x) { return x.earned; });
    if (!st.awards) { st.awards = {}; earned.forEach(function (x) { st.awards[x.id] = today(); }); save(); return []; }
    const fresh = earned.filter(function (x) { return !st.awards[x.id]; });
    if (fresh.length) { fresh.forEach(function (x) { st.awards[x.id] = today(); }); save(); }
    return fresh;
  }

  function viewProgress() {
    let html = '<div class="head"><div><h1>Progress</h1></div></div>';
    const t = today();
    const doneDays = Object.keys(st.done).filter(function (k) { return E.isComplete(st, +k); }).length;
    const miles = st.runs.reduce(function (t, r) { return t + (r.distanceMi || 0); }, 0);
    const toRace = Math.max(0, E.daysBetween(t, WB.race));
    html += '<div class="stat"><div><b>' + doneDays + "</b><span>of " + E.planCount(st) + " workouts</span></div><div><b>" + miles.toFixed(1) + "</b><span>miles run</span></div><div><b>" + toRace + "</b><span>days to race</span></div></div>";
    // Progress is long: a row of links to its parts, each one only where that part has something in it
    const running = milesCard(t) + longRunsCard(t) + runsCard(t) + predictCard(t), records = recordsCard();
    const jumps = [["p-week", "This week"], running ? ["p-run", "Running"] : null, records ? ["p-rec", "Records"] : null, ["p-tiers", "Tiers"], ["p-posture", "Posture"], ["p-ex", "Exercises"]].filter(Boolean);
    html += '<nav class="jumps" aria-label="Parts of Progress">' + jumps.map(function (j) { return '<button data-a="jump" data-v="' + j[0] + '">' + j[1] + "</button>"; }).join("") + "</nav>";
    html += '<div class="anchor" id="p-week"></div>' + weekMeters(t) + loadCard(t) + musclesCard(t) + (running ? '<div class="anchor" id="p-run"></div>' + running : "") +
      (records ? '<div class="anchor" id="p-rec"></div>' + records : "");
    html += '<div class="anchor" id="p-tiers"></div><div class="card"><div class="eyebrow">Tiers</div>';
    E.GROUP_ORDER.forEach(function (g) {
      const gs = E.groupStatus(st, g);
      // how far the goals have climbed towards the top values that earn the test
      const pct = gs.needed.length ? Math.round(gs.needed.reduce(function (sum, n) {
        const lo = E.LEVELS[n.key].lo;
        return sum + (n.topped ? 1 : Math.max(0, Math.min(1, (n.goal - lo) / Math.max(1, n.hi - lo))));
      }, 0) / gs.needed.length * 100) : 0;
      html += '<div class="tier"><div class="top"><b>' + esc(gs.name) + '</b><span class="num">Tier ' + gs.tier + " of " + gs.maxTier + "</span></div>";
      if (gs.atTop) html += '<div class="small">Top tier reached.</div>';
      else {
        html += '<div class="bar"><i style="width:' + pct + '%"></i></div>';
        if (gs.testReady) html += '<div class="small"><span class="ok">Test ready.</span> It opens your next ' + esc(gs.name) + " workout.</div>";
        else if (gs.needsPullTier) html += '<div class="small">Goals met. Waiting for Pull to reach Tier ' + gs.needsPullTier + ", to protect your posture.</div>";
        else html += '<div class="small">To earn the test: ' + gs.needed.filter(function (n) { return !n.topped; }).map(function (n) {
          return esc(WB.exercises[n.key].name) + " " + n.goal + " of " + n.hi;
        }).join(", ") + ".</div>";
      }
      html += "</div>";
    });
    html += "</div>";
    html += awardsCard() + notesCard();

    const shorts = [];
    st.history.slice().reverse().forEach(function (h) {
      h.items.forEach(function (it) { if (it.result === "short" && !E.partDone(it)) shorts.push({ date: h.date, it: it }); });
    });
    if (shorts.length) {
      html += '<div class="card"><div class="eyebrow">Fell short</div>' + shorts.slice(0, 8).map(function (x) {
        return '<div class="listrow"><span>' + esc(x.it.name) + "</span><span>" + dateLong(x.date) + ": " + esc(x.it.sets.join(", ")) + " of " + x.it.goal +
          (x.it.weight != null ? " at " + esc(E.fmtWeight(x.it.weight, x.it.load)) : "") +
          (x.it.planned ? ", " + x.it.sets.length + " of " + plural(x.it.planned, "set") : "") + "</span></div>";
      }).join("") + "</div>";
    }
    if (st.runs.length) {
      html += '<div class="card"><div class="eyebrow">Runs</div>' + st.runs.slice().reverse().slice(0, 10).map(function (r) {
        const word = r.verdict === "met" ? '<span class="ok">Met</span> ' : r.verdict === "short" ? '<span class="bad">Short</span> ' : "";
        return '<div class="listrow"><span>' + dateLong(r.date) + (r.target ? "<small> &middot; " + esc(r.target) + "</small>" : "") + "</span><span>" + word + (r.distanceMi != null ? r.distanceMi + " mi " : "") + (r.durationSec ? E.fmtClock(r.durationSec) : "") + "</span></div>";
      }).join("") + "</div>";
    }
    if (st.tests.length) {
      html += '<div class="card"><div class="eyebrow">Checkpoint tests</div>' + st.tests.slice().reverse().map(function (x) {
        const vals = Object.keys(x.results).filter(function (k) { return x.results[k] != null; }).map(function (k) { return x.results[k] + (k === "wall" ? " cm" : ""); }).join(", ");
        return '<div class="listrow"><span>' + esc(E.GROUPS[x.group]) + " to Tier " + x.to + "</span><span>" + dateLong(x.date) + ": " + esc(vals) + "</span></div>";
      }).join("") + "</div>";
    }
    html += '<div class="anchor" id="p-posture"></div><div class="card"><div class="eyebrow">Posture wall test</div>';
    if (st.wall.length >= 2) {
      // the latest against the first: the gap getting smaller is the head coming back over the shoulders
      const first = st.wall[0], last = st.wall[st.wall.length - 1], d = Math.round((first.cm - last.cm) * 10) / 10;
      html += '<p class="small" style="margin:4px 0 6px">' + (d > 0 ? '<span class="ok">' + d + " cm closer</span> to the wall than your first, on " + dateLong(first.date) + "."
        : d < 0 ? -d + " cm further from the wall than your first, on " + dateLong(first.date) + "." : "The same as your first, on " + dateLong(first.date) + ".") + "</p>";
    }
    html += st.wall.slice().reverse().slice(0, 5).map(function (w) { return '<div class="listrow"><span>' + dateLong(w.date) + "</span><span>" + w.cm + " cm</span></div>"; }).join("");
    html += '<p class="small" style="margin:6px 0 10px">' + esc(E.TESTS.pull[1].hint) + '</p><button class="btn" data-a="wallAdd">Record wall test</button></div>';
    html += photosCard(t) + bodyCard();

    // the exercises of the tiers not reached yet are folded under one row per group (they made Progress 3,000 px longer)
    html += '<div class="anchor" id="p-ex"></div><div class="card"><div class="eyebrow">All exercises</div>';
    E.GROUP_ORDER.forEach(function (g) {
      html += '<h3 style="margin-top:12px">' + esc(E.GROUPS[g]) + "</h3>";
      const later = [];
      Object.keys(E.LEVELS).filter(function (k) { return E.LEVELS[k].group === g; }).sort(function (a, b) { return E.LEVELS[a].band - E.LEVELS[b].band; }).forEach(function (k) {
        if (E.isUnlocked(st, k)) html += exRow(k); else later.push(k);
      });
      if (!later.length) return;
      if (ui.later && ui.later[g]) html += later.map(exRow).join("");
      else html += '<button class="listrow" data-a="laterShow" data-v="' + g + '" aria-expanded="false"><span class="muted">' + plural(later.length, "more exercise") + " in later tiers</span><span>Show</span></button>";
    });
    // the gym's: those done so far, the rest folded
    if (gymMode() || st.history.some(function (h) { return h.mode === "gym"; })) {
      const known = doneKeys(), keys = Object.keys(E.GYM.ex), done = keys.filter(function (k) { return known[k]; }), rest = keys.filter(function (k) { return !known[k]; });
      html += '<h3 style="margin-top:12px">Gym</h3>' + done.map(gymExRow).join("");
      if (rest.length) html += ui.later && ui.later.gym ? rest.map(gymExRow).join("") : '<button class="listrow" data-a="laterShow" data-v="gym" aria-expanded="false"><span class="muted">' +
        plural(rest.length, done.length ? "more gym exercise" : "gym exercise") + " not done yet</span><span>Show</span></button>";
    }
    return html + "</div>";
  }
  function gymExRow(k) {
    const g = E.gymOf(st, k), done = lastTime(k);
    return '<button class="listrow" data-a="howto" data-key="' + k + '"><span>' + esc(WB.exercises[k].name) + "</span><span>" + (g.top ? '<span class="ok">Topped</span>' : esc(goalWords(k))) +
      (done && done.best ? "<small>best " + esc(done.weight != null ? done.bestText : String(done.best)) + "</small>" : "") + "</span></button>";
  }
  function exRow(k) {
    const open = E.isUnlocked(st, k), lv = E.LEVELS[k], tierNo = E.GROUP_BANDS[lv.group].indexOf(lv.band) + 1, done = open ? lastTime(k) : null;
    return '<button class="listrow" data-a="howto" data-key="' + k + '"><span' + (open ? "" : ' style="color:var(--ink3)"') + ">" + esc(WB.exercises[k].name) + "</span><span>" +
      (open ? (st.topped[k] ? '<span class="ok">Topped</span>' : "Goal " + esc(E.fmtDose(E.goalOf(st, k), lv.unit))) + (done && done.best ? "<small>best " + done.best + "</small>" : "") : "Tier " + tierNo) + "</span></button>";
  }

  // ------------------------------------------------------------ settings
  function viewSettings() {
    const stt = st.settings;
    let html = '<div class="head"><div><h1>Settings</h1></div></div>';
    html += planCard();
    html += '<div class="card"><div class="eyebrow">How the plan works</div><p class="small" style="margin:4px 0 10px">Missed days, goals, tiers and tests, runs ' +
      "and your records, in short.</p>" + '<button class="btn" data-a="guide">Read it</button></div>';
    html += '<div class="card"><div class="eyebrow">Cues</div>' +
      '<button class="switch" data-a="toggle" data-v="voice">Voice<em class="' + (stt.voice ? "on" : "") + '">' + (stt.voice ? "On" : "Off") + "</em></button>" +
      '<button class="switch" data-a="toggle" data-v="beeps">Beeps<em class="' + (stt.beeps ? "on" : "") + '">' + (stt.beeps ? "On" : "Off") + "</em></button>" +
      (stt.voice && "speechSynthesis" in window ? '<button class="switch" data-a="voicePick">Which voice<em>' + esc(Cues.voiceName() || "Phone's default") +
        (stt.voiceRate && stt.voiceRate !== "normal" ? ", " + (stt.voiceRate === "slow" ? "slower" : "faster") : "") + "</em></button>" : "") +
      '<button class="btn" style="margin-top:8px" data-a="testSound">Test sound</button>' +
      '<p class="small" style="margin-top:8px">If you hear nothing, check the iPhone\'s silent switch and volume. Cues stop while the phone is locked, so the app tries to keep the screen on during a workout.</p></div>';
    html += '<div class="card"><div class="eyebrow">Workout</div><div class="seglabel">Rest between sets</div><div class="seg">' +
      [["short", "Shorter"], ["plan", "As planned"], ["long", "Longer"]].map(function (o) {
        return '<button class="' + ((stt.rest || "plan") === o[0] ? "on" : "") + '" data-a="setRest" data-v="' + o[0] + '">' + o[1] + "</button>";
      }).join("") + "</div>" +
      '<p class="small" style="margin:8px 0 6px">As planned is 60 to 90 seconds between sets and 30 to 45 on core and posture work. The app still stretches or trims rests so you finish on time.</p>' +
      '<button class="switch" data-a="toggle" data-v="pacer">Count my reps<em class="' + (stt.pacer ? "on" : "") + '">' + (stt.pacer ? "On" : "Off") + "</em></button>" +
      '<p class="small" style="margin-top:6px">Counts each rep at a steady pace, in step with the figure, and tells you when you reach the goal.</p></div>';
    const gs = E.gymSet(st);
    html += '<div class="card" id="gymcard"><div class="eyebrow">Your gym</div><p class="small" style="margin:4px 0 10px">Any workout can be done in your gym instead: switch it to Gym on Today. ' +
      "It plans with dumbbells, an adjustable bench, a cable tower with a rope, handles and a pull-up bar, stability balls and mats, and the boxing trainer, and uses the treadmill tips on run days.</p>" +
      '<div class="goalrow"><span>Heaviest dumbbells</span><button data-a="dbMax" data-v="-1" aria-label="Lighter">&minus;</button><b>' + gs.dbMax + ' lb</b><button data-a="dbMax" data-v="1" aria-label="Heavier">+</button></div>' +
      '<div class="seglabel">The cable stack goes up in</div><div class="seg" role="group" aria-label="Cable stack steps">' + [5, 10].map(function (v) {
        return '<button class="' + (gs.cableStep === v ? "on" : "") + '" data-a="cableStep" data-v="' + v + '" aria-pressed="' + (gs.cableStep === v) + '">' + v + " lb</button>";
      }).join("") + "</div>" +
      '<p class="small" style="margin-top:8px">Weights go up by themselves: once every set reaches the top of its reps, by 5 lb on dumbbells or one step on the cable, and the reps start again. ' +
      "Tiers and checkpoint tests come from the Calisthenics workouts.</p></div>";
    html += '<div class="card"><div class="eyebrow">Running</div><button class="switch" data-a="goal">Marathon goal time<em class="' + (stt.goalSec ? "on" : "") + '">' +
      (stt.goalSec ? E.fmtClock(stt.goalSec) : "Not set") + "</em></button>" +
      '<p class="small" style="margin-top:6px">Optional. With a goal time, marathon-pace days show the pace it means' + (stt.goalSec ? ": " + perMile(Math.round(stt.goalSec / 26.2188)) : "") + ".</p>" +
      '<button class="switch" style="margin-top:6px" data-a="shoes">Running shoes<em>' + shoeLine() + "</em></button>" +
      '<p class="small" style="margin-top:6px">Most pairs last 300 to 500 miles. The app counts your runs on the pair you are in.</p></div>';
    const rems = REMIND_ROWS.filter(function (r) { return remindOf(r[0]).on; }).map(function (r) { return r[1].toLowerCase() + " at " + clock12(remindOf(r[0]).at); });
    html += '<div class="card"><div class="eyebrow">Reminders</div><p class="small" style="margin:4px 0 10px">The app cannot remind you while it is closed. Your iPhone\'s Calendar can: ' +
      "training days, the daily posture snack and the weekly review, at times you pick." +
      (stt.remindMade ? " Calendar file made " + dateLong(stt.remindMade) + (rems.length ? ": " + rems.join(", ") : "") + "." : "") + "</p>" +
      '<button class="btn" data-a="remind">' + (stt.remindMade ? "Change reminders" : "Set up reminders") + "</button></div>";
    if (FIG) {
      const fg = st.settings.figure || {};
      // each colour has a name, for VoiceOver (they were "shirt 1", "shirt 2", ...)
      const NAMES = { skin: ["lightest", "light", "medium", "dark", "darkest"], hair: ["dark brown", "black", "brown", "blond", "red", "grey"],
        shirt: ["blue", "lime", "coral", "white", "charcoal", "purple", "green"] };
      const swatches = function (part, list) {
        return '<div class="swatches" role="group" aria-label="' + part + ' colour">' + list.map(function (c, i) {
          const on = (fg[part] || 0) === i, name = (NAMES[part] || [])[i] || String(i + 1);
          return '<button class="' + (on ? "on" : "") + '" style="background:' + c + '" data-a="figStyle" data-part="' + part + '" data-v="' + i + '" aria-pressed="' + on + '" aria-label="' + part.charAt(0).toUpperCase() + part.slice(1) + ", " + name + '"></button>';
        }).join("") + "</div>";
      };
      const bd = st.settings.body || "drawing", real = bd !== "drawing";
      // the 3D person's outfits: each swatch is the top's two colours, the shorts' below (names for VoiceOver)
      const outfits = function (who) {
        const now = B3.outfitOf(who), list = B3.outfitList(), name = (list.filter(function (o) { return o.id === now; })[0] || {}).name || "";
        return '<div class="seglabel">Outfit<span class="muted"> · ' + esc(name) + '</span></div><div class="swatches outfits" role="group" aria-label="Outfit">' + list.map(function (o) {
          const on = o.id === now, alt = o.top2 && o.top2 !== o.top ? o.top2 : o.trim || o.top;
          return '<button class="' + (on ? "on" : "") + '" style="background:linear-gradient(135deg,' + o.top + ' 0 50%,' + alt + ' 50% 72%,' + o.shorts + ' 72%)" data-a="figOutfit" data-v="' + o.id +
            '" aria-pressed="' + on + '" aria-label="Outfit, ' + esc(o.name) + '"></button>';
        }).join("") + "</div>";
      };
      // why the 3D person is not showing, in plain words: this phone has no 3D drawing at all (WebGL off), it did not
      // load (with the reason, and Try again), or the phone took the 3D surface away while the app was put away
      const why = B3 && B3.can() ? B3.why() : "";
      const note = !real ? "" : !B3 || !B3.can() ? "This phone has 3D drawing (WebGL) switched off, so the drawing is used. Lockdown Mode, for one, switches it off."
        : why === "failed" ? "The 3D figure did not load, so the drawing is used for now. The reason given: " + esc((B3.error() || "none").replace(/"?data:[^"\s]*"?/g, "(inline data)")) + "."
        : why === "lost" ? "The 3D figure was put away with the app. It comes back by itself in a moment."
        : B3.loading() ? 'Loading the 3D figure<span id="figLoad">' + (B3.progress() ? ", " + B3.progress() : "") + "</span>. It downloads once and then works offline."
        : "A realistic 3D person, set down on the floor and props as the exercise really goes. Muscles shows the same person with the muscles each exercise works." +
          (B3.lighter && B3.lighter() ? " Drawn a little lighter on this phone, to keep it smooth." : "");
      html += '<div class="card"><div class="eyebrow">Your figure</div>' + bodyButtons() +
        '<div class="stage sm" style="margin-top:10px"><div class="stage-fig"><span class="anim" data-anim="jumping_jack" data-look=""></span></div></div>' +
        (real ? '<p class="small" style="overflow-wrap:anywhere">' + note + "</p>" + (why ? '<button class="btn" style="margin-top:8px" data-a="retry3d">Try again</button>' : "") : "") +
        (real ? "" : '<div class="seglabel">Skin</div>' + swatches("skin", FIG.styles.skin) + '<div class="seglabel">Hair</div>' + swatches("hair", FIG.styles.hair)) +
        (real && B3 ? outfits(bd) : '<div class="seglabel">Shirt</div>' + swatches("shirt", FIG.styles.shirt)) + "</div>";
    }
    if (FIG) html += '<div class="card"><div class="eyebrow">Figures</div>' +
      '<button class="switch" data-a="toggle" data-v="anim">Moving figures<em class="' + (stt.anim !== false ? "on" : "") + '">' + (stt.anim !== false ? "On" : "Off") + "</em></button>" +
      '<p class="small" style="margin-top:8px">The figure shows each exercise moving at your pace. Off shows its starting position only' + (FIG.moving() || stt.anim === false ? "" : ", as does the iPhone's Reduce Motion setting, which is on") + ".</p>" +
      '<button class="switch" data-a="toggle" data-v="bigText" style="margin-top:6px">Larger text<em class="' + (stt.bigText ? "on" : "") + '">' + (stt.bigText ? "On" : "Off") + "</em></button>" +
      '<p class="small" style="margin-top:6px">Words, numbers and buttons about an eighth bigger, on every screen.</p></div>';
    html += '<div class="card"><div class="eyebrow">Backup</div><p class="small" style="margin:4px 0 10px">Your records are only on this phone. ' +
      (st.lastBackup ? "Last backup: " + dateLong(st.lastBackup) + "." : "No backup yet.") + " Save it to Google Drive through the share menu.</p>" +
      '<div class="stack"><button class="btn primary" data-a="backup" data-v="0">Back up records</button>' +
      '<button class="btn" data-a="backup" data-v="1">Back up with screenshots' + ((st.photos || []).length ? " and photos" : "") + "</button>" +
      '<button class="btn ghost" data-a="restorePick">Restore from a backup</button></div>' +
      '<p class="small" style="margin-top:8px">Screenshot backups grow over the year. If your Drive is short of space, replace old copies, or back up records only.</p></div>';
    html += '<div class="card"><div class="eyebrow">Your training as a table</div><p class="small" style="margin:4px 0 10px">Every workout, run and test in a spreadsheet file (CSV), ' +
      "to open in Numbers or Google Sheets, or to show a coach or physio. It cannot be restored: Back up is for that.</p>" +
      '<button class="btn" data-a="csv">Make the table</button></div>';
    html += '<div class="card"><div class="eyebrow">About this app</div><p class="small" style="margin:4px 0 10px">' + (ui.version ? "Version " + esc(ui.version) + ", saved on this phone for offline use. " : "") +
      "If something does not work, Phone details gathers what this phone is and any errors the app met, to paste into your chat with Claude. No records go in it.</p>" +
      '<button class="btn" data-a="diag">Phone details for Claude</button></div>';
    html += '<div class="card"><div class="eyebrow">Start over</div><p class="small" style="margin:4px 0 10px">Erases all records on this phone.</p><button class="btn warn" data-a="resetAsk">Erase everything</button></div>';
    return html;
  }

  // ------------------------------------------------------------ the workout screen
  let ticker = null, lastSave = 0, lastStepSeen = -1;
  function showSession() {
    $("#session").hidden = false;
    document.body.style.overflow = "hidden";
    lastStepSeen = st.active ? st.active.at : -1;
    renderSession();
    clearInterval(ticker);
    ticker = setInterval(tickSession, 200);
    Cues.keepAwake().then(function (ok) {
      if (!ok && !ui.lockWarned) { ui.lockWarned = true; toast("Screen may sleep. Set Auto-Lock to Never during workouts."); }
    });
  }
  function hideSession() {
    clearInterval(ticker);
    ticker = null;
    $("#session").hidden = true;
    $("#session").innerHTML = "";
    document.body.style.overflow = "";
    Cues.letSleep();
    Cues.hush();
  }
  function timeLeftLabel(s, now) {
    const leftBudget = s.budgetSec - RUNNER.activeSeconds(s, now);
    return E.fmtClock(Math.max(0, leftBudget));
  }
  function topBar(s, now) {
    return '<div class="s-top"><button class="pausebtn" data-a="pause">Pause</button><div class="s-bar"><i style="width:' + Math.round(RUNNER.progress(s) * 100) + '%"></i></div><div class="s-clock" id="sClock">' + timeLeftLabel(s, now) + "</div></div>";
  }
  function doseWords(n, unit) {
    return { reps: n === 1 ? "rep" : "reps", side: "each side", sec: "seconds", sec_side: "seconds each side" }[unit] || "";
  }
  function setHeader(s, st0) {
    const it = s.items[st0.item];
    return stage(it.key, repPace(it), true) +
      '<div class="s-title">' + esc(it.name) + "</div>" +
      '<div class="s-meta">' + (s.items.length > 1 ? "Exercise " + (st0.item + 1) + " of " + s.items.length + " &middot; " : "") + "Set " + st0.set + " of " + it.sets + " &middot; " + esc(E.GROUPS[it.group]) + (it.easyDay ? " &middot; Easier day" : it.eased ? " &middot; Eased goal" : "") +
      (st0.set === 1 && st.history.length && !doneKeys()[it.key] ? '<br><b class="ok">New to you:</b> How to, on the figure, shows it step by step.' : "") + "</div>" + weightRow(it);
  }
  /** A gym exercise's weight on its set screen, with - and + for the sets still to come (the rack is missing a pair, or
      it is clearly too light or too heavy today). */
  function weightRow(it) {
    if (!it.gym || it.weight == null) return "";
    const w = it.cur != null ? it.cur : it.weight;
    return '<div class="wtrow"><button data-a="wtStep" data-v="-1" aria-label="Lighter">&minus;</button><b>' + esc(cap(weightWords(w, it.load))) + "</b>" +
      '<button data-a="wtStep" data-v="1" aria-label="Heavier">+</button></div>';
  }

  function renderSession() {
    const s = st.active, box = $("#session");
    if (!s) return;
    const now = Date.now(), step = RUNNER.step(s), v = RUNNER.view(s, now);
    let html = "";
    if (step.t === "end") html = endScreen(s);
    else {
      html = topBar(s, now) + '<div class="s-body">';
      if (step.t === "set") html += v.phases ? timedSet(s, step) : repSet(s, step);
      else if (step.t === "rest") html += restScreen(s, step);
      else if (step.t === "guide") html += guideScreen(s, step, v);
      else if (step.t === "test") html += testScreen(s, step, v);
      html += "</div>";
    }
    box.innerHTML = html;
    fillFigs();
    updateClocks();
  }

  /** The last time this exercise was done, and the best single set so far, from the saved workouts. */
  function lastTime(key) {
    let last = null, best = null;
    st.history.forEach(function (h) {
      h.items.forEach(function (x) {
        if (x.key !== key || !x.sets.length) return;
        last = { date: h.date, sets: x.sets, weight: x.weight != null ? x.weight : null, load: x.load || null };
        const b = E.bestSet(x);
        if (b && (!best || b.score > best.score)) best = b;
      });
    });
    // best: the most reps (or seconds) in a set; with a weight, the heaviest set's (score orders them, text says it)
    return last ? { date: last.date, sets: last.sets, weight: last.weight, load: last.load, best: best ? best.n : 0, score: best ? best.score : 0, bestText: best ? best.text : "" } : null;
  }
  function lastLine(key) {
    const l = lastTime(key), note = (st.exNotes || {})[key];
    const mine = note ? '<div class="exnote"><b>Your note</b> ' + esc(note) + "</div>" : "";
    if (!l) return '<div class="lasttime">First time for this one. Find your level.</div>' + mine;
    return '<div class="lasttime">Last time <b>' + l.sets.join(" &middot; ") + "</b>" + (l.weight != null ? " at " + esc(E.fmtWeight(l.weight, l.load)) : "") + " on " + dateLong(l.date) +
      (l.best ? '<span>Best ' + (l.weight != null ? esc(l.bestText) : l.best) + "</span>" : "") + "</div>" + mine;
  }
  const PACER_LEAD = 3; // seconds of "ready" before the count starts
  function repSet(s, step) {
    const it = s.items[step.item], counting = !!st.settings.pacer;
    return setHeader(s, step) + '<div class="s-goal">' +
      (counting ? '<div class="big" id="sPace">0</div><div class="lab" id="sPaceLab">Get ready</div><div class="beat"><i id="sBeat"></i></div>'
        : '<div class="big">' + it.goal + '</div><div class="lab">' + doseWords(it.goal, it.unit) + " goal</div>") +
      lastLine(it.key) +
      '<button class="optpill' + (counting ? " on" : "") + '" data-a="pacer" aria-pressed="' + counting + '">' + (counting ? "Counting your reps" : "Count my reps") + "</button></div>" +
      '<div class="s-actions stack"><button class="btn primary" data-a="repMet">Met goal</button><div class="row"><button class="btn warn" data-a="repAsk" data-v="short">Fell short</button><button class="btn" data-a="repAsk" data-v="beat">Beat it</button></div>' +
      '<button class="btn ghost" data-a="skipEx">' + (swapChoices(s, step).length ? "Skip or swap this exercise" : "Skip this exercise") + "</button></div>";
  }
  /** The rep count: after a short lead-in, one rep every so many seconds, in step with the figure. */
  function updatePacer(s, v) {
    const big = $("#sPace");
    if (!big) return;
    const stp = RUNNER.step(s), it = s.items[stp.item], per = E.secondsPerRep(st, it.key), sides = it.unit === "side" ? 2 : 1;
    if (ui.paceStep !== s.at) { ui.paceStep = s.at; ui.paceFrom = v.elapsed > 1 ? v.elapsed : 0; ui.paceCount = -1; }
    const e = v.elapsed - ui.paceFrom - PACER_LEAD, total = it.goal * sides;
    const n = e < 0 ? -1 : Math.min(total, Math.floor(e / per));
    const lab = $("#sPaceLab"), beat = $("#sBeat");
    if (n < 0) {
      big.textContent = Math.ceil(-e);
      big.className = "big ready";
      if (lab) lab.textContent = "Get ready";
      if (beat) beat.style.width = "0%";
      const sec = Math.ceil(-e);
      if (sec !== ui.paceLead) { ui.paceLead = sec; Cues.tick(); }
      return;
    }
    const shown = sides === 2 && n > it.goal ? n - it.goal : n, done = n >= total;
    big.textContent = shown;
    big.className = "big" + (done ? " work" : "");
    if (lab) lab.textContent = done ? "Goal reached" : "of " + it.goal + (sides === 2 ? (n >= it.goal ? ", second side" : ", first side") : "");
    if (beat) beat.style.width = done ? "100%" : Math.round(((e / per) % 1) * 100) + "%";
    if (n === ui.paceCount) return;
    const first = ui.paceCount < 0;
    ui.paceCount = n;
    if (first) { if (FIG) FIG.restart($("#session"), per); Cues.go(); return; }
    if (done) { Cues.goal(); Cues.say("Goal reached"); }
    else if (sides === 2 && n === it.goal) Cues.say("Switch sides");
    else if (per >= 2) Cues.say(String(shown));
    else Cues.tick();
  }
  function timedSet(s, step) {
    const it = s.items[step.item];
    return setHeader(s, step) + '<div class="s-goal"><div class="big" id="sTime">0</div><div class="lab" id="sPhase"></div>' + lastLine(it.key) + "</div>" +
      '<div class="s-actions stack"><button class="btn warn" data-a="holdStop">Stopped early</button><button class="btn ghost" data-a="skipEx">' +
      (swapChoices(s, step).length ? "Skip or swap this exercise" : "Skip this exercise") + "</button></div>";
  }
  function restScreen(s, step) {
    const last = RUNNER.lastSet(s), next = RUNNER.nextWork(s);
    let html = '<div class="ring"><svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="45"/><circle class="fg" id="sRing" cx="50" cy="50" r="45" stroke-dasharray="282.7" stroke-dashoffset="0"/></svg><div class="mid"><b id="sTime">0</b><span>Rest</span></div></div>';
    if (last) {
      const shortBy = last.log.actual < last.item.goal;
      html += '<div class="lastset"><span>Last set: <span class="' + (shortBy ? "bad" : "ok") + '">' + last.log.actual + " of " + last.item.goal + "</span></span>" +
        '<button class="link" data-a="editLast">Change</button></div>';
    }
    // what comes next, already moving, so the rest is also a look at the next exercise
    const nextKey = next.type === "set" ? next.item.key : next.key || null;
    html += '<div class="nextup">' + (nextKey && (hasFig(nextKey) || isGym(nextKey)) ? stage(nextKey, 0, true, true) : "");
    if (next.type === "set") {
      const n = s.items.indexOf(next.item);
      html += '<div class="nm"><span class="eyebrow">Up next</span>' + esc(next.item.name) + "<small>" + (next.set === 1 && n >= 0 && s.items.length > 1 ? "Exercise " + (n + 1) + " of " + s.items.length + " &middot; " : "") +
        "Set " + next.set + " of " + next.item.sets + " &middot; " + esc(E.fmtDose(next.item.goal, next.item.unit)) +
        (next.item.weight != null ? " at " + esc(E.fmtWeight(next.item.cur != null ? next.item.cur : next.item.weight, next.item.load)) : "") + "</small></div>";
    }
    else if (next.type === "guide") html += '<div class="nm"><span class="eyebrow">Up next</span>' + esc(next.label) + "<small>" + (EXTRAS[next.phase] ? EXTRAS[next.phase].title : next.phase === "cool" ? "Cool-down" : "Warm-up") + "</small></div>";
    else if (next.type === "test") html += '<div class="nm"><span class="eyebrow">Up next</span>' + esc(next.label) + "<small>Checkpoint test</small></div>";
    else html += '<div class="nm">Last one done<small>Finish up</small></div>';
    // one of the coming exercise's tips, a different one each set
    const tips = next.type === "set" && WB.exercises[next.item.key] ? WB.exercises[next.item.key].tips || [] : [];
    if (tips.length) html += '<p class="small resttip"><b>Tip:</b> ' + esc(tips[(next.set - 1) % tips.length]) + "</p>";
    html += "</div>";
    html += '<div class="s-actions row" style="margin-top:auto;padding-top:12px"><button class="btn slim" data-a="restLess">&minus;15 s</button><button class="btn slim" data-a="restAdd">+15 s</button><button class="btn primary" data-a="restSkip">Skip rest</button></div>';
    return html;
  }
  function guideScreen(s, step, v) {
    const phaseName = EXTRAS[step.phase] ? EXTRAS[step.phase].title : step.phase === "cool" ? "Cool-down" : "Warm-up";
    let html = '<div class="eyebrow" style="margin-top:6px">' + phaseName + "</div>";
    if (step.key) html += stage(step.key, 0, true);
    html += '<div class="s-title">' + esc(step.label) + "</div>";
    if (step.note) html += '<div class="s-meta">' + esc(step.note) + "</div>";
    if (v.phases) html += '<div class="s-goal"><div class="big" id="sTime">0</div><div class="lab" id="sPhase"></div></div><div class="s-actions stack"><button class="btn" data-a="guideNext">Skip</button>';
    else {
      html += step.unit === "reps" ? '<div class="s-goal"><div class="big">' + step.amount + '</div><div class="lab">reps</div></div>' : '<div class="s-goal"></div>';
      html += '<div class="s-actions stack"><button class="btn primary" data-a="guideNext">Done</button>';
    }
    if (step.phase === "warmup") html += '<button class="btn ghost" data-a="skipWarm">Skip warm-up</button>';
    return html + "</div>";
  }
  function testScreen(s, step, v) {
    const test = step.test;
    let html = '<div class="eyebrow good" style="margin-top:6px">Checkpoint test: ' + esc(E.GROUPS[step.group]) + "</div>";
    html += stage(test.ex, 0, true);
    html += '<div class="s-title">' + esc(test.label) + '</div><div class="s-meta">' + esc(test.hint) + "</div>";
    if (test.type === "measure") {
      html += '<label class="field"><span>Gap in centimetres</span><input id="wallCm" inputmode="decimal" type="text" autocomplete="off"></label>' +
        '<div class="s-actions stack"><button class="btn primary" data-a="testMeasure">Save result</button><button class="btn ghost" data-a="testSkipMeasure">Skip, no result to record</button></div>';
      return html;
    }
    const counting = test.type === "maxreps" || (test.type === "timedcount" && s.timedDone);
    if (counting) {
      const guess = testGuess(step.group, test);
      if (ui.stepper == null) ui.stepper = guess.v;
      return html + stepperHtml(test.type === "maxreps" ? "How many?" : "How many in 60 seconds?") + (guess.words ? '<p class="small" style="text-align:center;margin:-4px 0 8px">' + esc(guess.words) + "</p>" : "") +
        '<div class="s-actions"><button class="btn primary" data-a="testSave">Save result</button></div>';
    }
    if (test.type === "timedcount") {
      if (!s.running) return html + '<div class="s-goal"><div class="big">' + test.seconds + '</div><div class="lab">seconds</div></div><div class="s-actions"><button class="btn primary" data-a="testStart">Start</button></div>';
      return html + '<div class="s-goal"><div class="big work" id="sTime">0</div><div class="lab" id="sPhase"></div></div>';
    }
    // maxhold
    if (s.testValue != null) {
      if (ui.stepper == null) ui.stepper = s.testValue;
      return html + stepperHtml("Seconds held") + '<div class="s-actions"><button class="btn primary" data-a="testSave">Save result</button></div>';
    }
    if (s.running) return html + '<div class="s-goal"><div class="big work" id="sCount">0</div><div class="lab">seconds</div></div><div class="s-actions"><button class="btn primary" data-a="testStop">Stop</button></div>';
    return html + '<div class="s-goal"></div><div class="s-actions"><button class="btn primary" data-a="testStart">Start the clock</button></div>';
  }
  /** Where a test's count starts: the last result of this test, else the best set of its exercise so far (a max-reps
      test is near that), else 10. It started at 10 for everyone, so 25 push-ups took 15 taps. */
  function testGuess(group, test) {
    const past = st.tests.filter(function (x) { return x.group === group && x.results && x.results[test.id] != null; }).pop();
    if (past) return { v: past.results[test.id], words: "Last test: " + past.results[test.id] + ", " + dateLong(past.date) + "." };
    const l = test.type === "maxreps" ? lastTime(test.ex) : null;
    if (l && l.best) return { v: l.best, words: "Your best set so far: " + l.best + "." };
    return { v: 10, words: "" };
  }
  function stepperHtml(label) {
    return '<p class="s-meta" style="text-align:center;margin-top:10px">' + esc(label) + '</p><div class="stepper"><button data-a="stepDown" aria-label="Less">&minus;</button><div class="v" id="stepVal">' + ui.stepper + '</div><button data-a="stepUp" aria-label="More">+</button></div>';
  }
  function endScreen(s) {
    const sum = RUNNER.summary(s);
    let html = '<div class="s-body"><div class="eyebrow good" style="margin-top:8px">' + (s.practice ? "Practice finished" : EXTRAS[s.kind] ? EXTRAS[s.kind].done : "Workout finished") + '</div><div class="s-title">' + esc(s.title) + "</div>";
    if (s.items.length) {
      html += '<div class="stat" style="margin-top:12px"><div><b>' + sum.met + "</b><span>" + (sum.met === 1 ? "set met" : "sets met") + "</span></div><div><b>" + sum.short + "</b><span>fell short</span></div><div><b>" + Math.round(RUNNER.activeSeconds(s, Date.now()) / 60) + "</b><span>minutes</span></div></div>";
      // against the last time each exercise was done: new bests, and the total compared
      const bests = [];
      let nowTotal = 0, thenTotal = 0, compared = 0;
      s.items.forEach(function (it) {
        const logs = it.logs.filter(Boolean), was = lastTime(it.key);
        const b = E.bestSet({ sets: logs.map(function (l) { return l.actual; }), ws: logs.map(function (l) { return l.w != null ? l.w : it.weight; }), weight: it.weight, gym: it.gym, load: it.load, unit: it.unit });
        if (was && b && b.score > was.score) bests.push(esc(it.name) + " " + esc(b.text));
        // (a gym exercise done at another weight than last time is not compared by its reps)
        const sameWeight = it.weight == null || (logs.length && was && was.weight === (logs[logs.length - 1].w != null ? logs[logs.length - 1].w : it.weight));
        if (was && logs.length && sameWeight) {
          compared++;
          nowTotal += logs.reduce(function (t, l) { return t + l.actual; }, 0);
          thenTotal += was.sets.slice(0, logs.length).reduce(function (t, v) { return t + v; }, 0);
        }
      });
      if (!s.practice && bests.length) html += '<div class="banner act"><b>' + (bests.length === 1 ? "New best" : bests.length + " new bests") + "</b>" + bests.join(", ") + ".</div>";
      if (!s.practice && compared && thenTotal > 0 && nowTotal !== thenTotal) {
        const pct = Math.round((nowTotal - thenTotal) / thenTotal * 100);
        if (pct > 0) html += '<div class="banner good"><b>' + pct + "% more than last time</b>Across the " + plural(compared, "exercise") + " you had done before.</div>";
      }
      html += '<div class="card">' + s.items.map(function (it) {
        const logs = it.logs.filter(Boolean);
        const missing = it.sets - logs.length;
        const allMet = !missing && logs.every(function (l) { return l.actual >= it.goal; });
        // finished early: an exercise not started is "Not done", one part done says how many of its sets were done
        if (it.skipped || !logs.length) return '<div class="listrow"><span>' + esc(it.name) + '</span><span class="muted">' + (it.skipped ? "Skipped" : "Not done") + "</span></div>";
        // every set done met: Met; a set fell short: Short; the sets done all met but some were left: Part done (not red)
        const part = missing > 0 && logs.every(function (l) { return l.actual >= it.goal; });
        const word = allMet ? "Met" : part ? "Part done" : "Short", cls = allMet ? "ok" : part ? "part" : "bad";
        const lw = logs.length && logs[logs.length - 1].w != null ? logs[logs.length - 1].w : it.weight;
        return '<div class="listrow"><span>' + esc(it.name) + (lw != null ? '<small class="wl">' + esc(E.fmtWeight(lw, it.load)) + "</small>" : "") + '</span><span><span class="' + cls + '">' + word + "</span> " +
          logs.map(function (l) { return l.actual; }).join(", ") + " of " + it.goal + (missing > 0 ? "<small> &middot; " + logs.length + " of " + plural(it.sets, "set") + "</small>" : "") + "</span></div>";
      }).join("") + "</div>";
      if (!s.practice) {
        html += '<p class="sub" style="margin-bottom:6px">How hard was it? (optional)</p><div class="effort">';
        for (let n = 1; n <= 10; n++) html += '<button class="' + (ui.effort === n ? "on" : "") + '" data-a="effort" data-v="' + n + '">' + n + "</button>";
        html += "</div>" + noteField("workNote", ui.note);
      }
    }
    html += '<div class="s-actions" style="margin-top:auto"><button class="btn primary" data-a="finishSave">' + (s.practice ? "Close" : "Save and finish") + "</button></div></div>";
    return html;
  }

  function updateClocks() {
    const s = st.active;
    if (!s) return;
    const now = Date.now(), v = RUNNER.view(s, now);
    const clock = $("#sClock");
    if (clock) clock.textContent = timeLeftLabel(s, now);
    const time = $("#sTime");
    if (time && v.remaining != null) {
      const whole = Math.ceil(v.remaining);
      time.textContent = whole >= 60 ? E.fmtClock(whole) : whole;
      if (v.phase) {
        time.className = time.className.replace(/\b(work|ready)\b/g, "").trim();
        if (v.phase.kind === "work") time.classList.add("work");
        if (v.phase.kind === "ready") time.classList.add("ready");
      }
    }
    const phase = $("#sPhase");
    if (phase && v.phase) phase.textContent = v.phase.label;
    const ring = $("#sRing");
    if (ring && v.total) ring.setAttribute("stroke-dashoffset", String(282.7 * (1 - v.remaining / v.total)));
    const count = $("#sCount");
    if (count) count.textContent = Math.floor(v.elapsed);
    updatePacer(s, v);
  }

  function announce(s) {
    const step = RUNNER.step(s);
    if (step.t === "set") {
      const it = s.items[step.item];
      const dose = E.isSec(it.unit) ? "Hold " + it.goal + " seconds" + (it.unit === "sec_side" ? " each side" : "") : "Goal " + it.goal + (it.unit === "side" ? " each side" : "");
      // (a gym exercise: its weight too, on its first set, so the dumbbells are the right ones)
      const w = it.weight != null && step.set === 1 ? " " + cap(sayWeight(it.cur != null ? it.cur : it.weight, it.load)) + "." : "";
      Cues.say(it.name + "." + w + " Set " + step.set + " of " + it.sets + ". " + dose + ".");
    } else if (step.t === "rest") {
      const next = RUNNER.nextWork(s);
      let text = "Rest " + s.restSeconds + " seconds.";
      if (next.type === "set" && next.set === 1) text += " Next, " + next.item.name + (next.item.weight != null ? ", " + sayWeight(next.item.weight, next.item.load) : "") + ".";
      Cues.say(text);
    } else if (step.t === "guide") {
      Cues.say(step.label + (step.unit === "reps" ? ", " + step.amount + " reps." : "."));
    } else if (step.t === "test") {
      Cues.say("Checkpoint test. " + step.test.label + ".");
    } else if (step.t === "end") {
      Cues.cheer();
      Cues.say(EXTRAS[s.kind] ? EXTRAS[s.kind].done + "." : "Workout finished. Well done.");
    }
  }
  function playCue(cue, s) {
    if (cue.type === "count") Cues.tick();
    else if (cue.type === "ten") Cues.say("10 seconds.");
    else if (cue.type === "done") Cues.done();
    else if (cue.type === "phase") {
      if (cue.phase.kind === "work") Cues.go();
      if (cue.phase.label === "Switch sides") Cues.say("Switch sides.");
    }
  }
  function afterChange() {
    const s = st.active;
    if (!s) return;
    if (s.at !== lastStepSeen) { lastStepSeen = s.at; ui.stepper = null; announce(s); }
    save();
    renderSession();
  }
  function tickSession() {
    const s = st.active;
    if (!s) return;
    const now = Date.now();
    const wasPaused = s.pausedAt != null;
    const r = RUNNER.tick(s, now);
    r.cues.forEach(function (c) { playCue(c, s); });
    syncFigures();
    if (!wasPaused && s.pausedAt != null) { save(); pauseSheet(); syncFigures(); return; }
    if (r.changed) { afterChange(); return; }
    if (s.pausedAt == null) updateClocks();
    if (now - lastSave > 5000) { lastSave = now; save(); }
  }

  function pauseSheet() {
    const s = st.active;
    openSheet("<h2>Paused</h2>" + (s.autoPaused ? "<p>The app was closed for a while, so your workout waited for you.</p>" : "<p>Your place and timer are saved.</p>") +
      '<div class="stack"><button class="btn primary" data-a="resume">Resume</button><button class="btn" data-a="exitLater">Exit and resume later</button>' +
      (s.kind === "workout" || s.practice ? '<div class="row"><button class="btn" data-a="hurry">Short on time</button><button class="btn" data-a="moreTime">+5 minutes</button></div>' +
        '<button class="btn" data-a="finishEarlyAsk">Finish early</button>' : "") + '<button class="btn ghost" data-a="discardAsk">Discard this workout</button></div>', { locked: true });
  }

  function startSession(workout, opts) {
    Cues.unlock();
    st.active = RUNNER.create(workout, Object.assign({ state: st, now: Date.now() }, opts));
    ui.effort = null; ui.stepper = null; ui.note = null;
    save();
    showSession();
    announce(st.active);
  }

  function resultsSheet(report, tierUps, when) {
    let html = "<h2>Saved" + (when && when !== today() ? " for " + esc(dateLong(when)) : "") + "</h2>";
    (tierUps || []).forEach(function (g) { html += '<div class="banner act"><b>' + esc(E.GROUPS[g]) + " test earned</b>It opens your next " + esc(E.GROUPS[g]) + " workout.</div>"; });
    const nextWords = function (i) { return E.fmtDose(i.next, i.unit) + (i.nextWeight != null ? " at " + E.fmtWeight(i.nextWeight, i.load) : ""); };
    const heavier = report.items.filter(function (i) { return i.heavier; });
    const rises = report.items.filter(function (i) { return i.result === "met" && i.next > i.goal && !i.heavier && !i.chose; });
    const chose = report.items.filter(function (i) { return i.chose; });
    const repeats = report.items.filter(function (i) { return i.result === "short" && !i.chose; });
    if (heavier.length) html += '<div class="eyebrow good">Heavier next time</div>' + heavier.map(function (i) { return '<div class="listrow"><span>' + esc(i.name) + "</span><span>" + esc(nextWords(i)) + "</span></div>"; }).join("");
    if (rises.length) html += '<div class="eyebrow good"' + (heavier.length ? ' style="margin-top:10px"' : "") + ">Goals going up</div>" + rises.map(function (i) { return '<div class="listrow"><span>' + esc(i.name) + "</span><span>" + esc(nextWords(i)) + "</span></div>"; }).join("");
    if (chose.length) html += '<div class="eyebrow" style="margin-top:10px">Your weight from now on</div>' + chose.map(function (i) { return '<div class="listrow"><span>' + esc(i.name) + "</span><span>" + esc(nextWords(i)) + "</span></div>"; }).join("");
    if (repeats.length) html += '<div class="eyebrow" style="margin-top:10px">Repeat next time</div>' + repeats.map(function (i) { return '<div class="listrow"><span>' + esc(i.name) + "</span><span>" + esc(E.fmtDose(i.goal, i.unit) + (i.weight != null ? " at " + E.fmtWeight(i.weight, i.load) : "")) + "</span></div>"; }).join("");
    if (!rises.length && !repeats.length && !heavier.length && !chose.length) html += "<p>All logged.</p>";
    html += '<button class="btn primary" style="margin-top:14px" data-a="closeSheet">Done</button>';
    const last = st.history[st.history.length - 1];
    if (last && last.logged && last.undo) html += '<button class="btn ghost" style="margin-top:8px" data-a="undoAsk">Undo: saved by mistake</button>';
    openSheet(html);
  }

  // ------------------------------------------------------------ running in the heat
  const toF = function (v) { return metric() ? v * 9 / 5 + 32 : v; }, fromF = function (f) { return metric() ? Math.round((f - 32) * 5 / 9) : Math.round(f); };
  /** What the temperature and dew point typed mean for today's paces, for the sheet's live line. */
  function heatRead() {
    const tEl = $("#heatT"), dEl = $("#heatD");
    if (!tEl) return null;
    const t = parseFloat(tEl.value), d = parseFloat(dEl.value);
    if (isNaN(t) || toF(t) < 20 || toF(t) > 125) return null;
    const a = E.heatAdjust(toF(t), isNaN(d) ? undefined : toF(d));
    return Object.assign(a, { t: Math.round(toF(t)), dp: isNaN(d) ? null : Math.round(toF(d)) });
  }
  function heatVerdict() {
    const box = $("#heatVerdict"), btn = $("#heatSave");
    if (!box) return;
    const a = heatRead(), u = metric() ? "°C" : "°F";
    if (btn) btn.disabled = !a;
    if (!a) { box.className = "verdict"; box.innerHTML = "<b>Waiting for the temperature</b>In " + u + ", from the Weather app."; return; }
    const at = racePaces(), ex = at ? Math.round(at.mar) : 600;
    const word = "Temperature plus dew point: " + a.sum + " (in °F)" + (a.dewGuessed ? ", taking a middling dew point" : "") + ". ";
    if (a.tooHot) { box.className = "verdict short"; box.innerHTML = "<b>Too hot for hard running</b>" + esc(word) + "Make it an easy run, or run when it is cooler. Paces about 10% slower."; return; }
    if (!a.pct) { box.className = "verdict met"; box.innerHTML = "<b>No change needed</b>" + esc(word) + "Run today's paces as they are."; return; }
    box.className = "verdict"; box.innerHTML = "<b>About " + a.pct + "% slower</b>" + esc(word) + "Every pace today slows to match: " + esc(E.fmtClock(ex)) + " a mile becomes " + esc(E.fmtClock(Math.round(ex * (1 + a.pct / 100)))) + ".";
  }
  function heatSheet() {
    const h = heatToday(), u = metric() ? "°C" : "°F";
    openSheet("<h2>Running in the heat</h2><p>Heat and humidity slow every runner. Give today's temperature and dew point, and the app slows today's paces " +
      "to match (a runners' rule of thumb: add the two).</p>" +
      '<div class="row"><label class="field"><span>Temperature (' + u + ')</span><input id="heatT" inputmode="numeric" type="text" autocomplete="off" value="' + (h ? fromF(h.t) : "") + '"></label>' +
      '<label class="field"><span>Dew point (' + u + ')</span><input id="heatD" inputmode="numeric" type="text" autocomplete="off" placeholder="if you have it" value="' + (h && h.dp != null ? fromF(h.dp) : "") + '"></label></div>' +
      '<p class="small" style="margin:-2px 0 10px">Both are in the iPhone\'s Weather app: the temperature at the top, the dew point under Humidity.</p>' +
      '<div class="verdict" id="heatVerdict"></div>' +
      '<div class="stack"><button class="btn primary" id="heatSave" data-a="heatSave">Use it for today</button>' + (h ? '<button class="btn ghost" data-a="heatClear">No adjustment today</button>' : "") +
      '<button class="btn ghost" data-a="closeSheet">Cancel</button></div>' +
      '<p class="small" style="margin-top:10px">Whatever the pace: drink before you are thirsty, wear light colours, and run long runs early or late. ' +
      "Dizziness, chills, goosebumps in the heat or a headache mean stop, find shade and cool down.</p>", { locked: true });
    heatVerdict();
  }

  // ------------------------------------------------------------ your plan: day 1, the marathon, the level to start at
  const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  /** A weekday of a plan laid from `anchor`, by name: 0 its first day, 5 the long run, 6 rest. */
  function wdOf(anchor, d) { return DAY_NAMES[(E.toDate(anchor).getDay() + d) % 7]; }
  const isDay = function (v) { return /^\d{4}-\d\d-\d\d$/.test(v || ""); };
  /** How the plan in the sheet would lie: { anchor, from, race, wait (days from day 1 to week 1, a marathon more than 52
      weeks off), days (day 1 to the marathon) }, or { bad } saying what to change. */
  function planFit(p) {
    const t = today();
    if (!isDay(p.start) || p.start < t) return { bad: "Day 1 can be today or any day after it." };
    if (p.race) {
      if (!isDay(p.race)) return { bad: "Pick the marathon's date." };
      const days = E.daysBetween(p.start, p.race);
      if (days < 28) return { bad: "The marathon needs to be at least 4 weeks after day 1." };
      const anchor = E.addDays(p.race, -E.RACE_IDX);
      return { anchor: anchor, from: Math.max(0, E.daysBetween(anchor, p.start)), race: p.race, wait: Math.max(0, E.daysBetween(p.start, anchor)), days: days };
    }
    const anchor = E.addDays(p.start, -(p.week - 1) * 7), race = E.addDays(anchor, E.RACE_IDX);
    return { anchor: anchor, from: (p.week - 1) * 7, race: race, wait: 0, days: E.daysBetween(p.start, race) };
  }
  /** The sheet's line on how the plan would lie: which week day 1 is, the marathon, the weekdays, what is let go. */
  function planFitHtml(p) {
    const f = planFit(p);
    if (f.bad) return ["short", "<b>Check the dates</b>" + esc(f.bad)];
    const wk = Math.floor(f.from / 7) + 1, first = E.planDay(f.from);
    const weekdays = "Your weeks begin on " + wdOf(f.anchor, 0) + "s: long runs on " + wdOf(f.anchor, 5) + "s, rest on " + wdOf(f.anchor, 6) + "s.";
    const away = f.days >= 7 ? plural(Math.floor(f.days / 7), "week") + (f.days % 7 ? " and " + plural(f.days % 7, "day") : "") : plural(f.days, "day");
    if (f.wait) {
      const extra = f.days - E.RACE_IDX;
      return ["", "<b>" + away + " to the marathon</b>That is " + (extra >= 7 ? plural(Math.floor(extra / 7), "week") : plural(extra, "day")) +
        " more than the plan's 52 weeks, so week 1 begins on " + esc(dateFull(f.anchor)) + ". Until then, get ready and try a practice workout. " + weekdays];
    }
    let longMi = null;
    for (let i = f.from; i < E.TOTAL_DAYS && longMi == null; i++) { const d = E.planDay(i); if (i % 7 === 5 && d.run && d.run.miles) longMi = d.run.miles; }
    const skipped = wk > 1 || f.from % 7 ? " The plan's days before it are let go: nothing is behind." : "";
    const hard = wk > 8 && longMi && longMi > 4 ? " Your first long run would be " + longMi + " miles: if that is more than you run now, " + (p.race ? "pick a later marathon." : "start at an earlier week.") : "";
    return ["met", "<b>Day 1: " + esc(dateLong(p.start)) + ", week " + wk + "</b>" + (f.from % 7 || wk > 1 ? "You start with " + esc(first.title) + ". " : "") +
      "The marathon: " + esc(dateFull(f.race)) + ", " + away + " away." + skipped + " " + weekdays + hard];
  }
  function planSheet() {
    const p = ui.plan, f = planFit(p), fit = planFitHtml(p), restart = p.restart;
    let html = "<h2>" + (restart ? "Change dates or restart" : "Start your plan") + "</h2>" +
      "<p>Day 1 can be any day from today, and your plan's weeks begin on that weekday. The marathon is 52 weeks later, or pick its date and the plan fits to the time there is.</p>" +
      '<label class="field"><span>Day 1</span><input id="planStart" type="date" min="' + today() + '" value="' + esc(p.start) + '"></label>';
    if (!p.race) html += '<div class="goalrow"><span>Start at week</span><button data-a="planWeek" data-v="-1" aria-label="An earlier week">&minus;</button><b>Week ' + p.week +
      '</b><button data-a="planWeek" data-v="1" aria-label="A later week">+</button></div><p class="small" style="margin:-4px 0 10px">Week 1 is the beginning. A later week if you are already training.</p>';
    html += '<label class="field"><span>Marathon' + (p.race ? "" : ", 52 weeks on (or pick its date)") + '</span><input id="planRace" type="date" min="' + E.addDays(isDay(p.start) ? p.start : today(), 28) +
      '" value="' + esc(p.race || f.race || "") + '"></label>' +
      (p.race ? '<button class="fixlink" data-a="planRaceAuto">Put the marathon 52 weeks after day 1 instead</button>' : "") +
      '<div class="verdict ' + fit[0] + '" id="planFit">' + fit[1] + "</div>" +
      '<div class="eyebrow" style="margin-top:14px">Starting level</div><p class="small" style="margin:4px 0 8px">Tier 1 is the beginning. Back after a break, or already strong? ' +
      "Start each group at the tier whose exercises you can do well. Each exercise's goal starts where you left it, or at the bottom of its range.</p>" +
      E.GROUP_ORDER.map(function (g) {
        const top = E.groupStatus(st, g).maxTier, chips = [];
        for (let n = 1; n <= top; n++) chips.push('<button class="' + (p.tiers[g] === n ? "on" : "") + '" data-a="planTier" data-g="' + g + '" data-v="' + n + '" aria-pressed="' + (p.tiers[g] === n) + '" aria-label="' + esc(E.GROUPS[g]) + " tier " + n + '">' + n + "</button>");
        return '<div class="tierpick"><span>' + esc(E.GROUPS[g]) + '</span><div class="chips">' + chips.join("") + "</div></div>";
      }).join("") +
      (restart ? '<p class="small" style="margin-top:12px">Your records stay: workouts, runs, personal records, photos and notes. The plan\'s days so far are set aside, and the new plan counts its own weeks.</p>' : "") +
      '<div class="stack" style="margin-top:12px"><button class="btn primary" data-a="planGo"' + (f.bad ? " disabled" : "") + ">" + (restart ? "Restart my plan" : "Start my plan") + "</button>" +
      '<button class="btn ghost" data-a="closeSheet">Cancel</button></div>';
    openSheet(html, { locked: true });
  }
  /** The plan laid as the sheet (or Start today) has it. */
  function planApply(p) {
    const f = planFit(p);
    if (f.bad) { toast(f.bad); return; }
    const r = E.planSetup(st, { start: p.start, race: p.race || null, week: p.race ? null : p.week, tiers: p.tiers }, today());
    ui.plan = null; ui.feel = null;
    save(); closeSheet(); render(); window.scrollTo(0, 0);
    const day1 = E.planDay(r.from).date;
    toast((day1 === today() ? "Day 1 is today." : "Day 1 is " + dateLong(day1) + ". Get ready.") + " Marathon: " + dateFull(r.race) + ".");
  }
  /** Settings: the plan as it lies, and the way to change its dates or start it again. */
  function planCard() {
    const t = today(), s = E.status(st, t), from = st.from || 0, day1 = E.planDay(from).date;
    const now = s.head != null ? E.planDay(s.head).w : 52;
    return '<div class="card"><div class="eyebrow">Your plan</div>' +
      '<div class="listrow"><span>Day 1</span><span>' + esc(dateFull(day1)) + "</span></div>" +
      '<div class="listrow"><span>Up to</span><span>Week ' + now + " of 52</span></div>" +
      '<div class="listrow"><span>Marathon</span><span>' + esc(dateFull(WB.race)) + "</span></div>" +
      '<p class="small" style="margin:6px 0 10px">Your weeks begin on ' + wd(0) + "s: long runs on " + wd(5) + "s, rest on " + wd(6) + "s.</p>" +
      '<button class="btn" data-a="planAsk" data-v="restart">Change dates or restart</button></div>';
  }

  // ------------------------------------------------------------ logged afterwards, on the day it was done
  /** The days a run or a workout of plan day idx can be put on, newest first: today, or up to 6 days back, but not before
      the day was planned, the plan's start, or the latest one of its kind already recorded (records stay in order). */
  function whenDays(idx, kind) {
    const t = today(), last = kind === "run" ? st.runs[st.runs.length - 1] : st.history[st.history.length - 1];
    let lo = E.addDays(t, -6);
    [E.planDay(idx).date, st.from != null ? E.planDay(st.from).date : null, last ? last.date : null].forEach(function (d) { if (d && d > lo) lo = d; });
    const out = [];
    for (let d = t; d >= lo; d = E.addDays(d, -1)) out.push(d);
    return out.length ? out : [t];
  }
  function whenWord(d) { const t = today(); return d === t ? "Today" : d === E.addDays(t, -1) ? "Yesterday" : dateLong(d); }
  /** "When was it?" as a row of days; nothing when today is the only choice. */
  function whenRow(action, chosen, days) {
    if (days.length < 2) return "";
    return '<p class="sub" style="margin:2px 0 6px">When was it?</p><div class="chips when">' + days.map(function (d) {
      return '<button class="' + (d === chosen ? "on" : "") + '" data-a="' + action + '" data-v="' + d + '" aria-pressed="' + (d === chosen) + '">' + whenWord(d) + "</button>";
    }).join("") + "</div>";
  }
  /** Redraws a sheet without losing the person's place in it. */
  function keepScroll(draw) {
    const box = $("#sheet .sheet"), top = box ? box.scrollTop : 0;
    draw();
    const again = $("#sheet .sheet");
    if (again) again.scrollTop = top;
  }
  const UNIT_WORD = { reps: "reps", side: "reps a side", sec: "seconds", sec_side: "seconds a side" };
  /** A workout done without the app, logged afterwards: the exercises Today shows, each set's box filled with its goal to
      change where it went differently. Saved as a workout here would be, so goals move the same way; a checkpoint test
      due waits for the next workout in the app (it has its own screens). */
  function logSheet() {
    const L = ui.log, day = E.planDay(L.idx);
    let html = "<h2>Log " + esc(day.title) + "</h2><p>For a workout done without the app. Change any set that went differently; leave a box empty for a set " +
      "not done. Goals move as they would after a workout here.</p>";
    html += whenRow("logWhen", L.when, whenDays(L.idx, "strength"));
    if (L.w.tests.length) html += '<p class="small" style="margin:8px 0 0">' + L.w.tests.map(function (g) { return esc(E.groupStatus(st, g).name); }).join(" and ") +
      " test" + (L.w.tests.length > 1 ? "s wait" : " waits") + " for your next workout in the app.</p>";
    html += '<div class="logex-list">' + L.w.items.map(function (it, i) {
      const off = !!L.skip[i];
      return '<div class="logex' + (off ? " off" : "") + '"><div class="hd"><span class="nm">' + esc(it.name) + "<small>Goal " + it.sets + " &times; " + esc(E.fmtDose(it.goal, it.unit)) +
        (it.weight != null ? " at " + esc(E.fmtWeight(it.weight, it.load)) : "") + "</small></span>" +
        '<button class="chipbtn' + (off ? " on" : "") + '" data-a="logSkip" data-v="' + i + '" aria-pressed="' + off + '">' + (off ? "Not done" : "Did it") + "</button></div>" +
        (off ? "" : '<div class="logsets">' + L.vals[i].map(function (v, n) {
          return '<label><span>Set ' + (n + 1) + '</span><input data-log="' + i + "-" + n + '" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="4" value="' + (v == null ? "" : v) +
            '" aria-label="' + esc(it.name) + ", set " + (n + 1) + ", " + UNIT_WORD[it.unit] + '"></label>';
        }).join("") + "<em>" + UNIT_WORD[it.unit] + "</em>" + (it.weight != null ? '<label class="logw"><span>Weight, lb' + (it.load === "db2" ? " each" : "") + '</span><input data-logw="' + i +
          '" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="3" value="' + (L.ws[i] == null ? "" : L.ws[i]) + '" aria-label="' + esc(it.name) + ', weight in pounds"></label>' : "") + "</div>") + "</div>";
    }).join("") + "</div>";
    html += '<p class="sub" style="margin:12px 0 6px">How hard was it? (optional)</p><div class="effort">';
    for (let n = 1; n <= 10; n++) html += '<button class="' + (L.effort === n ? "on" : "") + '" data-a="logEffort" data-v="' + n + '">' + n + "</button>";
    html += "</div>" + noteField("logNote", L.note) + (L.odd ? '<p class="bad" style="margin-top:10px">Far above the goal: ' + esc(L.odd) + ". Check them, or tap Save again to keep them.</p>" : "") +
      '<div class="stack"><button class="btn primary" data-a="logSave">Save workout' + (L.when !== today() ? " for " + esc(whenWord(L.when).replace(/^Yesterday$/, "yesterday")) : "") + "</button>" +
      '<button class="btn ghost" data-a="logCancel">Cancel</button></div>';
    openSheet(html, { locked: true });
  }
  /** What is typed in the log sheet, kept before it is redrawn. */
  function readLog() {
    const L = ui.log;
    if (!L) return;
    document.querySelectorAll("#sheet [data-log]").forEach(function (el) {
      const p = el.getAttribute("data-log").split("-"), v = el.value.trim();
      L.vals[+p[0]][+p[1]] = /^\d{1,4}$/.test(v) ? +v : null;
    });
    document.querySelectorAll("#sheet [data-logw]").forEach(function (el) {
      const i = +el.getAttribute("data-logw"), v = el.value.trim(), it = L.w.items[i];
      L.ws[i] = /^\d{1,3}$/.test(v) && +v > 0 ? E.gymWeight(st, it.load, +v) : it.weight;
    });
    const note = $("#logNote");
    if (note) L.note = note.value;
  }
  function saveLog() {
    readLog();
    const L = ui.log, t = today();
    if (!E.canStart(st, L.idx, t) || st.active) { ui.log = null; closeSheet(); render(); toast("That workout can't be logged now."); return; }
    // sets far above their goal look like a slip (100 for 10): said once, then saved as they are
    const odd = [];
    L.w.items.forEach(function (it, i) {
      const high = L.skip[i] ? [] : L.vals[i].filter(function (v) { return v != null && v > Math.max(it.goal * 3, it.goal + 30); });
      if (high.length) odd.push(it.name + " " + high.join(", "));
    });
    if (odd.length && L.odd !== odd.join("; ")) { L.odd = odd.join("; "); keepScroll(logSheet); return; }
    const items = L.w.items.map(function (it, i) {
      const logs = L.skip[i] ? [] : L.vals[i].map(function (v) {
        if (v == null) return null;
        const l = { actual: v, status: v > it.goal ? "beat" : v >= it.goal ? "met" : "short", ms: 0 };
        if (it.weight != null) l.w = L.ws[i] != null ? L.ws[i] : it.weight;
        return l;
      });
      return Object.assign({}, it, { logs: logs, skipped: !!L.skip[i] });
    });
    if (!items.some(function (it) { return it.logs.some(Boolean); })) { toast("Nothing to save yet: fill in at least one set."); return; }
    const report = E.finishWorkout(st, { kind: "workout", idx: L.idx, title: L.w.title, minutes: L.w.minutes, feel: L.feel, items: items, mode: L.w.mode || null },
      { effort: L.effort, note: (L.note || "").trim() || null }, L.when);
    const h = st.history[st.history.length - 1];
    if (h && h.idx === L.idx) h.logged = true;
    const when = L.when;
    ui.log = null;
    save(); closeSheet(); render();
    resultsSheet(report, report.newlyEarned, when);
  }

  // ------------------------------------------------------------ run screenshot
  /** The days a saved run can move to: as for a new one, and between the runs before and after it (an older run keeps
      its day). */
  function fixDays(i) {
    const r = st.runs[i], prev = st.runs[i - 1], next = st.runs[i + 1], t = today();
    if (!r || !E.runCounts(st, r)) return r ? [r.date] : [t];   // a run of a plan restarted since keeps its day
    let lo = E.addDays(t, -6), hi = t;
    [E.planDay(r.idx).date, prev ? prev.date : null, st.from != null ? E.planDay(st.from).date : null].forEach(function (d) { if (d && d > lo) lo = d; });
    if (next && next.date < hi) hi = next.date;
    if (!r || r.date < lo || r.date > hi) return r ? [r.date] : [t];
    const out = [];
    for (let d = hi; d >= lo; d = E.addDays(d, -1)) out.push(d);
    return out;
  }
  /** Numbers that look like a slip (a misread screenshot, a missed decimal point): a word to check them, not a block. */
  function runOdd(log) {
    if (!log) return "";
    if (log.distanceMi != null && log.distanceMi > 30) return "Over 30 miles: check the distance.";
    if (log.durationSec != null && log.durationSec > 8 * 3600) return "Over 8 hours: check the time.";
    if (log.paceSec && log.paceSec < 240) return "Faster than 4 minutes a mile: check the distance and the time.";
    if (log.paceSec && log.paceSec > 1800) return "Slower than 30 minutes a mile: check the distance.";
    return "";
  }
  function runSheet() {
    const r = ui.run, day = E.planDay(r.idx);
    let html = r.fix ? "<h2>Change this run</h2><p>" + esc(day.run.title) + ".</p>" : "<h2>" + esc(day.run.title) + "</h2>";
    if (r.preview) html += '<img class="shot" src="' + r.preview + '" alt="Your screenshot">';
    if (r.status === "reading") {
      html += '<p id="runProgress">Reading your screenshot on this phone&hellip;</p><p class="small">The first read can take a moment.</p>';
    } else {
      if (r.status === "failed") html += '<p class="bad">Could not read that picture. Type the numbers below.</p>';
      else if (r.status === "partial") html += "<p>Check these numbers, and fill in anything missing.</p>";
      else if (r.status === "read") html += "<p>Check these against your screenshot.</p>";
      html += '<div class="row"><label class="field"><span>Distance (mi)</span><input id="runDist" inputmode="decimal" type="text" autocomplete="off" value="' + esc(r.distance) + '"></label>' +
        '<label class="field"><span>Time (h:mm:ss)</span><input id="runTime" inputmode="text" type="text" autocomplete="off" value="' + esc(r.time) + '"></label></div>' +
        '<div class="verdict" id="runVerdict"></div>' + whenRow("runWhen", r.when || today(), r.fix ? fixDays(r.at) : whenDays(r.idx, "run")) +
        '<p class="sub" style="margin:10px 0 6px">How hard was it? (optional)</p><div class="effort">';
      for (let n = 1; n <= 10; n++) html += '<button class="' + (r.effort === n ? "on" : "") + '" data-a="runEffort" data-v="' + n + '">' + n + "</button>";
      html += "</div>" + noteField("runNote", r.note) + '<div class="stack"><button class="btn primary" id="runSave" data-a="runSave">' + (r.fix ? "Save changes" : "Save run") + "</button>" +
        (r.fix ? '<button class="btn warn" data-a="runDelAsk">Delete this run</button>' : "") + '<button class="btn ghost" data-a="runCancel">Cancel</button></div>';
    }
    openSheet(html, { locked: true });
    updateRunVerdict();
  }
  function runLogFromFields() {
    const dist = $("#runDist"), time = $("#runTime");
    if (!dist) return null;
    ui.run.distance = dist.value; ui.run.time = time.value;
    const d = parseFloat(dist.value), secs = RunRead.parseTyped(time.value);
    const log = { distanceMi: isNaN(d) ? null : d, durationSec: secs };
    log.paceSec = log.distanceMi && log.durationSec ? Math.round(log.durationSec / log.distanceMi) : null;
    return log;
  }
  function updateRunVerdict() {
    const box = $("#runVerdict");
    if (!box) return;
    const log = runLogFromFields(), day = E.planDay(ui.run.idx);
    const ok = day.run.test ? !!log.durationSec : !!(log.distanceMi || log.durationSec);
    $("#runSave").disabled = !ok;
    if (!ok) { box.className = "verdict"; box.innerHTML = "<b>Waiting for numbers</b>" + (day.run.test ? "Enter your mile time." : "Enter distance or time."); return; }
    const ev = E.evaluateRun(st, day, log), line = ui.run.fix ? "" : ev.line, odd = runOdd(log);
    const pace = log.paceSec ? "Pace " + E.fmtClock(log.paceSec) + "/mi. " : "";
    if (ev.verdict === "met") { box.className = "verdict met"; box.innerHTML = "<b>Target met</b>" + esc(ev.target) + " target. " + pace + esc(line); }
    else if (ev.verdict === "short") { box.className = "verdict short"; box.innerHTML = "<b>Short of target</b>" + Math.round(ev.pct * 100) + "% of " + esc(ev.target) + ". The day still counts, and this is logged. " + pace + esc(line); }
    else { box.className = "verdict"; box.innerHTML = "<b>Recorded</b>" + pace + esc(line); }
    if (odd) box.innerHTML += '<span class="odd">' + esc(odd) + "</span>";
  }
  async function onShot(file) {
    const idx = ui.shotIdx;
    ui.run = { idx: idx, file: file, preview: URL.createObjectURL(file), distance: "", time: "", status: "reading", effort: null };
    runSheet();
    try {
      const parsed = await RunRead.read(file, function (p) {
        const el = $("#runProgress");
        if (el) el.textContent = "Reading your screenshot on this phone: " + Math.round(p * 100) + "%";
      });
      if (!ui.run) return;
      ui.run.distance = parsed.distanceMi != null ? String(parsed.distanceMi) : "";
      ui.run.time = parsed.durationSec != null ? E.fmtClock(parsed.durationSec) : "";
      ui.run.status = parsed.distanceMi != null && parsed.durationSec != null ? "read" : "partial";
    } catch (e) {
      console.error(e);
      if (!ui.run) return;
      ui.run.status = "failed";
    }
    runSheet();
  }
  async function saveRun() {
    const r = ui.run, log = runLogFromFields();
    if (r.effort) log.effort = r.effort;
    if (r.note && r.note.trim()) log.note = r.note.trim().slice(0, 500);
    if (r.fix) {
      E.editRun(st, r.at, log, r.when || today());
      save(); ui.run = null; closeSheet(); render(); toast("Run changed.");
      return;
    }
    if (r.file) {
      try {
        const small = await RunRead.shrink(r.file);
        const id = "run-" + r.idx + "-" + Date.now();
        await Store.putShot(id, small);
        log.shotId = id;
      } catch (e) { console.warn("Screenshot not kept", e); }
    }
    const before = E.personalRecords(st).run;
    const when = r.when || today();
    if (st.heat && st.heat.date === when && st.heat.pct) log.heat = st.heat.pct;   // its paces read as a cool day's in predictions
    const out = E.completeRun(st, r.idx, log, when);
    const news = newRunRecords(before, E.personalRecords(st).run);
    save();
    if (r.preview) URL.revokeObjectURL(r.preview);
    ui.run = null;
    closeSheet();
    render();
    const saved = "Run saved" + (when !== today() ? " for " + dateLong(when) : "");
    toast((out.evaluation.verdict === "met" ? saved + ": target met." : out.evaluation.verdict === "short" ? saved + ". Shortfall logged." : saved + ".") +
      (news.length ? (news.length === 1 ? " New record: " : " New records: ") + news.slice(0, -1).join(", ") + (news.length > 1 ? " and " : "") + news[news.length - 1] + "." : ""));
    if (news.length) Cues.done();
  }

  // ------------------------------------------------------------ taps
  /** What an exercise could be swapped for mid-workout: on a set of it with nothing logged yet, another exercise that does
      the same job and is open at the person's tier, not already in the workout. None in a practice or a short session. */
  function swapChoices(s, stp) {
    if (!s || s.kind !== "workout" || s.practice || s.idx == null || !stp || stp.t !== "set") return [];
    const it = s.items[stp.item];
    if (!it || it.fixed || it.slot == null || it.logs.filter(Boolean).length) return [];
    return E.swapOptions(st, s.idx, it.slot, s.mode).filter(function (k) { return !s.items.some(function (x) { return x.key === k; }); });
  }
  /** A set done to the app's count is marked, so it doesn't change the pace the app has learned for the person. */
  function markPaced(s) {
    if (!st.settings.pacer) return;
    const last = RUNNER.lastSet(s);
    if (last && last.log) last.log.paced = true;
  }
  const actions = {
    tab: function (d) { ui.tab = d.v; if (d.v !== "calendar") ui.month = null; render(); window.scrollTo(0, 0); },
    minus: function (d) { const day = E.planDay(+d.idx); setMinutes(day, minutesFor(day) - 5); },
    plus: function (d) { const day = E.planDay(+d.idx); setMinutes(day, minutesFor(day) + 5); },
    quick: function (d) { setMinutes(E.planDay(+d.idx), +d.v); },
    shuffle: function (d) { E.reshuffle(st, +d.idx); save(); render(); },
    prep: function (d) { st.prep[d.v] = !st.prep[d.v]; save(); render(); },
    start: function (d) {
      const idx = +d.idx, day = E.planDay(idx);
      if (st.active) { toast("Finish or discard your paused workout first."); return; }
      const feel = feelOf(idx), auto = feel === "tired" && !(ui.feel && ui.feel.idx === idx);   // the easier day of a week back
      startSession(E.buildWorkout(st, idx, minutesFor(day), { warmup: !ranToday(idx), easy: feel !== "ready", mode: modeOpt() }), feel !== "ready" ? { feel: auto ? "back" : feel } : {});
    },
    feel: function (d) { ui.feel = { idx: +d.idx, v: d.v }; render(); },
    mode: function (d) { st.settings.mode = d.v === "gym" ? "gym" : "cal"; save(); render(); },
    gymTipDone: function () { st.gymTip = true; save(); render(); },
    practice: function () {
      if (st.active) { toast("Finish or discard your paused workout first."); return; }
      startSession(E.buildWorkout(st, 0, 20, { practice: true }), { practice: true });
    },
    snack: function () { startExtra("snack"); },
    extra: function (d) { startExtra(d.v); },
    resumeSession: function () {
      const s = st.active;
      Cues.unlock();
      if (s.pausedAt == null) RUNNER.pause(s, Math.min(Date.now(), s.lastSeenAt));
      showSession();
      pauseSheet();
    },
    howto: function (d) { ui.goalEdit = null; ui.gymEdit = null; howTo(d.key); },
    records: function () { recordsSheet(); },
    racePlan: function () { racePlanSheet(); },
    jump: function (d) {
      const el = document.getElementById(d.v);
      if (el) el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    },
    photoAdd: function () { const i = $("#photoInput"); if (!i) return; i.value = ""; i.click(); },
    photos: function () { photosSheet(); },
    compare: function (d) { compareSheet(d.v); },
    photoDelAsk: function (d) {
      const p = (st.photos || []).filter(function (x) { return x.id === d.v; })[0];
      if (!p) return;
      openSheet("<h2>Delete this photo?</h2><p>The photo of " + esc(dateLong(p.date)) + ' goes from this phone. A backup made before keeps it.</p><div class="stack"><button class="btn primary" data-a="photoDel" data-v="' + esc(p.id) + '">Delete</button><button class="btn ghost" data-a="photos">Keep it</button></div>');
    },
    photoDel: async function (d) {
      st.photos = (st.photos || []).filter(function (x) { return x.id !== d.v; });
      delete photoSrc[d.v];
      save();
      try { await Store.delShot(d.v); } catch (e) { console.warn("Photo not removed from storage", e); }
      render(); if ((st.photos || []).length) photosSheet(); else closeSheet();
      toast("Photo deleted.");
    },
    bodyAdd: function () { bodySheet(); },
    bodyAll: function () { bodyAllSheet(); },
    units: function (d) { st.settings.units = d.v === "metric" ? "metric" : "imperial"; save(); bodySheet(); },
    bodySave: function () {
      const m = metric(), w = $("#bodyKg").value.trim(), c = $("#bodyWaist").value.trim();
      const wv = w === "" ? null : parseFloat(w), cv = c === "" ? null : parseFloat(c);
      if (wv == null && cv == null) { bodySheet("Enter your weight, your waist, or both."); return; }
      const kg = wv == null ? null : m ? wv : wv / 2.20462, waist = cv == null ? null : m ? cv : cv * 2.54;
      if (kg != null && (isNaN(kg) || kg < 25 || kg > 300)) { bodySheet("That weight looks wrong. Check the units."); return; }
      if (waist != null && (isNaN(waist) || waist < 40 || waist > 200)) { bodySheet("That waist looks wrong. Check the units."); return; }
      const t = today(), rows = st.body = st.body || [], same = rows.filter(function (r) { return r.date === t; })[0];
      const rec = { date: t, kg: kg == null ? null : Math.round(kg * 10) / 10, waist: waist == null ? null : Math.round(waist * 10) / 10 };
      if (same) { if (rec.kg != null) same.kg = rec.kg; if (rec.waist != null) same.waist = rec.waist; } else rows.push(rec);
      save(); closeSheet(); render(); toast("Measurements saved.");
    },
    bodyDel: function (d) { (st.body || []).splice(+d.v, 1); save(); render(); if ((st.body || []).length) bodyAllSheet(); else closeSheet(); },
    shoes: function () { shoesSheet(); },
    shoesSave: function () {
      const name = ($("#shoeName").value || "").trim().slice(0, 40), since = $("#shoeSince").value || null;
      const before = $("#shoeBefore").value.trim() === "" ? 0 : parseFloat($("#shoeBefore").value), limit = parseInt($("#shoeLimit").value, 10);
      if (since && (!/^\d{4}-\d{2}-\d{2}$/.test(since) || since > today() || since < "2020-01-01")) { shoesSheet("Pick a date on or before today."); return; }
      if (isNaN(before) || before < 0 || before > 3000) { shoesSheet("Enter the miles already on them, or leave it empty."); return; }
      if (isNaN(limit) || limit < 100 || limit > 1500) { shoesSheet("Enter a mileage between 100 and 1500 to look at them."); return; }
      const was = st.shoes || {};
      st.shoes = { since: since, before: before, name: name, limit: limit, nudged: was.nudged || 0, skip: since === was.since ? was.skip || 0 : 0 };
      save(); closeSheet(); render(); toast("Shoes saved.");
    },
    shoesNew: function () {
      const name = $("#shoeName") ? ($("#shoeName").value || "").trim().slice(0, 40) : "";
      E.newShoes(st, today(), name && st.shoes && name === st.shoes.name ? "" : name);
      save(); closeSheet(); render(); toast("A new pair from today. Enjoy them.");
    },
    shoesLater: function () { const sm = E.shoeMiles(st); st.shoes = Object.assign({ since: null, before: 0, name: "", limit: sm.limit }, st.shoes || {}, { nudged: sm.miles }); save(); render(); },
    raceShoesOk: function () { st.raceShoes = true; save(); render(); },
    closeSheet: closeSheet,
    month: function (d) {
      const p = ui.month.split("-").map(Number), dt = new Date(p[0], p[1] - 1 + (+d.v), 1);
      ui.month = E.fromDate(dt).slice(0, 7); render();
    },
    day: function (d) { dayDetail(d.v); },
    shot: function (d) { ui.shotIdx = +d.idx; $("#shotInput").value = ""; $("#shotInput").click(); },
    typeRun: function (d) { ui.run = { idx: +d.idx, file: null, preview: null, distance: "", time: "", status: "typed", effort: null }; runSheet(); },
    runEffort: function (d) { runLogFromFields(); ui.run.effort = +d.v; keepScroll(runSheet); },
    runWhen: function (d) { runLogFromFields(); ui.run.when = d.v; keepScroll(runSheet); },
    logAsk: function (d) {
      const idx = +d.idx, day = E.planDay(idx);
      if (st.active) { toast("Finish or discard your paused workout first."); return; }
      const feel = feelOf(idx), auto = feel === "tired" && !(ui.feel && ui.feel.idx === idx);   // as Start would build it
      const w = E.buildWorkout(st, idx, minutesFor(day), { warmup: false, easy: feel !== "ready", mode: modeOpt() });
      const days = whenDays(idx, "strength");
      ui.log = { idx: idx, w: w, feel: feel !== "ready" ? (auto ? "back" : feel) : null, when: days[0], skip: {}, effort: null, note: "",
        vals: w.items.map(function (it) { const v = []; for (let n = 0; n < it.sets; n++) v.push(it.goal); return v; }),
        ws: w.items.map(function (it) { return it.weight != null ? it.weight : null; }) };
      logSheet();
    },
    logWhen: function (d) { readLog(); ui.log.when = d.v; keepScroll(logSheet); },
    logSkip: function (d) { readLog(); ui.log.skip[+d.v] = !ui.log.skip[+d.v]; keepScroll(logSheet); },
    logEffort: function (d) { readLog(); ui.log.effort = ui.log.effort === +d.v ? null : +d.v; keepScroll(logSheet); },
    logSave: saveLog,
    planToday: function () { planApply({ start: today(), week: 1, race: null, tiers: null }); },
    planAsk: function (d) {
      ui.plan = { start: today(), week: 1, race: null, tiers: Object.assign({}, st.tiers), restart: d.v === "restart" || Object.keys(st.done).length > 0 };
      planSheet();
    },
    planWeek: function (d) { ui.plan.week = Math.max(1, Math.min(48, ui.plan.week + (+d.v))); keepScroll(planSheet); },
    planRaceAuto: function () { ui.plan.race = null; keepScroll(planSheet); },
    planTier: function (d) { ui.plan.tiers[d.g] = +d.v; keepScroll(planSheet); },
    planGo: function () {
      const p = ui.plan, f = planFit(p);
      if (f.bad) { toast(f.bad); return; }
      if (!Object.keys(st.done).length) { planApply(p); return; }
      // a plan under way: say what restarting keeps and what it sets aside
      const done = Object.keys(st.done).filter(function (k) { return E.isTraining(+k) && E.isComplete(st, +k); }).length;
      openSheet("<h2>Restart your plan?</h2><p>Day 1 becomes " + esc(dateLong(p.start)) + ", week " + (Math.floor(f.from / 7) + 1) + ", and the marathon " + esc(dateFull(f.race)) + ". " +
        "The " + plural(done, "day") + " done in this plan are set aside; your records stay (workouts, runs, personal records, photos and notes, on Progress).</p>" +
        '<div class="stack"><button class="btn primary" data-a="planGoSure">Restart my plan</button><button class="btn ghost" data-a="planBack">Back</button></div>', { locked: true });
    },
    planGoSure: function () { planApply(ui.plan); },
    planBack: function () { planSheet(); },
    shiftAsk: function () {
      const s = E.status(st, today());
      if (!s.heldFrom) return;
      const n = E.daysBetween(s.heldFrom, today()), anchor = E.addDays(WB.start, n);
      openSheet("<h2>Move your plan to today?</h2><p>The workout waiting since " + esc(dateLong(s.heldFrom)) + " becomes today's, and every day after it moves " + plural(n, "day") +
        " later. The marathon moves to " + esc(dateFull(E.addDays(WB.race, n))) + ". Your weeks then begin on " + wdOf(anchor, 0) + "s: long runs on " + wdOf(anchor, 5) + "s, rest on " + wdOf(anchor, 6) + "s.</p>" +
        '<p class="small">Or keep the dates and catch up: two in a day or a ' + wd(6) + " wins days back.</p>" +
        '<div class="stack"><button class="btn primary" data-a="shiftDo">Move my plan</button><button class="btn ghost" data-a="closeSheet">Keep the dates</button></div>');
    },
    shiftDo: function () {
      const s = E.status(st, today());
      if (!s.heldFrom) { closeSheet(); return; }
      const race = E.shiftPlan(st, E.daysBetween(s.heldFrom, today()));
      save(); closeSheet(); render(); window.scrollTo(0, 0);
      toast("Your plan goes on from today. Marathon: " + dateFull(race) + ".");
    },
    heatAsk: function () { heatSheet(); },
    heatSave: function () {
      const a = heatRead();
      if (!a) return;
      st.heat = { date: today(), t: a.t, dp: a.dp, sum: a.sum, pct: a.pct, dewGuessed: a.dewGuessed };
      save(); closeSheet(); render();
      toast(a.pct ? "Today's paces are about " + a.pct + "% slower." : "No change needed today.");
    },
    heatClear: function () { st.heat = null; save(); closeSheet(); render(); },
    goalStep: function (d) {
      const key = d.key, lv = E.LEVELS[key];
      if (!lv || st.active) return;
      const cur = ui.goalEdit && ui.goalEdit.key === key ? ui.goalEdit.v : E.goalOf(st, key);
      const v = Math.max(lv.lo, Math.min(lv.hi, cur + (+d.v) * E.stepOf(lv.unit)));
      ui.goalEdit = { key: key, v: v };
      const el = $("#goalVal"), btn = $("#goalSet");
      if (el) el.textContent = E.fmtDose(v, lv.unit);
      if (btn) { btn.hidden = v === E.goalOf(st, key); btn.textContent = "Set the goal to " + E.fmtDose(v, lv.unit); }
    },
    gymStep: function (d) {
      const key = d.key, x = E.GYM.ex[key];
      if (!x || st.active) return;
      const now = E.gymOf(st, key), ed = ui.gymEdit && ui.gymEdit.key === key ? ui.gymEdit : { key: key, reps: now.reps, w: now.w };
      if (d.f === "w" && ed.w != null) ed.w = E.gymWeight(st, x.load, ed.w + (+d.v) * E.weightStep(st, x.load));
      if (d.f === "reps") ed.reps = Math.max(x.lo, Math.min(x.hi, ed.reps + (+d.v) * E.stepOf(x.unit)));
      ui.gymEdit = ed;
      const w = $("#gymW"), r = $("#gymR"), btn = $("#gymSet");
      if (w && ed.w != null) w.textContent = E.fmtWeight(ed.w, x.load);
      if (r) r.textContent = E.fmtDose(ed.reps, x.unit);
      if (btn) btn.hidden = ed.reps === now.reps && ed.w === now.w;
    },
    gymSet: function (d) {
      const key = d.key;
      if (!ui.gymEdit || ui.gymEdit.key !== key || st.active) return;
      E.setGym(st, key, { reps: ui.gymEdit.reps, w: ui.gymEdit.w }, today());
      ui.gymEdit = null; save(); render();
      keepScroll(function () { howTo(key); });
      toast(WB.exercises[key].name + ": " + goalWords(key) + ".");
    },
    dbMax: function (d) { st.settings.dbMax = Math.max(10, Math.min(150, E.gymSet(st).dbMax + (+d.v) * 5)); save(); render(); },
    cableStep: function (d) { st.settings.cableStep = +d.v === 5 ? 5 : 10; save(); render(); },
    goalSet: function (d) {
      const key = d.key;
      if (!ui.goalEdit || ui.goalEdit.key !== key || st.active) return;
      const v = E.setGoal(st, key, ui.goalEdit.v, today());
      ui.goalEdit = null; save(); render();   // Today's list behind the sheet shows the new goal
      keepScroll(function () { howTo(key); });
      toast(WB.exercises[key].name + ": goal " + E.fmtDose(v, E.LEVELS[key].unit) + ".");
    },
    runFix: function (d) {
      const at = +d.v, r = st.runs[at];
      if (!r || r.idx == null) return;
      ui.run = { idx: r.idx, at: at, fix: true, file: null, preview: null, distance: r.distanceMi != null ? String(r.distanceMi) : "", time: r.durationSec ? E.fmtClock(r.durationSec) : "",
        status: "typed", effort: r.effort || null, note: r.note || "", when: r.date };
      runSheet();
    },
    runDelAsk: function () {
      runLogFromFields();
      const r = st.runs[ui.run.at];
      if (!r) return;
      openSheet("<h2>Delete this run?</h2><p>" + esc(r.title || "Run") + ", " + dateLong(r.date) + (r.distanceMi ? ", " + r.distanceMi + " mi" : "") + ". " +
        (r.shotId ? "Its screenshot goes too. " : "") + (E.runCounts(st, r) ? "The day's run then waits to be done again, as if it had not been logged." : "It is from a plan you have restarted since, so nothing else changes.") + "</p>" +
        '<div class="stack"><button class="btn warn" data-a="runDelDo">Delete the run</button><button class="btn ghost" data-a="runDelNo">Keep it</button></div>', { locked: true });
    },
    runDelNo: function () { runSheet(); },
    runDelDo: function () {
      const r = E.deleteRun(st, ui.run.at);
      if (r && r.shotId) Store.delShot(r.shotId).catch(function () { /* gone already */ });
      ui.run = null; save(); closeSheet(); render(); toast(r ? "Run deleted." : "That run was not found.");
    },
    undoAsk: function () {
      const h = st.history[st.history.length - 1];
      if (!h || !h.undo) return;
      const raised = h.items.filter(function (it) { return it.result === "met" && it.next > it.goal; }).map(function (it) { return esc(it.name); });
      const test = st.tests.some(function (x) { return x.date === h.date; });
      openSheet("<h2>Undo this workout?</h2><p>" + esc(h.idx != null ? E.planDay(h.idx).title : "The workout") + " on " + dateLong(h.date) + " comes off your records" +
        (raised.length ? ", and the goals it raised go back (" + raised.join(", ") + ")" : "") + ". The workout then waits to be done again." +
        (test ? " The checkpoint test taken that day stays." : "") + "</p>" +
        '<div class="stack"><button class="btn warn" data-a="undoDo">Undo the workout</button><button class="btn ghost" data-a="closeSheet">Keep it</button></div>');
    },
    undoDo: function () {
      const h = E.undoLastWorkout(st);
      save(); closeSheet(); render();
      toast(h ? "Workout undone. It waits on Today." : "That workout can't be undone.");
    },
    logCancel: function () { ui.log = null; closeSheet(); },
    runSave: saveRun,
    runCancel: function () { if (ui.run && ui.run.preview) URL.revokeObjectURL(ui.run.preview); ui.run = null; closeSheet(); },
    wallAdd: function () {
      openSheet('<h2>Posture wall test</h2><p>' + esc(E.TESTS.pull[1].hint) + '</p><label class="field"><span>Gap in centimetres</span><input id="wallOnly" inputmode="decimal" type="text" autocomplete="off"></label><div class="stack"><button class="btn primary" data-a="wallSave">Save</button><button class="btn ghost" data-a="closeSheet">Cancel</button></div>');
    },
    wallSave: function () {
      const v = parseFloat($("#wallOnly").value);
      if (isNaN(v)) { toast("Enter the gap in centimetres."); return; }
      st.wall.push({ date: today(), cm: v }); save(); closeSheet(); render();
    },
    slowmo: function () {
      ui.slow = !ui.slow;
      FIG.speed($("#sheet"), ui.slow ? 2 : 1);
      document.querySelectorAll(".stage-chip.speed").forEach(function (el) { el.classList.toggle("on", ui.slow); el.setAttribute("aria-pressed", ui.slow); });
    },
    figBody: function (d) {
      st.settings.body = d.v;
      save();
      if (B3) B3.choose(d.v).then(function () { render(); });
      render();
    },
    figStyle: function (d) {
      st.settings.figure = st.settings.figure || {};
      st.settings.figure[d.part] = +d.v;
      FIG.setStyle(st.settings.figure);
      save(); render();
    },
    flatMap: function (d) { ui.flatMap = !!d.v; render(); },
    view3d: function (d) { const w = document.querySelector("#sheet .fig3d.turnable"); if (B3 && w) B3.turnTo(w, +d.v); },
    figOutfit: function (d) {
      const fg = st.settings.figure = st.settings.figure || {}, who = st.settings.body;
      if (!B3 || (who !== "woman" && who !== "man")) return;
      fg.outfit = Object.assign({}, fg.outfit || {});
      fg.outfit[who] = d.v;
      B3.setOutfits(fg.outfit);
      save(); render();
    },
    previewSeed: function () { const fresh = PREVIEW.seed(E, RUNNER, today()); fresh.sample = true; fresh.awards = undefined; adopt(fresh); },
    previewClear: function () { adopt(E.newState()); },
    introDone: function () { st.intro = INTRO; save(); render(); },
    introMore: function () { ui.introMore = true; render(); },
    homeHintDone: function () { st.homeHint = true; save(); render(); },
    swap: function (d) { swapSheet(+d.idx, +d.slot); },
    swapPick: function (d) { E.setSwap(st, +d.idx, +d.slot, d.key, modeOpt()); save(); closeSheet(); render(); },
    setRest: function (d) { st.settings.rest = d.v; save(); render(); },
    goal: function () { goalSheet(); },
    goalSave: function () {
      const el = $("#goalTime"), sec = E.parseGoal(el ? el.value : "");
      if (!sec) { goalSheet("That does not read as a marathon time. Type hours and minutes, like 4:30."); return; }
      st.settings.goalSec = sec; save(); closeSheet(); render(); toast("Goal saved: " + E.fmtClock(sec) + ", " + perMile(Math.round(sec / 26.2188)) + ".");
    },
    goalClear: function () { delete st.settings.goalSec; save(); closeSheet(); render(); },
    runsAll: function () { runsAllSheet(); },
    laterShow: function (d) { ui.later = ui.later || {}; ui.later[d.v] = true; render(); },
    startFrom: function (d) {
      if (E.startFrom(st, E.daysBetween(WB.start, d.v), today())) {
        save(); render(); window.scrollTo(0, 0);
        toast(d.v > today() ? "Your plan starts on " + dateLong(d.v) + ". Get ready." : "Your plan starts from " + dateLong(d.v) + " now.");
      }
    },
    startFromNo: function (d) { st.fromAsked = d.v; save(); render(); },
    retry3d: function () { if (B3) { B3.retry().then(function () { render(); }); render(); } },
    notesAll: function () { notesAllSheet(); },
    phaseDone: function (d) { st.phaseSeen = st.phaseSeen || {}; st.phaseSeen[d.v] = today(); save(); render(); },
    hurry: function () {
      const s = st.active, need = RUNNER.hurry(s, s.pausedAt || Date.now());
      save();
      toast("Rests cut to their shortest. About " + Math.max(1, Math.round(need / 60)) + " min left.");
    },
    moreTime: function () { RUNNER.extend(st.active, 300); save(); toast("5 minutes added. Rests will run longer."); },
    muscle: function (d) { muscleSheet(d.key); },
    muscleAll: muscleAllSheet,
    tip: function (d) { toast(d.v); },
    award: function (d) {
      const x = awardList().filter(function (q) { return q.id === d.v; })[0];
      if (x) toast(x.earned ? x.name + ": earned" + (st.awards && st.awards[x.id] ? " " + dateLong(st.awards[x.id]) : "") : x.how + ". You're at " + x.have + " of " + x.need + ".");
    },
    looks: function () {
      // switch every figure on screen between the person and the muscles, without redrawing the screen under a running timer
      st.settings.muscles = !st.settings.muscles;
      save();
      const on = !!st.settings.muscles;
      document.querySelectorAll("[data-anim]").forEach(function (el) { el.setAttribute("data-look", lookNow()); });
      document.querySelectorAll(".stage-chip").forEach(function (el) { el.classList.toggle("on", on); el.setAttribute("aria-pressed", on); });
      document.querySelectorAll(".stage-key").forEach(function (el) { el.hidden = !on; });
      document.querySelectorAll("[data-strip]").forEach(function (el) { el.innerHTML = stripHtml(el.getAttribute("data-strip")); });
      fillFigs();
    },
    toggle: function (d) {
      st.settings[d.v] = d.v === "anim" ? st.settings.anim === false : !st.settings[d.v];
      Cues.setSettings(st.settings);
      textSize();
      if (FIG) { FIG.setOn(st.settings.anim !== false); FIG.setStyle(st.settings.figure); }
      save(); render();
    },
    diag: function () { detailsSheet(); },
    diagCopy: async function () {
      try { await navigator.clipboard.writeText(ui.details || ""); toast("Copied. Paste it into your chat with Claude."); return; } catch (e) { /* select it instead */ }
      const el = $("#diagText");
      if (el) { const r = document.createRange(); r.selectNodeContents(el); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
      try { if (document.execCommand("copy")) { toast("Copied. Paste it into your chat with Claude."); return; } } catch (e) { /* the selection stays for a manual copy */ }
      toast("Selected: tap Copy on the menu that shows.");
    },
    diagClear: function () { if (window.CalErrors) CalErrors.clear(); detailsSheet(); toast("Errors cleared."); },
    guide: function (d) { guideSheet(d.v || ""); },
    voicePick: function () { ui.voiceMore = false; voiceSheet(); },
    voiceMore: function () { ui.voiceMore = true; voiceSheet(); },
    voiceSet: function (d) {
      Cues.unlock();
      if (d.v) st.settings.voiceURI = d.v; else delete st.settings.voiceURI;
      Cues.setSettings(st.settings); save();
      Cues.sample(st.settings.voiceURI, st.settings.voiceRate);
      const box = $("#sheet .sheet"), top = box ? box.scrollTop : 0;
      voiceSheet(); render();
      if ($("#sheet .sheet")) $("#sheet .sheet").scrollTop = top;
    },
    voiceRate: function (d) {
      Cues.unlock();
      st.settings.voiceRate = d.v; Cues.setSettings(st.settings); save();
      Cues.sample(st.settings.voiceURI, d.v);
      const box = $("#sheet .sheet"), top = box ? box.scrollTop : 0;
      voiceSheet(); render();
      if ($("#sheet .sheet")) $("#sheet .sheet").scrollTop = top;
    },
    testSound: function () { Cues.unlock(); Cues.tick(); setTimeout(Cues.go, 350); setTimeout(Cues.done, 900); setTimeout(Cues.goal, 1600); setTimeout(function () { Cues.say("Rest 60 seconds. Next, push-up."); }, 2500); },
    backup: async function (d) {
      const file = await Store.makeBackup(st, d.v === "1");
      ui.backup = file;
      const mb = file.size / 1048576;
      openSheet("<h2>Backup ready</h2><p>" + esc(file.name) + " (" + (mb < 1 ? Math.max(1, Math.round(file.size / 1024)) + " KB" : mb.toFixed(1) + " MB") + "). In the share menu, choose Drive, or Save to Files then Google Drive.</p>" +
        '<div class="stack"><button class="btn primary" data-a="backupSend">Save backup</button><button class="btn ghost" data-a="closeSheet">Cancel</button></div>');
    },
    backupSend: async function () {
      const result = await Store.shareBackup(ui.backup);
      if (result !== "cancelled") { st.lastBackup = today(); save(); closeSheet(); render(); toast("Backup made."); }
    },
    restorePick: function () { $("#restoreInput").value = ""; $("#restoreInput").click(); },
    csv: async function () {
      if (!st.history.length && !st.runs.length && !st.tests.length && !st.wall.length) { toast("Nothing to put in a table yet."); return; }
      // made at once, so the share menu opens from the tap itself (iPhone asks for that)
      const file = new File(["\ufeff" + trainingCsv()], "Strong to 26.2 training " + today() + ".csv", { type: "text/csv" });
      const result = await Store.shareBackup(file);
      if (result !== "cancelled") toast("Table made.");
    },
    // ---- the run timer
    timerStart: function (d) {
      Cues.unlock();
      const idx = +d.idx, t = st.runTimer;
      if (!(t && t.idx === idx && !t.ended)) st.runTimer = { idx: idx, date: today(), startedAt: Date.now(), i: 0, stepStart: 0, pausedAt: null, pausedMs: 0, took: {}, spoken: -1 };
      save(); showTimer(); tickTimer(!!(t && t.idx === idx));
    },
    timerLock: function () { showLock(); },
    timerPause: function () { E.timerPause(st.runTimer, Date.now()); Cues.say("Paused."); save(); renderTimer(); },
    timerResume: function () { Cues.unlock(); E.timerResume(st.runTimer, Date.now()); save(); renderTimer(); tickTimer(true); },
    timerNext: function () { Cues.unlock(); const t = st.runTimer; E.timerNext(t, timerSteps(t).steps, Date.now()); save(); tickTimer(); renderTimer(); },
    timerEndAsk: function () {
      openSheet("<h2>End the timer?</h2><p>What you have done so far can still be saved as the run.</p>" +
        '<div class="stack"><button class="btn warn" data-a="timerEnd">End</button><button class="btn ghost" data-a="closeSheet">Keep going</button></div>');
    },
    timerEnd: function () {
      const t = st.runTimer;
      E.timerPause(t, Date.now()); t.ended = Date.now();
      closeSheet(); Cues.hush(); Cues.letSleep(); save(); renderTimer();
    },
    timerSave: function () {
      const t = st.runTimer, rs = timerSteps(t), ms = timerMeasure(t, rs, E.timerAt(t, rs.steps, Date.now()));
      st.runTimer = null; save(); hideTimer(); render();
      ui.run = { idx: t.idx, file: null, preview: null, distance: rs.kind === "test" ? "1" : rs.miles ? String(rs.miles) : "", time: ms != null ? clockRound(ms) : "", status: "typed", effort: null };
      runSheet();
    },
    timerShot: function () { const t = st.runTimer; st.runTimer = null; save(); hideTimer(); render(); actions.shot({ idx: String(t.idx) }); },
    timerClose: function () { st.runTimer = null; save(); hideTimer(); render(); },
    remind: function () { remindSheet(); },
    remToggle: function (d, el) {
      const on = el.getAttribute("aria-pressed") !== "true", em = el.querySelector("em"), f = $("#rem_" + d.v);
      el.setAttribute("aria-pressed", String(on));
      em.className = on ? "on" : ""; em.textContent = on ? "On" : "Off";
      if (f) f.disabled = !on;
    },
    ics: async function () {
      const keep = {}, pick = {};
      REMIND_ROWS.forEach(function (r) {
        const b = document.querySelector('#sheet [data-a="remToggle"][data-v="' + r[0] + '"]'), f = $("#rem_" + r[0]);
        const on = !!b && b.getAttribute("aria-pressed") === "true", at = f && /^\d\d:\d\d$/.test(f.value) ? f.value : remindOf(r[0]).at;
        keep[r[0]] = { on: on, at: at };
        if (on) pick[r[0]] = at;
      });
      st.settings.remind = keep; save();
      // today's date as the app sees it, at the clock's time now (so the first reminder is the next one due)
      const n = new Date(), now = E.toDate(today());
      now.setHours(n.getHours(), n.getMinutes(), n.getSeconds(), 0);
      const made = E.reminderIcs(Object.assign({ now: now, minutes: st.minutes.strength }, pick));
      // made at once, so the share menu opens from the tap itself (iPhone asks for that)
      const file = new File([made.text], "Strong to 26.2 reminders.ics", { type: "text/calendar" });
      const result = await Store.shareBackup(file);
      if (result !== "cancelled") { st.settings.remindMade = today(); save(); closeSheet(); render(); toast("Calendar file made."); }
    },
    restoreDo: async function () {
      const p = ui.restore;
      st = Object.assign(E.newState(), p.state, { settings: Object.assign(E.newState().settings, p.state.settings) });
      E.setAnchor(st.anchor);
      await Store.applyBackupShots(p);
      Cues.setSettings(st.settings);
      save(); ui.restore = null; closeSheet(); render(); toast("Records restored.");
    },
    resetAsk: function () {
      openSheet('<h2>Erase everything?</h2><p>All workouts, goals, tiers and runs, run screenshots, posture photos and measurements on this phone will be gone. This cannot be undone, unless you have a backup.</p><div class="stack"><button class="btn warn" data-a="resetDo">Erase everything</button><button class="btn ghost" data-a="closeSheet">Cancel</button></div>');
    },
    resetDo: async function () {
      st = E.newState(); E.setAnchor(null); Cues.setSettings(st.settings); save(); closeSheet(); render();
      Object.keys(photoSrc).forEach(function (k) { delete photoSrc[k]; });
      try { await Store.clearShots(); } catch (e) { console.warn("Screenshots and photos not cleared", e); }
      toast("Erased.");
    },

    // ---- during a workout
    pause: function () { RUNNER.pause(st.active, Date.now()); Cues.hush(); save(); pauseSheet(); syncFigures(); },
    resume: function () { Cues.unlock(); RUNNER.resume(st.active, Date.now()); save(); closeSheet(); Cues.keepAwake(); renderSession(); syncFigures(); },
    exitLater: function () { save(); closeSheet(); hideSession(); render(); },
    finishEarlyAsk: function () {
      const left = RUNNER.summary(st.active).notDone;
      openSheet("<h2>Finish early?</h2><p>The workout will count as complete. " + plural(left, "remaining set") + " will be logged as not done, and those goals will repeat next time.</p>" +
        '<div class="stack"><button class="btn primary" data-a="finishEarly">Finish now</button><button class="btn ghost" data-a="backToPause">Go back</button></div>', { locked: true });
    },
    finishEarly: function () {
      const now = Date.now();
      RUNNER.resume(st.active, now);
      RUNNER.finishEarly(st.active, now);
      closeSheet(); afterChange();
    },
    backToPause: function () { pauseSheet(); },
    discardAsk: function () {
      openSheet("<h2>Discard this workout?</h2><p>Sets from this attempt will be lost. The workout stays in place until you do it.</p>" +
        '<div class="stack"><button class="btn warn" data-a="discard">Discard</button><button class="btn ghost" data-a="backToPause">Go back</button></div>', { locked: true });
    },
    discard: function () { st.active = null; save(); closeSheet(); hideSession(); render(); },
    repMet: function () { const s = st.active, it = s.items[RUNNER.step(s).item]; RUNNER.completeRepSet(s, it.goal, Date.now()); markPaced(s); afterChange(); },
    pacer: function () {
      st.settings.pacer = !st.settings.pacer;
      ui.paceStep = null;
      if (st.settings.pacer) Cues.unlock();
      save(); renderSession();
    },
    repAsk: function (d) {
      const s = st.active, it = s.items[RUNNER.step(s).item];
      ui.stepper = d.v === "short" ? Math.max(0, it.goal - 1) : it.goal + 1;
      ui.stepperMode = "rep";
      ui.stepperGoal = it.goal;
      openSheet("<h2>" + (d.v === "short" ? "How many did you do?" : "Nice. How many?") + '</h2><p>Goal was ' + it.goal + " " + doseWords(it.goal, it.unit) + ".</p>" + stepperHtml("") +
        '<div class="stack"><button class="btn primary" data-a="repSave">Save</button><button class="btn ghost" data-a="closeSheet">Cancel</button></div>');
    },
    repSave: function () { RUNNER.completeRepSet(st.active, ui.stepper, Date.now()); markPaced(st.active); closeSheet(); afterChange(); },
    holdStop: function () { RUNNER.stopHold(st.active, Date.now()); afterChange(); },
    skipEx: function () {
      const s = st.active, opts = swapChoices(s, RUNNER.step(s));
      const it = s.items[RUNNER.step(s).item];
      let html = "<h2>" + (opts.length ? "Skip or swap " + esc(it.name) + "?" : "Skip this exercise?") + "</h2>" +
        "<p>Skipped, it is logged as skipped and its goal stays the same. Sharp, stabbing or joint pain means stop.</p>";
      if (opts.length) html += '<div class="eyebrow" style="margin-top:12px">Swap it for one that does the same job</div><div class="exlist">' + opts.map(function (k) {
        return '<button class="exrow" data-a="swapNow" data-key="' + k + '">' + thumb(k) + '<span class="nm">' + esc(WB.exercises[k].name) +
          "<small>Goal " + esc(goalWords(k)) + '</small></span><span class="chev">&rsaquo;</span></button>';
      }).join("") + "</div>";
      openSheet(html + '<div class="stack" style="margin-top:10px"><button class="btn warn" data-a="skipExDo">Skip it</button><button class="btn ghost" data-a="closeSheet">Keep going</button></div>');
    },
    swapNow: function (d) {
      const s = st.active, stp = s && RUNNER.step(s);
      if (!stp || swapChoices(s, stp).indexOf(d.key) < 0) { closeSheet(); return; }
      const i = stp.item, old = s.items[i], it = E.swapInItem(st, s.idx, old.slot, d.key, old);
      if (!it || !RUNNER.swapItem(s, i, it, Math.round(E.setSeconds(st, it)), Date.now())) { closeSheet(); toast("That one can't be swapped now."); return; }
      E.setSwap(st, s.idx, old.slot, d.key, s.mode);   // kept for the day, as a swap made before starting is
      closeSheet(); lastStepSeen = -1; afterChange();
      toast("Swapped for " + it.name + ".");
    },
    wtStep: function (d) {
      const s = st.active, stp = s && RUNNER.step(s);
      if (!stp || stp.t !== "set") return;
      const it = s.items[stp.item];
      if (!it || it.weight == null) return;
      const now = it.cur != null ? it.cur : it.weight, v = E.gymWeight(st, it.load, now + (+d.v) * E.weightStep(st, it.load));
      if (v == null || v === now) { toast(+d.v > 0 ? (it.load === "cable" ? "That is as heavy as the app goes." : "That is your heaviest dumbbell (Settings, Your gym).") : "That is the lightest."); return; }
      RUNNER.setWeight(s, stp.item, v);
      save(); renderSession();
    },
    skipExDo: function () { RUNNER.skipExercise(st.active, Date.now()); closeSheet(); afterChange(); },
    restAdd: function () { RUNNER.addRest(st.active, 15); save(); updateClocks(); },
    restLess: function () { RUNNER.addRest(st.active, -15); save(); tickSession(); },
    restSkip: function () { RUNNER.skipStep(st.active, Date.now()); afterChange(); },
    editLast: function () {
      const last = RUNNER.lastSet(st.active);
      if (!last) return;
      ui.stepper = last.log.actual;
      openSheet("<h2>Change last set</h2><p>" + esc(last.item.name) + ", goal " + last.item.goal + ".</p>" + stepperHtml("") +
        '<div class="stack"><button class="btn primary" data-a="editSave">Save</button><button class="btn ghost" data-a="closeSheet">Cancel</button></div>');
    },
    editSave: function () { RUNNER.editLast(st.active, ui.stepper); ui.stepper = null; save(); closeSheet(); renderSession(); },
    guideNext: function () { RUNNER.skipStep(st.active, Date.now()); afterChange(); },
    skipWarm: function () {
      const s = st.active, now = Date.now();
      while (RUNNER.step(s).t === "guide" && RUNNER.step(s).phase === "warmup") RUNNER.skipStep(s, now);
      afterChange();
    },
    stepUp: function () { ui.stepper = (ui.stepper || 0) + 1; const el = $("#stepVal"); if (el) el.textContent = ui.stepper; },
    stepDown: function () { ui.stepper = Math.max(0, (ui.stepper || 0) - 1); const el = $("#stepVal"); if (el) el.textContent = ui.stepper; },
    testStart: function () { RUNNER.startTestClock(st.active, Date.now()); Cues.go(); save(); renderSession(); },
    testStop: function () { RUNNER.stopTestClock(st.active, Date.now()); Cues.done(); ui.stepper = st.active.testValue; save(); renderSession(); },
    testSave: function () { saveTest(ui.stepper); },
    testMeasure: function () {
      const v = parseFloat($("#wallCm").value);
      if (isNaN(v)) { toast("Enter the gap in centimetres."); return; }
      saveTest(v);
    },
    testSkipMeasure: function () { saveTest(null); },
    effort: function (d) { ui.effort = +d.v; renderSession(); },
    finishSave: function () {
      const s = st.active, now = Date.now(), t = today();
      if (EXTRAS[s.kind]) { markExtra(s.kind, t); st.active = null; save(); hideSession(); render(); return; }
      const note = (ui.note || "").trim();
      const report = E.finishWorkout(st, s, { effort: ui.effort, activeSec: Math.round(RUNNER.activeSeconds(s, now)), note: note || null }, t);
      st.active = null; ui.note = null;
      save(); hideSession(); render();
      if (!report.practice) resultsSheet(report, report.newlyEarned);
    },
  };

  function saveTest(value) {
    const s = st.active, step = RUNNER.step(s), now = Date.now();
    const finished = RUNNER.recordTestValue(s, value, now);
    ui.stepper = null;
    if (finished && !s.practice) {
      const bests = E.personalRecords(st).tests;   // before this one is kept, to tell a new best
      const up = E.recordTest(st, finished.group, finished.results, today());
      const names = up.unlocked.map(function (k) { return WB.exercises[k].name; }).join(", ");
      // each result by its own name, against last time, and marked when it beats every one before
      const rows = E.TESTS[finished.group].filter(function (t) { return finished.results[t.id] != null; }).map(function (t) {
        const v = finished.results[t.id], was = up.previous ? up.previous[t.id] : null, best = bests.filter(function (b) { return b.id === t.id; })[0];
        const fmt = function (n) { return t.unit === "cm" ? n + " cm" : t.unit === "sec" ? E.fmtDose(n, "sec") : n + (t.id === "squats60" ? " squats" : " reps"); };
        const isBest = best && (t.type === "measure" ? v < best.value : v > best.value);
        return '<div class="listrow"><span>' + esc(t.label) + (was != null ? "<small> &middot; last time " + esc(fmt(was)) + "</small>" : "") + "</span><span>" +
          (isBest ? '<span class="ok">New best</span> ' : "") + esc(fmt(v)) + "</span></div>";
      }).join("");
      Cues.cheer();
      Cues.say(E.GROUPS[finished.group] + " reached tier " + up.to + ".");
      openSheet("<h2>" + esc(E.GROUPS[finished.group]) + " is now Tier " + up.to + "</h2>" + rows + (names ? '<p style="margin-top:10px">New exercises: ' + esc(names) + ". They join from your next workout.</p>" : "") +
        '<button class="btn primary" style="margin-top:12px" data-a="closeSheet">Keep going</button>');
    }
    afterChange();
  }

  /** Every time an exercise was done: its best set each session as a line, and the last sessions as a list. */
  function historyBlock(key, unit) {
    // (a gym exercise with a weight: its chart is the heaviest weight each time)
    const rows = [], loaded = isGym(key) && E.GYM.ex[key].load !== "bw";
    st.history.forEach(function (h) {
      h.items.forEach(function (x) {
        if (x.key !== key || !x.sets.length) return;
        const b = E.bestSet(x);
        rows.push({ date: h.date, sets: x.sets, goal: x.goal, best: loaded && b && b.w != null ? b.w : Math.max.apply(null, x.sets), result: E.partDone(x) ? "part" : x.result, w: x.weight != null ? x.weight : null, load: x.load });
      });
    });
    if (!rows.length) return "";
    let html = '<div class="card inset"><div class="eyebrow">Your history</div>';
    if (rows.length >= 3) {
      const pts = rows.slice(-12), lo = Math.min.apply(null, pts.map(function (r) { return r.best; })), hi = Math.max.apply(null, pts.map(function (r) { return r.best; }));
      const W = 320, H = 96, L = 12, R = 34, T = 14, B = 20, span = Math.max(1, hi - lo);
      const x = function (i) { return L + (W - L - R) * (pts.length === 1 ? 0.5 : i / (pts.length - 1)); }, y = function (v) { return hi === lo ? T + (H - T - B) / 2 : T + (H - T - B) * (1 - (v - lo) / span); };
      const last = pts[pts.length - 1], tip = "Best set each time, " + dateLong(pts[0].date) + " to " + dateLong(last.date) + ": from " + pts[0].best + " to " + last.best;
      html += '<div class="chart"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(tip) + '">' +
        '<path d="M' + L + " " + y(lo) + "H" + (W - R) + '" stroke="rgba(255,255,255,.09)" stroke-width="1"/>' +
        '<path d="' + pts.map(function (r, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(r.best).toFixed(1); }).join("") + '" fill="none" stroke="#c9f24d" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
        '<circle cx="' + x(pts.length - 1) + '" cy="' + y(last.best) + '" r="5" fill="#c9f24d" stroke="#171d1a" stroke-width="2"/>' +
        '<text x="' + (x(pts.length - 1) + 9) + '" y="' + (y(last.best) + 4) + '" class="val">' + last.best + "</text>" +
        '<text x="' + L + '" y="' + (H - 5) + '" class="tick">' + esc(dateLong(pts[0].date)) + '</text><text x="' + (W - R) + '" y="' + (H - 5) + '" text-anchor="end" class="tick">' + esc(dateLong(last.date)) + "</text>" +
        "</svg></div>" + '<p class="small" style="margin:2px 0 6px">' + (loaded ? "Heaviest weight each time (lb)." : "Best set each time (" + esc(doseWords(2, unit)) + ").") + "</p>";
    }
    html += rows.slice(-5).reverse().map(function (r) {
      return '<div class="listrow"><span>' + dateLong(r.date) + '</span><span><span class="' + (r.result === "met" ? "ok" : r.result === "short" ? "bad" : r.result === "part" ? "part" : "") + '">' + esc(r.sets.join(" · ")) + "</span> of " + r.goal +
        (r.w != null ? " at " + esc(E.fmtWeight(r.w, r.load)) : "") + "</span></div>";
    }).join("");
    return html + "</div>";
  }

  /** The person's own for an exercise: its goal, changed by hand within its range (not during a workout, whose goals are
      set as it starts), and a note shown on its set screen. */
  function yoursBlock(key) {
    if (isGym(key)) return gymYours(key);
    const lv = E.LEVELS[key];
    if (!lv) return "";
    let html = '<div class="card inset yours"><div class="eyebrow">Yours</div>';
    if (E.isUnlocked(st, key)) {
      const now = E.goalOf(st, key), v = ui.goalEdit && ui.goalEdit.key === key ? ui.goalEdit.v : now;
      if (st.active) html += '<p class="small">Your goal is ' + esc(E.fmtDose(now, lv.unit)) + ". It can be changed after this workout.</p>";
      else html += '<div class="goalrow"><span>Goal</span><button data-a="goalStep" data-key="' + key + '" data-v="-1" aria-label="Lower the goal">&minus;</button>' +
        '<b id="goalVal">' + esc(E.fmtDose(v, lv.unit)) + '</b><button data-a="goalStep" data-key="' + key + '" data-v="1" aria-label="Raise the goal">+</button></div>' +
        '<button class="btn primary" id="goalSet" data-a="goalSet" data-key="' + key + '"' + (v === now ? " hidden" : "") + ">Set the goal</button>" +
        '<p class="small" style="margin-top:6px">From ' + esc(E.fmtDose(lv.lo, lv.unit)) + " to " + esc(E.fmtDose(lv.hi, lv.unit)) +
        ". It rises by itself when you meet it on every set. Change it only when it is clearly too easy or too hard, or to ease off after a niggle.</p>";
    }
    html += '<label class="field note"><span>Your note, shown when you do it</span><textarea id="exNote" data-key="' + key + '" rows="2" maxlength="200" ' +
      'placeholder="A cue that helps, which chair, what to watch">' + esc((st.exNotes || {})[key] || "") + "</textarea></label>";
    return html + "</div>";
  }

  /** Yours for a gym exercise: its weight and its reps goal, changed by hand (not during a workout), and the note. */
  function gymYours(key) {
    const x = E.GYM.ex[key], now = E.gymOf(st, key), ed = ui.gymEdit && ui.gymEdit.key === key ? ui.gymEdit : { reps: now.reps, w: now.w };
    let html = '<div class="card inset yours"><div class="eyebrow">Yours</div>';
    if (st.active) html += '<p class="small">Your goal is ' + esc(goalWords(key)) + ". It can be changed after this workout.</p>";
    else {
      if (now.w != null) html += '<div class="goalrow"><span>Weight</span><button data-a="gymStep" data-key="' + key + '" data-f="w" data-v="-1" aria-label="Lighter">&minus;</button>' +
        '<b id="gymW">' + esc(E.fmtWeight(ed.w, x.load)) + '</b><button data-a="gymStep" data-key="' + key + '" data-f="w" data-v="1" aria-label="Heavier">+</button></div>';
      html += '<div class="goalrow"><span>Goal</span><button data-a="gymStep" data-key="' + key + '" data-f="reps" data-v="-1" aria-label="Lower the goal">&minus;</button>' +
        '<b id="gymR">' + esc(E.fmtDose(ed.reps, x.unit)) + '</b><button data-a="gymStep" data-key="' + key + '" data-f="reps" data-v="1" aria-label="Raise the goal">+</button></div>' +
        '<button class="btn primary" id="gymSet" data-a="gymSet" data-key="' + key + '"' + (ed.reps === now.reps && ed.w === now.w ? " hidden" : "") + ">Save</button>" +
        '<p class="small" style="margin-top:6px">' + (now.w != null ? "From " + esc(E.fmtDose(x.lo, x.unit)) + " to " + esc(E.fmtDose(x.hi, x.unit)) + ". Met at " + esc(E.fmtDose(x.hi, x.unit)) +
          " on every set, the weight goes up " + E.weightStep(st, x.load) + " lb and the reps start again from " + x.lo + "." : "From " + esc(E.fmtDose(x.lo, x.unit)) + " to " + esc(E.fmtDose(x.hi, x.unit)) +
          ". It rises by itself when you meet it on every set.") + " Change " + (now.w != null ? "them" : "it") + " when clearly too easy or too hard" + (now.w != null && x.load !== "cable" ? ", or to the dumbbells your gym has" : "") + ".</p>";
    }
    html += '<label class="field note"><span>Your note, shown when you do it</span><textarea id="exNote" data-key="' + key + '" rows="2" maxlength="200" ' +
      'placeholder="Which bench setting, which pulley notch, what to watch">' + esc((st.exNotes || {})[key] || "") + "</textarea></label>";
    return html + "</div>";
  }
  /** Where a gym exercise stands in for the bodyweight plan: the slots it can fill, each by the exercise it replaces. */
  function gymJob(key) {
    const rows = [];
    Object.keys(E.GYM.slots).forEach(function (d) {
      Object.keys(E.GYM.slots[d]).forEach(function (n) {
        const sl = E.DAY_SLOTS[d] && E.DAY_SLOTS[d][+n];
        if (!sl || E.GYM.slots[d][n].indexOf(key) < 0) return;
        const first = sl.levels[0].key;
        rows.push('<button class="listrow" data-a="howto" data-key="' + first + '"><span>' + esc(WB.exercises[first].name) + (sl.levels.length > 1 ? "<small> &middot; and its harder versions</small>" : "") +
          "</span><span>" + esc(wd(+d)) + "</span></button>");
      });
    });
    return rows.length ? '<div class="card inset"><div class="eyebrow">In gym mode it takes the place of</div>' + rows.join("") + "</div>" : "";
  }

  /** The exercise's line in the plan: the easier ones it grows from and the harder ones it leads to, in the order the
      plan brings them in, each with its tier and each opening its own how-to. From the slot of the plan's days that
      holds it (the push-up's: Push-Up, Diamond, Decline, Archer, Pseudo-Planche). */
  function ladderBlock(key) {
    let line = null;
    Object.keys(E.DAY_SLOTS).some(function (d) {
      return E.DAY_SLOTS[d].some(function (sl) {
        const keys = sl.levels.map(function (l) { return l.key; });
        if (keys.length > 1 && keys.indexOf(key) >= 0) { line = keys; return true; }
        return false;
      });
    });
    if (!line) return "";
    return '<div class="card inset"><div class="eyebrow">The way up</div>' + line.map(function (k) {
      const l = E.LEVELS[k], tierNo = E.GROUP_BANDS[l.group].indexOf(l.band) + 1, open = E.isUnlocked(st, k), name = esc(WB.exercises[k].name);
      if (k === key) return '<div class="listrow here" aria-current="true"><span><b>' + name + "</b></span><span>This one &middot; Tier " + tierNo + "</span></div>";
      return '<button class="listrow" data-a="howto" data-key="' + k + '"><span' + (open ? "" : ' class="muted"') + ">" + name + "</span><span>Tier " + tierNo + "</span></button>";
    }).join("") + "</div>";
  }
  function howTo(key) {
    const e = WB.exercises[key];
    if (!e) return;
    const lv = E.LEVELS[key], gx = isGym(key) ? E.GYM.ex[key] : null;
    let html = "<h2>" + esc(e.name) + "</h2>";
    if (lv) html += "<p>" + (E.isUnlocked(st, key) ? "Goal " + esc(E.fmtDose(E.goalOf(st, key), lv.unit)) + ", top " + esc(E.fmtDose(lv.hi, lv.unit)) : "Unlocks at " + esc(E.GROUPS[lv.group]) + " Tier " + (E.GROUP_BANDS[lv.group].indexOf(lv.band) + 1)) + ".</p>";
    ui.slow = false;
    if (gx) {
      const g = E.gymOf(st, key);
      html += "<p>Goal " + esc(E.fmtDose(g.reps, gx.unit)) + (g.w != null ? " with " + esc(weightWords(g.w, gx.load)) : "") + ", top " + esc(E.fmtDose(gx.hi, gx.unit)) + (g.w != null ? ", then heavier" : "") + ".</p>" +
        '<p class="small kitline"><b>You\'ll use</b> ' + esc(gymKitWords([key])) + ".</p>";
    }
    if (!gx || hasFig(key)) html += stage(key, lv || gx ? E.secondsPerRep(st, key) : 0, false, false, true);
    if (hasFig(key) && real3d()) html += '<div class="seg view3d" role="group" aria-label="See the figure from"><button data-a="view3d" data-v="90">Front</button><button data-a="view3d" data-v="0">Side</button><button data-a="view3d" data-v="-90">Back</button></div>' +
      '<p class="small" style="margin:6px 2px 0">Or drag the figure sideways to see it from any side.</p>';
    if (hasFig(key) && FIG._ex[key].frames.length > 1) html += '<div class="figstrip"><div class="eyebrow">Key positions</div><div data-strip="' + esc(key) + '">' + stripHtml(key) + "</div></div>";
    html += "<ol style='margin-top:12px'>" + e.steps.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ol>";
    html += "<ul>" + e.tips.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>";
    if (e.easier) html += "<p><b>Easier:</b> " + esc(e.easier) + "</p>";
    if (e.harder) html += "<p><b>Harder:</b> " + esc(e.harder) + "</p>";
    html += ladderBlock(key) + (gx ? gymJob(key) : "");
    html += historyBlock(key, lv ? lv.unit : gx ? gx.unit : "reps");
    html += yoursBlock(key);
    html += muscleMap(e.prim, e.sec);
    html += '<p class="small">Main: ' + esc(e.prim.map(function (m) { return WB.muscles[m] || m; }).join(", ")) + (e.sec.length ? ". Also: " + esc(e.sec.map(function (m) { return WB.muscles[m] || m; }).join(", ")) : "") + ".</p>";
    html += '<button class="btn" data-a="closeSheet">Close</button>';
    openSheet(html);
  }

  // holding + or - on a number counts on by itself, faster after the first few (a max-reps test can be 40 or more);
  // the click that ends a hold is not counted again
  let holdTimer = null, held = false;
  function holdStop() { clearTimeout(holdTimer); holdTimer = null; }
  document.addEventListener("pointerdown", function (ev) {
    const el = ev.target.closest('[data-a="stepUp"], [data-a="stepDown"]');
    holdStop();
    held = false;
    if (!el) return;
    let n = 0;
    const tick = function () {
      if (!el.isConnected) return;
      held = true; n++;
      actions[el.getAttribute("data-a")](el.dataset, el);
      holdTimer = setTimeout(tick, n < 6 ? 140 : 60);
    };
    holdTimer = setTimeout(tick, 450);
  });
  ["pointerup", "pointercancel"].forEach(function (t) { document.addEventListener(t, holdStop); });
  // the year on the Calendar: a finger drawn along it reads each week out, and letting go shows that week's month
  let scrub = null;
  document.addEventListener("pointerdown", function (ev) {
    const el = ev.target.closest && ev.target.closest("#yearChart");
    if (!el) return;
    scrub = el;
    yearShow(yearAt(ev, el));
  });
  document.addEventListener("pointermove", function (ev) { if (scrub) yearShow(yearAt(ev, scrub)); });
  document.addEventListener("pointerup", function (ev) {
    if (!scrub) return;
    const w = yearAt(ev, scrub);
    scrub = null;
    yearShow(w);
    const month = E.planDay((w - 1) * 7).date.slice(0, 7);
    if (month !== ui.month) { ui.month = month; render(); }
  });
  document.addEventListener("pointercancel", function () { scrub = null; });
  document.addEventListener("click", function (ev) {
    const el = ev.target.closest("[data-a]");
    if (el && held && /^step(Up|Down)$/.test(el.getAttribute("data-a"))) { held = false; return; }
    if (el) {
      const fn = actions[el.getAttribute("data-a")];
      if (fn) fn(el.dataset, el);
      return;
    }
    const box = $("#sheet");
    if (ev.target === box && box.dataset.locked !== "1") closeSheet();
  });
  document.addEventListener("change", function (ev) {
    const id = ev.target && ev.target.id;
    if ((id === "planStart" || id === "planRace") && ui.plan) {
      const v = ev.target.value;
      if (id === "planStart") ui.plan.start = v;
      else ui.plan.race = v && v !== planFit(Object.assign({}, ui.plan, { race: null })).race ? v : null;
      keepScroll(planSheet);
    }
  });
  let noteTimer = null;
  document.addEventListener("input", function (ev) {
    if (ev.target && (ev.target.id === "runDist" || ev.target.id === "runTime")) updateRunVerdict();
    if (ev.target && (ev.target.id === "heatT" || ev.target.id === "heatD")) heatVerdict();
    // a note being typed is kept as it is typed, so tapping "How hard was it?" (which redraws) does not lose it
    if (ev.target && ev.target.id === "workNote") ui.note = ev.target.value;
    if (ev.target && ev.target.id === "runNote" && ui.run) ui.run.note = ev.target.value;
    if (ev.target && ev.target.id === "exNote") {
      const key = ev.target.dataset.key, v = ev.target.value.trim().slice(0, 200);
      st.exNotes = st.exNotes || {};
      if (v) st.exNotes[key] = v; else delete st.exNotes[key];
      clearTimeout(noteTimer); noteTimer = setTimeout(save, 400);
    }
    if (ev.target && ev.target.id === "ghostAmt") { const g = $("#ghostImg"); if (g) g.style.opacity = String(ev.target.value / 100); }
  });
  $("#shotInput").addEventListener("change", function (ev) { const f = ev.target.files[0]; if (f) onShot(f); });
  // (a page built without the photo input, as an older preview was, still starts)
  if ($("#photoInput")) $("#photoInput").addEventListener("change", function (ev) { const f = ev.target.files[0]; if (f) onPhoto(f); });
  $("#restoreInput").addEventListener("change", async function (ev) {
    const f = ev.target.files[0];
    if (!f) return;
    try {
      ui.restore = await Store.readBackup(f);
      const count = Object.keys(ui.restore.state.done || {}).length, here = Object.keys(st.done).length;
      const runsThere = (ui.restore.state.runs || []).length, runsHere = st.runs.length;
      // an older backup picked by mistake would lose the newer records: say so before it is too late
      const fewer = count < here || runsThere < runsHere;
      openSheet("<h2>Restore this backup?</h2><p>Saved " + esc(new Date(ui.restore.savedAt).toLocaleString()) + ", with " + plural(count, "workout day") + " and " + plural(runsThere, "run") + ". It replaces everything on this phone now.</p>" +
        (fewer ? '<p class="bad">This phone has more: ' + plural(here, "workout day") + " and " + plural(runsHere, "run") + ". Restoring this older copy would lose the difference. Back up first if unsure.</p>" : "") +
        '<div class="stack"><button class="btn primary" data-a="restoreDo">Restore</button><button class="btn ghost" data-a="closeSheet">Cancel</button></div>');
    } catch (e) { toast(e.message || "That file could not be read."); }
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && st.active && !$("#session").hidden) { tickSession(); }
    if (document.visibilityState === "visible" && st.runTimer && !$("#runtimer").hidden) { tickTimer(true); }
    if (document.visibilityState === "hidden") save();
  });

  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () { /* the browser decides */ });
  // a preview opens with sample records the first time, so it has something to show
  if (PREVIEW && !st.previewSeen && !st.history.length && !st.runs.length) { const fresh = PREVIEW.seed(E, RUNNER, today()); fresh.sample = true; adopt(fresh); }
  render();
  if (st.active) { st.active.lastSeenAt = Math.min(st.active.lastSeenAt, Date.now()); }
  if (st.runTimer) {
    // kept while the run can still be going (six hours from its start, so a run across midnight survives), unless saved
    if (!(Date.now() - (st.runTimer.startedAt || 0) < 6 * 3600000) || (st.done[st.runTimer.idx] || {}).run) { st.runTimer = null; save(); }
    else { showTimer(); tickTimer(true); }
  }
  window.__app = { get state() { return st; }, render: render };
})();
