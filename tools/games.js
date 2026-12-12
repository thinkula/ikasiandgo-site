/*
 * games.js
 * --------
 * Reads the three scenario games out of src/App.jsx: Basque Kitchen, Ordutegi,
 * and Arbola Familiarra. Each one is a list of items (a dish, a scenario, a
 * family) holding a description and a run of steps, and each step is one
 * line: {instruction:"…",keyword:"…",hint:"…"}.
 *
 * The lists live inside their screen components, so nothing else can import
 * them. This reads them as text, the same way lessons.js reads the lessons,
 * and it is strict on purpose: a step line it cannot read is an error, not a
 * step quietly left out of every check that depends on this file.
 */
const fs = require("fs");
const crypto = require("crypto");

const STR = '"((?:[^"\\\\]|\\\\.)*)"';
const ITEM = new RegExp("^\\s*\\{key:" + STR + ",name:" + STR + ",emoji:" + STR + ",desc:" + STR);
const STEP = new RegExp("^\\s*\\{instruction:" + STR + ",keyword:" + STR + ",hint:" + STR + "\\},?\\s*$");

// id is the key the Spanish is filed under, and from is where the screen starts.
const GAMES = [
  { id: "txoko", from: "function BasqueKitchenScreen(" },
  { id: "ordutegi", from: "function OrduegiScreen(" },
  { id: "arbola", from: "function ArbolaScreen(" },
];

function unescape(s) { return JSON.parse('"' + s + '"'); }

function readGames(appPath) {
  const src = fs.readFileSync(appPath, "utf8");
  const out = {};
  for (const g of GAMES) {
    const a = src.indexOf(g.from);
    if (a === -1) throw new Error("cannot find " + g.from + " in " + appPath);
    const b = src.indexOf("\nfunction ", a + 1);
    const items = [];
    let cur = null;
    for (const line of src.slice(a, b === -1 ? src.length : b).split("\n")) {
      let m = ITEM.exec(line);
      if (m) {
        cur = { key: unescape(m[1]), name: unescape(m[2]), desc: unescape(m[4]), steps: [] };
        items.push(cur);
        continue;
      }
      m = STEP.exec(line);
      if (m && cur) {
        cur.steps.push({ instruction: unescape(m[1]), keyword: unescape(m[2]), hint: unescape(m[3]) });
      } else if (/\binstruction:"/.test(line) && /\bkeyword:"/.test(line)) {
        throw new Error(g.id + ": cannot read the step " + line.trim().slice(0, 80));
      }
    }
    if (!items.length) throw new Error(g.id + ": no items found");
    out[g.id] = items;
  }
  return out;
}

// The Spanish copy: GAME_ES[game][key] = {h, desc, s:[[instruction, hint], …]}.
// Returns null when the app has none.
function readGamesEs(appPath) {
  const src = fs.readFileSync(appPath, "utf8");
  const a = src.indexOf("var GAME_ES=");
  if (a === -1) return null;
  const from = a + "var GAME_ES=".length;
  const b = src.indexOf("\n};", from);
  if (b === -1) throw new Error("GAME_ES does not end with a closing brace on its own line");
  try { return JSON.parse(src.slice(from, b + 2)); }
  catch (e) { throw new Error("GAME_ES is not valid JSON: " + e.message); }
}

// A fingerprint of the English an item's Spanish was written from. When the
// English changes, this stops matching the h stored beside the Spanish, which
// is how a translation that has gone stale gets noticed.
function gameHash(item) {
  const en = [item.desc, item.steps.map((s) => [s.instruction, s.hint])];
  return crypto.createHash("sha1").update(JSON.stringify(en)).digest("hex").slice(0, 8);
}

module.exports = { GAMES, readGames, readGamesEs, gameHash };
