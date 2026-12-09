#!/usr/bin/env node
/*
 * check-numbers.js
 * ----------------
 * Checks the Basque numbers that Kalkulagailua writes out. The game builds
 * every number from 0 to 1,000 in code (euNumber in src/App.jsx), so none of
 * them pass through vocabulary.json and check-vocab never sees them.
 *
 * It checks four things:
 *   1. Forms confirmed in the Euskaltzaindia dictionary come out exactly.
 *   2. All 1,001 numbers are different from one another.
 *   3. Every word in them, and the operator words, pass Xuxen (hunspell).
 *   4. Ten thousand dealt sums per level stay inside the rules: the answer is
 *      in the level's range, every number shown is 0 to 1,000, the sum is
 *      right, and the four answer cards are four different numbers.
 *
 *   node tools/check-numbers.js        (or: npm run check-numbers)
 *
 * Needs hunspell and tools/.eu-dict/, the same as check-vocab. Run
 * check-vocab once first if the dictionary has not been downloaded.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const APP = path.join(ROOT, "src/App.jsx");
const DICT = path.join(__dirname, ".eu-dict", "eu");
let failures = 0;
function bad(msg) { failures++; console.error("check-numbers: " + msg); }

// Pull the game's plain helpers out of App.jsx and run them as they ship.
const src = fs.readFileSync(APP, "utf8");
const from = src.indexOf("var EU_UNITS=");
const to = src.indexOf("function KalkulagailuaScreen(");
if (from < 0 || to < 0 || to < from) { console.error("check-numbers: could not find the number helpers in src/App.jsx"); process.exit(1); }
const helpers = src.slice(from, to);
const shuffledSrc = (src.match(/function shuffled\(arr\)\{[^\n]*\}/) || [])[0];
if (!shuffledSrc) { console.error("check-numbers: could not find shuffled() in src/App.jsx"); process.exit(1); }
const api = new Function(shuffledSrc + "\n" + helpers +
  "\nreturn {euNumber:euNumber,KALK_LEVELS:KALK_LEVELS,KALK_OP_WORD:KALK_OP_WORD,kalkMakeSum:kalkMakeSum,kalkDistractors:kalkDistractors,kalkParts:kalkParts,KALK_INTRO:KALK_INTRO,kalkConfusions:kalkConfusions};")();

// 1. Forms confirmed in the academy dictionary (entries and their examples).
const known = {
  0: "zero", 1: "bat", 10: "hamar", 11: "hamaika", 15: "hamabost", 16: "hamasei",
  17: "hamazazpi", 18: "hemezortzi", 19: "hemeretzi", 20: "hogei", 21: "hogeita bat",
  30: "hogeita hamar", 39: "hogeita hemeretzi", 40: "berrogei", 50: "berrogeita hamar",
  58: "berrogeita hemezortzi", 56: "berrogeita hamasei", 60: "hirurogei",
  70: "hirurogeita hamar", 80: "laurogei", 90: "laurogeita hamar",
  99: "laurogeita hemeretzi", 100: "ehun", 200: "berrehun", 300: "hirurehun",
  365: "hirurehun eta hirurogeita bost", 400: "laurehun", 500: "bostehun",
  600: "seiehun", 700: "zazpiehun", 800: "zortziehun", 900: "bederatziehun",
  905: "bederatziehun eta bost", 1000: "mila",
};
Object.keys(known).forEach(function (k) {
  const got = api.euNumber(+k);
  if (got !== known[k]) bad(k + " came out as \"" + got + "\", expected \"" + known[k] + "\"");
});

// 2. All different.
const seen = {};
for (let n = 0; n <= 1000; n++) {
  const w = api.euNumber(n);
  if (!w || /undefined|  /.test(w)) bad(n + " came out as \"" + w + "\"");
  if (seen[w] !== undefined) bad(n + " and " + seen[w] + " both came out as \"" + w + "\"");
  seen[w] = n;
}

// 2b. The breakdown shown after a wrong answer adds up, and its pieces appear
// in order inside the written number (the twenty with its -ta, the hundreds
// before eta).
for (let n = 0; n <= 1000; n++) {
  const parts = api.kalkParts(n);
  if (!parts.length) continue;
  const sum = parts.reduce(function (t, p) { return t + p.v; }, 0);
  if (sum !== n) bad(n + " breaks down to " + sum);
  let rest = api.euNumber(n), ok = true;
  parts.forEach(function (p) { const i = rest.indexOf(p.w); if (i < 0) ok = false; else rest = rest.slice(i + p.w.length); });
  if (!ok) bad(n + " (" + api.euNumber(n) + ") does not contain its parts " + parts.map(function (p) { return p.w; }).join(", "));
}
if (api.kalkParts(72).map(function (p) { return p.w; }).join(",") !== "hirurogei,hamabi") bad("72 should break down to hirurogei and hamabi");

// 2c. The Basque quoted in the level intros matches the generator.
const introText = Object.keys(api.KALK_INTRO).map(function (k) { return api.KALK_INTRO[k].lines.join(" "); }).join(" ");
[[50, "berrogeita hamar"], [99, "laurogeita hemeretzi"], [365, "hirurehun eta hirurogeita bost"], [900, "bederatziehun"], [40, "Berrogei"], [60, "Hirurogei"], [80, "Laurogei"]].forEach(function (x) {
  if (api.euNumber(x[0]).toLowerCase() !== x[1].toLowerCase()) bad("intro writes " + x[0] + " as " + x[1] + " but the game says " + api.euNumber(x[0]));
  if (introText.indexOf(x[1]) < 0) bad("intro no longer mentions " + x[1] + "; update this check");
});

// 2d. The Spanish beside each level and intro keeps up with the English. It is
// the same field with Es on the end, and it has to quote the same Basque.
api.KALK_LEVELS.forEach(function (lv) {
  if (!lv.subEs) bad("level " + lv.key + " has no subEs");
});
Object.keys(api.KALK_INTRO).forEach(function (k) {
  const it = api.KALK_INTRO[k];
  if (!it.titleEs) bad("intro " + k + " has no titleEs");
  if (!Array.isArray(it.linesEs) || it.linesEs.length !== it.lines.length) { bad("intro " + k + " needs one Spanish line for each English line"); return; }
  it.lines.forEach(function (en, i) {
    // Every Basque number word the English line quotes, found by asking the
    // generator, has to be in the Spanish line too.
    for (let n = 0; n <= 1000; n++) {
      const w = api.euNumber(n);
      if (w.length < 4) continue;
      const re = new RegExp("(^|[^a-z])" + w + "([^a-z]|$)", "i");
      if (re.test(en) && !re.test(it.linesEs[i])) bad("intro " + k + " line " + (i + 1) + ": the Spanish does not mention " + w);
    }
  });
});

// 3. Xuxen.
const words = new Set();
Object.keys(seen).forEach(function (w) { w.split(" ").forEach(function (t) { words.add(t); }); });
Object.values(api.KALK_OP_WORD).forEach(function (w) { words.add(w); });
words.add("berdin");
if (!fs.existsSync(DICT + ".dic")) {
  bad("tools/.eu-dict/ is missing. Run npm run check-vocab once to download it.");
} else {
  const res = spawnSync("hunspell", ["-d", DICT, "-l"], { input: Array.from(words).join("\n"), encoding: "utf8" });
  if (res.error) bad("hunspell failed: " + res.error.message);
  const rejected = (res.stdout || "").split("\n").filter(Boolean);
  rejected.forEach(function (w) { bad("Xuxen rejects \"" + w + "\""); });
}

// 4. Dealt sums.
const calc = { "+": (a, b) => a + b, "−": (a, b) => a - b, "×": (a, b) => a * b, "÷": (a, b) => a / b };
api.KALK_LEVELS.forEach(function (lv) {
  const ops = {}, quarters = [0, 0, 0, 0];
  for (let i = 0; i < 10000; i++) {
    const s = api.kalkMakeSum(lv);
    ops[s.op] = (ops[s.op] || 0) + 1;
    const tag = lv.key + " " + s.a + " " + s.op + " " + s.b + " = " + s.c;
    if (calc[s.op](s.a, s.b) !== s.c) { bad(tag + " is wrong"); continue; }
    if (s.c < lv.min || s.c > lv.max) bad(tag + " answer is outside " + lv.label);
    if ((s.c - lv.min) % lv.step !== 0) bad(tag + " answer is not a step of " + lv.step);
    // No sum shows a number above the level's highest answer, so no teen,
    // twenties number, or hundred appears before the intro that teaches it.
    [s.a, s.b, s.c].forEach(function (n) { if (!Number.isInteger(n) || n < 0 || n > lv.max) bad(tag + " shows " + n); });
    // Zero comes up only as an answer (5 − 5), never added (0 + 8).
    if (s.op === "+" && (s.a === 0 || s.b === 0)) bad(tag + " adds zero");
    const span = lv.max - lv.min + lv.step;
    quarters[Math.min(3, Math.floor((s.c - lv.min) * 4 / span))]++;
    const d = api.kalkDistractors(s.c, lv);
    const all = [s.c].concat(d);
    if (d.length !== 3) bad(tag + " got " + d.length + " wrong answers");
    if (new Set(all).size !== all.length) bad(tag + " has repeated cards " + all.join(","));
    all.forEach(function (n) { if (!Number.isInteger(n) || n < 0 || n > 1000) bad(tag + " card " + n); });
  }
  lv.ops.forEach(function (op) { if (!ops[op]) bad(lv.key + " never dealt " + op); });
  // Answers spread across the level. Built operation first, level 3 put 46%
  // of its answers in its lowest quarter, and its 60s to 90s came up less.
  // No quarter may take more than 1.6 times its share.
  quarters.forEach(function (n, i) { if (n / 10000 > 0.4) bad(lv.key + " quarter " + (i + 1) + " of the answers has " + Math.round(n / 100) + "% of the sums"); });
  // A missed number comes back as the answer: every answer in the range must
  // be reachable as a fixed answer, with a correct sum.
  for (let c = lv.min; c <= lv.max; c += lv.step) {
    for (let r = 0; r < 20; r++) {
      const s = api.kalkMakeSum(lv, c);
      const tag = lv.key + " fixed " + c + ": " + s.a + " " + s.op + " " + s.b;
      if (s.c !== c) { bad(tag + " gave answer " + s.c); break; }
      if (calc[s.op](s.a, s.b) !== c) { bad(tag + " is wrong"); break; }
      if ([s.a, s.b].some(function (n) { return !Number.isInteger(n) || n < 0 || n > lv.max; })) { bad(tag + " shows a number out of range"); break; }
      if (s.op === "+" && (s.a === 0 || s.b === 0)) { bad(tag + " adds zero"); break; }
    }
  }
  // The planned slips appear among the wrong answers.
  let withSlip = 0, slips = 0;
  for (let c = lv.min; c <= lv.max; c += lv.step) {
    const cf = api.kalkConfusions(c).filter(function (x) { return x !== c && x >= 0 && x <= 1000 && x % lv.step === 0; });
    if (!cf.length) continue;
    slips++;
    const d = api.kalkDistractors(c, lv);
    if (cf.some(function (x) { return d.indexOf(x) !== -1; })) withSlip++;
  }
  if (slips && withSlip !== slips) bad(lv.key + ": planned slips missing for " + (slips - withSlip) + " answers");
  console.log("check-numbers: " + lv.key + " (" + lv.label + ") dealt " +
    lv.ops.map(function (op) { return op + " " + (ops[op] || 0); }).join(", ") +
    "; answers by quarter " + quarters.map(function (n) { return Math.round(n / 100) + "%"; }).join(" "));
});

if (failures) { console.error("check-numbers: " + failures + " problem(s)."); process.exit(1); }
console.log("check-numbers: clean. 1,001 numbers, " + words.size + " distinct words, all accepted by Xuxen.");
