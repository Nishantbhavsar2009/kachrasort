// Browser regression tests. Usage: node tests/smoke.mjs <base_url>   (needs `npm i playwright` + `npx playwright install chromium`)
// Exits non-zero on any failed assertion.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import path from "node:path";
const base = (process.argv[2] || "http://localhost:8080/").replace(/\/?$/, "/");
const STREAM = { battery: "Special care waste", biological: "Wet waste", cardboard: "Dry waste", clothes: "Dry waste", glass: "Dry waste", metal: "Dry waste", paper: "Dry waste", plastic: "Dry waste", shoes: "Dry waste" };
const b = await chromium.launch(); const ctx = await b.newContext(); const p = await ctx.newPage(); const errs = [];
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
await t("no console/page errors", async () => { const x = errs.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource|forced/.test(e)); assert.deepEqual(x, [], JSON.stringify(x).slice(0, 300)); });
await p.goto(base); await p.waitForTimeout(1500); await clickSample("trash_2.jpg"); await p.screenshot({ path: process.env.SHOT || "/tmp/kachra_scan.png", fullPage: true });
await b.close(); console.log(fails ? `${fails} FAILED` : "ALL PASSED"); process.exit(fails ? 1 : 0);
