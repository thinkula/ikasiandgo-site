/*
 * The daily reminder. Deals plans the way the app does and holds them to what
 * the Menu promises: none on a day already practiced, none in the past, 14 days
 * at most, the time the learner picked in any time zone and across the clock
 * change, and lines that match Txiki's real next stop.
 *
 *   node tools/check-reminder.js
 */
const fs = require("fs"), path = require("path"), cp = require("child_process");
// The clock change is checked where it happens. Node reads TZ once, at start.
const ZONES = ["Europe/Madrid", "America/New_York", "Asia/Tokyo"];
if (!process.env.REM_ZONE) {
  let bad = 0;
  for (const z of ZONES) bad += cp.spawnSync(process.execPath, [__filename], { env: Object.assign({}, process.env, { TZ: z, REM_ZONE: z }), stdio: "inherit" }).status ? 1 : 0;
  console.log(bad ? "check-reminder: problems in " + bad + " time zones" : "check-reminder: clean in " + ZONES.length + " time zones");
  process.exit(bad ? 1 : 0);
}
const src = fs.readFileSync(path.join(__dirname, "../src/App.jsx"), "utf8");
const vocab = JSON.parse(fs.readFileSync(path.join(__dirname, "../vocabulary.json"), "utf8")).vocabulary;
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error("could not find " + a); return src.slice(i, j); };
const code = cut("\nvar TRIP=[", "\n];") + "\n];" + cut("\nfunction tripAt(", "\nfunction TripPicture");
const load = es => new Function("TX", "window", code.replace(/function RemTime[\s\S]*$/, "") + "\nreturn {plan:remPlan,clock:remClock,TRIP:TRIP,DAYS:REM_DAYS};")((en, sp) => es ? sp : en, {});
const problems = new Set(), bad = x => problems.add(x);
const kaixo = vocab.find(w => w.id === "kaixo");
if (!kaixo || kaixo.cefr !== "A1") bad("the title Kaixo! has no free card");
const pad = n => ("0" + n).slice(-2);
let dealt = 0;
for (const es of [false, true]) {
  const app = load(es), N = app.TRIP.length;
  // Every day of 2027, at three times of day, for four reminder times.
  for (let day = 0; day < 365; day += 1) for (const at of [0, 700, 1300]) for (const time of ["00:00", "02:30", "19:00", "23:59"]) for (const practiced of [false, true]) {
    const now = new Date(2027, 0, 1 + day, Math.floor(at / 60), at % 60), n = day % 23;
    const plan = app.plan(now, time, practiced, n), ids = {}, days = {};
    dealt += plan.length;
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join("-");
    const hm = time.split(":").map(Number), ahead = hm[0] * 60 + hm[1] > at;
    if (plan.length !== (ahead && !practiced ? 14 : 13)) bad(plan.length + " days dealt at " + now);
    for (const x of plan) {
      const o = x.schedule.on, key = [o.year, o.month, o.day].join("-");
      if (ids[x.id]) bad("the same id twice"); ids[x.id] = 1;
      if (days[key]) bad("two on one day " + key); days[key] = 1;
      if (key === today && (practiced || !ahead)) bad("one for today when there should be none");
      if (pad(o.hour) + ":" + pad(o.minute) !== time) bad("wrong time " + o.hour + ":" + o.minute);
      const d = new Date(o.year, o.month - 1, o.day, 12);
      if (d.getMonth() + 1 !== o.month || d.getDate() !== o.day) bad("no such day " + key);
      if (d < new Date(now.getFullYear(), now.getMonth(), now.getDate()) || d - now > 14.5 * 864e5) bad("day out of range " + key);
      if (x.title !== "Kaixo!") bad("title " + x.title);
      if (/[\u2013\u2014]|undefined|NaN/.test(x.body) || !/[.?]$/.test(x.body)) bad("body " + x.body);
      if (x.body.length > 80) bad("too long for a reminder: " + x.body);
      const stop = x.body.match(/(?:goes to|irá a) (.+)\.$/);
      if (stop && stop[1] !== app.TRIP[n % N].name) bad("names " + stop[1] + ", but the next stop is " + app.TRIP[n % N].name);
    }
    const kinds = plan.map(x => x.body);
    for (let i = 1; i < kinds.length; i++) if (kinds[i] === kinds[i - 1]) bad("the same line two days running");
    if (new Set(kinds).size !== 3) bad("not all three lines come up");
    // Dealing again tomorrow must not change what a later day says.
    const later = app.plan(new Date(now.getTime() + 864e5), time, false, n), by = {};
    later.forEach(x => { const o = x.schedule.on; by[[o.year, o.month, o.day].join("-")] = x.body; });
    plan.forEach(x => { const o = x.schedule.on, k = [o.year, o.month, o.day].join("-"); if (by[k] && by[k] !== x.body) bad("a day's line changed when dealt again"); });
  }
  for (const v of ["", null, "25:00", "7:00", "19:60", "abc"]) if (app.clock(v) !== "19:00") bad("a bad saved time " + v + " is not put right");
}
problems.forEach(x => console.log("  " + x));
console.log("check-reminder: " + process.env.REM_ZONE + ", " + dealt + " reminders dealt, " + (problems.size ? problems.size + " problems" : "clean"));
process.exit(problems.size ? 1 : 0);
