#!/usr/bin/env node
/*
 * check-reviewed.js
 * -----------------
 * No changed teaching text ships unread.
 *
 * Some mistakes cannot be caught by a rule. A lesson said that at a cider
 * house "you eat standing up". The sentence is well formed and every word in
 * it is spelled right. It is wrong only against the card it was written from,
 * which says nothing of the kind. Four such details were found in one
 * re-read of the lessons, and each had shipped.
 *
 * What a tool can do is make the read impossible to skip. Every word card and
 * every lesson has a fingerprint of its text, kept in tools/reviewed.json with
 * the date it was last reviewed and by whom. Change the text and the
 * fingerprint stops matching, and this check fails until a review of the new
 * text is recorded. A lesson's fingerprint covers its cards too, because a
 * lesson can be made wrong by editing a card under it.
 *
 * The review itself is a second reader, given only the packet this tool
 * prints, who lists every claim the cards do not support. The tool cannot
 * know that the read was careful. It can know that it was recorded for this
 * exact text, and it prints who recorded it.
 *
 *   node tools/check-reviewed.js                   check (or: npm run check-reviewed)
 *   node tools/check-reviewed.js --packet <key>    print what the reviewer reads
 *   node tools/check-reviewed.js --record <key>… --by "<who>" [--note "<what was checked>"]
 *   node tools/check-reviewed.js --record-all-open --by "<who>" [--note "…"]
 *
 * A key is card:<id> or lesson:<id>, as the check prints them.
 *
 * Exit codes: 0 = everything reviewed as it stands, 1 = something is not.
 */

"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { readLessons, readLessonsEs } = require("./lessons");

const ROOT = path.resolve(__dirname, "..");
const VOCAB = path.join(ROOT, "vocabulary.json");
const APP = path.join(ROOT, "src/App.jsx");
const LEDGER = path.join(__dirname, "reviewed.json");

function die(msg) { console.error("check-reviewed: " + msg); process.exit(1); }
const sha = (v) => crypto.createHash("sha1").update(JSON.stringify(v)).digest("hex").slice(0, 10);

/* ------------------------------------------------------------ fingerprints */

function load() {
  const data = JSON.parse(fs.readFileSync(VOCAB, "utf8"));
  let lessons, es;
  try { lessons = readLessons(APP); es = (readLessonsEs(APP) || { lessons: {} }).lessons; }
  catch (e) { die("could not read the lessons from src/App.jsx: " + e.message); }
  const cards = new Map(data.vocabulary.map((w) => [w.id, w]));
  return { cards, lessons, es };
}

// Everything a learner reads on a card. Level and topic are left out: moving
// a card between levels changes no sentence.
const cardPrint = (w) => sha([w.basque, w.english, w.spanish, w.pronunciation, w.notes, w.notesEs, w.example]);

// A lesson's own text in both languages, and the cards it teaches.
function lessonPrint(l, es, cards) {
  const e = Object.assign({}, es || {});
  delete e.h;                       // the Spanish copy's own fingerprint of the English
  return sha([l.title, l.titleEu, l.blurb, l.intro, l.gtitle, l.gbody, l.tip, e,
    l.wordIds.map((id) => (cards.has(id) ? cardPrint(cards.get(id)) : "missing:" + id))]);
}

function current() {
  const { cards, lessons, es } = load();
  const now = new Map();
  for (const [id, w] of cards) now.set("card:" + id, cardPrint(w));
  for (const l of lessons) now.set("lesson:" + l.id, lessonPrint(l, es[l.id], cards));
  return { now, cards, lessons, es };
}

function readLedger() {
  if (!fs.existsSync(LEDGER)) return {};
  try { return JSON.parse(fs.readFileSync(LEDGER, "utf8")); }
  catch (e) { die("tools/reviewed.json is not valid JSON: " + e.message); }
}

// One entry per line, sorted, so a diff of the ledger shows exactly which
// items were reviewed in a commit.
function writeLedger(ledger) {
  const keys = Object.keys(ledger).sort();
  const lines = keys.map((k) => "  " + JSON.stringify(k) + ": " + JSON.stringify(ledger[k]));
  fs.writeFileSync(LEDGER, "{\n" + lines.join(",\n") + "\n}\n");
}

function status() {
  const { now } = current();
  const ledger = readLedger();
  const open = [];
  for (const [key, print] of now) {
    const e = ledger[key];
    if (!e) open.push({ key, why: "never reviewed" });
    else if (e[0] !== print) open.push({ key, why: "changed since the review of " + e[1] + " (" + e[2] + ")" });
  }
  const gone = Object.keys(ledger).filter((k) => !now.has(k));
  return { now, ledger, open, gone };
}

/* ----------------------------------------------------------------- packet */

function cardText(w) {
  return [
    "  " + w.basque + "  (" + w.id + ", " + w.cefr + ", " + w.topic + ")",
    "    English: " + w.english,
    "    Spanish: " + w.spanish,
    "    Pronunciation: " + w.pronunciation,
    "    Example: " + w.example.basque + " | " + w.example.english + " | " + w.example.spanish,
    "    Note (EN): " + w.notes,
    "    Note (ES): " + w.notesEs,
  ].join("\n");
}

