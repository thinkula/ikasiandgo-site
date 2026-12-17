#!/usr/bin/env node
/*
 * check-notes.js
 * --------------
 * Two gates on the prose that explains Basque: the card notes in
 * vocabulary.json (English and Spanish) and the lesson text in src/App.jsx.
 *
 * check-vocab spellchecks headwords, examples, stories, and lesson subtitles.
 * It never looked inside a note or a lesson paragraph, and that prose is full
 * of Basque. Both gates here exist because of what a re-read found there:
 *
 *   1. The pieces must add up.
 *      The Hemendik card said "Hemendik is hemen plus -tik". Hemen plus -tik
 *      is hementik. The word is written hemendik, and the note never said
 *      why. Ten more cards had the same gap (okindegia, kiroldegia, nongoa,
 *      lorategia, harategia, egutegia, abertzalea, and others). So when a
 *      note says "X is Y plus Z", Y and Z are joined and compared with X. If
 *      they differ, the same note has to say why (written, becomes, shortens,
 *      drops, softens, takes the form, and so on), or the card is listed in
 *      tools/notes-allowlist.txt with a reason. The "build" rows of a lesson
 *      tip get the same test.
 *
 *   2. Basque words inside prose are spellchecked.
 *      Loratu, harakina, and eguerdia were added to notes with nothing but a
 *      hand lookup behind them. Every word in a note or a lesson paragraph
 *      now has to be accepted by the dictionary of the language it is written
 *      in (English or Spanish), or by Xuxen, or be a word-form the app already
 *      uses as a headword or in an example, or be listed in the allowlist.
 *      A typo in the English or Spanish fails the same way, which is fine.
 *
 *   node tools/check-notes.js          (or: npm run check-notes)
 *   node tools/check-notes.js --joins  only gate 1 (needs no dictionaries)
 *
 * Requirements: hunspell on PATH. The dictionaries are downloaded on first
 * run to tools/.eu-dict/ (gitignored, never committed or shipped).
 *
 * Exit codes: 0 = clean, 1 = findings or a setup problem.
 */

"use strict";
const fs = require("fs");
const path = require("path");
const https = require("https");
const { execFileSync, spawnSync } = require("child_process");
const { readLessons, readLessonsEs } = require("./lessons");

const ROOT = path.resolve(__dirname, "..");
const VOCAB = path.join(ROOT, "vocabulary.json");
const APP = path.join(ROOT, "src/App.jsx");
const DICT_DIR = path.join(__dirname, ".eu-dict");
const ALLOWLIST = path.join(__dirname, "notes-allowlist.txt");
const VOCAB_ALLOWLIST = path.join(__dirname, "vocab-allowlist.txt");
const SRC = "https://raw.githubusercontent.com/wooorm/dictionaries/main/dictionaries/";
const JOINS_ONLY = process.argv.includes("--joins");

function die(msg) { console.error("check-notes: " + msg); process.exit(1); }

/* ------------------------------------------------------------- allowlist */

// "join <key>   # reason"     exempts one composition claim, where <key> is
//                             what the finding prints in brackets: the place
//                             and the pieces, so a new claim in the same note
//                             is still checked.
// "word <token>   # reason"   accepts a word everywhere.
function loadAllowlist() {
  const joins = new Set(), words = new Set();
  const read = (file, plain) => {
    if (!fs.existsSync(file)) return;
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      const t = line.split("#")[0].trim();
      if (!t) continue;
      if (plain) { words.add(t.toLowerCase()); continue; }
      const m = /^(join|word)\s+(\S+)$/.exec(t);
      if (!m) die("tools/notes-allowlist.txt has a line that is neither 'join <where>' nor 'word <token>': " + t);
      (m[1] === "join" ? joins : words).add(m[1] === "join" ? m[2] : m[2].toLowerCase());
    }
  };
  read(ALLOWLIST, false);
  read(VOCAB_ALLOWLIST, true);
  return { joins, words };
}

/* ------------------------------------------------------ gate 1: the joins */

