// Browser regression tests. Usage: node tests/smoke.mjs <base_url>   (needs `npm i playwright` + `npx playwright install chromium`)
// Exits non-zero on any failed assertion.
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";   // lets us count service-worker downloads too
// Optionally reuse an existing installation without adding dependencies to this static app.
const { chromium, devices } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";   // decodes %20 so the suite runs from a folder with spaces
const base = (process.argv[2] || "http://localhost:8080/").replace(/\/?$/, "/");
const STREAM = { battery: "Special care waste", biological: "Wet waste", cardboard: "Dry waste", clothes: "Dry waste", glass: "Dry waste", metal: "Dry waste", paper: "Dry waste", plastic: "Dry waste", shoes: "Dry waste" };
const b = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] }); const ctx = await b.newContext({ permissions: ["camera"] }); const p = await ctx.newPage(); const errs = [];
p.on("pageerror", (e) => errs.push(String(e))); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
let fails = 0; const t = async (name, fn) => { try { await fn(); console.log("PASS", name); } catch (e) { fails++; console.log("FAIL", name, "-", e.message.replace(/\n/g, " ")); } };
await p.goto(base); await p.waitForFunction(() => document.getElementById("status").textContent.startsWith("Model ready"), null, { timeout: 90000 });
const samples = await (await p.request.get(base + "samples/index.json")).json();
const visible = (sel) => p.isVisible(sel);
const waitResult = () => p.waitForSelector("#result:not([hidden])", { timeout: 20000 });
const clickSample = async (file) => { await p.click(`#samples button:has(img[src$="${file}"])`); await waitResult(); };

