#!/usr/bin/env node
/*
 * check-date.js
 * -------------
 * Checks the Basque dates that euDate in src/App.jsx writes for the clock
 * screen. They are built in code, so check-vocab never sees them.
 *
 *   1. The dates and numbers Euskaltzaindia prints come out exactly (Araua 203,
 *      2025, sections 4, 12, 13.2, and 15; Hiztegia, bat and hamar).
 *   2. The month and day names are the ones on the vocabulary cards, in
 *      Basque, English, and Spanish.
 *   3. Every day from 2000 to 2099 has the right shape, and the written and
 *      spoken endings agree.
 *   4. Every word passes Xuxen (hunspell).
 *
 *   node tools/check-date.js        (or: npm run check-date)
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const DICT = path.join(__dirname, ".eu-dict", "eu");
let failures = 0;
function bad(msg) { if (++failures <= 20) console.error("check-date: " + msg); }

const src = fs.readFileSync(path.join(ROOT, "src/App.jsx"), "utf8");
const from = src.indexOf("var EU_UNITS="), to = src.indexOf("var KALK_OP_WORD=");
if (from < 0 || to < from || src.slice(from, to).indexOf("function euDate(") < 0) {
  console.error("check-date: could not find euDate in src/App.jsx"); process.exit(1);
}
const api = new Function(src.slice(from, to) + "\nreturn {euDate,euYearWords,euKo,euArticle,euUnder100,EU_MONTHS,EU_WEEKDAYS,EN_MONTHS,ES_MONTHS,EN_WEEKDAYS,ES_WEEKDAYS};")();
const D = function (iso) { const p = iso.split("-").map(Number); return api.euDate(new Date(p[0], p[1] - 1, p[2])); };
const same = function (what, got, want, ref) { if (got !== want) bad(what + " gives \"" + got + "\", want \"" + want + "\" (" + ref + ")"); };

// 1. What the Academy prints.
const monthDay = function (r) { return r.parts[1].w + " " + r.parts[2].w; };
const spokenDay = function (r) { return r.spoken.split(", ")[0].split(" ").slice(-1)[0]; };
[["2024-03-07", "martxoaren 7a", "15.1"], ["2024-01-20", "urtarrilaren 20a", "15.3"], ["2024-03-08", "martxoaren 8a", "15.1"],
 ["2024-11-11", "azaroaren 11", "13.2, Azaroaren 11 karrika"], ["2024-08-31", "abuztuaren 31", "13.2, Abuztuaren 31 kalea"], ["2024-09-23", "irailaren 23a", "13.2, Irailaren 23a plaza"]
].forEach(function (c) { same(c[0], monthDay(D(c[0])), c[1], "A203 " + c[2]); });
// martxoaren 7a, osteguna is the Academy's own example, and true in 2024.
same("2024-03-07", D("2024-03-07").text, "2024ko martxoaren 7a, osteguna", "A203 15.1");
[["2025-10-31", "2025eko"], ["2024-03-07", "2024ko"], ["2003-10-23", "2003ko"]].forEach(function (c) { same(c[0] + " year", D(c[0]).parts[0].w, c[1], "A203"); });
same("1983", api.euKo(api.euYearWords(1983)), "mila bederatziehun eta laurogeita hiruko", "A203 15.2");
same("2003", api.euKo(api.euYearWords(2003)), "bi mila eta hiruko", "A203 footnote 46");
same("2025", api.euYearWords(2025), "bi mila eta hogeita bost", "A203 4");
same("1100", api.euYearWords(1100), "mila eta ehun", "A203 4");
same("1107", api.euYearWords(1107), "mila ehun eta zazpi", "A203 4");
same("7 said", spokenDay(D("2024-03-07")), "zazpia", "A203 15.2");
same("1 said", spokenDay(D("2025-07-01")), "bata", "Hiztegia, bat: uztailaren bata asteartea da aurten");
same("1 July 2025 weekday", D("2025-07-01").parts[3].w, "asteartea", "Hiztegia, bat");
same("11 said", spokenDay(D("2024-10-11")), "hamaika", "A203 12.1");
same("10 said", spokenDay(D("2024-10-10")), "hamarra", "Hiztegia, hamar: azaroaren hamarrean");
same("3 said", spokenDay(D("2024-10-03")), "hirua", "A203 12.2");
same("4 said", spokenDay(D("2024-10-04")), "laua", "A203 12.2");
// Meanings.
same("English", D("2026-12-29").en, "Tuesday, December 29, 2026", "calendar");
same("Spanish", D("2026-12-29").es, "martes, 29 de diciembre de 2026", "calendar");
[[1, "1st"], [2, "2nd"], [3, "3rd"], [4, "4th"], [11, "11th"], [12, "12th"], [13, "13th"], [21, "21st"], [22, "22nd"], [23, "23rd"], [30, "30th"], [31, "31st"]].forEach(function (c) {
  same("ordinal " + c[0], api.euDate(new Date(2026, 0, c[0])).parts[2].en, "the " + c[1], "English");
});

// 2. The cards.
const cards = JSON.parse(fs.readFileSync(path.join(ROOT, "vocabulary.json"), "utf8")).vocabulary;
[[api.EU_MONTHS, api.EN_MONTHS, api.ES_MONTHS, 12], [api.EU_WEEKDAYS, api.EN_WEEKDAYS, api.ES_WEEKDAYS, 7]].forEach(function (set) {
  if (set.some(function (x, i) { return i < 3 && x.length !== set[3]; })) bad("a list of names has the wrong length");
  set[0].forEach(function (eu, i) {
    const c = cards.filter(function (w) { return w.basque.toLowerCase() === eu; });
    if (c.length !== 1) return bad(eu + " has " + c.length + " cards");
    same(eu + " card English", c[0].english, set[1][i], "card");
    same(eu + " card Spanish", c[0].spanish.toLowerCase(), set[2][i], "card");
  });
});

// 3. Every day of the century.
const words = new Set(), seen = new Set();
let count = 0;
for (let t = new Date(2000, 0, 1); t.getFullYear() < 2100; t.setDate(t.getDate() + 1)) {
  const r = api.euDate(t), y = t.getFullYear(), d = t.getDate(), at = t.toDateString();
  count++;
  if (seen.has(r.text)) bad(at + " is written twice: " + r.text);
  seen.add(r.text);
  // The endings, worked out from the digits instead of the words.
  const n = y % 20, ko = y % 1000 === 0 ? "ko" : (n === 1 || n === 5 || n === 10 || n === 15) ? "eko" : "ko";
  const want = y + ko + " " + api.EU_MONTHS[t.getMonth()] + "ren " + d + (d === 11 || d === 31 ? "" : "a") + ", " + api.EU_WEEKDAYS[t.getDay()];
  same(at, r.text, want, "shape");
  if (r.parts.slice(0, 3).map(function (p) { return p.w; }).join(" ") + ", " + r.parts[3].w !== r.text) bad(at + " pieces do not add up");
  if (r.spoken.split(" ").indexOf(r.parts[1].w) < 0 || !r.spoken.endsWith(", " + r.parts[3].w)) bad(at + " spoken form: " + r.spoken);
  if (/undefined|NaN|\d/.test(r.spoken) || /undefined|NaN/.test(JSON.stringify(r))) bad(at + " has a hole: " + JSON.stringify(r));
  if (!r.spoken.split(" ")[0].match(/^bi$/) || !/ko$/.test(r.spoken.split(" " + r.parts[1].w)[0])) bad(at + " spoken year: " + r.spoken);
  r.spoken.replace(/,/g, "").split(" ").forEach(function (w) { words.add(w); });
}
["lehena"].forEach(function (w) { words.add(w); });

// 4. Xuxen.
if (!fs.existsSync(DICT + ".dic")) bad("tools/.eu-dict/ is missing. Run npm run check-vocab once to download it.");
else {
  const res = spawnSync("hunspell", ["-d", DICT, "-l"], { input: Array.from(words).join("\n"), encoding: "utf8" });
  if (res.error) bad("hunspell failed: " + res.error.message);
  (res.stdout || "").split("\n").filter(Boolean).forEach(function (w) { bad("Xuxen rejects \"" + w + "\""); });
}
if (failures) { console.error("check-date: " + failures + " problem(s)."); process.exit(1); }
console.log("check-date: clean. " + count + " days, the Academy's examples match, 19 cards agree, " + words.size + " distinct words accepted by Xuxen.");
