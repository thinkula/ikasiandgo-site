#!/usr/bin/env node
/*
 * preflight.js
 * ------------
 * Everything that should be true before an archive goes to Apple.
 *
 * Each check here exists because the thing it checks actually went wrong:
 *
 *   scene lifecycle   1.1, 1.2 and 1.3 all shipped without a scene manifest and
 *                     crashed on launch on iOS 27, for three releases, because
 *                     nothing ever launched the app on a current iOS.
 *   launch test       the crash was invisible on the iOS 26.2 simulator that
 *                     happened to be booted. Testing the newest installed
 *                     runtime is the whole point.
 *   blank render      1.6 (15) was reported as launching cleanly on all six
 *                     devices while iOS 27 on an iPhone 18 Pro Max had drawn
 *                     nothing but the status bar. The process was alive, so
 *                     the check passed. A screenshot nobody looks at proves
 *                     nothing, so now the screenshot is measured.
 *   build number      build 10 was archived twice and the second upload had
 *                     nowhere to go, because build 9 already held the slot.
 *   shipped.json      the website advertised 50 lessons while the App Store
 *                     served 38.
 *   listing counts    the 1.3 description said 939 words while the app served
 *                     941, since vocabulary arrives over the air between
 *                     releases and the listing cannot.
 *
 *   node tools/preflight.js            full run, builds and launches
 *   node tools/preflight.js --quick    skips the simulator launch
 *
 * Exit codes: 0 = clear to archive, 1 = at least one failure.
 */

"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync, spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const PBXPROJ = path.join(ROOT, "ios/App/App.xcodeproj/project.pbxproj");
const INFO_PLIST = path.join(ROOT, "ios/App/App/Info.plist");
const QUICK = process.argv.includes("--quick");

let failures = 0;
let warnings = 0;

function pass(label, detail) {
  console.log("  \u2713 " + label + (detail ? "  " + detail : ""));
}
function fail(label, detail) {
  failures++;
  console.log("  \u2717 " + label + (detail ? "  " + detail : ""));
}
function warn(label, detail) {
  warnings++;
  console.log("  ! " + label + (detail ? "  " + detail : ""));
}
function sh(cmd, args, opts) {
  const r = spawnSync(cmd, args, Object.assign({ encoding: "utf8" }, opts || {}));
  return { ok: r.status === 0, out: (r.stdout || "") + (r.stderr || ""), status: r.status };
}
// simctl sometimes prints a status line such as "Install Started" around its
// JSON, and sh() joins stdout and stderr, so read only the JSON object itself.
function jsonFrom(out) {
  const a = out.indexOf("{"), b = out.lastIndexOf("}");
  if (a === -1 || b < a) throw new Error("no JSON in output: " + out.slice(0, 200));
  return JSON.parse(out.slice(a, b + 1));
}
function plist(key, file) {
  const r = sh("/usr/libexec/PlistBuddy", ["-c", "Print :" + key, file]);
  return r.ok ? r.out.trim() : null;
}

/* ---------------------------------------------------------------- versions */

function readVersions() {
  const src = fs.readFileSync(PBXPROJ, "utf8");
  const mv = [...new Set((src.match(/MARKETING_VERSION = ([^;]+);/g) || [])
    .map(s => s.replace(/MARKETING_VERSION = ([^;]+);/, "$1").trim()))];
  const cv = [...new Set((src.match(/CURRENT_PROJECT_VERSION = ([^;]+);/g) || [])
    .map(s => s.replace(/CURRENT_PROJECT_VERSION = ([^;]+);/, "$1").trim()))];
  return { marketing: mv, build: cv };
}

console.log("\npreflight: version numbers");
const v = readVersions();
if (v.marketing.length !== 1) {
  fail("MARKETING_VERSION disagrees between configurations", v.marketing.join(" vs "));
} else {
  pass("MARKETING_VERSION", v.marketing[0]);
}
if (v.build.length !== 1) {
  fail("CURRENT_PROJECT_VERSION disagrees between configurations", v.build.join(" vs "));
} else {
  pass("CURRENT_PROJECT_VERSION", v.build[0]);
}
const VERSION = v.marketing[0] || "?";
const BUILD = v.build[0] || "?";

// src/App.jsx carries its own VERSION string, shown on the paywall and used to
// decide whether the rating prompt has already been asked for this release. It
// sat at 1.1.0 through four releases: users deciding whether to pay saw a stale
// number, and the prompt treated every release as one version and asked once
// per install, forever.
try {
  const appSrc = fs.readFileSync(path.join(ROOT, "src/App.jsx"), "utf8");
  const m = appSrc.match(/const VERSION\s*=\s*"([^"]+)"/);
  if (!m) {
    warn("no VERSION constant found in src/App.jsx");
  } else if (m[1].replace(/\.0$/, "") !== VERSION) {
    fail("src/App.jsx VERSION is " + m[1] + ", project is " + VERSION,
      "shown on the paywall, and it gates the rating prompt");
  } else {
    pass("src/App.jsx VERSION agrees", m[1]);
  }
} catch (e) {
  warn("could not check the in-app VERSION", e.message);
}

