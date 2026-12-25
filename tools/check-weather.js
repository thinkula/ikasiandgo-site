#!/usr/bin/env node
/*
 * check-weather.js
 * ----------------
 * Checks the Basque sentences in Eguraldia, the weather tool in src/App.jsx.
 * They live in code, so check-vocab never sees them.
 *
 *   1. All 30 single sentences match the list below, each with its source.
 *   2. Every allowed pair joins the two halves with eta, the time word said once.
 *   3. Every piece has an English and a Spanish meaning.
 *   4. Clashes go both ways, and tapping never leaves none, three, or a clash.
 *   5. Every word passes Xuxen (hunspell).
 *
 *   node tools/check-weather.js        (or: npm run check-weather)
 *
 * Sources: EH = Euskaltzaindiaren Hiztegia, ELH = Elhuyar, ETC = the UPV/EHU
 * corpus with the number of side-by-side hits, read on 2026-12-24.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const DICT = path.join(__dirname, ".eu-dict", "eu");
let failures = 0;
function bad(m) { failures++; console.error("check-weather: " + m); }

const src = fs.readFileSync(path.join(__dirname, "../src/App.jsx"), "utf8");
const from = src.indexOf("var WX_MAKES="), to = src.indexOf("function EguraldiaScreen(");
if (from < 0 || to < from) { console.error("check-weather: could not find WEATHER in src/App.jsx"); process.exit(1); }
const api = new Function(src.slice(from, to) + "\nreturn {W:WEATHER,say:weatherSay,pick:weatherPick};")();

const confirmed = {
  sun: ["Eguzkitsu dago.", "Atzo eguzkitsu zegoen.", "Bihar eguzkia aterako da.", "eguzkitsu card, ETC 10; ETC 3; EH eguzkia atera, ETC 3 with bihar"],
  cloud: ["Hodeitsu dago.", "Atzo hodeitsu zegoen.", "Bihar hodeitsu egongo da.", "hodeitsu card, ETC 3; ETC 2; ETC 39"],
  rain: ["Euria ari du.", "Atzo euria egin zuen.", "Bihar euria egingo du.", "EH euria ari du mendian; EH iaz euri asko egin zuen, ETC 5 with atzo; ETC 4 with bihar"],
  snow: ["Elurra ari du.", "Atzo elurra egin zuen.", "Bihar elurra egingo du.", "EH elurra ari izan; ELH atzo elurra mara-mara egin zuen, ETC 7; ETC 2 with bihar"],
  wind: ["Haizea dabil.", "Atzo haizea zebilen.", "Bihar haizea ibiliko da.", "EH kanpoan haizea dabil; ETC 57; ETC 26"],
  fog: ["Lainoa dago.", "Atzo lainoa zegoen.", "Bihar lainoa egongo da.", "ELH ibai aldera lainoa dago; ETC 20; ETC 8"],
  cold: ["Hotz egiten du.", "Atzo hotz egin zuen.", "Bihar hotz egingo du.", "EH hotz egin; ETC 13; EH astelehen goizean hotz egingo du"],
  hot: ["Bero egiten du.", "Atzo bero egin zuen.", "Bihar bero egingo du.", "EH bero egin; ETC 13; EH hego-haizea badabil, bero egingo du"],
  good: ["Eguraldi ona egiten du.", "Atzo eguraldi ona egin zuen.", "Bihar eguraldi ona egingo du.", "ETC 19; ETC 1 with atzo; ETC 1 with bihar"],
  bad: ["Eguraldi txarra egiten du.", "Atzo eguraldi txarra egin zuen.", "Bihar eguraldi txarra egingo du.", "txarra card, ETC 6; ETC 29; ETC 4"],
};
const also = { cold: "Hotz dago.", hot: "Bero dago.", good: "Eguraldi ona dago." }; // EH hotz egon, EH bero egon, ETC 33
const TIMES = ["now", "past", "fut"], words = new Set(), keys = api.W.map(function (w) { return w.k; });
if (keys.join() !== Object.keys(confirmed).join()) bad("the kinds of weather are not the confirmed ones: " + keys.join());
function low(x) { return x.charAt(0).toLowerCase() + x.slice(1).replace(/\.$/, ""); }
let singles = 0, pairs = 0;
api.W.forEach(function (w) {
  TIMES.forEach(function (t, i) {
    const r = api.say([w.k], t, false), e = api.say([w.k], t, true); singles++;
    if (r.text !== (confirmed[w.k] || [])[i]) bad(w.k + " " + t + " says \"" + r.text + "\", not the confirmed sentence");
    if ((r.also || undefined) !== (t === "now" ? also[w.k] : undefined)) bad(w.k + " " + t + " also said: " + r.also);
    [r.meaning, e.meaning].concat(r.notes, e.notes).forEach(function (x) { if (!/^[A-ZÁÉÍÓÚ].*\.$/.test(x)) bad("not a sentence: " + x); });
    r.parts.forEach(function (p) { if (p.length !== 3 || !p[0] || !p[1] || !p[2]) bad(w.k + " " + t + " has a piece without a meaning"); });
    (r.text + " " + (r.also || "")).replace(/\./g, "").split(/\s+/).filter(Boolean).forEach(function (x) { words.add(x.toLowerCase()); });
  });
  w.clash.forEach(function (c) {
    const o = api.W.find(function (x) { return x.k === c; });
    if (!o || o.clash.indexOf(w.k) < 0) bad(w.k + " clashes with " + c + " but not the other way");
  });
  api.W.forEach(function (v) {
    if (v === w || w.clash.indexOf(v.k) >= 0) return;
    TIMES.forEach(function (t, i) {
      pairs++;
      const b = low(confirmed[v.k][i]).replace(/^(atzo|bihar) /, ""), want = confirmed[w.k][i].replace(/\.$/, "") + " eta " + b + ".";
      const got = api.say([w.k, v.k], t, false).text;
      if (got !== want) bad("pair says \"" + got + "\", expected \"" + want + "\"");
      if (/ y h?i/.test(api.say([w.k, v.k], t, true).meaning)) bad("Spanish needs e, not y: " + api.say([w.k, v.k], t, true).meaning);
    });
  });
});
words.add("eta");
let state = ["rain"];
for (let i = 0; i < 20000; i++) {
  state = api.pick(state, keys[(i * 7 + (i >> 3) * 3 + (i >> 7)) % keys.length]);
  if (state.length < 1 || state.length > 2) { bad("picking left " + state.length + " lit"); break; }
  if (state.length === 2 && api.W.find(function (x) { return x.k === state[0]; }).clash.indexOf(state[1]) >= 0) { bad("picking left a clash: " + state); break; }
}
if (!fs.existsSync(DICT + ".dic")) bad("tools/.eu-dict/ is missing. Run npm run check-vocab once to download it.");
else {
  const res = spawnSync("hunspell", ["-d", DICT, "-l"], { input: Array.from(words).join("\n"), encoding: "utf8" });
  if (res.error) bad("hunspell failed: " + res.error.message);
  (res.stdout || "").split("\n").filter(Boolean).forEach(function (w) { bad("Xuxen rejects \"" + w + "\""); });
}
if (failures) { console.error("check-weather: " + failures + " problem(s)."); process.exit(1); }
console.log("check-weather: clean. " + singles + " sentences match their sources, " + pairs + " pairs join right, " + words.size + " distinct words accepted by Xuxen.");
