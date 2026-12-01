// Node unit test: a failed model download must fail SW installation and leave no partial cache. Run: node tests/sw.test.mjs
import vm from "node:vm"; import fs from "node:fs"; import assert from "node:assert/strict";
async function run(failUrl, preload) {
  const stores = new Map(preload ? [["kachrasort-old", new Map([["model/kachrasort.onnx", {}]])]] : []), listeners = {};
  const caches = { open: async (n) => { stores.set(n, stores.get(n) || new Map()); return { put: async (u, r) => stores.get(n).set(u, r) }; }, delete: async (n) => stores.delete(n), keys: async () => [...stores.keys()], match: async () => undefined };
  const fetch = async (u) => (u === failUrl ? { ok: false, status: 503 } : u.endsWith("index.json") ? { ok: true, json: async () => [{ file: "a.jpg" }] } : { ok: true });
  const self = { addEventListener: (k, f) => (listeners[k] = f), skipWaiting() { self.skipped = true; }, clients: { claim() {} } };
  vm.runInNewContext(fs.readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), { self, caches, fetch, URL, location: { origin: "http://x" } });
  let p; listeners.install({ waitUntil: (x) => (p = x) }); let err = null; try { await p; } catch (e) { err = e; }
  return { err, stores, self };
}
let r = await run(null); assert.equal(r.err, null); assert.ok(r.self.skipped); assert.ok([...r.stores.values()][0].has("app.js")); assert.ok(![...r.stores.values()][0].has("model/kachrasort.onnx"), "big files must not be downloaded twice"); console.log("PASS clean install caches the app shell, not the big files (the page caches those once)");
r = await run("app.js"); assert.ok(r.err, "install should fail"); assert.equal(r.stores.size, 0); assert.ok(!r.self.skipped); console.log("PASS interrupted shell download fails install, no partial cache");
r = await run("app.js", true); assert.ok(r.err); assert.deepEqual([...r.stores.keys()], ["kachrasort-old"]); console.log("PASS failed update keeps the previous working cache");
// activate must keep the page-owned big-file cache and drop old shell caches
{
  const stores = new Map([["kachrasort-old", new Map()], ["kachrasort-big-1", new Map([["m", 1]])]]), listeners = {};
  const caches = { keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n) };
  const self = { addEventListener: (k, f) => (listeners[k] = f), clients: { claim() {} } };
  vm.runInNewContext(fs.readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), { self, caches, fetch: () => {}, URL, location: { origin: "http://x" } });
  let p; listeners.activate({ waitUntil: (x) => (p = x) }); await p;
  assert.deepEqual([...stores.keys()], ["kachrasort-big-1"]); console.log("PASS activate keeps the model cache, drops old shell caches");
}
