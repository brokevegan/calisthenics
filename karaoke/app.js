"use strict";
{
const $ = id => document.getElementById(id);
const store = {
  get: (k, d = "") => { try { return localStorage.getItem("carkaraoke." + k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem("carkaraoke." + k, v); } catch {} },
  del: k => { try { localStorage.removeItem("carkaraoke." + k); } catch {} },
};
const say = t => { $("status").textContent = t; };
const REDIRECT = location.origin + location.pathname;
const SCOPES = "streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state playlist-read-private playlist-read-collaborative user-library-read";

/* ---------- Spotify sign-in (PKCE, so no client secret is involved) ---------- */
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = n => b64url(crypto.getRandomValues(new Uint8Array(n)));

async function login() {
  const id = $("cid").value.trim();
  if (!/^[0-9a-f]{32}$/i.test(id)) return say("That doesn't look like a Client ID. It should be 32 letters and numbers.");
  const verifier = random(64), state = random(16);
  store.set("client", id); store.set("verifier", verifier); store.set("state", state);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  location.assign("https://accounts.spotify.com/authorize?" + new URLSearchParams({
    client_id: id, response_type: "code", redirect_uri: REDIRECT, scope: SCOPES,
    code_challenge_method: "S256", code_challenge: b64url(hash), state }));
}

async function tokenRequest(fields) {
  const r = await fetch("https://accounts.spotify.com/api/token", { method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: store.get("client"), ...fields }) });
  if (!r.ok) throw Object.assign(new Error("Spotify sign-in failed (" + r.status + ")."), { status: r.status });
  const t = await r.json();
  store.set("access", t.access_token);
  store.set("expires", Date.now() + t.expires_in * 1000);
  if (t.refresh_token) store.set("refresh", t.refresh_token);
  return t.access_token;
}