// Words that say the pieces change shape where they meet. One of these
// anywhere in the same note or paragraph is taken as the explanation.
// "Usually explained as" marks an etymology the note does not vouch for letter
// by letter (otso plus hil for otsaila), which is a different kind of claim.
const EXPLAINS_EN = /\b(written|is spelled|becom\w+|shorten\w*|drop\w*|soften\w*|los(?:es?|ing)|combining form|the root|the stem|turns? (?:in)?to|merg\w+|chang\w+ to|contract\w*|run together|\w+-, (?:the|a) form \w+ (?:often )?takes|takes? the form|irregular|worn down|usually (?:explained|analyzed)|usual explanations?|often (?:explained|analyzed))\b/i;
const EXPLAINS_ES = /(se escribe|escrit[oa]|pasa a\s|caen?\b|fundid[oa]|explicaciones habituales|se acorta|acortad[oa]|pierde|se suaviza|suaviz\w+|forma combinatoria|la raíz|se conviert\w+|se funden?|cambia a|se contrae|\w+-, (?:la|una) forma que (?:toma|suele tomar)|toman? la forma|contraíd[oa]|irregular|desgastad[oa]|suele (?:explicarse|analizarse)|se suele (?:explicar|analizar))/i;

const norm = (s) => String(s).toLowerCase().replace(/[^a-zñçüáéíóú]/g, "");
const lastWord = (s) => { const m = String(s).trim().match(/([A-Za-zñÑçüáéíóúÁÉÍÓÚ-]+)[^A-Za-zñÑçüáéíóúÁÉÍÓÚ-]*$/); return m ? m[1] : ""; };
// Words that label a piece rather than being it: "plus the article -a",
// "más la palabra laguna".
const LABELS = new Set(("the a an article suffix ending word verb noun instrumental partitive collective diminutive comparative ordinal plural " +
  "el la los las un una artículo sufijo terminación palabra verbo nombre instrumental partitivo colectivo diminutivo comparativo ordinal plural").split(" "));

const GENERIC = new Set("number digit numeral word ending suffix número cifra palabra terminación sufijo".split(" "));

// The piece named at the start of a segment that follows "plus". Skips a
// label such as "the article" or "the collective suffix" to reach the form.
function leadPiece(seg) {
  const words = seg.trim().split(/\s+/).slice(0, 6).map((w) => w.replace(/[.,;:!?)]+$/, ""));
  const dashed = words.find((w) => /^-[a-zñ]/i.test(w));
  if (dashed) return dashed;
  return words.find((w) => !LABELS.has(w.toLowerCase())) || "";
}

// Does the whole equal the pieces run together? The citation form of a noun
// carries the article, so a whole that ends in -a or -ak beyond the pieces
// still counts.
// Two things happen at a join so regularly that a note need not mention them,
// and both are allowed for here:
//   - a doubled letter is written once (muga plus aldea is mugaldea);
//   - a verb is cited as its participle and joins as its root, without the
//     -tu, -du, or -i (dastatu plus -keta is dastaketa, etorri plus -kizun is
//     etorkizun).
// Anything else, a t written as d, a dropped n, a changed vowel, has to be
// said in the note.
function joinForms(pieces) {
  let forms = [""];
  pieces.map(norm).forEach((p, i) => {
    const alts = [p];
    if (i < pieces.length - 1) {
      const root = p.replace(/(tu|du|i)$/, "");
      if (root !== p && root.length >= 2) {
        alts.push(root);
        // etorri is etorr- by that rule and etor- in fact.
        if (/([a-zñ])\1$/.test(root)) alts.push(root.slice(0, -1));
      }
    }
    const next = [];
    for (const f of forms) for (const a of alts) {
      next.push(f + a);
      if (f && a && f[f.length - 1] === a[0]) next.push(f + a.slice(1));
    }
    forms = next;
  });
  return forms;
}
function addsUp(whole, pieces) {
  const w = norm(whole);
  if (!w || pieces.some((p) => !norm(p))) return true;
  return joinForms(pieces).some((j) => w === j || w === j + "a" || w === j + "ak" || w === j + "ra");
}

