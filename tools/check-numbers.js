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
  "\nreturn {euNumber:euNumber,KALK_LEVELS:KALK_LEVELS,KALK_OP_WORD:KALK_OP_WORD,kalkMakeSum:kalkMakeSum,kalkDistractors:kalkDistractors};")();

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
  const ops = {};
  for (let i = 0; i < 10000; i++) {
    const s = api.kalkMakeSum(lv);
    ops[s.op] = (ops[s.op] || 0) + 1;
    const tag = lv.key + " " + s.a + " " + s.op + " " + s.b + " = " + s.c;
    if (calc[s.op](s.a, s.b) !== s.c) { bad(tag + " is wrong"); continue; }
    if (s.c < lv.min || s.c > lv.max) bad(tag + " answer is outside " + lv.label);
    if ((s.c - lv.min) % lv.step !== 0) bad(tag + " answer is not a step of " + lv.step);
    [s.a, s.b, s.c].forEach(function (n) { if (!Number.isInteger(n) || n < 0 || n > 1000) bad(tag + " shows " + n); });
    const d = api.kalkDistractors(s.c, lv);
    const all = [s.c].concat(d);
    if (d.length !== 3) bad(tag + " got " + d.length + " wrong answers");
    if (new Set(all).size !== all.length) bad(tag + " has repeated cards " + all.join(","));
    all.forEach(function (n) { if (!Number.isInteger(n) || n < 0 || n > 1000) bad(tag + " card " + n); });
  }
  lv.ops.forEach(function (op) { if (!ops[op]) bad(lv.key + " never dealt " + op); });
  console.log("check-numbers: " + lv.key + " (" + lv.label + ") dealt " +
    lv.ops.map(function (op) { return op + " " + (ops[op] || 0); }).join(", "));
});

if (failures) { console.error("check-numbers: " + failures + " problem(s)."); process.exit(1); }
console.log("check-numbers: clean. 1,001 numbers, " + words.size + " distinct words, all accepted by Xuxen.");
