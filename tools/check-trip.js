/*
 * Txiki's trip. The daily goal is free, so the page it leads to must be free
 * too: retagging a stop's card out of A1 would put a lock behind a met goal.
 * This also holds the shape the map and the pages rely on, and the lines Txiki
 * says when he is tapped on Home: a free card each, and short enough to fit.
 *
 *   node tools/check-trip.js
 */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "src/App.jsx"), "utf8");
const raw = JSON.parse(fs.readFileSync(path.join(root, "vocabulary.json"), "utf8"));
const vocab = Array.isArray(raw) ? raw : raw.vocabulary;
const byId = new Map(vocab.map(w => [w.id, w]));
const problems = [];
const bad = (who, what) => problems.push(who + ": " + what);

const a = src.indexOf("\nvar TRIP=["), b = src.indexOf("\n];", a);
if (a < 0 || b < 0) { console.log("check-trip: could not find TRIP in src/App.jsx"); process.exit(1); }
const box = { TX: (en, es) => ({ en, es }) };
vm.runInNewContext(src.slice(a, b + 3), box);
const TRIP = box.TRIP;

if (TRIP.length !== 10) bad("trip", TRIP.length + " stops, and the pages say 10");
const seen = {}, cards = {};
for (const t of TRIP) {
  if (seen[t.name]) bad(t.name, "listed twice");
  seen[t.name] = 1;
  const w = byId.get(t.card);
  if (!w) bad(t.name, "no card " + t.card);
  else if (w.cefr !== "A1") bad(t.name, "card " + t.card + " is " + w.cefr + ", so a free learner would meet a lock");
  if (cards[t.card]) bad(t.name, "same card as " + cards[t.card]);
  cards[t.card] = t.name;
  for (const l of ["en", "es"]) {
    const x = t.text && t.text[l];
    if (!x) { bad(t.name, "no " + l + " text"); continue; }
    if (/[\u2013\u2014]/.test(x)) bad(t.name, l + " text has a dash");
    if (!/\.$/.test(x)) bad(t.name, l + " text does not end in a period");
  }
  for (const [k, w2, h] of [["map", 370, 262], ["txiki", 370, 196]])
    if (!(t[k][0] >= 0 && t[k][0] <= w2 && t[k][1] >= 0 && t[k][1] <= h)) bad(t.name, k + " is off the picture");
  if (/<script|on\w+=|https?:|href/i.test(t.art)) bad(t.name, "art holds more than shapes");
  if ((t.art.match(/<g\b/g) || []).length !== (t.art.match(/<\/g>/g) || []).length) bad(t.name, "art has an unclosed group");
}
const c = src.indexOf("\nvar TXIKI_TAPS=["), d = src.indexOf("\n", src.indexOf("\nvar TXIKI_TAP_ASLEEP=", c) + 1);
if (c < 0 || d < 0) bad("taps", "could not find TXIKI_TAPS in src/App.jsx");
else {
  vm.runInNewContext(src.slice(c, d), box);
  const once = {};
  for (const t of box.TXIKI_TAPS.concat(box.TXIKI_TAP_ASLEEP)) {
    const w = byId.get(t.id), who = "tap " + t.id;
    if (once[t.id]) bad(who, "listed twice");
    once[t.id] = 1;
    if (!w) { bad(who, "no such card"); continue; }
    if (t.sky && !t.sky.split(" ").every(k => ["day", "late", "night"].includes(k))) bad(who, "no such sky " + t.sky);
    if (t.prop && !src.includes('k==="' + t.prop + '"')) bad(who, "no drawing of " + t.prop);
    if (t.wear && !src.includes('wear==="' + t.wear + '"')) bad(who, "no drawing of " + t.wear);
    if (t.hat && !src.includes('hat==="' + t.hat + '"')) bad(who, "no drawing of " + t.hat);
    if (t.say && w.cefr === "A1") bad(who, "a free card should speak for itself, without say");
    if (w.cefr !== "A1" && !t.say) bad(who, "card is " + w.cefr + ", so a free learner would meet a lock");
    const say = t.say ? [t.say.basque, t.say.english, t.say.spanish] : t.word ? [w.basque + (t.mark || ""), w.english, w.spanish] : [w.example.basque, w.example.english, w.example.spanish];
    if (say[0].length > 20) bad(who, "\"" + say[0] + "\" is too long for his bubble");
    if (say[1].length > 34 || say[2].length > 34) bad(who, "the meaning is too long for his bubble");
  }
}
problems.forEach(p => console.log("  " + p));
console.log(problems.length ? "check-trip: " + problems.length + " problems" : "check-trip: clean. " + TRIP.length + " stops and " + (box.TXIKI_TAPS || []).length + " taps, with free cards except where a tap has its own line.");
process.exit(problems.length ? 1 : 0);