// Find "… Y[, gloss,] plus Z[, gloss][, plus …]" in one sentence and return
// the candidate readings of it. A reading is the list of pieces; the first
// piece is ambiguous when a gloss sits between it and "plus", so both the
// word before the gloss and the last word are tried.
function readings(sentence, plus) {
  // A gloss in brackets, "dantza (dance) plus -ari", is not a piece.
  const segs = sentence.replace(/\s*\([^)]*\)/g, "").split(new RegExp("\\s" + plus + "\\s"));
  if (segs.length < 2) return null;
  // Spanish uses "más" for "more" far oftener than for "plus". Only a "más"
  // that follows a gloss ("de aste, semana, más …") or leads into an ending
  // ("más -tik") is a composition.
  if (plus === "más" && !/,\s*$/.test(segs[0]) && !/^\s*(?:\S+\s+){0,3}-[a-zñ]/i.test(segs[1])) return null;
  const chunks = segs[0].replace(/,\s*$/, "").split(/,\s*/);
  // The first piece sits somewhere before "plus", often with a gloss or an
  // aside between ("from belaun, knee, which in older Basque …, plus aldi").
  // Every comma-separated chunk offers its last word as a candidate, nearest
  // first.
  const firsts = [];
  for (let i = chunks.length - 1; i >= 0; i--) { const c = lastWord(chunks[i]); if (c && !firsts.includes(c)) firsts.push(c); }
  const rest = segs.slice(1).map(leadPiece);
  if (rest.some((p) => !p)) return null;
  // "ten plus a number", "hamar plus a digit", "más neutro que": no form named.
  if (rest.some((p) => GENERIC.has(p.toLowerCase())) || /^\s*\S+\s+que\b/.test(segs[1])) return null;
  return firsts.filter(Boolean).map((f) => [f].concat(rest));
}

// The word a sentence is about: a named subject ("Nongoa is nongo plus …") or
// else the fallback the caller passes (a card's own headword).
function subject(sentence, fallback, verbs) {
  const m = new RegExp("^([A-Za-zñÑçüáéíóúÁÉÍÓÚ-]+(?: [a-zñçü-]+)?)(?:, [^,]+,)?\\s+(?:" + verbs + ")\\b").exec(sentence.trim());
  if (m && !/^(it|this|that|they|the|es|se|esta|este)$/i.test(m[1])) return m[1];
  return fallback;
}

function checkJoins(text, fallback, where, lang, findings) {
  if (!text) return 0;
  const plus = lang === "es" ? "más" : "plus";
  const verbs = lang === "es"
    ? "es|son|junta|une|viene de|se forma|significa"
    : "is|are|stacks|joins|comes from|is built from|is made of";
  const explains = lang === "es" ? EXPLAINS_ES : EXPLAINS_EN;
  let seen = 0;
  for (const s of String(text).split(/(?<=[.!?])\s+/)) {
    if (!new RegExp("\\s" + plus + "\\s").test(s)) continue;
    const rs = readings(s, plus);
    if (!rs) continue;
    const whole = subject(s, fallback, verbs);
    if (!whole) continue;
    // A sentence about a phrase ("gero arte is a time word plus arte") names
    // no single word to test.
    if (/\s/.test(whole.trim())) continue;
    seen++;
    if (rs.some((pieces) => addsUp(whole, pieces))) continue;
    if (explains.test(text)) continue;
    // Report the reading whose first piece looks most like the start of the
    // word, so the finding names the form and not its gloss.
    const w = norm(whole);
    const best = rs.find((p) => norm(p[0]).slice(0, 2) === w.slice(0, 2)) || rs[0];
    findings.push({ where, whole, pieces: best, sentence: s.trim() });
  }
  return seen;
}

/* ----------------------------------------------- gate 2: words in prose */

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    https.get(url, (res) => {
      if (res.statusCode !== 200) { reject(new Error("HTTP " + res.statusCode + " for " + url)); return; }
      res.pipe(file);
      file.on("finish", () => file.close(() => resolve()));
    }).on("error", (err) => { fs.unlink(dest, () => {}); reject(err); });
  });
}

async function ensureDict(lang) {
  const dic = path.join(DICT_DIR, lang + ".dic"), aff = path.join(DICT_DIR, lang + ".aff");
  if (fs.existsSync(dic) && fs.existsSync(aff)) return;
  fs.mkdirSync(DICT_DIR, { recursive: true });
  console.log("check-notes: downloading the " + lang + " dictionary to tools/.eu-dict/ ...");
  try {
    await download(SRC + lang + "/index.dic", dic);
    await download(SRC + lang + "/index.aff", aff);
  } catch (e) {
    die("could not download the " + lang + " dictionary (" + e.message + "). Check your connection and retry.");
  }
}

