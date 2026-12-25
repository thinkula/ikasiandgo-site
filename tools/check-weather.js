#!/usr/bin/env node
/*
 * check-weather.js
 * ----------------
 * Checks the Basque sentences in Eguraldia, the weather tool in src/App.jsx.
 * They live in code, so check-vocab never sees them.
 *
 *   1. All 36 plain sentences and all 42 with an amount (a little, a lot) match
 *      the lists below, each with its source.
 *   2. Every allowed pair joins the two halves with eta, the time word said once.
 *   3. Every piece has an English and a Spanish meaning.
 *   4. Clashes go both ways, and tapping never leaves none, three, or a clash.
 *   5. Practice deals ten good questions: nothing a Basque speaker still has to
 *      confirm, four different pictures with one right, and extra words that
 *      belong to no answer.
 *   6. Every word passes Xuxen (hunspell).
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
const from = src.indexOf("var WX_MAKES="), to = src.indexOf("function EguraldiaPractice(");
if (from < 0 || to < from) { console.error("check-weather: could not find WEATHER in src/App.jsx"); process.exit(1); }
const mix = (src.match(/^function shuffled\(.*$/m) || [""])[0];
const api = new Function(mix + "\n" + src.slice(from, to) + "\nreturn {W:WEATHER,A:WX_AMT,say:weatherSay,pick:weatherPick,held:WX_HELD,pool:wxPool,deal:wxDeal,options:wxOptions,tiles:wxTiles,judge:wxJudge,id:wxId,name:WX_NAME};")();

const confirmed = {
  sun: ["Eguzkitsu dago.", "Atzo eguzkitsu zegoen.", "Bihar eguzkia aterako da.", "eguzkitsu card, ETC 10; ETC 3; EH eguzkia atera, ETC 3 with bihar"],
  cloud: ["Hodeitsu dago.", "Atzo hodeitsu zegoen.", "Bihar hodeitsu egongo da.", "hodeitsu card, ETC 3; ETC 2; ETC 39"],
  rain: ["Euria ari du.", "Atzo euria egin zuen.", "Bihar euria egingo du.", "EH euria ari du mendian; EH iaz euri asko egin zuen, ETC 5 with atzo; ETC 4 with bihar"],
  drizzle: ["Zirimiria ari du.", "Atzo zirimiria egin zuen.", "Bihar zirimiria egingo du.", "ETC 5; ETC 3; ETC 1"],
  snow: ["Elurra ari du.", "Atzo elurra egin zuen.", "Bihar elurra egingo du.", "EH elurra ari izan; ELH atzo elurra mara-mara egin zuen, ETC 7; ETC 2 with bihar"],
  hail: ["Txingorra ari du.", "Atzo txingorra egin zuen.", "Bihar txingorra egingo du.", "EH and ELH txingorra ari du; EH txingorra egin du, ETC 2; ETC 2"],
  wind: ["Haizea dabil.", "Atzo haizea zebilen.", "Bihar haizea ibiliko da.", "EH kanpoan haizea dabil; ETC 57; ETC 26"],
  fog: ["Lainoa dago.", "Atzo lainoa zegoen.", "Bihar lainoa egongo da.", "ELH ibai aldera lainoa dago; ETC 20; ETC 8"],
  cold: ["Hotz egiten du.", "Atzo hotz egin zuen.", "Bihar hotz egingo du.", "EH hotz egin; ETC 13; EH astelehen goizean hotz egingo du"],
  hot: ["Bero egiten du.", "Atzo bero egin zuen.", "Bihar bero egingo du.", "EH bero egin; ETC 13; EH hego-haizea badabil, bero egingo du"],
  good: ["Eguraldi ona egiten du.", "Atzo eguraldi ona egin zuen.", "Bihar eguraldi ona egingo du.", "ETC 19; ETC 1 with atzo; ETC 1 with bihar"],
  bad: ["Eguraldi txarra egiten du.", "Atzo eguraldi txarra egin zuen.", "Bihar eguraldi txarra egingo du.", "txarra card, ETC 6; ETC 29; ETC 4"],
};
// How much. ETC hits run now, past, future without the time word. A 0 means the
// words are printed at another time and only the verb was changed, using a verb
// form confirmed above. Teacher question 16 asks about those.
const amounts = {
  "rain little": ["Euri pixka bat ari du.", "Atzo euri pixka bat egin zuen.", "Bihar euri pixka bat egingo du.", "ETC 1, 5, 2"],
  "rain lot": ["Euri asko ari du.", "Atzo euri asko egin zuen.", "Bihar euri asko egingo du.", "EH iaz euri asko egin zuen; ETC 1, 36, 2"],
  "snow little": ["Elur pixka bat ari du.", "Atzo elur pixka bat egin zuen.", "Bihar elur pixka bat egingo du.", "ETC 0, 1, 0"],
  "snow lot": ["Elur asko ari du.", "Atzo elur asko egin zuen.", "Bihar elur asko egingo du.", "ETC 1, 15, 0"],
  "wind little": ["Haize pixka bat dabil.", "Atzo haize pixka bat zebilen.", "Bihar haize pixka bat ibiliko da.", "ETC 3, 3, 1"],
  "wind lot": ["Haize handia dabil.", "Atzo haize handia zebilen.", "Bihar haize handia ibiliko da.", "ELH haize handia dabil; ETC 7, 18, 0"],
  "cold little": ["Hotz pixka bat egiten du.", "Atzo hotz pixka bat egin zuen.", "Bihar hotz pixka bat egingo du.", "ETC 2, 0, 0"],
  "cold lot": ["Hotz handia egiten du.", "Atzo hotz handia egin zuen.", "Bihar hotz handia egingo du.", "ETC 83, 17, 17"],
  "hot little": ["Bero pixka bat egiten du.", "Atzo bero pixka bat egin zuen.", "Bihar bero pixka bat egingo du.", "ETC 1, 0, 0"],
  "hot lot": ["Bero handia egiten du.", "Atzo bero handia egin zuen.", "Bihar bero handia egingo du.", "EH and ELH bero handia egiten; ETC 45, 38, 8"],
  "cloud lot": ["Oso hodeitsu dago.", "Atzo oso hodeitsu zegoen.", "Bihar oso hodeitsu egongo da.", "ETC 0, 0, 12"],
  "fog lot": ["Laino itxia dago.", "Atzo laino itxia zegoen.", "Bihar laino itxia egongo da.", "ETC 0, 3, 0; laino itxia 47"],
  "good lot": ["Oso eguraldi ona egiten du.", "Atzo oso eguraldi ona egin zuen.", "Bihar oso eguraldi ona egingo du.", "ETC 1, 5, 0"],
  "bad lot": ["Oso eguraldi txarra egiten du.", "Atzo oso eguraldi txarra egin zuen.", "Bihar oso eguraldi txarra egingo du.", "ETC 1, 13, 0"],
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
let withAmount = 0;
const have = [];
Object.keys(api.A).forEach(function (k) { Object.keys(api.A[k]).forEach(function (v) { have.push(k + " " + v); }); });
if (have.slice().sort().join() !== Object.keys(amounts).sort().join()) bad("the amounts are not the confirmed ones: " + have.join());
have.forEach(function (id) {
  const k = id.split(" ")[0], v = id.split(" ")[1], a = {}; a[k] = v;
  const w = api.W.find(function (x) { return x.k === k; });
  TIMES.forEach(function (t, i) {
    withAmount++;
    const want = (amounts[id] || [])[i], r = api.say([k], t, false, a), e = api.say([k], t, true, a);
    if (r.text !== want) bad(id + " " + t + " says \"" + r.text + "\", not the confirmed sentence");
    if (r.also) bad(id + " still shows the other way of saying the plain sentence");
    if (r.meaning === api.say([k], t, false).meaning || e.meaning === api.say([k], t, true).meaning) bad(id + " " + t + " means the same as the plain sentence");
    [r.meaning, e.meaning].concat(r.notes, e.notes).forEach(function (x) { if (!/^[A-ZÁÉÍÓÚ].*\.$/.test(x) || /undefined/.test(x)) bad("not a sentence: " + x); });
    r.parts.forEach(function (p) { if (p.length !== 3 || !p[0] || !p[1] || !p[2]) bad(id + " has a piece without a meaning"); });
    r.text.replace(/\./g, "").split(/\s+/).forEach(function (x) { words.add(x.toLowerCase()); });
    api.W.forEach(function (o) {
      if (o === w || w.clash.indexOf(o.k) >= 0) return;
      const b = low(confirmed[o.k][i]).replace(/^(atzo|bihar) /, "");
      const got = api.say([k, o.k], t, false, a).text;
      if (got !== want.replace(/\.$/, "") + " eta " + b + ".") bad("pair with an amount says \"" + got + "\"");
      if (/ y h?i/.test(api.say([o.k, k], t, true, a).meaning)) bad("Spanish needs e, not y: " + api.say([o.k, k], t, true, a).meaning);
    });
  });
});
let state = ["rain"];
for (let i = 0; i < 20000; i++) {
  state = api.pick(state, keys[(i * 7 + (i >> 3) * 3 + (i >> 7)) % keys.length]);
  if (state.length < 1 || state.length > 2) { bad("picking left " + state.length + " lit"); break; }
  if (state.length === 2 && api.W.find(function (x) { return x.k === state[0]; }).clash.indexOf(state[1]) >= 0) { bad("picking left a clash: " + state); break; }
}
// Practice. What is held back must be exactly the sentences with a 0 above, plus
// sun tomorrow (teacher question 15). Repeated verbs are teacher question 14.
const heldWant = { sun: ["fut"] };
Object.keys(amounts).forEach(function (id) {
  const n = amounts[id][3].match(/ETC (\d+), (\d+), (\d+)/).slice(1).map(Number);
  TIMES.forEach(function (t, i) { if (n[i] === 0) (heldWant[id] = heldWant[id] || []).push(t); });
});
function flat(o) { return Object.keys(o).sort().map(function (k) { return k + ":" + o[k].slice().sort().join("/"); }).join(" "); }
if (flat(api.held) !== flat(heldWant)) bad("practice holds back " + flat(api.held) + ", expected " + flat(heldWant));
const lastOf = function (k, t) { return api.W.find(function (w) { return w.k === k; })[t].p.slice(-1)[0][0]; };
function heldBack(q) {
  if (q.keys.length > 1 && lastOf(q.keys[0], q.when) === lastOf(q.keys[1], q.when)) return true;
  return q.keys.some(function (k) { return (heldWant[k + (q.amts[k] ? " " + q.amts[k] : "")] || []).indexOf(q.when) >= 0; });
}
const pool = api.pool(), dealt = {};
pool.forEach(function (q) { if (heldBack(q)) bad("practice can deal " + api.id(q)); });
if (Object.keys(api.name).sort().join() !== ["good", "bad"].concat(Object.keys(amounts)).sort().join()) bad("the picture names are not good, bad, and the 14 amounts");
let deals = 0;
for (; deals < 3000 && failures < 20; deals++) {
  const d = api.deal();
  if (d.length !== 10 || d.map(function (q) { return q.mode; }).join() !== "read,read,read,read,read,build,build,build,build,build") bad("a round is not five to read and five to build");
  if (new Set(d.map(api.id)).size !== 10) bad("a round asks the same thing twice");
  d.forEach(function (q) {
    dealt[q.mode + " " + api.id(q)] = 1;
    if (heldBack(q)) bad("practice dealt " + api.id(q));
    if (q.mode === "read") {
      const o = api.options(q), ids = o.map(api.id);
      if (o.length !== 4 || new Set(ids).size !== 4) bad(api.id(q) + " does not get four different pictures: " + ids.join(", "));
      if (ids.filter(function (x) { return x === api.id(q); }).length !== 1) bad(api.id(q) + " does not get one right picture");
      if (new Set(o.map(function (x) { return api.say(x.keys, x.when, false, x.amts).meaning; })).size !== 4) bad(api.id(q) + " has two pictures that mean the same");
      o.forEach(function (x) { if (x.keys.length > 1 && api.W.find(function (w) { return w.k === x.keys[0]; }).clash.indexOf(x.keys[1]) >= 0) bad("a picture clashes: " + api.id(x)); });
    } else {
      const k = api.tiles(q), text = api.say(q.keys, q.when, false, q.amts).text;
      if (k.extra.length !== (q.keys.length > 1 ? 1 : 2)) bad(text + " gets " + k.extra.length + " extra words");
      if (new Set(k.tiles).size !== k.tiles.length) bad(text + " has the same word on two tiles");
      if (api.judge(q, k.words) !== "right") bad(text + " is not accepted");
      if (k.words.length > 1 && q.keys.length === 1 && api.judge(q, k.words.slice().reverse()) !== "order") bad(text + " backwards is not caught as an order slip");
      if (api.judge(q, k.words.slice(0, -1).concat(k.extra[0])) !== "wrong") bad(text + " accepts " + k.extra[0]);
      if (q.keys.length > 1) {
        const other = api.say(q.keys.slice().reverse(), q.when, false, q.amts).parts.map(function (p) { return p[0]; });
        if (api.judge(q, other) !== "right") bad(text + " does not accept the halves the other way round");
      }
    }
  });
}
if (!fs.existsSync(DICT + ".dic")) bad("tools/.eu-dict/ is missing. Run npm run check-vocab once to download it.");
else {
  const res = spawnSync("hunspell", ["-d", DICT, "-l"], { input: Array.from(words).join("\n"), encoding: "utf8" });
  if (res.error) bad("hunspell failed: " + res.error.message);
  (res.stdout || "").split("\n").filter(Boolean).forEach(function (w) { bad("Xuxen rejects \"" + w + "\""); });
}
if (failures) { console.error("check-weather: " + failures + " problem(s)."); process.exit(1); }
console.log("check-weather: clean. " + singles + " plain sentences and " + withAmount + " with an amount match their lists, " + pairs + " pairs join right, " + Object.keys(dealt).length + " practice questions seen in " + deals + " rounds, " + words.size + " distinct words accepted by Xuxen.");