let refreshing = null;
function token() {
  if (Number(store.get("expires", 0)) > Date.now() + 60000) return Promise.resolve(store.get("access"));
  refreshing ||= tokenRequest({ grant_type: "refresh_token", refresh_token: store.get("refresh") })
    .catch(e => { if (e.status === 400 || e.status === 401) signOut("Your Spotify sign-in expired. Sign in again."); throw e; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

async function finishLogin() {
  const p = new URLSearchParams(location.search);
  if (!p.has("code") && !p.has("error")) return;
  const expected = store.get("state"), verifier = store.get("verifier");
  store.del("state"); store.del("verifier");
  history.replaceState(null, "", location.pathname);
  if (p.has("error")) throw new Error("Spotify sign-in was cancelled.");
  if (!expected || p.get("state") !== expected) throw new Error("That sign-in link didn't start here. Try again.");
  await tokenRequest({ grant_type: "authorization_code", code: p.get("code"), redirect_uri: REDIRECT, code_verifier: verifier });
  store.set("scopes", SCOPES);
}

function signOut(message) {
  for (const k of ["access", "refresh", "expires", "scopes"]) store.del(k);
  player?.disconnect(); player = null; device = ""; keeper.pause();
  show(false); say(message || "Signed out.");
}

async function api(path, opts = {}) {
  const r = await fetch("https://api.spotify.com/v1" + path, { ...opts,
    headers: { Authorization: "Bearer " + await token(), "Content-Type": "application/json" } });
  if (r.ok) return r.status === 204 ? null : r.text().then(t => { try { return JSON.parse(t); } catch { return null; } });
  const why = await r.json().then(j => j.error?.message, () => "") || "no reason given";
  const help = { 403: " Check that the account has Premium and is added under User Management on Spotify's developer website.", 429: " Wait a minute and try again." }[r.status] || "";
  throw Object.assign(new Error("Spotify error " + r.status + ": " + why + "." + help), { status: r.status });
}

/* ---------- Lyrics ---------- */
const tidy = s => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();

function parseLrc(text) {
  const out = [];
  for (const row of text.split(/\r?\n/)) {
    const stamps = [...row.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    const words = tidy(row.replace(/\[[^\]]*\]/g, ""));
    for (const m of stamps) out.push({ t: Number(m[1]) * 60 + Number(m[2].replace(":", ".")), text: words || "..." });
  }
  return out.sort((a, b) => a.t - b.t);
}

function chunk(text, max) {
  const parts = [];
  for (const word of text.split(" ")) {
    const last = parts.length - 1;
    if (last >= 0 && (parts[last] + " " + word).length <= max) parts[last] += " " + word; else parts.push(word);
  }
  return parts;
}

// Splits long lines to fit the radio, sharing out the time each line is sung.
function fitLines(lines, max) {
  return lines.flatMap((l, i) => {
    const parts = chunk(l.text, max);
    if (parts.length === 1) return [l];
    const gap = (lines[i + 1]?.t ?? l.t + 6) - l.t, sung = Math.min(gap, Math.max(2, l.text.length * 0.12));
    let done = 0;
    return parts.map(text => { const t = l.t + sung * done / l.text.length; done += text.length + 1; return { t, text }; });
  });
}

async function findLyrics(track) {
  const artist = track.artists[0]?.name || "", secs = Math.round(track.duration_ms / 1000);
  const get = async (path, q) => { const r = await fetch("https://lrclib.net/api/" + path + "?" + new URLSearchParams(q)); return r.ok ? r.json() : null; };
  const exact = await get("get", { track_name: track.name, artist_name: artist, album_name: track.album?.name || "", duration: secs });
  if (exact?.syncedLyrics) return parseLrc(exact.syncedLyrics);
  const list = await get("search", { track_name: track.name.replace(/\s+[-(].*$/, ""), artist_name: artist }) || [];
  const best = list.filter(x => x.syncedLyrics && Math.abs(x.duration - secs) <= 3).sort((a, b) => Math.abs(a.duration - secs) - Math.abs(b.duration - secs))[0];
  return best ? parseLrc(best.syncedLyrics) : [];
}

/* ---------- Sending titles to the radio ---------- */
// A near-silent loop. iOS only shows a page's title while that page itself is playing something.
function quietLoop() {
  const rate = 8000, n = rate * 30, v = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, i % 2, true);
  return URL.createObjectURL(new Blob([v.buffer], { type: "audio/wav" }));
}
// Spotify plays from its own hidden frame, titled "Spotify Embedded Player", and iOS shows one title for the whole page.
// WebKit prefers the player laid out at 400x300 or more, so this one is that size, clipped to nothing so nobody sees it.
const keeper = document.createElement("audio");
Object.assign(keeper, { src: quietLoop(), loop: true, controls: true, tabIndex: -1 });
keeper.style.cssText = "display:block;width:640px;height:400px";
const holder = document.createElement("div");
holder.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";
holder.setAttribute("aria-hidden", "true"); holder.append(keeper); document.body.append(holder);
const ms = navigator.mediaSession;
const retake = () => { keeper.pause(); last = ""; return keeper.play().catch(() => {}); };

let slow = 0, pending = null, blocked = false, player = null, device = "", track = null, raw = [], lines = [], pos = 0, at = 0, paused = true, last = "", upcoming = [], resting = 0;
let mode = store.get("layout", "fill");
const now = () => pos + (paused ? 0 : (performance.now() - at) / 1000);

function current() {
  if (!track) return null;
  const artist = track.artists.map(a => a.name).join(", "), t = now() + Number($("early").value);
  let i = -1; while (i + 1 < lines.length && lines[i + 1].t <= t) i++;
  if (!lines.length) return { artist, title: track.name, album: track.album?.name || "" };
  const text = i < 0 ? track.name : lines[i].text, later = n => lines[i + n]?.text || "...";
  // The radio shows artist, title, album from top to bottom. When it puts its clock in the middle, it drops the album
  // and moves the title to the bottom. Filled in singing order, both layouts read correctly with the current line on top.
  return mode === "fill" ? { artist: text, title: later(1), album: later(2) } : { artist, title: text, album: track.name };
}

function tick() {
  const m = current(); if (!m) return;
  const key = [m.artist, m.title, m.album].join("|"); if (key === last) return;
  last = key; $("top").textContent = m.artist; $("middle").textContent = m.title; $("bottom").textContent = m.album;
  if (ms) ms.metadata = new MediaMetadata(m);
}

function onState(s) {
  if (!s) return;
  const t = s.track_window.current_track;
  const wasPaused = paused;
  pos = s.position / 1000; at = performance.now(); paused = s.paused; if (!paused) blocked = false;
  $("go").textContent = paused ? "Play" : "Pause";
  if (ms) ms.playbackState = paused ? "paused" : "playing";
  upcoming = s.track_window.next_tracks || [];
  $("upnext").textContent = upcoming[0] ? "Up next: " + upcoming[0].name + " · " + upcoming[0].artists.map(a => a.name).join(", ") : "";
  if (paused !== wasPaused) {
    // Spotify pauses for a moment between songs. Hold the radio's title through that instead of letting go of it.
    clearTimeout(resting);
    if (paused) resting = setTimeout(() => keeper.pause(), 3000); else keeper.play().catch(() => {});
  }
  if (t && t.id !== track?.id) newTrack(t);
  tick();
}

async function newTrack(t) {
  track = t; raw = lines = []; say("Finding lyrics for " + t.name + "...");
  let found = [], failed = false;
  try { found = await findLyrics({ ...t, duration_ms: t.duration_ms }); } catch { failed = true; }
  if (track !== t) return;
  raw = found; lines = fitLines(raw, Number($("fit").value));
  say(failed ? "Couldn't reach the lyrics service. The song will play without words." : raw.length ? "Lyrics found. If the words lag, raise \"Send words early by\"." : "No timed lyrics for this version. Try another version of the song.");
  tick();
}

/* ---------- Spotify player ---------- */
function loadPlayer() {
  if (window.Spotify) return makePlayer();
  window.onSpotifyWebPlaybackSDKReady = makePlayer;
  const s = document.createElement("script"); s.src = "https://sdk.scdn.co/spotify-player.js";
  s.onerror = () => say("Couldn't load Spotify's player. Check the connection and reload.");
  document.body.append(s);
}

function makePlayer() {
  if (!store.get("refresh")) return; // signed out while the player was loading
  player = new Spotify.Player({ name: "Car karaoke", volume: 1, enableMediaSession: false,
    getOAuthToken: cb => token().then(cb).catch(e => say(e.message)) });
  const on = (e, f) => player.addListener(e, f);
  on("ready", d => { device = d.device_id; $("go").textContent = lastList && !track ? "Play " + lastList.name : "Play"; say("Ready. Pick a playlist or search for a song.");
    clearTimeout(slow); if (pending) { const body = pending; pending = null; play(body); } });
  on("not_ready", () => { device = ""; say("Spotify's player went offline. Tap Start to reconnect."); $("go").textContent = "Start"; });
  on("player_state_changed", onState);
  on("autoplay_failed", () => { blocked = true; $("go").textContent = "Play"; say("The iPhone blocked autoplay. Tap Play."); });
  on("account_error", () => say("This needs Spotify Premium, and mobile-only plans don't count."));
  on("authentication_error", e => say("Spotify rejected the sign-in: " + e.message));
  on("initialization_error", e => say("Spotify's player can't run in this browser: " + e.message));
  on("playback_error", e => say("Playback problem: " + e.message));
  say("Tap Start.");
}

const stayAwake = () => navigator.wakeLock?.request("screen").catch(() => {});

// Everything that iOS only allows from a tap happens in here, before any waiting.
function start() {
  if (!player) { say("Spotify's player is still loading. Try again in a moment."); return false; }
  keeper.play().catch(() => {}); player.activateElement?.(); 
  stayAwake();
  if (!device) {
    clearTimeout(slow);
    slow = setTimeout(() => { if (player && !device) say("Spotify's player isn't answering. Reload the page and tap Start again. If it keeps happening, Spotify may not be letting this app play music."); }, 15000);
    say("Connecting..."); player.connect().then(ok => { if (!ok) say("Couldn't connect to Spotify."); }); }
  else if (blocked) { blocked = false; player.resume(); }
  else if (track) player.togglePlay();
  else if (lastList) playList(lastList.uri, lastList.total);
  else say("Pick a playlist or search for a song.");
}

function row(name, detail, tap) {
  const b = document.createElement("button"), s = document.createElement("span");
  s.textContent = detail; b.append(name, s); b.addEventListener("click", tap); return b;
}

async function search(e) {
  e.preventDefault(); const q = $("q").value.trim(); if (!q) return;
  const link = q.match(/(playlist|album|track)[/:]([A-Za-z0-9]{22})/);
  if (link) return play(link[1] === "track" ? { uris: ["spotify:track:" + link[2]] } : { context_uri: "spotify:" + link[1] + ":" + link[2] });
  if (/^https?:/.test(q)) return say("That link isn't a Spotify playlist, album or song.");
  say("Searching...");
  try {
    const items = (await api("/search?" + new URLSearchParams({ q, type: "track", limit: 10 })))?.tracks?.items || [];
    $("results").replaceChildren(...items.map(t => row(t.name, t.artists.map(a => a.name).join(", ") + " · " + t.album.name, () => pick(t))));
    say(items.length ? "Tap a song to play it." : "No songs found.");
  } catch (err) { say(err.message); }
}

// A searched song joins the list that's playing. With no list playing, it just plays.
async function pick(t) {
  if (!device || !upcoming.length) return play({ uris: [t.uri] });
  try {
    await api("/me/player/queue?" + new URLSearchParams({ uri: t.uri, device_id: device }), { method: "POST" });
    $("results").replaceChildren(); say(t.name + " plays next, then your list carries on.");
  } catch (err) { say(err.message); }
}

let shuffle = store.get("shuffle") === "on";
function paintShuffle() { $("shuffle").textContent = "Shuffle: " + (shuffle ? "on" : "off"); $("shuffle").setAttribute("aria-pressed", shuffle); }
async function sendShuffle() {
  for (let i = 0; i < 3; i++) { // Spotify can take a moment to notice that a new list has started
    try { return await api("/me/player/shuffle?" + new URLSearchParams({ state: shuffle, device_id: device }), { method: "PUT" }); }
    catch (err) { if (i === 2) say("Couldn't change shuffle. " + err.message); else await new Promise(r => setTimeout(r, 700)); }
  }
}
let lastList = null; // the playlist you used last: it goes to the top, and Play starts it
try { lastList = JSON.parse(store.get("list", "null")); } catch {}
function playList(uri, total, name) {
  if (name) { lastList = { uri, total, name }; store.set("list", JSON.stringify(lastList)); }
  const body = { context_uri: uri };
  if (shuffle && total > 1) body.offset = { position: Math.floor(Math.random() * total) }; // otherwise shuffle always opens with song one
  return play(body);
}
async function playLiked() {
  try {
    const uris = ((await api("/me/tracks?limit=50"))?.items || []).map(x => x.track?.uri || x.item?.uri).filter(Boolean);
    if (!uris.length) return say("No liked songs found.");
    return play({ uris, ...(shuffle && { offset: { position: Math.floor(Math.random() * uris.length) } }) });
  } catch (err) { say(err.message); }
}
async function loadLists() {
  const allowed = store.get("scopes") === SCOPES;
  $("relogin").hidden = allowed; if (!allowed) return;
  try {
    const items = [];
    for (let from = 0; from < 300; from += 50) {
      const page = (await api("/me/playlists?limit=50&offset=" + from))?.items || [];
      items.push(...page.filter(Boolean)); if (page.length < 50) break;
    }
    items.sort((a, b) => (b.uri === lastList?.uri) - (a.uri === lastList?.uri));
    $("lists").replaceChildren(row("Liked Songs", "Your latest 50", playLiked), ...items.map(p => {
      const total = (p.items || p.tracks)?.total;
      return row(p.name, total ? total + " songs" : "Playlist", () => playList(p.uri, total, p.name));
    }));
  } catch { $("lists").textContent = "Couldn't load your playlists. Paste a playlist link into the search box instead."; }
}

async function sendPlay(body) {
  const go = () => api("/me/player/play?device_id=" + encodeURIComponent(device), { method: "PUT", body: JSON.stringify(body) });
  try { return await go(); }
  catch (err) { // a player that has only just connected can be "not found" until it's made the active one
    if (err.status !== 404) throw err;
    await api("/me/player", { method: "PUT", body: JSON.stringify({ device_ids: [device], play: false }) }).catch(() => {});
    await new Promise(r => setTimeout(r, 1000)); return go();
  }
}

async function play(body) {
  if (!device) { // remember it, and play it as soon as Spotify is ready
    if (start() !== false) { pending = body; say("Connecting to Spotify. Your music starts in a moment."); }
    return;
  }
  keeper.play().catch(() => {}); player.activateElement?.();
  say("Starting...");
  try { await sendPlay(body); $("results").replaceChildren(); if (body.context_uri || body.uris.length > 1) await sendShuffle(); }
  catch (err) { say(err.message); }
}

/* ---------- Page ---------- */
function show(signedIn) { $("setup").hidden = signedIn; $("player").hidden = !signedIn; }
function paintMode() { for (const b of document.querySelectorAll("[data-mode]")) b.setAttribute("aria-pressed", b.dataset.mode === mode); }

$("uri").textContent = REDIRECT; $("cid").value = store.get("client");
$("early").value = store.get("early", "0.5"); $("fit").value = store.get("fit", "30");
const paint = () => { $("earlyOut").textContent = Number($("early").value).toFixed(1); $("fitOut").textContent = $("fit").value; };
paint(); paintMode();
$("early").addEventListener("input", () => { store.set("early", $("early").value); paint(); tick(); });
$("fit").addEventListener("input", () => { store.set("fit", $("fit").value); lines = fitLines(raw, Number($("fit").value)); paint(); tick(); });
for (const b of document.querySelectorAll("[data-mode]")) b.addEventListener("click", () => { mode = b.dataset.mode; store.set("layout", mode); paintMode(); tick(); });
$("login").addEventListener("click", login); $("go").addEventListener("click", start); $("find").addEventListener("submit", search);
$("retake").addEventListener("click", () => { retake().then(tick); say("Sent the title again."); });
$("next").addEventListener("click", () => device && player.nextTrack());
$("back").addEventListener("click", () => device && player.previousTrack());
$("relogin").addEventListener("click", login); paintShuffle();
$("shuffle").addEventListener("click", () => { shuffle = !shuffle; store.set("shuffle", shuffle ? "on" : "off"); paintShuffle(); if (device && track) sendShuffle(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && !paused) stayAwake(); });
$("logout").addEventListener("click", () => signOut());
if (ms) for (const [a, f] of [["play", () => player?.resume()], ["pause", () => player?.pause()], ["nexttrack", () => player?.nextTrack()], ["previoustrack", () => player?.previousTrack()]]) try { ms.setActionHandler(a, f); } catch {}
setInterval(tick, 100);
setInterval(() => { if (player && device && !paused) player.getCurrentState().then(onState).catch(() => {}); }, 2000);

(async () => {
  let problem = "";
  try { await finishLogin(); } catch (e) { problem = e.message; }
  const signedIn = !!store.get("refresh"); show(signedIn);
  if (signedIn) { loadPlayer(); loadLists(); }
  if (problem) say(problem);
})();
}