await t("every sample: stream matches class, or app abstains; scoring hidden for samples", async () => {
  let ok = 0;
  for (const s of samples) {
    await clickSample(s.file);
    const bin = (await p.textContent("#binname")).trim();
    if (s.cls !== "trash") { assert.ok(bin === STREAM[s.cls] || bin === "Not sure", `${s.file} -> ${bin}`); if (bin === STREAM[s.cls]) ok++; }
    assert.equal(await visible("#ask"), false, "ask visible on sample " + s.file);
  }
  assert.ok(ok >= 16, "only " + ok + " of 18 non-trash samples answered correctly");
});
await t("trash samples (diaper / toothbrush) never get ordinary dry advice", async () => {
  for (const f of ["trash_1.jpg", "trash_2.jpg"]) {
    await clickSample(f);
    const bin = (await p.textContent("#binname")).trim(), tip = await p.textContent("#tip");
    assert.ok(bin === "Check before binning" || bin === "Not sure", f + " -> " + bin);
    assert.ok(!/^Dry/.test(bin)); assert.ok(/SANITARY/.test(tip) && /SPECIAL CARE/.test(tip), "checklist missing");
    assert.ok(!/as reject/.test(tip));
    assert.equal(await visible("#ask"), false);
  }
});
await t("upload: log once, double-click does not duplicate, abstained/ sample never logged", async () => {
  await p.evaluate(() => localStorage.clear());
  await p.setInputFiles("#file", path.resolve(fileURLToPath(new URL("../public/samples/biological_1.jpg", import.meta.url)))); await waitResult();
  assert.equal(await visible("#ask"), true);
  await p.evaluate(() => { const b = document.querySelector('.askbtns button[data-s="wet"]'); b.click(); b.click(); b.click(); });
  const n = await p.evaluate(() => JSON.parse(localStorage.getItem("kachrasort.log2") || "[]").length);
  assert.equal(n, 1, "log entries " + n); assert.equal(await visible("#ask"), false);
});
await t("one-tap demo button answers with a visible 'why' panel (top guesses, rule step, on-device time)", async () => {
  await p.click("#btn-demo"); await waitResult();
  assert.equal((await p.textContent("#binname")).trim(), "Special care waste");
  assert.equal(await visible("#why"), true);
  const why = await p.textContent("#why");
  assert.match(why, /top 3 guesses/); assert.match(why, /maps it to Special care waste/); assert.match(why, /on this device in \d+ ms/);
  assert.equal(await p.locator("#why li").count(), 3);
});
await t("failed inference clears previous advice", async () => {
  await clickSample("battery_1.jpg"); assert.equal((await p.textContent("#binname")).trim(), "Special care waste");
  await p.evaluate(() => { window.__run = session.run; session.run = async () => { throw new Error("forced"); }; });
  await p.setInputFiles("#file", path.resolve(fileURLToPath(new URL("../public/samples/paper_1.jpg", import.meta.url))));
  await p.waitForFunction(() => document.getElementById("status").textContent.startsWith("Could not classify"));
  assert.equal(await visible("#result"), false, "stale result still visible");
  await p.evaluate(() => { session.run = window.__run; });
});
await t("new selection suppresses an older in-flight result and its logging controls", async () => {
  await p.evaluate(async () => {
    window.__originalRun = session.run;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const original = session.run.bind(session);
    session.run = async (...args) => { await gate; return original(...args); };
    window.__releaseOld = release;
    // Wait until the first image has actually entered inference before selecting another.
    window.__oldSelection = classifyUrl("samples/biological_1.jpg", false);
  });
  await p.waitForFunction(() => busy);
  await p.evaluate(() => { window.__newSelection = classifyUrl("samples/battery_1.jpg", true); });
  assert.equal(await visible("#result"), false);
  assert.equal(await visible("#ask"), false);
  await p.evaluate(async () => { window.__releaseOld(); await Promise.all([window.__oldSelection, window.__newSelection]); });
  await waitResult();
  assert.equal((await p.textContent("#binname")).trim(), "Special care waste");
  assert.equal(await visible("#ask"), false, "obsolete upload became loggable");
  await p.evaluate(() => { session.run = window.__originalRun; });
});
await t("offline: cache verified, then reload offline and classify", async () => {
  await p.waitForFunction(() => document.getElementById("net").textContent === "offline-ready", null, { timeout: 60000 });
  await ctx.setOffline(true); await p.reload();
  await p.waitForFunction(() => document.getElementById("status").textContent.startsWith("Model ready"), null, { timeout: 60000 });
  await clickSample("plastic_1.jpg"); assert.ok((await p.textContent("#binname")).length > 0); await ctx.setOffline(false);
});
await t("every confident result carries the safety check; forced abstention gives no categorical advice", async () => {
  await clickSample("plastic_1.jpg"); assert.equal(await visible("#safety"), true, "safety strip missing next to a confident result");
  assert.match(await p.textContent("#safety summary"), /medicines, bulbs, batteries and electronics/);
  await p.evaluate(() => { window.__thr = card.test_selective.threshold; card.test_selective.threshold = 1.01; });
  await clickSample("biological_1.jpg");
  assert.equal((await p.textContent("#binname")).trim(), "Not sure"); assert.equal(await visible("#ask"), false, "scoring offered on abstention");
  const tip = await p.textContent("#tip"); assert.ok(!/wet bin|dry bin/i.test(tip), "categorical advice on abstention: " + tip);
  assert.equal(await p.evaluate(() => document.getElementById("safety").open), true, "checklist not open on abstention");
  await p.evaluate(() => { card.test_selective.threshold = window.__thr; });
});
await t("Live mode: tick stays on, inference repeats, untick / leaving Scan stops it", async () => {
  await p.click("#btn-cam"); await p.waitForSelector("#video:not([hidden])", { timeout: 15000 });
  await p.evaluate(() => { window.__n = 0; const r = session.run.bind(session); session.run = (...a) => { window.__n++; return r(...a); }; });
  await p.check("#live"); assert.equal(await p.isChecked("#live"), true, "Live box unticked itself");
  await p.waitForFunction(() => window.__n >= 3, null, { timeout: 15000 });
  await p.uncheck("#live"); await p.waitForTimeout(300); const n1 = await p.evaluate(() => window.__n); await p.waitForTimeout(1500);
  assert.equal(await p.evaluate(() => window.__n), n1, "still classifying after untick");
  await p.check("#live"); await p.click('nav button[data-tab="score"]'); assert.equal(await p.isChecked("#live"), false, "Live not stopped when leaving Scan");
  await p.click('nav button[data-tab="scan"]'); await p.click("#btn-cam"); // stop camera
  
});
await t("mobile 360px: practice buttons do not overflow", async () => {
  await p.setViewportSize({ width: 360, height: 800 });
  await p.setInputFiles("#file", path.resolve(fileURLToPath(new URL("../public/samples/paper_1.jpg", import.meta.url)))); await waitResult();
  if (await visible("#ask")) { const over = await p.evaluate(() => { const b = [...document.querySelectorAll(".askbtns button")]; return Math.max(...b.map((x) => x.getBoundingClientRect().right)) - document.documentElement.clientWidth; }); assert.ok(over <= 0, "overflow px " + over); }
  await p.setViewportSize({ width: 1280, height: 900 });
});
await t("first install fails -> failure + Retry shown -> retry succeeds -> offline reload classifies a fresh sample", async () => {
  const c2 = await b.newContext(); let blocked = true;
  await c2.route("**/model/kachrasort.onnx", (r) => (blocked ? r.abort() : r.continue()));
  const q = await c2.newPage(); await q.goto(base);
  await q.waitForFunction(() => /tap retry/.test(document.getElementById("net").textContent), null, { timeout: 90000 });
  assert.equal(await q.isVisible("#btn-retry"), true, "no retry button");
  blocked = false; await q.click("#btn-retry");
  await q.waitForFunction(() => document.getElementById("net").textContent === "offline-ready", null, { timeout: 90000 });
  await c2.setOffline(true); await q.reload();
  await q.waitForFunction(() => document.getElementById("status").textContent.startsWith("Model ready"), null, { timeout: 60000 });
  await q.click('#samples button:has(img[src$="paper_2.jpg"])'); await q.waitForSelector("#result:not([hidden])"); assert.ok((await q.textContent("#binname")).length > 0);
  await c2.close();
});
await t("first visit downloads the model and runtime once (page + service worker combined)", async () => {
  const c = await b.newContext(); const n = {};
  c.on("requestfinished", (r) => { const u = new URL(r.url()).pathname; if (/kachrasort\.onnx$|\.wasm$/.test(u)) n[u] = (n[u] || 0) + 1; });
  const q = await c.newPage(); await q.goto(base);
  await q.waitForFunction(() => document.getElementById("net").textContent === "offline-ready", null, { timeout: 120000 });
  assert.deepEqual(Object.values(n), [1, 1], JSON.stringify(n)); await c.close();
});
await t("phone first screen: samples visible without scrolling; tap before model is ready is queued, then answered and scrolled into view", async () => {
  const c = await b.newContext({ ...devices["Pixel 7"] }); let release; const gate = new Promise((r) => (release = r));
  await c.route("**/model/kachrasort.onnx", async (r) => { await gate; r.continue(); });
  const q = await c.newPage(); await q.goto(base); await q.waitForSelector("#samples button");
  const top = await q.evaluate(() => document.querySelector("#samples button").getBoundingClientRect().top);
  assert.ok(top < (await q.evaluate(() => innerHeight)), "first sample at y=" + top + " is below the fold");
  await q.locator('#samples button:has(img[src$="battery_1.jpg"])').click();
  await q.waitForFunction(() => /as soon as the model finishes/.test(document.getElementById("status").textContent), null, { timeout: 10000 });
  release(); await q.waitForSelector("#result:not([hidden])", { timeout: 60000 });
  assert.equal((await q.textContent("#binname")).trim(), "Special care waste");
  const bc = await q.evaluate(() => { const r = document.getElementById("bincard").getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; });
  await q.waitForTimeout(800); assert.ok(await q.evaluate(() => { const r = document.getElementById("bincard").getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; }) || bc, "answer not in view");
  await c.close();
});
await t("camera permission denied: plain-language guidance, no camera controls left behind", async () => {
  // Headless Chromium cannot show a permission prompt, so simulate the user tapping "Block" (NotAllowedError).
  const b2 = await chromium.launch(); const c2 = await b2.newContext();
  await c2.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError")); });
  const q = await c2.newPage();
  await q.goto(base); await q.click("#btn-cam"); await q.waitForFunction(() => /permission was blocked|No camera|not available|cannot open/.test(document.getElementById("status").textContent), null, { timeout: 15000 });
  assert.match(await q.textContent("#status"), /permission was blocked/); assert.equal(await q.isVisible("#btn-snap"), false); assert.equal(await q.isVisible("#live"), false);
  assert.equal((await q.textContent("#btn-cam")).trim(), "Start camera"); await b2.close();
});
await t("typed lookup: items the model cannot see get a stream (not the AI), unknown text gets the checklist, nothing is logged", async () => {
  await p.evaluate(() => localStorage.clear());
  for (const [q, want] of [["tablet strip", "Special care waste"], ["used diaper", "Sanitary waste"], ["CFL bulb", "Special care waste"], ["banana peel", "Wet waste"], ["pill bottle", "Special care waste"], ["paint tin", "Check before binning"], ["दवा", "Special care waste"], ["glasses", "Check before binning"]]) {
    await p.fill("#lookup-q", q); await p.press("#lookup-q", "Enter"); await waitResult();
    assert.equal((await p.textContent("#binname")).trim(), want, q);
    assert.match(await p.textContent("#conf"), /not the AI model/); assert.equal(await visible("#ask"), false); assert.equal(await visible("#why"), false);
  }
  await p.fill("#lookup-q", "mystery object"); await p.click("#lookup button[type=submit]"); await waitResult();
  assert.equal((await p.textContent("#binname")).trim(), "Check before binning"); assert.match(await p.textContent("#tip"), /SANITARY/);
  assert.equal(await p.evaluate(() => localStorage.getItem("kachrasort.log2")), null);
  await p.fill("#lookup-q", "   "); await p.press("#lookup-q", "Enter"); assert.match(await p.textContent("#status"), /Type an item name/);
  await clickSample("battery_1.jpg"); assert.equal(await visible("#why"), true, "photo result after a lookup shows the why panel again");
});
await t("no console/page errors", async () => { const x = errs.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource|forced/.test(e)); assert.deepEqual(x, [], JSON.stringify(x).slice(0, 300)); });
await p.goto(base); await p.waitForTimeout(1500); await clickSample("trash_2.jpg"); await p.screenshot({ path: process.env.SHOT || "/tmp/kachra_scan.png", fullPage: true });
await b.close(); console.log(fails ? `${fails} FAILED` : "ALL PASSED"); process.exit(fails ? 1 : 0);