function packet(key) {
  const { cards, lessons, es } = load();
  const out = [];
  if (key.startsWith("card:")) {
    const w = cards.get(key.slice(5));
    if (!w) die("no card with the id " + key.slice(5));
    out.push("REVIEW PACKET  " + key, "",
      "Read this card as a learner would, then as a checker. Report every problem; change nothing.",
      "  1. Does the English note say the same thing as the Spanish note?",
      "  2. Does every Basque form in the note exist, spelled this way? Look each one up",
      "     (Euskaltzaindia's dictionary, Elhuyar, the ETC corpus). Do not judge by eye.",
      "  3. Where the note builds the word from pieces, do the pieces give this spelling?",
      "     If a letter changes or drops, does the note say so?",
      "  4. Does the example sentence mean what its translations say?",
      "  5. Is any fact stated (history, custom, place, number) that you cannot confirm?",
      "", cardText(w), "",
      "Lessons that teach this card: " +
        (lessons.filter((l) => l.wordIds.includes(w.id)).map((l) => l.num + " " + l.title).join(", ") || "none"));
  } else if (key.startsWith("lesson:")) {
    const l = lessons.find((x) => x.id === key.slice(7));
    if (!l) die("no lesson with the id " + key.slice(7));
    const e = es[l.id] || {};
    out.push("REVIEW PACKET  " + key + "  (lesson " + l.num + ", " + l.title + ")", "",
      "The cards below are the source. The lesson text may say only what they say.",
      "List every claim in the lesson text that the cards do not support: a fact, a number,",
      "a day, a custom, a rule, a meaning, a spelling. Quote the lesson sentence and say what",
      "the card says instead, or that no card says it. Also list any place where the English",
      "and Spanish lesson text say different things. Report; change nothing.",
      "", "LESSON TEXT (English)",
      "  Title: " + l.title + "  /  " + l.titleEu,
      "  Blurb: " + l.blurb,
      "  Intro: " + l.intro,
      "  " + l.gtitle + ": " + l.gbody,
      "  Tip: " + JSON.stringify(l.tip),
      "", "LESSON TEXT (Spanish)",
      "  Title: " + (e.title || ""),
      "  Blurb: " + (e.blurb || ""),
      "  Intro: " + (e.intro || ""),
      // The Spanish lessons carry no paragraph of their own. Their tip says
      // what the English paragraph and tip say between them.
      "  " + (e.gtitle || "") + " (no paragraph in Spanish; the tip below stands for it)",
      "  Tip: " + JSON.stringify(e.tip || null),
      "", "CARDS THIS LESSON TEACHES");
    for (const id of l.wordIds) out.push(cards.has(id) ? cardText(cards.get(id)) : "  MISSING CARD: " + id);
    // A lesson also leans on words taught elsewhere ("you met urde in
    // basurdea"). Those cards are sources too, so the reader gets them.
    const text = [l.blurb, l.intro, l.gbody, JSON.stringify(l.tip || "")].join(" ").toLowerCase();
    const has = (form) => form.length >= 3 && new RegExp("(^|[^a-zñ])" + form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^a-zñ]|$)").test(text);
    const others = [];
    for (const [id, w] of cards) {
      if (l.wordIds.includes(id)) continue;
      const head = w.basque.toLowerCase().replace(/[?!¿¡]/g, "").trim();
      if (has(head) || (/a$/.test(head) && has(head.slice(0, -1)))) others.push(w);
    }
    if (others.length) {
      out.push("", "OTHER CARDS WHOSE WORD THE LESSON TEXT USES (taught elsewhere; also sources)");
      for (const w of others) out.push(cardText(w));
    }
  } else die("a key is card:<id> or lesson:<id>");
  console.log(out.join("\n"));
}

/* ------------------------------------------------------------------- main */

const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); return i === -1 ? null : (argv[i + 1] || ""); };

if (argv[0] === "--packet") {
  if (!argv[1]) die("--packet needs a key, such as card:hemendik or lesson:l1_greetings");
  packet(argv[1]);
  process.exit(0);
}

if (argv[0] === "--record" || argv[0] === "--record-all-open") {
  const by = flag("--by");
  if (!by) die('say who reviewed it: --by "<name>"');
  const note = flag("--note");
  const { now, ledger, open, gone } = status();
  let keys;
  if (argv[0] === "--record-all-open") keys = open.map((o) => o.key);
  else {
    keys = [];
    for (let i = 1; i < argv.length && !argv[i].startsWith("--"); i++) keys.push(argv[i]);
    if (!keys.length) die("--record needs at least one key");
    for (const k of keys) if (!now.has(k)) die("no such card or lesson: " + k);
  }
  const today = new Date().toISOString().slice(0, 10);
  for (const k of keys) ledger[k] = note ? [now.get(k), today, by, note] : [now.get(k), today, by];
  for (const k of gone) delete ledger[k];
  writeLedger(ledger);
  console.log("check-reviewed: recorded " + keys.length + " review" + (keys.length === 1 ? "" : "s") + " by " + by +
    (gone.length ? ", dropped " + gone.length + " entr" + (gone.length === 1 ? "y" : "ies") + " for text that no longer exists" : "") + ".");
  process.exit(0);
}

if (argv.length) die("unknown option " + argv[0] + ". See the top of tools/check-reviewed.js.");

const { now, open, gone } = status();
const cards = [...now.keys()].filter((k) => k.startsWith("card:")).length;
console.log("check-reviewed: " + cards + " cards and " + (now.size - cards) + " lessons, " +
  (now.size - open.length) + " reviewed as they stand, " + open.length + " not.");
if (gone.length) console.log("check-reviewed: " + gone.length + " ledger entr" + (gone.length === 1 ? "y is" : "ies are") +
  " for text that no longer exists (cleared at the next --record).");
if (!open.length) { console.log("check-reviewed: clean."); process.exit(0); }

console.error("\ncheck-reviewed: text that has not been reviewed as it now stands:");
for (const o of open.slice(0, 60)) console.error("  " + o.key + "   " + o.why);
if (open.length > 60) console.error("  … and " + (open.length - 60) + " more");
console.error("\nFor each: node tools/check-reviewed.js --packet <key>, have a second reader go through it,");
console.error('fix what they find, then: node tools/check-reviewed.js --record <key> --by "<who>"');
process.exit(1);
