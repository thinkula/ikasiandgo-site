#!/usr/bin/env node
/*
 * check-games.js
 * --------------
 * Checks the Spanish copy of the three scenario games (Basque Kitchen,
 * Ordutegi, and Arbola Familiarra) against the English it was written from.
 *
 * The Spanish is a second copy of every description, instruction, and hint,
 * kept in GAME_ES and laid over the English at launch by position: the third
 * pair of Spanish goes onto the third step. Nothing in the app would notice a
 * step added to a dish without its Spanish, two steps swapped in English only,
 * or a hint rewritten while the Spanish still says the old thing. The game
 * would show the wrong hint under the right question. So:
 *
 *   - every dish, scenario, and family has Spanish, and nothing else does
 *   - the Spanish has one pair per step
 *   - the fingerprint stored with the Spanish matches the English as it is now
 *   - a hint that opens by naming its Basque word opens the same way in Spanish
 *   - the Spanish follows the house rules for copy (no dashes, colons,
 *     semicolons, or " = ")
 *   - the English descriptions and instructions have no colons either. The
 *     hints keep theirs, since a hint opens "Word: meaning".
 *   - GAME_TOTALS, the counts on the Games cards, match the games
 *
 *   node tools/check-games.js        (or: npm run check-games)
 *
 * Exit code 0 when clean, 1 when anything fails.
 */
const path = require("path");
const { readGames, readGamesEs, gameHash } = require("./games.js");

const APP = path.join(__dirname, "..", "src", "App.jsx");
const games = readGames(APP);
const es = readGamesEs(APP);

const probs = [];
let items = 0, steps = 0;

// The Games screen shows progress as "Served 12/31". The totals are written
// out in GAME_TOTALS, so a dish added without them would leave a card that
// can never reach its own total, or passes it.
{
  const fs = require("fs");
  const m = /var GAME_TOTALS=(\{[^}]*\});/.exec(fs.readFileSync(APP, "utf8"));
  if (!m) probs.push("GAME_TOTALS: not found in the app");
  else {
    const totals = Function("return " + m[1])();
    for (const g of Object.keys(games)) {
      if (totals[g] !== games[g].length) probs.push("GAME_TOTALS." + g + " is " + totals[g] + ", but the game has " + games[g].length);
    }
  }
}
for (const g of Object.keys(games)) {
  for (const it of games[g]) {
    if (/:(?!\d)/.test(it.desc || "")) probs.push(g + " " + it.key + " desc (English): has a colon");
    it.steps.forEach((st, i) => {
      if (/:(?!\d)/.test(st.instruction)) probs.push(g + " " + it.key + " step " + (i + 1) + " instruction (English): has a colon");
    });
  }
}

if (!es) {
  console.log("check-games: the app has no Spanish games");
  process.exit(0);
}

// Copy rules. A colon is allowed inside a clock time or a score, which is a
// number and not punctuation.
function style(where, t) {
  if (!t || !t.trim()) { probs.push(where + ": empty"); return; }
  if (/[—–]/.test(t)) probs.push(where + ": has a dash");
  if (/:(?!\d)/.test(t)) probs.push(where + ": has a colon");
  if (/;/.test(t)) probs.push(where + ": has a semicolon");
  if (/ = /.test(t)) probs.push(where + ': has " = "');
  if (/\s$|^\s/.test(t)) probs.push(where + ": starts or ends with a space");
}

for (const g of Object.keys(es)) {
  if (!games[g]) probs.push(g + ": Spanish for a game that does not exist");
}
for (const g of Object.keys(games)) {
  const m = es[g] || {};
  const keys = new Set(games[g].map((it) => it.key));
  for (const k of Object.keys(m)) {
    if (!keys.has(k)) probs.push(g + " " + k + ": Spanish for an item that does not exist");
  }
  for (const it of games[g]) {
    const where = g + " " + it.key;
    const e = m[it.key];
    items++;
    if (!e) { probs.push(where + ": no Spanish"); continue; }
    if (!Array.isArray(e.s) || e.s.length !== it.steps.length) {
      probs.push(where + ": " + it.steps.length + " steps in English, " + (e.s ? e.s.length : 0) + " in Spanish");
      continue;
    }
    if (e.h !== gameHash(it)) {
      probs.push(where + ": the English has changed since the Spanish was written (h is " + e.h + ", now " + gameHash(it) + ")");
    }
    style(where + " desc", e.desc);
    it.steps.forEach((st, i) => {
      const p = e.s[i], w = where + " step " + (i + 1);
      steps++;
      if (!Array.isArray(p) || p.length !== 2) { probs.push(w + ": is not an [instruction, hint] pair"); return; }
      style(w + " instruction", p[0]);
      style(w + " hint", p[1]);
      if (p[0] === st.instruction) probs.push(w + ": the instruction is still the English");
      if (p[1] === st.hint) probs.push(w + ": the hint is still the English");
      // "Zazpi: seven. …" has to come back as "Zazpi es siete. …". The head is
      // only held to this when it is the step's own Basque word, since plenty
      // of English hints have a colon after ordinary English.
      const head = /^([^:]{1,40}): /.exec(st.hint);
      if (head && head[1].toLowerCase().replace(/[^a-zñ]/g, "").slice(0, 4) === st.keyword.replace(/_/g, "").slice(0, 4)) {
        // A Basque word that is also a Spanish word (laguna, a lagoon) may be
        // introduced as "La palabra laguna …" so the sentence cannot be read
        // as Spanish.
        const named = "La palabra " + head[1].toLowerCase() + " ";
        if (p[1].indexOf(head[1] + " ") !== 0 && p[1].indexOf(named) !== 0) probs.push(w + ": the hint should open with " + head[1] + " or " + named.trim());
      }
    });
  }
}

console.log("check-games: " + items + " items and " + steps + " steps in Spanish");
if (probs.length) {
  probs.forEach((p) => console.log("  ✗ " + p));
  console.log("\ncheck-games: " + probs.length + " problem" + (probs.length === 1 ? "" : "s"));
  process.exit(1);
}
console.log("check-games: clean");
