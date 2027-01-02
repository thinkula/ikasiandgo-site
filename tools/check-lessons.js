#!/usr/bin/env node
/*
 * check-lessons.js
 * ----------------
 * Checks the guided lesson path in src/App.jsx against vocabulary.json.
 *
 * The lessons are the one part of the app with no other gate on them. Words go
 * through Xuxen (check-vocab) and the build goes through preflight, but a
 * lesson can promise a word it never teaches, explain a rule for a word that
 * is not in its own quiz, or tell the learner they have already met something
 * they have not, and nothing notices.
 *
 * Every check here exists because that exact thing was found in a real lesson:
 *
 *   - Counting Past Twenty said "you met hogei in the early numbers lesson".
 *     hogei is taught by Telling Time, and the counting lesson stops at ten.
 *   - Food and Drink laid out all six meal words, nouns and verbs, and four of
 *     them were taught by no lesson at all.
 *   - Getting Around built its whole question pattern on non dago, which was
 *     glossed in two different lessons and quizzed in neither.
 *   - Telling Time's note wrote "ordu bat da" while the word card for that
 *     same phrase read "Ordu bata da".
 *
 * The distinction that matters: a note may point FORWARD to a word that a
 * later lesson teaches, which is ordinary scaffolding. What it may not do is
 * gloss a word that no lesson ever teaches, or claim the learner has already
 * met one they could not have.
 *
 *   node tools/check-lessons.js        (or: npm run check-lessons)
 *
 * Accepted exceptions live in tools/lesson-allowlist.txt, one id per line.
 * Exit codes: 0 = clean, 1 = failures.
 */

"use strict";
const fs = require("fs");
const path = require("path");
const { readLessons, readChapters, readLessonsEs, lessonHash } = require("./lessons");

const ROOT = path.resolve(__dirname, "..");
const APP = path.join(ROOT, "src/App.jsx");
const VOCAB = path.join(ROOT, "vocabulary.json");
const ALLOWLIST = path.join(__dirname, "lesson-allowlist.txt");

let fails = 0, warns = 0;
const ok = (m, d) => console.log("  ✓ " + m + (d ? "  " + d : ""));
const warn = (m, d) => { warns++; console.log("  ! " + m + (d ? "  " + d : "")); };
const fail = (m, d) => { fails++; console.log("  ✗ " + m + (d ? "  " + d : "")); };

