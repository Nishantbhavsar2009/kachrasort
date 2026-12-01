// Browser regression tests. Usage: node tests/smoke.mjs <base_url>   (needs `npm i playwright` + `npx playwright install chromium`)
// Exits non-zero on any failed assertion.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import path from "node:path";
const base = (process.argv[2] || "http://localhost:8080/").replace(/\/?$/, "/");
const STREAM = { battery: "Special care waste", biological: "Wet waste", cardboard: "Dry waste", clothes: "Dry waste", glass: "Dry waste", metal: "Dry waste", paper: "Dry waste", plastic: "Dry waste", shoes: "Dry waste" };
const b = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] }); const ctx = await b.newContext({ permissions: ["camera"] }); const p = await ctx.newPage(); const errs = [];
p.on("pageerror", (e) => errs.push(String(e))); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
let fails = 0; const t = async (name, fn) => { try { await fn(); console.log("PASS", name); } catch (e) { fails++; console.log("FAIL", name, "-", e.message.split("\n")[0]); } };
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
  await p.setInputFiles("#file", path.resolve(new URL("../public/samples/biological_1.jpg", import.meta.url).pathname)); await waitResult();
  assert.equal(await visible("#ask"), true);
  await p.evaluate(() => { const b = document.querySelector('.askbtns button[data-s="wet"]'); b.click(); b.click(); b.click(); });
  const n = await p.evaluate(() => JSON.parse(localStorage.getItem("kachrasort.log2") || "[]").length);
  assert.equal(n, 1, "log entries " + n); assert.equal(await visible("#ask"), false);
});
await t("failed inference clears previous advice", async () => {
  await clickSample("battery_1.jpg"); assert.equal((await p.textContent("#binname")).trim(), "Special care waste");
  await p.evaluate(() => { window.__run = session.run; session.run = async () => { throw new Error("forced"); }; });
  await p.setInputFiles("#file", path.resolve(new URL("../public/samples/paper_1.jpg", import.meta.url).pathname));
  await p.waitForFunction(() => document.getElementById("status").textContent.startsWith("Could not classify"));
  assert.equal(await visible("#result"), false, "stale result still visible");
  await p.evaluate(() => { session.run = window.__run; });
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
  await p.setInputFiles("#file", path.resolve(new URL("../public/samples/paper_1.jpg", import.meta.url).pathname)); await waitResult();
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
await t("no console/page errors", async () => { const x = errs.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource|forced/.test(e)); assert.deepEqual(x, [], JSON.stringify(x).slice(0, 300)); });
await p.goto(base); await p.waitForTimeout(1500); await clickSample("trash_2.jpg"); await p.screenshot({ path: process.env.SHOT || "/tmp/kachra_scan.png", fullPage: true });
await b.close(); console.log(fails ? `${fails} FAILED` : "ALL PASSED"); process.exit(fails ? 1 : 0);
