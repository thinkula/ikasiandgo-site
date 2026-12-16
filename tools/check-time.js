#!/usr/bin/env node
/*
 * check-time.js
 * -------------
 * Checks the Basque times that euTime in src/App.jsx writes out. The clock
 * builds every minute of the day in code, so none of it passes through
 * vocabulary.json and check-vocab never sees it.
 *
 * It checks five things:
 *   1. The readings Euskaltzaindia gives as examples come out exactly
 *      (Araua 35, Orduak nola esan, 1995; Araua 203 section 14.3, 2025).
 *   2. The time cards in vocabulary.json agree: each card's example sentence,
 *      without its verb, is what euTime says for that time.
 *   3. The shape holds for all 1,440 minutes: eta up to half past, gutxi
 *      after, the right period word, and no two minutes read the same.
 *   4. The alternative reading is plain minutes after the hour.
 *   5. Every word passes Xuxen (hunspell).
 *   6. The pieces the clock screen shows add up to the reading, each has
 *      an English and a Spanish meaning, and the English and Spanish
 *      renderings of sample times are right.
 *
 *   node tools/check-time.js        (or: npm run check-time)
 *
 * Needs hunspell and tools/.eu-dict/, the same as check-vocab.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const APP = path.join(ROOT, "src/App.jsx");
const VOCAB = path.join(ROOT, "www/vocabulary.json");
const DICT = path.join(__dirname, ".eu-dict", "eu");
let failures = 0;
function bad(msg) { failures++; console.error("check-time: " + msg); }

// Pull the helpers out of App.jsx and run them as they ship.
const src = fs.readFileSync(APP, "utf8");
const from = src.indexOf("var EU_UNITS=");
const to = src.indexOf("var KALK_OP_WORD=");
if (from < 0 || to < 0 || to < from || src.slice(from, to).indexOf("function euTime(") < 0) {
  console.error("check-time: could not find euNumber and euTime in src/App.jsx"); process.exit(1);
}
const api = new Function(src.slice(from, to) + "\nreturn {euTime:euTime,euTimePeriod:euTimePeriod,euTimeGloss:euTimeGloss,euTimeMeaning:euTimeMeaning,EU_HOUR_BARE:EU_HOUR_BARE};")();
const T = function (hhmm) { const p = hhmm.split(":"); return api.euTime(+p[0], +p[1]); };

// 1. Academy examples. Readings with "eta laurden" use the form A203 calls the
// most widespread; A35 and A203 also accept "hiru eta laurdenak".
const academy = [
  ["01:00", "goizeko ordu bata", "A203 14.3.2.1"],
  ["02:00", "goizeko ordu biak", "A203 14.3.2.1"],
  ["03:00", "goizeko hirurak", "A203 14.3.2.1"],
  ["04:00", "goizeko laurak", "A203 14.3.2.1"],
  ["05:00", "goizeko bostak", "A203 14.3.2.1"],
  ["11:00", "goizeko hamaikak", "A203 14.3.2.1"],
  ["12:00", "eguerdiko hamabiak", "A203 14.3.2.1"],
  ["13:00", "eguerdiko ordu bata", "A203 14.3.2.1"],
  ["14:00", "arratsaldeko ordu biak", "A203 14.3.2.1"],
  ["15:00", "arratsaldeko hirurak", "A203 14.3.2.1"],
  ["20:00", "arratsaldeko zortziak", "A203 14.3.2.1 (or gaueko)"],
  ["21:00", "gaueko bederatziak", "A203 14.3.2.1"],
  ["23:00", "gaueko hamaikak", "A203 14.3.2.1"],
  ["00:00", "gaueko hamabiak", "A203 14.3.2.1 (or gauerdiko)"],
  ["00:08", "gaueko hamabiak eta zortzi", "A203 14.3.2.2"],
  ["01:01", "goizeko ordu bata eta bat", "A203 14.3.2.2"],
  ["02:03", "goizeko ordu biak eta hiru", "A203 14.3.2.2"],
  ["03:05", "goizeko hirurak eta bost", "A203 14.3.2.2"],
  ["01:15", "goizeko ordu bata eta laurden", "A203 14.3.2.3"],
  ["02:15", "goizeko ordu biak eta laurden", "A203 14.3.2.3"],
  ["03:15", "goizeko hirurak eta laurden", "A203 14.3.2.3"],
  ["01:30", "goizeko ordu bat eta erdiak", "A35 decision 2, A203 14.3.2.4"],
  ["02:30", "goizeko ordu bi eta erdiak", "A35 decision 2, A203 14.3.2.4"],
  ["03:30", "goizeko hiru eta erdiak", "A35 decision 2, A203 14.3.2.4"],
  ["05:30", "goizeko bost eta erdiak", "A35 decision 2"],
  ["00:45", "goizeko ordu bata laurden gutxi", "A203 14.3.2.5"],
  ["01:45", "goizeko ordu biak laurden gutxi", "A203 14.3.2.5"],
  ["02:45", "goizeko hirurak laurden gutxi", "A203 14.3.2.5"],
  ["03:40", "goizeko laurak hogei gutxi", "A203 14.3.2.5"],
  ["04:50", "goizeko bostak hamar gutxi", "A203 14.3.2.5"],
  ["05:55", "goizeko seiak bost gutxi", "A203 14.3.2.5"],
  ["21:50", "gaueko hamarrak hamar gutxi", "A35 decision 4: hamarrak hamar gutxi"],
  ["15:05", "arratsaldeko hirurak eta bost", "A35 5c: arratsaldeko hirurak eta bostean"],
  ["15:15", "arratsaldeko hirurak eta laurden", "A35 5c"],
];
academy.forEach(function (c) {
  const got = T(c[0]).text;
  if (got !== c[1]) bad(c[0] + " gives \"" + got + "\", the academy has \"" + c[1] + "\" (" + c[2] + ")");
});
// The other ordinary readings A203 prints for the same times.
const academyAlt = [
  ["01:15", "goizeko ordu bata eta hamabost"], ["03:15", "goizeko hirurak eta hamabost"],
  ["01:30", "goizeko ordu bata eta hogeita hamar"], ["03:30", "goizeko hirurak eta hogeita hamar"],
  ["00:45", "gaueko hamabiak eta berrogeita bost"], ["01:45", "goizeko ordu bata eta berrogeita bost"],
  ["03:40", "goizeko hirurak eta berrogei"], ["04:50", "goizeko laurak eta berrogeita hamar"],
  ["05:55", "goizeko bostak eta berrogeita hamabost"],
];
academyAlt.forEach(function (c) {
  const got = T(c[0]).alt;
  if (got !== c[1]) bad(c[0] + " alternative gives \"" + got + "\", A203 has \"" + c[1] + "\"");
});

// The clock's quarter-past note quotes the other accepted form, the plural
// on laurden (A35 decision 2b, A203 14.3.2.3: ordu bat eta laurdenak, ordu
// bi eta laurdenak, hiru eta laurdenak, sei eta laurdenak).
[[1, "ordu bat eta laurdenak"], [2, "ordu bi eta laurdenak"], [3, "hiru eta laurdenak"], [6, "sei eta laurdenak"]].forEach(function (c) {
  const got = api.EU_HOUR_BARE[c[0] % 12] + " eta laurdenak";
  if (got !== c[1]) bad("quarter-past note gives \"" + got + "\", the academy has \"" + c[1] + "\"");
});

// 2. The time cards. Each example, without its verb, must be euTime's phrase.
const vocab = JSON.parse(fs.readFileSync(VOCAB, "utf8"));
const words = Array.isArray(vocab) ? vocab : (vocab.words || vocab.vocabulary || Object.values(vocab));
const byId = {}; words.forEach(function (w) { byId[w.id] = w; });
const cards = [["ordu_bat", 1, 0], ["ordu_biak", 2, 0], ["eta_laurdena", 1, 15], ["eta_erdia", 1, 30], ["laurden_gutxi", 2, 45]];
cards.forEach(function (c) {
  const w = byId[c[0]];
  if (!w || !w.example) { bad("card " + c[0] + " is missing or has no example"); return; }
  const said = w.example.basque.replace(/\s+(orain)?\.?$/, "").replace(/\s+(da|dira)(\s+orain)?\.?$/i, "").toLowerCase().replace(/\.$/, "");
  const want = api.euTime(c[1], c[2]).phrase;
  if (said !== want) bad("card " + c[0] + " says \"" + w.example.basque + "\" but euTime gives \"" + want + "\"");
});

// 3. All 1,440 minutes.
const seen = {};
let count = 0;
for (let h = 0; h < 24; h++) for (let m = 0; m < 60; m++) {
  const r = api.euTime(h, m);
  const at = String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
  count++;
  if (seen[r.text]) bad(at + " reads the same as " + seen[r.text] + ": \"" + r.text + "\"");
  seen[r.text] = at;
  if (r.text !== r.period + " " + r.phrase) bad(at + " text is not period + phrase");
  if (["goizeko", "eguerdiko", "arratsaldeko", "gaueko"].indexOf(r.period) < 0) bad(at + " has period \"" + r.period + "\"");
  if (m === 0 && / eta | gutxi/.test(r.phrase)) bad(at + " on the hour has minutes: " + r.phrase);
  if (m > 0 && m <= 30 && !/ eta /.test(r.phrase)) bad(at + " should count up with eta: " + r.phrase);
  if (m > 30 && !/ gutxi$/.test(r.phrase)) bad(at + " should count down with gutxi: " + r.phrase);
  if (m === 30 && !/ eta erdiak$/.test(r.phrase)) bad(at + " half past: " + r.phrase);
  if (m === 30 && /ak eta erdiak$/.test(r.phrase)) bad(at + " half past keeps the article on the hour: " + r.phrase);
  if (/\borduak\b|\bordu (hiru|lau|bost|sei|zazpi|zortzi|bederatzi|hamar|hamaika|hamabi)/.test(r.phrase)) bad(at + " uses ordu with three or more: " + r.phrase);
  // 4. The alternative.
  const wantsAlt = m === 15 || m >= 30;
  if (wantsAlt && !/ eta /.test(r.alt || "")) bad(at + " alternative should be minutes after the hour: " + r.alt);
  if (!wantsAlt && r.alt !== null) bad(at + " has an alternative it should not: " + r.alt);
}

// 6. Pieces, meanings, and renderings.
const kinds = { period: 1, hour: 1, hourBare: 1, and: 1, quarter: 1, half: 1, less: 1, min: 1 };
for (let h = 0; h < 24; h++) for (let m = 0; m < 60; m++) {
  const r = api.euTime(h, m);
  const at = String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
  if (r.parts.map(function (x) { return x.w; }).join(" ") !== r.text) bad(at + " pieces do not add up to \"" + r.text + "\"");
  r.parts.forEach(function (x) {
    if (!kinds[x.k]) bad(at + " piece \"" + x.w + "\" has kind " + x.k);
    [false, true].forEach(function (es) {
      const g = api.euTimeGloss(x, m === 0, es);
      if (typeof g !== "string" || !g || /undefined/.test(g)) bad(at + " piece \"" + x.w + "\" has no " + (es ? "Spanish" : "English") + " meaning");
    });
  });
  [false, true].forEach(function (es) {
    const mean = api.euTimeMeaning(h, m, es);
    if (typeof mean !== "string" || !mean || /undefined/.test(mean)) bad(at + " has no " + (es ? "Spanish" : "English") + " rendering");
  });
}
const renderings = [
  ["17:00", "five o'clock", "las cinco"], ["01:00", "one o'clock", "la una"], ["00:00", "twelve o'clock", "las doce"],
  ["17:15", "quarter past five", "las cinco y cuarto"], ["17:30", "half past five", "las cinco y media"],
  ["13:30", "half past one", "la una y media"], ["17:05", "five past five", "las cinco y cinco"],
  ["17:07", "seven minutes past five", "las cinco y siete"], ["17:01", "one minute past five", "las cinco y un minuto"],
  ["17:25", "twenty-five past five", "las cinco y veinticinco"], ["17:35", "twenty-five to six", "las seis menos veinticinco"],
  ["03:40", "twenty to four", "las cuatro menos veinte"], ["12:45", "quarter to one", "la una menos cuarto"],
  ["11:45", "quarter to twelve", "las doce menos cuarto"], ["23:59", "one minute to twelve", "las doce menos un minuto"],
  ["05:31", "twenty-nine minutes to six", "las seis menos veintinueve"],
];
renderings.forEach(function (c) {
  const p = c[0].split(":").map(Number);
  const en = api.euTimeMeaning(p[0], p[1], false), es = api.euTimeMeaning(p[0], p[1], true);
  if (en !== c[1]) bad(c[0] + " English gives \"" + en + "\", want \"" + c[1] + "\"");
  if (es !== c[2]) bad(c[0] + " Spanish gives \"" + es + "\", want \"" + c[2] + "\"");
});
// Each hour piece means the hour it names, in both languages.
[["17:40", 1, "six", "las seis"], ["13:00", 1, "one o'clock", "la una"], ["14:30", 1, "two", "dos"], ["21:50", 0, "of the night", "de la noche"]].forEach(function (c) {
  const p = c[0].split(":").map(Number), part = api.euTime(p[0], p[1]).parts[c[1]];
  const en = api.euTimeGloss(part, p[1] === 0, false), es = api.euTimeGloss(part, p[1] === 0, true);
  if (en !== c[2] || es !== c[3]) bad(c[0] + " piece \"" + part.w + "\" means \"" + en + "\" / \"" + es + "\", want \"" + c[2] + "\" / \"" + c[3] + "\"");
});

// 5. Xuxen.
const all = new Set();
Object.keys(seen).forEach(function (t) { t.split(" ").forEach(function (x) { all.add(x); }); });
for (let h = 0; h < 24; h++) for (let m = 1; m < 60; m++) { const a = api.euTime(h, m).alt; if (a) a.split(" ").forEach(function (x) { all.add(x); }); }
all.add("laurdenak");
if (!fs.existsSync(DICT + ".dic")) {
  bad("tools/.eu-dict/ is missing. Run npm run check-vocab once to download it.");
} else {
  const res = spawnSync("hunspell", ["-d", DICT, "-l"], { input: Array.from(all).join("\n"), encoding: "utf8" });
  if (res.error) bad("hunspell failed: " + res.error.message);
  (res.stdout || "").split("\n").filter(Boolean).forEach(function (w) { bad("Xuxen rejects \"" + w + "\""); });
}

if (failures) { console.error("check-time: " + failures + " problem(s)."); process.exit(1); }
console.log("check-time: clean. " + count + " minutes, " + academy.length + " academy readings and " +
  academyAlt.length + " alternatives match, " + cards.length + " cards agree, " + renderings.length + " English and Spanish renderings right, " + all.size + " distinct words accepted by Xuxen.");