// "<lesson id>:<word id>" exempts that word in that lesson; a bare "<word id>"
// exempts it everywhere. Keyed on the lesson id, not its number, because the
// numbers move: resequencing the path by level silently invalidated every
// number-keyed entry the first time it was tried.
const allow = fs.existsSync(ALLOWLIST)
  ? new Set(fs.readFileSync(ALLOWLIST, "utf8").split("\n")
      .map(l => l.replace(/#.*/, "").trim()).filter(Boolean))
  : new Set();
const allowed = (id, wid) => allow.has(wid) || allow.has(id + ":" + wid);

/* ------------------------------------------------------------------ parsing */

const vocabData = JSON.parse(fs.readFileSync(VOCAB, "utf8"));
const vocab = vocabData.vocabulary;
const byId = new Map(vocab.map(w => [w.id, w]));

let lessons, chapters, spanish;
try {
  lessons = readLessons(APP);
  chapters = readChapters(APP);
  spanish = readLessonsEs(APP);
} catch (e) {
  console.error("check-lessons: " + e.message);
  process.exit(1);
}

const taughtBy = new Map();
for (const l of lessons) for (const w of l.wordIds) {
  if (!taughtBy.has(w)) taughtBy.set(w, []);
  taughtBy.get(w).push(l);
}

console.log("check-lessons: " + lessons.length + " lessons, " + vocab.length + " words");

/* --------------------------------------------------- the path's own skeleton */

console.log("\ncheck-lessons: the path");
{
  const nums = lessons.map(l => l.num);
  const want = Array.from({ length: lessons.length }, (_, k) => k + 1);
  if (String(nums) !== String(want)) fail("lesson numbers are not 1.." + lessons.length, String(nums));
  else ok("lesson numbers run 1.." + lessons.length + " with no gaps");

  const ids = lessons.map(l => l.id);
  const dupIds = ids.filter((x, k) => ids.indexOf(x) !== k);
  if (dupIds.length) fail("duplicate lesson ids", dupIds.join(", "));
  else ok("lesson ids unique");

  const empty = lessons.filter(l => !l.wordIds.length);
  if (empty.length) fail("lesson teaches nothing", empty.map(l => l.num + " " + l.title).join(", "));
  else ok("every lesson teaches at least one word");

  // The lesson list renders chapter by chapter, so a lesson whose num falls in
  // no CHAPTERS range draws no card at all and one in two ranges draws two.
  // Both arrays have been rewritten by hand several times; nothing checked that
  // they still agreed.
  const cover = new Map();
  for (const c of chapters) {
    for (let n = c.from; n <= c.to; n++) {
      if (!cover.has(n)) cover.set(n, []);
      cover.get(n).push(c.n + " " + c.name);
    }
  }
  const missing = lessons.filter(l => !cover.has(l.num));
  const twice = lessons.filter(l => (cover.get(l.num) || []).length > 1);
  const emptyCh = chapters.filter(c => !lessons.some(l => l.num >= c.from && l.num <= c.to));
  if (missing.length) {
    fail("lesson is in no chapter, so it never renders",
      missing.map(l => l.num + " " + l.title).join(", "));
  } else if (twice.length) {
    fail("lesson is in two chapters, so it renders twice",
      twice.map(l => l.num + " " + l.title + " [" + cover.get(l.num).join(" | ") + "]").join(", "));
  } else if (emptyCh.length) {
    fail("chapter contains no lessons", emptyCh.map(c => c.n + " " + c.name).join(", "));
  } else {
    ok("every lesson sits in exactly one of the " + chapters.length + " chapters");
  }
}

// The lesson list folds its chapters under four levels (PATH_LEVELS). It draws
// level by level, so a chapter in no level never appears and one in two levels
// appears twice, taking its lessons with it.
{
  const src = fs.readFileSync(APP, "utf8");
  const m = src.match(/\nvar PATH_LEVELS=\[([^\n]*)\];/);
  if (!m) {
    fail("PATH_LEVELS not found", "the lesson list has no levels to fold under");
  } else {
    const levels = [...m[1].matchAll(/\{lv:"(\w+)",from:(\d+),to:(\d+)\}/g)]
      .map(x => ({ lv: x[1], from: +x[2], to: +x[3] }));
    const bad = chapters.filter(c => levels.filter(l => c.n >= l.from && c.n <= l.to).length !== 1);
    if (!levels.length) fail("PATH_LEVELS parsed to zero levels", m[1]);
    else if (bad.length) {
      fail("chapter is not in exactly one level, so the folded list draws it wrong",
        bad.map(c => c.n + " " + c.name).join(", "));
    } else ok("every chapter sits in exactly one of the " + levels.length + " levels");
  }
}

/* ------------------------------------------------- word lists vs vocabulary */

console.log("\ncheck-lessons: word lists");
{
  let broken = [];
  for (const l of lessons) for (const w of l.wordIds) {
    if (!byId.has(w)) broken.push("L" + l.num + " " + w);
  }
  if (broken.length) fail("teaches a word that is not in vocabulary.json", broken.join(", "));
  else ok("every taught word exists in vocabulary.json");

  // The free words are the whole A1 level. A free lesson that teaches anything
  // above it shows a locked word to someone who cannot open it.
  let leaks = [];
  for (const l of lessons) {
    if (l.pro) continue;
    for (const w of l.wordIds) {
      const v = byId.get(w);
      if (v && v.cefr !== "A1") leaks.push("L" + l.num + " " + w + " (" + v.cefr + ")");
    }
  }
  if (leaks.length) fail("free lesson teaches words outside the free tier", leaks.join(", "));
  else ok("no free lesson teaches a paid word");

  // The other direction. Since 1.18 the free lessons are the first 22 and no
  // others, by choice, so many Pro lessons teach only A1 words. The pro flag is
  // written by hand, so moving a lesson across that line has to change it too.
  const FREE_LESSONS = 22;
  const wrongFlag = lessons.filter(l => !!l.pro !== (l.num > FREE_LESSONS));
  if (wrongFlag.length) fail("free lessons are not exactly the first " + FREE_LESSONS,
    wrongFlag.map(l => "L" + l.num + " " + l.title + " (" + l.id + ")").join(", "));
  else ok("free lessons", "the first " + FREE_LESSONS + ", and no others");

  const dups = [...taughtBy].filter(([, ls]) => ls.length > 1);
  if (dups.length) {
    ok("words taught by more than one lesson", dups.length + " (allowed; reinforcement)");
    for (const [w, ls] of dups) {
      console.log("      " + w + ": " + ls.map(l => l.num + " " + l.title).join(", "));
    }
  } else ok("no word taught twice");
}

/* ------------------------------- prose that teaches what the quiz cannot reach */

console.log("\ncheck-lessons: what the prose promises");
{
  // Longest forms first so a phrase wins over the words inside it.
  const forms = vocab
    .map(w => [w.basque.replace(/[?!.…]+$/, "").trim().toLowerCase(), w.id])
    .filter(([f]) => f.length >= 3)
    .sort((a, b) => b[0].length - a[0].length);

  const sameForm = new Map();
  for (const [f, id] of forms) { if (!sameForm.has(f)) sameForm.set(f, []); sameForm.get(f).push(id); }

  const CLAIMS_PRIOR = /\byou (?:met|already know|have met|learned|saw)\b|\bremember (?:from|that)\b|\bearlier lesson\b|\bfirst \w+ lesson\b/i;

  let unreachable = [], falseClaims = [], unglossed = [];

  for (const l of lessons) {
    const prose = [l.blurb, l.intro, l.gtitle, l.gbody, l.tipText].filter(Boolean).join("  ");
    if (!prose) continue;
    let left = prose.toLowerCase();

    for (const [form, wid] of forms) {
      const re = new RegExp("\\b" + form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b");
      if (!re.test(left)) continue;
      left = left.replace(new RegExp(re.source, "g"), " ");
      // Two cards can share a headword (herrialdea and errialdea are both
      // "Herrialdea"). The form is taught if either card is.
      const twins = sameForm.get(form) || [wid];
      if (twins.some(t => l.wordIds.includes(t))) continue;
      if (twins.some(t => allowed(l.id, t))) continue;

      const where = twins.flatMap(t => taughtBy.get(t) || []).sort((a, b) => a.num - b.num);
      if (where.some(t => t.num < l.num)) continue;   // legitimate callback

      // Does the prose gloss it? A parenthetical, or an "X is/means Y" right
      // after the form, is the lesson teaching the word rather than naming it.
      // Check every mention, not just the first: a note often names the word in
      // its heading and glosses it a sentence later. Match on word boundaries,
      // or a longer word containing the form moves the position being read.
      let glossed = false;
      const scan = new RegExp("\\b" + form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "g");
      for (let mm; (mm = scan.exec(prose.toLowerCase())) !== null; ) {
        const after = prose.slice(mm.index + form.length, mm.index + form.length + 40);
        if (/^\s*\(/.test(after) || /^\s+(?:is|means)\b/.test(after)) { glossed = true; break; }
      }

      if (!where.length) {
        (glossed ? unreachable : unglossed).push("L" + l.num + " " + l.title + ": " + form + " (" + wid + ")");
      }
      // glossed + taught later is ordinary scaffolding, so nothing to say.

      const sentence = (prose.match(new RegExp("[^.]*\\b" + form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b[^.]*\\.", "i")) || [""])[0];
      if (CLAIMS_PRIOR.test(sentence)) {
        falseClaims.push("L" + l.num + " " + l.title + ": " + form +
          (where.length ? " is taught later, in L" + where[0].num + " " + where[0].title
                        : " is taught by no lesson") + "\n        “" + sentence.trim() + "”");
      }
    }
  }

  // The word-level test above only fires when the word is taught later or
  // never, so it is blind to the original bug: Counting Past Twenty said "you
  // met hogei in the early numbers lesson" while hogei was taught by Telling
  // Time. An earlier lesson did teach it, so the test passed, and the counting
  // lesson it actually named stops at ten. Verified: restoring that exact
  // sentence still reported clean.
  //
  // There is no way to check which lesson a sentence means. So the rule is
  // simply that a claim about prior knowledge may not point at a lesson, by
  // the word "lesson" or by another lesson's title. Say where the learner met
  // the thing instead ("from the clock"), which cannot go stale when the path
  // is resequenced, as it has been twice.
  const titles = lessons.map(l => l.title).filter(t => t.length > 6);
  let namedClaims = [];
  for (const l of lessons) {
    const prose = [l.blurb, l.intro, l.gtitle, l.gbody, l.tipText].filter(Boolean).join("  ");
    for (const sentence of prose.split(/(?<=\.)\s+/)) {
      if (!CLAIMS_PRIOR.test(sentence)) continue;
      const other = titles.find(t => t !== l.title && sentence.includes(t));
      if (/\blessons?\b/i.test(sentence) || other) {
        namedClaims.push("L" + l.num + " " + l.title + ": points at " +
          (other ? "the lesson \"" + other + "\"" : "a lesson") +
          "\n        “" + sentence.trim() + "”");
      }
    }
  }

  if (falseClaims.length) fail("tells the learner they have met a word they have not",
    "\n      " + falseClaims.join("\n      "));
  else ok("no lesson claims knowledge the learner cannot have");

  if (namedClaims.length) fail("a claim about prior knowledge names a lesson",
    "\n      " + namedClaims.join("\n      "));
  else ok("no claim about prior knowledge points at another lesson");

  if (unreachable.length) fail("glosses a word no lesson ever teaches",
    "\n      " + unreachable.join("\n      "));
  else ok("every word the prose glosses is taught somewhere");

  if (unglossed.length) warn("mentions a word no lesson teaches",
    "\n      " + unglossed.join("\n      "));
  else ok("no lesson mentions an untaught word in passing");
}

/* --------------------------------------- a note's Basque vs the word card */

// Telling Time's note wrote "ordu bat da (it is one o'clock)" while the card
// for that phrase read "Ordu bata da". Both look right in isolation; only
// holding them side by side shows the lesson teaching a form the app does not
// use. Found by hand, so here it is mechanically.
//
// The signal is a parenthetical gloss: when a note writes "<basque> (<english>)"
// and some card carries that English, the Basque in the note should be that
// card's headword. Two things stop this from being noise. A note citing a bare
// root is normal, because the card carries the article and the article can
// double a consonant (haur -> haurra), so a card form that is the cited form
// plus at most two letters is fine. And a gloss often fits a different word
// entirely (a note says "ongi (well)" while the card for "well" is Ondo), so
// only a near miss counts: one edit, or two once the phrase is long enough that
// two unrelated words are unlikely to land that close.
console.log("\ncheck-lessons: notes against the word cards");
{
  const norm = s => String(s).toLowerCase().replace(/[.!?,;:]+$/, "").replace(/\s+/g, " ").trim();
  const byGloss = new Map();
  for (const w of vocab) {
    for (const part of String(w.english).split("/")) {
      const g = norm(part);
      if (!g) continue;
      if (!byGloss.has(g)) byGloss.set(g, []);
      byGloss.get(g).push(w);
    }
  }
  const lev = (a, b) => {
    let prev = [...Array(b.length + 1).keys()];
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[b.length];
  };
  const GLOSSED = /([A-Za-zÀ-ÿñÑ][A-Za-zÀ-ÿñÑ'’-]*(?:\s+[A-Za-zÀ-ÿñÑ][A-Za-zÀ-ÿñÑ'’-]*){0,4})\s*\(([^)]{2,40})\)/g;

  let wrong = [];
  for (const l of lessons) {
    const prose = [l.intro, l.gtitle, l.gbody, l.tipText].filter(Boolean).join("  ");
    for (const m of prose.matchAll(GLOSSED)) {
      const cards = byGloss.get(norm(m[2]));
      if (!cards) continue;
      const words = norm(m[1]).split(" ");
      const suffixes = [];
      for (let k = 1; k <= Math.min(5, words.length); k++) suffixes.push(words.slice(-k).join(" "));
      const forms = cards.map(c => norm(c.basque));
      if (suffixes.some(s => forms.some(f => f === s || (f.startsWith(s) && f.length - s.length <= 2)))) continue;
      let best = null;
      for (const s of suffixes) {
        if (s.length < 4) continue;
        for (const f of forms) {
          const d = lev(s, f), limit = s.length >= 8 ? 2 : 1;
          if (d <= limit && (best === null || d < best.d)) best = { d, s, card: cards[0] };
        }
      }
      if (best) {
        wrong.push("L" + l.num + " " + l.title + ": the note writes “" + best.s +
          " (" + m[2] + ")” but the card " + best.card.id + " reads “" +
          best.card.basque + "”");
      }
    }
  }
  if (wrong.length) fail("a note spells a word differently from its card", "\n      " + wrong.join("\n      "));
  else ok("every glossed phrase matches the card it glosses");
}

/* ------------------------------------------------------------- house style */

// The listing and the lessons are written in US English, and the copy uses no
// em dashes. Both have been fixed by hand twice: once in the 1.5 spelling pass
// (practise, realise, recognise) and again after 47 lessons were written in one
// go and let through labour, theatre, grey, apologising, travelling, memorise
// and neighbour. A rule nobody checks is a rule that drifts.
console.log("\ncheck-lessons: house style");
{
  const BRITISH = [
    [/\btravell(?:ed|ing|er)\b/i, "traveled / traveling / traveler"],
    [/\bcancell(?:ed|ing)\b/i, "canceled / canceling"],
    [/\bmemoris\w*\b/i, "memorize"], [/\bapologis\w*\b/i, "apologize"],
    [/\brecognis\w*\b/i, "recognize"], [/\borganis\w*\b/i, "organize"],
    [/\bpractis\w*\b/i, "practice"], [/\brealis\w*\b/i, "realize"],
    [/\bneighbour\w*\b/i, "neighbor"], [/\blabour\w*\b/i, "labor"],
    [/\bcolour\w*\b/i, "color"], [/\bfavour\w*\b/i, "favor"],
    [/\bhonour\w*\b/i, "honor"], [/\bharbour\w*\b/i, "harbor"],
    [/\btheatre\b/i, "theater"], [/\bcentre\b/i, "center"],
    [/\bgrey\b/i, "gray"], [/\bwhilst\b/i, "while"], [/\bamongst\b/i, "among"],
    [/\blearnt\b/i, "learned"], [/\bspelt\b/i, "spelled"],
  ];
  // Every piece of English the app ships, not just the lesson prose. The word
  // notes are by far the larger body and were carrying memorising and
  // favourably the whole time this read only the 97 lessons.
  const english = [];
  for (const l of lessons) {
    const w = "L" + l.num + " " + l.title;
    english.push([w, "title", l.title], [w, "blurb", l.blurb], [w, "intro", l.intro],
                 [w, "note", l.gtitle + " " + l.gbody + " " + l.tipText]);
  }
  for (const v of vocab) {
    english.push([v.id, "english", v.english], [v.id, "notes", v.notes || ""],
                 [v.id, "example", v.example && v.example.english]);
  }
  for (const st of vocabData.stories || []) {
    english.push([st.id, "story-intro", st.intro || ""], [st.id, "story-title", st.titleEn || ""]);
    for (const line of st.lines || []) english.push([st.id, "story-line", line.tr || ""]);
  }

  let style = [];
  for (const [where, field, text] of english) {
    if (!text) continue;
    for (const [re, want] of BRITISH) {
      const hit = re.exec(text);
      if (hit) style.push(where + " (" + field + "): " + hit[0] + "  ->  " + want);
    }
    if (/—/.test(text)) style.push(where + " (" + field + "): em dash");
  }
  if (style.length) fail("not US English, or uses an em dash", "\n      " + style.join("\n      "));
  else ok("US spelling throughout, no em dashes");
}

/* ------------------------------------------------------------------- Spanish */

// The Spanish lessons are a second copy of every lesson, kept beside the
// English one, and a second copy drifts. Nothing in the app would notice a
// Spanish tip with a row missing, a Basque word retyped with a slip in it, or
// an English lesson rewritten while its Spanish still says the old thing. The
// app would just show it. So the Spanish has to match the English row for row
// and Basque cell for Basque cell, and it carries a fingerprint of the English
// it was written from.
console.log("\ncheck-lessons: Spanish");
if (!spanish) {
  warn("the app has no Spanish lessons");
} else {
  const probs = [];
  const texts = [];                      // [where, Spanish text, English text]
  const ids = new Set(lessons.map(l => l.id));
  for (const id of Object.keys(spanish.lessons)) {
    if (!ids.has(id)) probs.push(id + ": Spanish for a lesson that does not exist");
  }
  for (const l of lessons) {
    const e = spanish.lessons[l.id];
    if (!e) { probs.push(l.id + ": no Spanish"); continue; }
    const want = lessonHash(l);
    if (e.h !== want) {
      probs.push(l.id + ": the English changed after the Spanish was written. " +
                 "Bring the Spanish up to date, then set h to \"" + want + "\"");
    }
    for (const [k, en] of [["title", l.title], ["blurb", l.blurb], ["intro", l.intro], ["gtitle", l.gtitle]]) {
      if (typeof e[k] !== "string" || !e[k].trim()) probs.push(l.id + ": Spanish " + k + " is empty");
      else texts.push([l.id + " " + k, e[k], en]);
    }
    // A box with no English twin (see LESSON_ES in the app). There is nothing
    // to compare it with, so it has to be well formed and follow the house
    // style, and that is all.
    if (e.sound !== undefined) {
      const s = e.sound, at = l.id + " sound";
      if (!s || typeof s.title !== "string" || !s.title.trim() || !Array.isArray(s.parts) || !s.parts.length) {
        probs.push(at + ": needs a title and at least one row");
      } else {
        texts.push([at + " title", s.title, ""]);
        s.parts.forEach((p, i) => {
          const w = at + " row " + (i + 1);
          if (!Array.isArray(p) || ["note", "warn", "forms"].indexOf(p[0]) === -1) { probs.push(w + ": must be a note, a warn, or a forms row"); return; }
          if (p[0] !== "forms") {
            if (typeof p[1] !== "string" || !p[1].trim()) probs.push(w + ": empty");
            else texts.push([w, p[1], ""]);
            return;
          }
          if (!Array.isArray(p[1]) || !p[1].length) { probs.push(w + ": empty table"); return; }
          p[1].forEach((r, j) => {
            const ok = Array.isArray(r) && (r.length === 2 || r.length === 3) && r.length === p[1][0].length &&
                       r.every(c => typeof c === "string" && c.trim());
            if (!ok) probs.push(w + ": line " + (j + 1) + " is malformed");
            else r.forEach((c, k) => texts.push([w + " line " + (j + 1) + " cell " + (k + 1), c, ""]));
          });
        });
      }
    }
    const en = l.tip || [], es = Array.isArray(e.tip) ? e.tip : [];
    if (es.length !== en.length) {
      probs.push(l.id + ": the Spanish tip has " + es.length + " rows and the English has " + en.length);
      continue;
    }
    en.forEach((p, i) => {
      const q = es[i], at = l.id + " tip row " + (i + 1);
      const same = (a, b, what) => { if (a !== b) probs.push(at + ": the Basque " + what + " differs (" + a + " / " + b + ")"); };
      const text = (a, b, what) => {
        if (!a && !b) return;
        if (!a !== !b || typeof b !== "string") probs.push(at + ": " + what + " is present in one language only");
        else texts.push([at + " " + what, b, a]);
      };
      if (!Array.isArray(q) || q[0] !== p[0]) { probs.push(at + ": is " + (q && q[0]) + " in Spanish and " + p[0] + " in English"); return; }
      if (q.length !== p.length) { probs.push(at + ": has a different number of parts"); return; }
      if (p[0] === "note" || p[0] === "warn") text(p[1], q[1], "text");
      else if (p[0] === "say") { same(p[1], q[1], "sentence"); text(p[2], q[2], "meaning"); text(p[3], q[3], "note"); }
      else if (p[0] === "pair") {
        for (const j of [1, 2]) { same(p[j][0], q[j][0], "word"); text(p[j][1], q[j][1], "gloss"); }
      } else if (p[0] === "build") {
        if (p[1].length !== q[1].length) { probs.push(at + ": has a different number of pieces"); return; }
        p[1].forEach((c, j) => { same(c[0], q[1][j][0], "piece"); text(c[1], q[1][j][1], "gloss"); });
        same(p[2], q[2], "word"); text(p[3], q[3], "meaning");
      } else if (p[0] === "forms") {
        if (p[1].length !== q[1].length) { probs.push(at + ": has a different number of lines"); return; }
        p[1].forEach((r, j) => {
          const t = q[1][j];
          if (!Array.isArray(t) || t.length !== r.length) { probs.push(at + ": line " + (j + 1) + " has a different number of cells"); return; }
          // The Basque form is the middle cell of three and the first of two.
          const b = r.length === 3 ? 1 : 0;
          same(r[b], t[b], "form");
          r.forEach((cell, k) => { if (k !== b && t[k] !== cell) text(cell, t[k], "cell"); });
        });
      }
    });
  }
  const names = new Set(chapters.map(c => c.name));
  for (const c of chapters) {
    const n = spanish.chapters[c.name];
    if (typeof n !== "string" || !n.trim()) probs.push("chapter \"" + c.name + "\": no Spanish name");
    else texts.push(["chapter " + c.n, n, c.name]);
  }
  for (const k of Object.keys(spanish.chapters)) {
    if (!names.has(k)) probs.push("chapter \"" + k + "\": a Spanish name for a chapter that does not exist");
  }
  if (probs.length) fail("the Spanish lessons do not match the English", "\n      " + probs.join("\n      "));
  else ok("every lesson and chapter has Spanish with the same rows and the same Basque", lessons.length + " lessons, " + chapters.length + " chapters");

  // House style for the Spanish. No em dashes, as in the English, and no
  // colons or semicolons (a colon between digits, as in a time, is fine).
  // A whole sentence left identical to the English was never translated. (A
  // title can be all Basque, and then it is the same in both.)
  const style = [];
  for (const [where, es, en] of texts) {
    if (/[—–]/.test(es)) style.push(where + ": dash");
    if (/;/.test(es) || /:(?!\d)/.test(es)) style.push(where + ": colon or semicolon");
    if (/\s=\s/.test(es)) style.push(where + ": equals sign");
    if (es === en && /\.$/.test(en) && en.split(" ").length > 4) style.push(where + ": identical to the English");
  }
  if (style.length) fail("Spanish lesson text breaks the house style", "\n      " + style.join("\n      "));
  else ok("Spanish lesson text has no dashes, colons, or untranslated lines");
}

/* -------------------------------------------- runs the curriculum should cover */

console.log("\ncheck-lessons: ordered runs");
{
  const RUNS = {
    "numbers 1-20": "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" "),
    "months": "january february march april may june july august september october november december".split(" "),
    "days": "monday tuesday wednesday thursday friday saturday sunday".split(" "),
  };
  const taughtEnglish = new Set();
  for (const w of taughtBy.keys()) {
    const v = byId.get(w);
    if (v) taughtEnglish.add(v.english.trim().toLowerCase());
  }
  for (const [name, order] of Object.entries(RUNS)) {
    const missing = order.filter(e => !taughtEnglish.has(e));
    if (missing.length) warn(name + " is incomplete across the whole path", "missing " + missing.join(", "));
    else ok(name + " fully covered");
  }
}

/* ------------------------------------------------------------------ coverage */

console.log("\ncheck-lessons: coverage");
{
  const orphans = vocab.filter(w => !taughtBy.has(w.id));
  const pct = Math.round((vocab.length - orphans.length) / vocab.length * 100);
  console.log("  " + (vocab.length - orphans.length) + " of " + vocab.length +
    " words are taught by a lesson (" + pct + "%)");
  const byLevel = {};
  for (const w of orphans) byLevel[w.cefr] = (byLevel[w.cefr] || 0) + 1;
  console.log("  untaught by level: " +
    Object.keys(byLevel).sort().map(k => k + " " + byLevel[k]).join(", "));
}

console.log("\ncheck-lessons: " + (fails ? fails + " failures, " : "clean, ") + warns + " warnings.");
process.exit(fails ? 1 : 0);
