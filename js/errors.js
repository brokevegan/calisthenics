/* Errors the app meets, kept on the phone (the last 10: what and where, never any records), so Settings, "Phone
   details for Claude", can show them. Loaded before everything else. */
(function (root) {
  "use strict";
  const KEY = "calisthenics.errors";
  function keep(what, where) {
    try {
      const list = JSON.parse(root.localStorage.getItem(KEY) || "[]");
      const last = list[list.length - 1], m = String(what || "error").slice(0, 300), w = String(where || "").slice(0, 160);
      if (last && last.m === m && last.w === w) { last.n = (last.n || 1) + 1; last.t = new Date().toISOString(); }
      else list.push({ t: new Date().toISOString(), m: m, w: w });
      root.localStorage.setItem(KEY, JSON.stringify(list.slice(-10)));
    } catch (e) { /* storage full or blocked: nothing more to do */ }
  }
  const file = function (s) { return String(s || "").split("?")[0].split("/").pop(); };
  root.addEventListener("error", function (e) {
    const t = e.target;
    // a script or style that did not load (pictures are left out: they fail quietly and harmlessly)
    if (t && t !== root && (t.tagName === "SCRIPT" || t.tagName === "LINK")) { keep("Could not load " + file(t.src || t.href), ""); return; }
    keep(e.message, file(e.filename) + ":" + (e.lineno || 0) + ":" + (e.colno || 0));
  }, true);
  root.addEventListener("unhandledrejection", function (e) {
    const r = e.reason;
    const line = r && r.stack ? String(r.stack).split("\n").filter(function (l) { return /\.js/.test(l); })[0] || "" : "";
    keep(r && r.message ? r.name + ": " + r.message : String(r), line.replace(/^\s*(at\s+)?/, "").replace(/https?:\/\/[^)\s]*\//g, ""));
  });
  root.CalErrors = {
    list: function () { try { return JSON.parse(root.localStorage.getItem(KEY) || "[]"); } catch (e) { return []; } },
    clear: function () { try { root.localStorage.removeItem(KEY); } catch (e) { /* nothing kept */ } },
    keep: keep,
  };
})(window);