/* ------------------------------------------------------- build number reuse */

console.log("\npreflight: build number");
const archiveRoot = path.join(os.homedir(), "Library/Developer/Xcode/Archives");
let clash = null;
try {
  for (const day of fs.readdirSync(archiveRoot)) {
    const dayDir = path.join(archiveRoot, day);
    if (!fs.statSync(dayDir).isDirectory()) continue;
    for (const arc of fs.readdirSync(dayDir)) {
      if (!arc.endsWith(".xcarchive")) continue;
      const p = path.join(dayDir, arc, "Products/Applications/App.app/Info.plist");
      if (!fs.existsSync(p)) continue;
      if (plist("CFBundleShortVersionString", p) === VERSION &&
          plist("CFBundleVersion", p) === BUILD) {
        clash = path.join(day, arc);
      }
    }
  }
} catch (e) { /* no archives yet is fine */ }
if (clash) {
  warn(VERSION + " (" + BUILD + ") already archived", clash);
  console.log("      If that archive was uploaded, this build number is taken and the");
  console.log("      upload will be rejected. Bump CURRENT_PROJECT_VERSION.");
} else {
  pass("no existing archive for " + VERSION + " (" + BUILD + ")");
}

/* ----------------------------------------------------- scene lifecycle */

console.log("\npreflight: iOS scene lifecycle");
const hasManifest = plist("UIApplicationSceneManifest", INFO_PLIST) !== null;
if (!hasManifest) {
  fail("UIApplicationSceneManifest missing from Info.plist");
  console.log("      iOS 26 and later refuse to launch an app that still uses the plain");
  console.log("      UIApplicationDelegate lifecycle. This is a 100% launch crash.");
} else {
  pass("UIApplicationSceneManifest present");
  const delegate = plist(
    "UIApplicationSceneManifest:UISceneConfigurations:UIWindowSceneSessionRoleApplication:0:UISceneDelegateClassName",
    INFO_PLIST);
  const swift = fs.readFileSync(path.join(ROOT, "ios/App/App/AppDelegate.swift"), "utf8");
  if (!delegate) {
    fail("no UISceneDelegateClassName in the manifest");
  } else if (!/class\s+SceneDelegate\b/.test(swift)) {
    fail("manifest names " + delegate + " but no SceneDelegate class exists");
  } else {
    pass("SceneDelegate declared", delegate);
    // Under scenes these arrive at the scene delegate, not the app delegate.
    // Without forwarding, Capacitor deep links break silently.
    const forwards = (swift.match(/ApplicationDelegateProxy\.shared\.application/g) || []).length;
    if (forwards < 4) {
      warn("only " + forwards + " ApplicationDelegateProxy forwards found",
        "expected the app delegate's 2 plus the scene delegate's 3");
    } else {
      pass("URL and user-activity forwarding wired", forwards + " call sites");
    }
  }
}

/* ------------------------------------------------- shipped.json vs the code */

