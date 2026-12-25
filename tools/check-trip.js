/*
 * Txiki's trip. The daily goal is free, so the page it leads to must be free
 * too: retagging a stop's card out of A1 would put a lock behind a met goal.
 * This also holds the shape the map and the pages rely on.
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
problems.forEach(p => console.log("  " + p));
console.log(problems.length ? "check-trip: " + problems.length + " problems" : "check-trip: clean. " + TRIP.length + " stops, all with free cards.");
process.exit(problems.length ? 1 : 0);