function rejectedBy(lang, tokens) {
  if (!tokens.length) return new Set();
  const res = spawnSync("hunspell", ["-d", path.join(DICT_DIR, lang), "-i", "utf-8", "-l"],
    { input: tokens.join("\n") + "\n", encoding: "utf8", maxBuffer: 1 << 26 });
  if (res.error) die("hunspell failed: " + res.error.message);
  return new Set(res.stdout.split("\n").map((s) => s.trim()).filter(Boolean));
}

// Same splitting as check-vocab, after dropping the bare endings and stems a
// note cites ("-tik", "neka-"), which are not words and are not meant to be.
function tokenize(text) {
  return String(text)
    .replace(/(^|[\s("“«,;])-[A-Za-zñÑçü]+/g, "$1 ")
    .replace(/[A-Za-zñÑçü]+-(?=[\s,.;:)"”»]|$)/g, " ")
    .split(/[\s.,!?;:()"'“”‘’«»¿¡\/\-–—…\[\]]+/)
    .filter((t) => t && !/[0-9]/.test(t) && t.length > 1);
}

/* ------------------------------------------------------------------ main */

(async function main() {
  const data = JSON.parse(fs.readFileSync(VOCAB, "utf8"));
  const vocab = data.vocabulary;
  let lessons, lessonsEs;
  try { lessons = readLessons(APP); lessonsEs = (readLessonsEs(APP) || { lessons: {} }).lessons; }
  catch (e) { die("could not read the lessons from src/App.jsx: " + e.message); }
  const allow = loadAllowlist();

  // Every piece of prose, with where it came from and its language.
  const prose = [];
  for (const w of vocab) {
    prose.push({ where: "card:" + w.id, lang: "en", text: w.notes, head: w.basque });
    prose.push({ where: "card:" + w.id + ":es", lang: "es", text: w.notesEs, head: w.basque });
  }
  const tipProse = (tip) => (tip || []).map((p) => JSON.stringify(p.slice(1))).join(" ");
  for (const l of lessons) {
    for (const f of ["blurb", "intro", "gbody", "tipText"]) {
      if (l[f]) prose.push({ where: "lesson:" + l.id + ":" + f, lang: "en", text: l[f], head: "" });
    }
    const es = lessonsEs[l.id];
    if (es) {
      for (const f of ["blurb", "intro", "gbody"]) {
        if (es[f]) prose.push({ where: "lesson:" + l.id + ":" + f + ":es", lang: "es", text: es[f], head: "" });
      }
      if (es.tip) prose.push({ where: "lesson:" + l.id + ":tip:es", lang: "es", text: tipProse(es.tip), head: "", raw: true });
      if (es.sound) prose.push({ where: "lesson:" + l.id + ":sound:es", lang: "es", text: tipProse(es.sound.parts), head: "", raw: true });
    }
  }

  /* gate 1 */
  const joinFindings = [];
  let joinsSeen = 0;
  for (const p of prose) {
    if (p.raw) continue;
    // A card's own headword is the fallback subject only when it is one word.
    const fallback = p.head && !/\s/.test(p.head.trim()) ? p.head.replace(/[?!]/g, "") : "";
    joinsSeen += checkJoins(p.text, fallback, p.where, p.lang, joinFindings);
  }
  // The "build" rows of a lesson tip state a composition outright:
  // ["build", [[piece, gloss], …], whole, gloss]. A tile has no room for a
  // reason, so a note or warn row in the same tip counts as its explanation
  // when it gives a reason and names the tile: the whole word, or the first
  // three letters of one of its pieces ("Each verb drops its ending first,
  // giving irakur-, entzu-, and idaz-" names entzun). A reason that names
  // another tile does not count.
  const buildRows = (tip, where, lang) => {
    const rows = tip || [];
    const explains = lang === "es" ? EXPLAINS_ES : EXPLAINS_EN;
    const notes = rows.filter((r) => (r[0] === "note" || r[0] === "warn") && explains.test(String(r[1])))
      .map((r) => norm(String(r[1])));
    rows.forEach((row) => {
      if (row[0] !== "build") return;
      joinsSeen++;
      const pieces = row[1].map((c) => c[0]);
      if (addsUp(row[2], pieces)) return;
      const names = [norm(row[2]).replace(/a$/, "")]
        .concat(pieces.map((p) => norm(p)).filter((p) => p.length >= 3).map((p) => p.slice(0, 3)));
      if (notes.some((n) => names.some((x) => x && n.includes(x)))) return;
      joinFindings.push({ where, whole: row[2], pieces, sentence: "build row: " + pieces.join(" + ") + " = " + row[2] });
    });
  };
  for (const l of lessons) {
    buildRows(l.tip, "lesson:" + l.id + ":build", "en");
    if (lessonsEs[l.id]) buildRows(lessonsEs[l.id].tip, "lesson:" + l.id + ":build:es", "es");
  }
  const keyOf = (f) => f.where + "=" + f.pieces.map((p) => p.toLowerCase()).join("+");
  const joinOpen = joinFindings.filter((f) => !allow.joins.has(keyOf(f)));

  console.log("check-notes: " + joinsSeen + " composition claims read, " +
    (joinFindings.length - joinOpen.length) + " allowlisted, " + joinOpen.length + " do not add up.");

  /* gate 2 */
  let wordOpen = [];
  if (!JOINS_ONLY) {
    try { execFileSync("hunspell", ["--version"], { stdio: "ignore" }); }
    catch (e) { die("hunspell not found on PATH. Install it (macOS: brew install hunspell) and re-run."); }
    // check-vocab keeps the Basque dictionary as eu.dic; this adds en and es.
    for (const lang of ["eu", "en", "es"]) await ensureDict(lang);

    // Word-forms the app already uses and check-vocab already vouches for.
    const known = new Set();
    const learn = (t) => { for (const k of tokenize(t)) known.add(k.toLowerCase()); };
    for (const w of vocab) { learn(w.basque); learn(w.example.basque); }
    for (const s of data.stories || []) {
      learn(s.title || "");
      for (const line of s.lines || []) for (const pair of line.w || []) learn(pair[0]);
    }

    const prov = new Map();          // token -> Set(where)
    const byLang = { en: new Set(), es: new Set() };
    for (const p of prose) {
      for (const t of tokenize(p.text)) {
        const k = t.toLowerCase();
        if (known.has(k) || allow.words.has(k)) continue;
        byLang[p.lang].add(t);
        if (!prov.has(t)) prov.set(t, new Set());
        prov.get(t).add(p.where);
      }
    }
    const all = [...new Set([...byLang.en, ...byLang.es])];
    const notEu = rejectedBy("eu", all);
    // An English note quotes Spanish and a Spanish note quotes English ("del
    // español cebolla", "like the sh in show"), so either dictionary will do.
    const notEn = rejectedBy("en", all);
    const notEs = rejectedBy("es", all);
    // Hunspell can report a fragment of a token it broke apart itself. Only a
    // reject that is one of the submitted tokens is a finding.
    wordOpen = all.filter((t) => notEu.has(t) && notEn.has(t) && notEs.has(t))
      // A word capitalised at the start of a sentence is fine if its lowercase
      // form is known.
      .filter((t) => { const k = t.toLowerCase(); return !(known.has(k) || allow.words.has(k)); })
      .sort((a, b) => a.localeCompare(b));
    console.log("check-notes: " + all.length + " word-forms in notes and lesson text beyond the app's own, " +
      wordOpen.length + " accepted by no dictionary.");
    if (wordOpen.length) {
      console.error("\ncheck-notes: words no dictionary accepts (fix the text, or add 'word <token>' to tools/notes-allowlist.txt with a reason):");
      for (const t of wordOpen) {
        const where = [...prov.get(t)];
        console.error("  " + t + "   [" + where.slice(0, 4).join(", ") + (where.length > 4 ? ", +" + (where.length - 4) + " more" : "") + "]");
      }
    }
  }

  if (joinOpen.length) {
    console.error("\ncheck-notes: pieces that do not add up to the word, with no reason given in the same note");
    console.error("(say why in the note, or add 'join <where>' to tools/notes-allowlist.txt with a reason):");
    for (const f of joinOpen) {
      console.error("  [" + keyOf(f) + "] " + f.pieces.join(" + ") + " is not " + f.whole);
      console.error("      " + f.sentence);
    }
  }

  if (!joinOpen.length && !wordOpen.length) { console.log("check-notes: clean."); process.exit(0); }
  process.exit(1);
})();