console.log("\npreflight: what the website will advertise");
try {
  const shipped = JSON.parse(fs.readFileSync(path.join(ROOT, "shipped.json"), "utf8"));
  const app = fs.readFileSync(path.join(ROOT, "src/App.jsx"), "utf8");
  const lessons = (app.match(/\n    id:"l\d+_/g) || []).length;
  const chapters = (app.match(/\{n:\d+,name:"/g) || []).length;
  if (shipped.version !== VERSION) {
    warn("shipped.json says " + shipped.version + ", this build is " + VERSION,
      "update it once this version is live, not before");
  } else {
    pass("shipped.json version matches", shipped.version);
  }
  if (lessons && shipped.lessons !== lessons) {
    warn("shipped.json says " + shipped.lessons + " lessons, main has " + lessons,
      "correct only if this build does not ship them");
  } else if (lessons) {
    pass("lesson count agrees", String(lessons));
  }
  if (chapters && shipped.chapters !== chapters) {
    warn("shipped.json says " + shipped.chapters + " chapters, main has " + chapters);
  } else if (chapters) {
    pass("chapter count agrees", String(chapters));
  }
} catch (e) {
  warn("could not compare shipped.json", e.message);
}

/* ------------------------------------------------------ website footer year */

// The footer on every page carries a typed year. Nothing updates it, so it went
// a day into 2027 still saying 2026 before anyone looked.
try {
  const year = new Date().getFullYear();
  const pages = [];
  for (const dir of ["", "es"]) {
    const d = path.join(ROOT, dir);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) {
      if (f.endsWith(".html")) pages.push(path.join(dir, f));
    }
  }
  const stale = [];
  let found = 0;
  for (const p of pages) {
    const m = fs.readFileSync(path.join(ROOT, p), "utf8").match(/©\s*(\d{4})/);
    if (!m) continue;
    found++;
    if (Number(m[1]) < year) stale.push(p + " (" + m[1] + ")");
  }
  if (stale.length) {
    warn("website footer year is behind on " + stale.length + " of " + found + " pages, it is " + year,
      stale.join(", "));
  } else if (found) {
    pass("website footer year is current", year + ", " + found + " pages");
  } else {
    warn("no footer year found on the website pages", "the check looks for © and a year");
  }
} catch (e) {
  warn("could not check the website footer year", e.message);
}

/* --------------------------------------------- listing copy vs the vocabulary */

console.log("\npreflight: App Store listing copy");
try {
  const vocab = JSON.parse(fs.readFileSync(path.join(ROOT, "vocabulary.json"), "utf8"));
  const words = vocab.vocabulary.length;
  const free = vocab.vocabulary.filter(w => w.cefr === "A1").length;
  // Drafts for a release are written into submitted-<version> and stay there,
  // so that folder is read as well as the top level. Only the top level was
  // read before, and the 1.12 drafts would have gone unchecked.
  const top = path.join(os.homedir(), "Downloads/Ikasi");
  const dirs = [top, path.join(top, "submitted-" + VERSION)].filter(d => fs.existsSync(d));
  const files = dirs.flatMap(d => fs.readdirSync(d)
    .filter(f => /description|review-notes|listing|promo/.test(f) && f.endsWith(".txt"))
    .map(f => path.join(d, f)));
  if (!files.length) {
    warn("no staged listing copy found in ~/Downloads/Ikasi or submitted-" + VERSION);
  }
  for (const file of files) {
    const f = path.relative(top, file);
    const text = fs.readFileSync(file, "utf8");
    // A count in the copy is either a floor ("more than 900 words", "900+ words")
    // or exact ("943 words"). A floor only has to stay true as the vocabulary
    // grows, so the description quotes one; an exact figure is wrong the moment a
    // word is added, and the reviewer notes quote one because Apple is told the
    // real number. Treating both as exact failed this check on every word added.
    // The number may carry a thousands separator. Without allowing for one,
    // "more than 1,000 words" matched the bare "000" and failed as a stale
    // count of 0, which is the same spurious failure this rewrite removed.
    // The Spanish listing writes "1080 palabras" and "más de 1000 palabras".
    const claims = [...text.matchAll(/(?<![\d,])(\d{1,3}(?:,\d{3})+|\d{3,5})(\+?)\s+(?:words|entries|palabras|entradas)/g)].map(m => ({
      n: parseInt(m[1].replace(/,/g, ""), 10),
      floor: m[2] === "+" ||
        /(?:more than|over|at least|más de)\s+$/i.test(text.slice(Math.max(0, m.index - 12), m.index)),
    }));
    const overPromised = claims.filter(c => c.floor && words < c.n);
    const stale = claims.filter(c => !c.floor && c.n !== words && c.n !== free);
    // Only the largest floor is the headline claim. A sentence like "added
    // over 100 words" is also floor-shaped, and treating it as the headline
    // warned that a correct line was far behind the vocabulary.
    const floors = claims.filter(c => c.floor).map(c => c.n);
    const headline = floors.length ? Math.max(...floors) : 0;
    const behind = (headline && words >= headline + 100 && headline >= words / 2)
      ? [{ n: headline }] : [];
    if (overPromised.length) {
      fail(f + " promises more words than exist",
        "copy says at least " + [...new Set(overPromised.map(c => c.n))].join(", ") +
        ", live: " + words);
    } else if (stale.length) {
      fail(f + " quotes a stale count", [...new Set(stale.map(c => c.n))].join(", ") +
        " (live: " + words + " words, " + free + " free)");
    } else {
      pass(f + " counts hold", claims.length
        ? claims.map(c => (c.floor ? "at least " : "") + c.n).join(", ") +
          "  (live: " + words + " words, " + free + " free)"
        : "no counts quoted");
      if (behind.length) {
        warn(f + " floor is well behind the vocabulary",
          "says at least " + [...new Set(behind.map(c => c.n))].join(", ") +
          ", live count is " + words + ". Worth raising.");
      }
    }
  }
} catch (e) {
  warn("could not check listing copy", e.message);
}

/* ------------------------------------------------------- the teaching text */

/*
 * The content gates were all run by hand, which means they were run when
 * someone remembered. Build 37 was archived, and then a re-read found eleven
 * card notes that named an ending without explaining its spelling. Nothing in
 * this script would have noticed, because nothing here looked at the words.
 *
 * So the gates run here, every time. A build cannot be cleared with a word
 * Xuxen rejects, a lesson that promises a word it does not teach, a note
 * whose pieces do not add up, or a card or lesson changed since it was last
 * reviewed.
 */

console.log("\npreflight: the teaching text");
for (const [script, label] of [
  ["check-vocab.js", "Basque spelling of headwords, examples, and stories"],
  ["check-lessons.js", "lessons teach what they promise"],
  ["check-games.js", "game content"],
  ["check-time.js", "clock times: academy readings, all 1,440 minutes"],
  ["check-date.js", "dates in Basque: academy examples, every day of 2000 to 2099"],
  ["check-weather.js", "weather tool: every sentence matches its source"],
  ["check-trip.js", "Txiki's trip: ten stops, free cards, both languages"],
  ["check-reminder.js", "the daily reminder: right days, right time, right next stop"],
  ["check-notes.js", "notes and lesson text: pieces add up, words are spelled"],
  ["check-reviewed.js", "every card and lesson reviewed as it now stands"],
]) {
  const r = sh(process.execPath, [path.join(__dirname, script)]);
  const last = r.out.trim().split("\n").filter(l => /^check-/.test(l)).pop() || "";
  if (r.ok) pass(label);
  else fail(label, "run node tools/" + script + (last ? "  (" + last.replace(/^check-\w+: /, "") + ")" : ""));
}

/* ------------------------------------------------ website screenshots */

/*
 * The numbers in the website HTML are stamped by sync-vocab, so they have
 * never been wrong. The numbers burned into the screenshots are not stamped
 * by anything, and went five releases without anyone noticing: on 2026-11-16
 * the live site still showed "Cook 28 classic Basque dishes" (corrected to 27
 * in 1.6), a lesson path reading "3 / 26 lessons" directly under a stats block
 * claiming 99 lessons, and "Browse 303 words" against a free tier of 341.
 *
 * A PNG cannot be read for its numbers, so this checks age instead. Shots are
 * retaken while a release is being prepared, before it goes live, and
 * shipped.json is set only once it is live. So the line is the commit that
 * recorded the previous version: a shot older than that was taken for an
 * older release. (Comparing against the current version's commit, as this
 * did until 1.13, failed on every release, since the shots always come
 * first.) sync-vocab reads shipped.json and never writes it, which is what
 * makes these dates meaningful.
 */

console.log("\npreflight: website screenshots");
try {
  const shotDir = path.join(ROOT, "assets/shots");
  const gitDate = (f) => {
    const r = sh("git", ["log", "-1", "--format=%cI", "--", f], { cwd: ROOT });
    return r.ok && r.out.trim() ? r.out.trim() : null;
  };

  // The Spanish pages live in es/ and use their own shots.
  const html = fs.readdirSync(ROOT).filter(f => f.endsWith(".html"));
  if (fs.existsSync(path.join(ROOT, "es"))) {
    html.push(...fs.readdirSync(path.join(ROOT, "es")).filter(f => f.endsWith(".html")).map(f => path.join("es", f)));
  }
  const referenced = new Set();
  for (const f of html) {
    const text = fs.readFileSync(path.join(ROOT, f), "utf8");
    for (const m of text.matchAll(/assets\/(shots\/[A-Za-z0-9._-]+\.(?:png|jpg|jpeg|webp))/g)) {
      referenced.add(m[1]);
    }
  }

  const missing = [...referenced].filter(r => !fs.existsSync(path.join(ROOT, "assets", r)));
  if (missing.length) fail("a page references a screenshot that is not there", missing.join(", "));

  // Walk shipped.json's history, newest first, to the commit that recorded
  // the version before the current one.
  let current = null, previous = null;
  {
    const r = sh("git", ["log", "--format=%H %cI", "--", "shipped.json"], { cwd: ROOT });
    for (const line of (r.ok ? r.out.trim().split("\n") : [])) {
      const [hash, date] = line.split(" ");
      const show = sh("git", ["show", hash + ":shipped.json"], { cwd: ROOT });
      let v = null;
      try { v = JSON.parse(show.out).version; } catch (e) { continue; }
      if (!current) current = v;
      else if (v !== current) { previous = { version: v, date }; break; }
    }
  }
  if (!referenced.size) {
    warn("no screenshots referenced by any page", "nothing to check");
  } else if (!previous) {
    warn("could not find the previous version in shipped.json's history", "skipping the age check");
  } else {
    const stale = [];
    for (const rel of [...referenced].sort()) {
      const d = gitDate(path.join("assets", rel));
      if (d && d < previous.date) stale.push(rel + " (" + d.slice(0, 10) + ")");
    }
    if (stale.length) {
      fail("screenshots are from " + previous.version + " or earlier",
        stale.join(", ") + "; " + previous.version + " was recorded " + previous.date.slice(0, 10) +
        ". Retake them from the build being advertised.");
    } else {
      pass("screenshots were taken after " + previous.version + " shipped",
        referenced.size + " checked against " + previous.date.slice(0, 10));
    }
  }

  if (fs.existsSync(shotDir)) {
    const orphans = fs.readdirSync(shotDir)
      .filter(f => /\.(png|jpg|jpeg|webp)$/.test(f))
      .filter(f => !referenced.has("shots/" + f));
    if (orphans.length) warn("screenshots on disk that no page uses", orphans.join(", "));
  }
} catch (e) {
  warn("could not check website screenshots", e.message);
}

/* ------------------------------------------------------------- launch test */

if (QUICK) {
  console.log("\npreflight: simulator launches  (skipped, --quick)");
} else {
  /*
   * Two different failures, two axes.
   *
   * Across RUNTIMES catches the compatibility traps: the missing scene
   * manifest was invisible on iOS 26.2 and fatal on 27. One runtime is not a
   * test, it is a coin toss about which iOS you happened to have installed.
   *
   * Across SCREEN SIZES catches layout: the home screen is dense, and the
   * smallest phone is where a row stops fitting.
   *
   * The screenshots are deliberately taken after launch on a clean install, so
   * they catch the app that starts but paints nothing. A live process is not
   * proof: a Capacitor app whose webview fails to load stays running and shows
   * a white screen. What they do not show is the home screen, because a clean
   * install opens on onboarding.
   *
   * So the shot is measured rather than filed away, and it is taken on a poll
   * rather than at one fixed moment. A single wait only ever answers "had it
   * drawn by then", and the honest answer varies by device: the same build on
   * the same machine needed 8 seconds on five devices and more than 8 on the
   * sixth. Waiting longer for everyone would be slower and still arbitrary.
   *
   * One build, many installs. A simulator build with a deployment target of
   * 15.0 runs on every runtime here, so the expensive step happens once.
   */
  console.log("\npreflight: building once for the launch matrix");

  const rtRaw = sh("xcrun", ["simctl", "list", "runtimes", "--json"]);
  const runtimes = rtRaw.ok
    ? jsonFrom(rtRaw.out).runtimes
        .filter(r => r.isAvailable && /iOS/.test(r.name))
        .sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }))
    : [];
  const devJson = jsonFrom(sh("xcrun", ["simctl", "list", "devices", "--json"]).out);

  // Smallest and largest by model name. Crude, but the alternative is booting
  // every device just to ask its screen size.
  function pick(list) {
    const phones = list.filter(d => d.isAvailable && /iPhone/.test(d.name));
    if (!phones.length) return [];
    const small = phones.find(d => /SE|16e|17e|mini/.test(d.name));
    const large = phones.find(d => /Pro Max|Plus/.test(d.name));
    const out = [];
    if (small) out.push({ d: small, why: "smallest" });
    if (large && (!small || large.udid !== small.udid)) out.push({ d: large, why: "largest" });
    if (!out.length) out.push({ d: phones[phones.length - 1], why: "only" });
    return out;
  }

  if (!runtimes.length) {
    fail("no available iOS simulator runtime found");
  } else {
    const newest = runtimes[runtimes.length - 1];
    const buildDev = (devJson.devices[newest.identifier] || []).filter(d => d.isAvailable)[0];
    const dd = path.join(os.tmpdir(), "ikasi-preflight-dd");
    function build() {
      return sh("xcodebuild", [
        "-project", "ios/App/App.xcodeproj", "-scheme", "App", "-configuration", "Debug",
        "-destination", "platform=iOS Simulator,id=" + buildDev.udid,
        "-derivedDataPath", dd, "build"
      ], { cwd: ROOT, timeout: 900000, maxBuffer: 64 * 1024 * 1024 });
    }
    // The derived data is reused so the common run stays fast, but a stale
    // Swift Package artifact cache there fails the build for reasons that have
    // nothing to do with the app:
    //   error: There is no Info.plist found at .../Cordova.xcframework/Info.plist
    // A tool that cries wolf stops being read, so a failure gets one clean
    // retry before it is believed.
    let b = build();
    if (!b.ok) {
      console.log("  build failed, retrying once with clean derived data");
      fs.rmSync(dd, { recursive: true, force: true });
      b = build();
    }

    if (!b.ok) {
      fail("xcodebuild failed");
      const tail = b.out.trim().split("\n").filter(l => /error:/i.test(l)).slice(-4);
      for (const l of (tail.length ? tail : b.out.trim().split("\n").slice(-4))) {
        console.log("      " + l.trim().slice(0, 150));
      }
    } else {
      const app = path.join(dd, "Build/Products/Debug-iphonesimulator/App.app");
      if (plist("UIApplicationSceneManifest", path.join(app, "Info.plist")) === null) {
        fail("the BUILT app has no scene manifest", "Xcode may be caching a stale Info.plist");
      } else {
        pass("built app carries the scene manifest");
      }

      const shotDir = path.join(ROOT, "tools/.preflight-shots");
      fs.rmSync(shotDir, { recursive: true, force: true });
      fs.mkdirSync(shotDir, { recursive: true });

      /*
       * Has it drawn anything?
       *
       * Three numbers come out of each screenshot. The one that decides is how
       * much of the lower half is dark. The loading screen has the whole scene
       * at the top, sheep and all, but only blank white and gray cards below
       * it. Once the app has loaded, that half has words and buttons in it,
       * on the home screen and on the sheets that cover it on a first launch.
       *
       * It used to be the share of the whole screen that was far from cream.
       * That stopped working in 1.17, when the scene arrived. It is on both
       * screens and fills most of the score, so on the same phone the loading
       * screen scored 29 and the loaded app 28.
       *
       * Black is the other thing to rule out. The app shows nothing but black
       * for its first seconds while it waits on its first frame, and that is
       * 100 percent dark. So the share is held between two bounds. The strip
       * at the bottom is left out, because the home indicator is black there
       * on every screen.
       *
       * The iPhone's own home screen has to be ruled out too. While a slow
       * launch is still opening, that is what the picture shows, and its icons
       * score like words. The app's lower half is mostly white or cream, and
       * the iPhone's wallpaper is not, so that share has a floor.
       *
       * The last number, how much of the whole screen is far from cream,
       * only picks the message when a launch fails. It tells a bare cream
       * screen, which is a webview that never loaded, from a loading screen
       * that never finished.
       *
       * No image library, because the gate should not grow dependencies to
       * check a PNG. sips ships with macOS and writes BMP, which is a header
       * followed by raw rows, and plain Node can read that.
       */
      const CREAM = [0xF8, 0xF7, 0xF5];
      const PROBE_W = 240, PROBE_H = 480;  // small, but text still reads as dark
      const LOW_FROM = 0.5, LOW_TO = 0.94; // the lower half, without the home indicator
      const DARK = 140;       // brightness, 0 to 255, under which a pixel is dark
      const DRAWN_PCT = 0.5;  // share of the lower half that has to be dark
      const DRAWN_MAX = 85;   // above this it is one flat color, not the app
      const PAPER = 40;       // per channel, how near cream counts as the app's page
      const PAPER_PCT = 40;   // share of the lower half that has to be the page
      const OFF_CREAM = 80;   // per channel, how far from cream counts as covered
      const BLANK_PCT = 10;   // whole screen covered less than this is a bare page
      const SETTLE = 4;       // seconds before the first look
      const POLL = 2;         // seconds between looks after that
      const BUDGET = 30;      // seconds before a screen is called blank
      // Separate from BUDGET on purpose. How long the process takes to appear
      // is a fact about the simulator, not about the app: timed across one
      // matrix on 2026-11-15 it ranged from 2.3s to 21.2s on the same build,
      // and boot itself ranged from 2.9s to 31.2s, with no relation to where
      // the device fell in the run. Counting that against the drawing budget
      // is what made a loaded machine look like a crash.
      const START_BUDGET = 60;
      const bmpPath = path.join(os.tmpdir(), "ikasi-preflight-probe.bmp");

      // The three numbers above, as percents, or null if the image could not be
      // measured at all.
      function measure(png) {
        fs.rmSync(bmpPath, { force: true });
        const r = sh("sips", ["-z", String(PROBE_H), String(PROBE_W),
          "--setProperty", "format", "bmp", png, "--out", bmpPath]);
        if (!r.ok || !fs.existsSync(bmpPath)) return null;
        const b = fs.readFileSync(bmpPath);
        if (b.length < 54) return null;
        const off = b.readUInt32LE(10);
        const w = b.readInt32LE(18);
        const rows = b.readInt32LE(22);   // negative when the top row comes first
        const h = Math.abs(rows);
        const bpp = b.readUInt16LE(28);
        if (!w || !h || (bpp !== 24 && bpp !== 32)) return null;
        const stride = Math.floor((bpp * w + 31) / 32) * 4;
        let covered = 0, total = 0, dark = 0, low = 0, paper = 0;
        for (let y = 0; y < h; y++) {
          const at = (rows > 0 ? h - 1 - y : y) / h;   // 0 is the top of the screen
          const lower = at >= LOW_FROM && at < LOW_TO;
          for (let x = 0; x < w; x++) {
            const i = off + y * stride + x * (bpp / 8);
            if (i + 2 >= b.length) continue;
            // BMP rows are BGR, not RGB.
            const R = b[i + 2], G = b[i + 1], B = b[i];
            total++;
            const far = Math.max(Math.abs(R - CREAM[0]), Math.abs(G - CREAM[1]),
                                 Math.abs(B - CREAM[2]));
            if (far > OFF_CREAM) covered++;
            if (!lower) continue;
            low++;
            if (far <= PAPER) paper++;
            if (0.299 * R + 0.587 * G + 0.114 * B < DARK) dark++;
          }
        }
        if (!total || !low) return null;
        return { dark: Math.round((dark * 1000) / low) / 10,
                 paper: Math.round((paper * 100) / low),
                 covered: Math.round((covered * 100) / total) };
      }

      /*
       * Measured 2026-12-26 on 1.17, at three phone sizes in five scenes. The
       * loading screen scored 0 all fifteen times, and the loaded home screen
       * 1.4 to 3.3. A copy of the app frozen while loading scored 0 on a
       * simulator too, and a normal first launch 14.8. So the bar is 0.5. If
       * the loading screen ever gets words in it, this has to change.
       */
      function isDrawn(d) {
        return d !== null && d.dark >= DRAWN_PCT && d.dark <= DRAWN_MAX && d.paper >= PAPER_PCT;
      }

      console.log("\npreflight: launch matrix");
      for (const rt of runtimes) {
        for (const { d, why } of pick(devJson.devices[rt.identifier] || [])) {
          const label = rt.name.padEnd(9) + " " + d.name.padEnd(18) + "(" + why + ")";
          sh("xcrun", ["simctl", "boot", d.udid]);
          const booted = sh("xcrun", ["simctl", "bootstatus", d.udid, "-b"], { timeout: 240000 });
          if (!booted.ok) { warn(label, "could not boot, skipped"); continue; }
          sh("xcrun", ["simctl", "uninstall", d.udid, "com.ikasiandgo.app"]);
          const inst = sh("xcrun", ["simctl", "install", d.udid, app]);
          if (!inst.ok) { warn(label, "install failed, skipped"); continue; }
          const shot = path.join(shotDir, (rt.name + "-" + d.name).replace(/[^\w.-]+/g, "_") + ".png");

          // Launch it, then watch until it draws or the budget runs out.
          const running = () => /ikasiandgo/i.test(
            sh("xcrun", ["simctl", "spawn", d.udid, "launchctl", "list"]).out);

          function watchLaunch() {
            sh("xcrun", ["simctl", "launch", d.udid, "com.ikasiandgo.app"]);
            execFileSync("/bin/sleep", [String(SETTLE)]);

            // First wait for the process to exist at all. It is not drawing yet
            // and it has not died: on a busy machine the simulator simply has
            // not got there. Treating that as a death is what reported "the app
            // did not stay running" for a build that was fine.
            let started = SETTLE, ever = running();
            while (!ever && started < START_BUDGET) {
              execFileSync("/bin/sleep", [String(POLL)]);
              started += POLL;
              ever = running();
            }
            if (!ever) return { waited: started, started, ever, live: false, drawn: null };

            // Only now does the clock that judges the app start, and only now
            // does the process going away mean it died rather than that it had
            // not yet arrived.
            let waited = 0, live = true, drawn = null;
            for (;;) {
              live = running();
              if (!live) break;
              sh("xcrun", ["simctl", "io", d.udid, "screenshot", "--type=png", shot]);
              drawn = measure(shot);
              // Keep looking while the score is outside the bounds at either
              // end. Both blankness and the black placeholder are states the app
              // is expected to pass through, so neither one ends the wait early.
              if (drawn === null || isDrawn(drawn) || waited >= BUDGET) break;
              execFileSync("/bin/sleep", [String(POLL)]);
              waited += POLL;
            }
            return { waited, started, ever, live, drawn };
          }

          /*
           * A screen that never drew gets one relaunch before it is believed,
           * the same courtesy the build itself gets further up.
           *
           * On 2026-11-12 the iPhone 18 Pro Max sat blank for the whole 30
           * seconds on the sixth device of a run, then drew in 8 on the very
           * next launch, same build, same device. Nothing was wrong with the
           * app. A gate that fails a good build stops being read, and a gate
           * nobody reads is how the scene crash shipped three times.
           *
           * A process that died is not retried. That is the crash this file
           * exists to catch, and it gets reported the first time it happens.
           */
          let { waited, started, ever, live, drawn } = watchLaunch();
          let relaunched = false;
          if (live && drawn !== null && !isDrawn(drawn)) {
            relaunched = true;
            sh("xcrun", ["simctl", "terminate", d.udid, "com.ikasiandgo.app"]);
            ({ waited, started, ever, live, drawn } = watchLaunch());
          }
          const after = relaunched ? " after a relaunch" : "";
          // What a person cares about is how long it took from the tap,
          // so the headline number stays the whole wait. The split only
          // decides what counts against the app.
          const total = started + waited;

          if (!ever) {
            // Never appeared at all. Worth saying separately: a process that
            // started and then vanished is the launch crash this file exists
            // to catch, while one that never arrived is more often the host.
            fail(label, "the app never started, " + START_BUDGET + "s after launch" + after);
            console.log("      Nothing was ever listed for the bundle id. That is a launch that");
            console.log("      did not take, not a crash: a crash shows up and then goes away.");
          } else if (!live) {
            fail(label, "the app started and then died" + after);
          } else if (drawn === null) {
            warn(label, "running after " + total + "s, but the screenshot could not be measured");
          } else if (isDrawn(drawn)) {
            pass(label, "drew in " + total + "s" + after + "  (" + drawn.dark + "% of the lower half)");
            // Neither is a failure, but both are the 1.6 bug in slow motion,
            // and the next device or the next runtime may be the one that
            // runs out. A device that only drew the second time is the louder
            // of the two: it spent a whole budget showing a user nothing.
            if (relaunched) {
              warn(label, "drew only on the second launch, the first showed nothing for " +
                BUDGET + "s");
            } else if (waited > BUDGET / 2) {
              warn(label, "took " + waited + "s of the " + BUDGET + "s allowed to draw");
            }
            // Not the app's fault and not counted against it, but a machine
            // this slow to start a process is worth knowing about before the
            // numbers above get read as anything.
            if (started > SETTLE + POLL * 2) {
              warn(label, "the simulator took " + started + "s just to start the process");
            }
          } else if (drawn.dark > DRAWN_MAX) {
            fail(label, "still one flat dark screen after " + total + "s" + after + "  (" + drawn.dark +
              "% of the lower half, expected at most " + DRAWN_MAX + "%)");
            console.log("      The process is alive and the screen is a single dark color.");
            console.log("      That is the launch placeholder: no first frame ever arrived.");
          } else if (drawn.dark >= DRAWN_PCT && drawn.paper < PAPER_PCT) {
            fail(label, "the app's page never came up in " + total + "s" + after + "  (" + drawn.paper +
              "% of the lower half, needs " + PAPER_PCT + "%)");
            console.log("      The process is alive, but the picture is not the app. Open the shot");
            console.log("      below: it is most likely the iPhone's own home screen.");
          } else if (drawn.covered < BLANK_PCT) {
            fail(label, "still blank after " + total + "s" + after + "  (" + drawn.dark +
              "% of the lower half, needs " + DRAWN_PCT + "%)");
            console.log("      The process is alive and drawing nothing. Open the shot below:");
            console.log("      a bare cream screen is a webview that never loaded.");
          } else {
            // Raising the bar past the skeleton made this its own outcome. It
            // is not the blank screen above: something drew, it just never
            // became a screen with any content on it.
            fail(label, "stopped part drawn after " + total + "s" + after + "  (" + drawn.dark +
              "% of the lower half, needs " + DRAWN_PCT + "%)");
            console.log("      The process is alive and the frame is stuck partway. Open the shot");
            console.log("      below: placeholder cards with no text are vocabulary that never came.");
          }
          sh("xcrun", ["simctl", "shutdown", d.udid]);
        }
      }
      console.log("\n  screenshots: tools/.preflight-shots/");
    }
  }
}

/* ------------------------------------------------------------------ verdict */

console.log("");
if (failures) {
  console.log("preflight: " + failures + " failure" + (failures === 1 ? "" : "s") +
    (warnings ? ", " + warnings + " warning" + (warnings === 1 ? "" : "s") : "") +
    ". Do not archive.\n");
  process.exit(1);
}
console.log("preflight: clear to archive " + VERSION + " (" + BUILD + ")" +
  (warnings ? ", with " + warnings + " warning" + (warnings === 1 ? "" : "s") + " above" : "") + ".\n");
