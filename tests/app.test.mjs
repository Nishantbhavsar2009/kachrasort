// Deterministic app regressions without a browser or additional dependencies.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";

const source = fs.readFileSync(new URL("../public/app.js", import.meta.url), "utf8")
  .replace(/const booting = boot\(\)\.catch\(\(\) => \{\}\);\s*checkOffline\(\);?\s*$/, "const booting = Promise.resolve();");
const href = "https://example.test/kachrasort/index.html";
const absolute = (path) => new URL(path, href).href;
const sizes = { "model/kachrasort.onnx": 16849368, "vendor/ort/ort-wasm-simd-threaded.wasm": 14848852 };
const core = ["index.html", "app.js", "style.css", "rules.json", "vendor/ort/ort.min.js", "vendor/ort/ort-wasm-simd-threaded.mjs", "model/model_card.json", "model/external_check.json", "samples/index.json"];
const tick = () => new Promise((resolve) => setImmediate(resolve));
function deferred() { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
function response(size = 1, json) { return { ok: true, headers: { get: () => "application/octet-stream" }, arrayBuffer: async () => new ArrayBuffer(size), json: async () => json, clone() { return this; } }; }
function worker(info = { shell: "kachrasort-v12", big: "kachrasort-big-1", core }) {
  return { state: "activated", postMessage(message, ports) { assert.equal(message.type, "CACHE_INFO"); ports[0].postMessage(info); } };
}
function harness(options = {}) {
  const elements = new Map(), buttons = ["dry", "wrong"].map((s) => ({ dataset: { s }, listeners: {}, addEventListener(k, f) { this.listeners[k] = f; } }));
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      id, hidden: true, textContent: "", checked: false, style: {}, dataset: {}, listeners: {}, children: [],
      classList: { toggle() {} }, addEventListener(k, f) { this.listeners[k] = f; }, setAttribute() {},
      append(...items) { this.children.push(...items); }, replaceChildren() {}, getBoundingClientRect: () => ({ top: 0, bottom: 10 }), scrollIntoView() {},
      getContext: () => ({ drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(224 * 224 * 4) }) }), play: async () => {},
    });
    return elements.get(id);
  }
  const stores = new Map(), cacheCalls = [], requests = [], images = [], storage = new Map();
  const cache = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return { match: async (url) => stores.get(name).get(absolute(String(url))), put: async (url, value) => stores.get(name).set(absolute(String(url)), value), delete: async (url) => stores.get(name).delete(absolute(String(url))) };
  };
  const caches = { open: async (name) => { cacheCalls.push(name); return cache(name); }, keys: async () => [...stores.keys()], delete: async (name) => stores.delete(name), match: async () => { throw new Error("global caches.match must not combine versions"); } };
  class MessageChannel {
    constructor() {
      this.port1 = { close() {}, start() {}, addEventListener: (kind, callback) => { if (kind === "message") this.port1.onmessage = callback; } };
      this.port2 = { postMessage: (data) => queueMicrotask(() => this.port1.onmessage?.({ data })), close() {} };
    }
  }
  const serviceWorker = { addEventListener() {}, controller: worker(), register: async () => ({ active: worker() }), ...options.serviceWorker };
  const navigator = { onLine: true, serviceWorker, mediaDevices: { getUserMedia: async () => { throw new Error("unexpected camera request"); } } };
  const context = vm.createContext({
    document: { getElementById: element, createElement: element, querySelectorAll: (selector) => selector === ".askbtns button" ? buttons : [] },
    window: { caches }, caches, navigator, location: { href, origin: new URL(href).origin }, URL, Response, MessageChannel,
    Image: class { constructor() { images.push(this); this.naturalWidth = this.naturalHeight = 224; } },
    fetch: async (url) => { requests.push(String(url)); if (options.fetch) return options.fetch(url); throw new Error("unexpected fetch: " + url); },
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    ort: { Tensor: class {} }, console: { warn() {}, error() {} }, addEventListener() {},
    setTimeout, clearTimeout, setInterval, clearInterval, innerHeight: 1000, matchMedia: () => ({ matches: true }),
  });
  vm.runInContext(source, context, { filename: "app.js" });
  return { context, elements, element, images, stores, cache, cacheCalls, requests, navigator, buttons, storage, run: (code) => vm.runInContext(code, context) };
}
function completeCache(h, shell = "kachrasort-v12") {
  const entries = new Map(core.map((path) => [absolute(path), response()]));
  entries.set(absolute("samples/index.json"), response(1, [{ file: "one.jpg" }, { file: "two.jpg" }]));
  for (const file of ["one.jpg", "two.jpg"]) entries.set(absolute("samples/" + file), response());
  h.stores.set(shell, entries);
  h.stores.set("kachrasort-big-1", new Map(Object.entries(sizes).map(([path, size]) => [absolute(path), response(size)])));
}
function inference(h) {
  const runs = [];
  h.context.modelRun = () => { const job = deferred(); runs.push(job); return job.promise; };
  h.run(`session = {run: modelRun}; card = {temperature: 1, classes: ["paper", "plastic"], test_selective: {threshold: 0.8}};
    rules = {classes: {paper: {label: "Paper", stream: "dry"}, plastic: {label: "Plastic", stream: "dry"}}, streams: {dry: {name: "Dry", bin: "dry", colour: "white"}}};`);
  return runs;
}
const result = { logits: { data: [10, 0] } };

test("offline readiness verifies the applicable worker's complete named shell and big caches", async () => {
  const h = harness(); completeCache(h);
  assert.equal(await h.run("offlineVerified()"), true);
  assert.ok(h.cacheCalls.includes("kachrasort-v12"));
  assert.ok(h.cacheCalls.includes("kachrasort-big-1"));
});
test("offline readiness rejects missing samples even when another cache supplies them", async () => {
  const h = harness(); completeCache(h);
  h.stores.get("kachrasort-v12").delete(absolute("samples/two.jpg"));
  h.stores.set("kachrasort-v11", new Map([[absolute("samples/two.jpg"), response()]]));
  assert.equal(await h.run("offlineVerified()"), false);
});
test("offline readiness rejects mixed shell versions and incorrectly sized large assets", async () => {
  const h = harness(); completeCache(h);
  h.stores.get("kachrasort-v12").delete(absolute("app.js"));
  h.stores.set("kachrasort-v11", new Map([[absolute("app.js"), response()]]));
  assert.equal(await h.run("offlineVerified()"), false);
  completeCache(h); h.stores.get("kachrasort-big-1").set(absolute("model/kachrasort.onnx"), response(4));
  assert.equal(await h.run("offlineVerified()"), false);
});
test("offline readiness requires a worker and supports the current registration before control", async () => {
  const h = harness({ serviceWorker: { controller: null } }); completeCache(h);
  assert.equal(await h.run("offlineVerified()"), false);
  h.context.active = worker(); h.run("swReg = {active};");
  assert.equal(await h.run("offlineVerified()"), true);
});
test("offline readiness follows an older controlling worker while an update is active", async () => {
  const h = harness({ serviceWorker: { controller: worker({ shell: "kachrasort-v11", big: "kachrasort-big-1", core }) } });
  completeCache(h, "kachrasort-v11"); h.context.active = worker(); h.run("swReg = {active};");
  assert.equal(await h.run("offlineVerified()"), true);
  assert.ok(h.cacheCalls.includes("kachrasort-v11"));
});
test("bigAsset reuses only an exact-size entry in its expected cache", async () => {
  const h = harness(); completeCache(h);
  const buf = await h.run('bigAsset("model/kachrasort.onnx")');
  assert.equal(buf.byteLength, sizes["model/kachrasort.onnx"]);
  assert.equal(h.requests.length, 0);
});
test("bigAsset downloads again after a corrupt expected-cache hit and ignores stale versions", async () => {
  for (const corruptCurrent of [false, true]) {
    const h = harness({ fetch: async () => response(sizes["model/kachrasort.onnx"]) });
    h.stores.set("kachrasort-big-old", new Map([[absolute("model/kachrasort.onnx"), response(sizes["model/kachrasort.onnx"])]]));
    if (corruptCurrent) h.stores.set("kachrasort-big-1", new Map([[absolute("model/kachrasort.onnx"), response(3)]]));
    assert.equal((await h.run('bigAsset("model/kachrasort.onnx")')).byteLength, sizes["model/kachrasort.onnx"]);
    assert.deepEqual(h.requests, [absolute("model/kachrasort.onnx")]);
    assert.equal((await h.cache("kachrasort-big-1").match(absolute("model/kachrasort.onnx"))).arrayBuffer instanceof Function, true);
  }
});
test("bigAsset rejects incomplete network downloads", async () => {
  const h = harness({ fetch: async () => response(3) });
  await assert.rejects(h.run('bigAsset("model/kachrasort.onnx")'), /incomplete/);
  assert.equal(h.stores.get("kachrasort-big-1")?.has(absolute("model/kachrasort.onnx")) || false, false);
});
test("an older image load cannot replace the latest selected image", async () => {
  const h = harness(); const runs = inference(h);
  const old = h.run('classifyUrl("old.jpg", false)'); const latest = h.run('classifyUrl("latest.jpg", false)');
  await h.images[0].onload();
  assert.equal(runs.length, 0, "obsolete image should never reach inference");
  const loaded = h.images[1].onload(); await tick(); assert.equal(runs.length, 1);
  runs[0].resolve(result); await loaded; await Promise.all([old, latest]);
  assert.equal(h.run("cur.generation === inputGeneration"), true);
});
test("an obsolete image error cannot erase newer advice", async () => {
  const h = harness(); const runs = inference(h);
  const old = h.run('classifyUrl("old.jpg", false)'); const latest = h.run('classifyUrl("latest.jpg", false)');
  const loaded = h.images[1].onload(); await tick(); runs[0].resolve(result); await loaded; await latest;
  const id = h.run("cur.id"); h.images[0].onerror(); await old;
  assert.equal(h.run("cur.id"), id); assert.equal(h.element("result").hidden, false);
});
test("a pending inference result or error cannot publish after a new selection", async () => {
  for (const rejects of [false, true]) {
    const h = harness(); const runs = inference(h);
    const old = h.run('classifyUrl("old.jpg", false)'); const loaded = h.images[0].onload(); await tick();
    const latest = h.run('classifyUrl("latest.jpg", false)');
    assert.equal(h.element("result").hidden, true);
    if (rejects) runs[0].reject(new Error("obsolete inference failure")); else runs[0].resolve(result);
    await loaded; await old;
    assert.equal(h.run("cur"), null); assert.equal(h.element("result").hidden, true);
    assert.equal(h.element("status").textContent, "Loading image...");
    h.images[1].onerror(); await latest;
  }
});
test("new input clears pending and visible advice, and stale advice cannot be logged", async () => {
  const h = harness(); inference(h);
  h.run('pending = {old: true}; cur = {answered: true, isSample: false, logged: false, cls: "paper", stream: "dry", generation: -1};');
  h.buttons[0].listeners.click();
  assert.equal(h.storage.size, 0, "stale advice must never be added to practice log");
  h.run("beginInput()");
  assert.equal(h.run("pending"), null); assert.equal(h.run("cur"), null);
  assert.equal(h.element("result").hidden, true);
});
test("early photo selections retain only the latest pending input after model loading", async () => {
  const h = harness();
  const old = h.run('classifyUrl("old.jpg", false)'); const latest = h.run('classifyUrl("latest.jpg", false)');
  await h.images[1].onload(); await latest; await h.images[0].onload(); await old;
  assert.equal(h.run("pending.src === undefined"), false);
  assert.equal(h.run("pending.src"), h.images[1]);
  assert.equal(h.run("pending.generation === inputGeneration"), true);
});
test("stopping camera invalidates permission requests and stops late tracks", async () => {
  const h = harness(); const permission = deferred(); let stopped = 0;
  h.navigator.mediaDevices.getUserMedia = () => permission.promise;
  const started = h.element("btn-cam").listeners.click(); h.run("stopCam()");
  permission.resolve({ getTracks: () => [{ stop() { stopped++; } }] }); await started;
  assert.equal(stopped, 1); assert.equal(h.run("stream"), null); assert.equal(h.element("video").hidden, true);
});
test("camera start invalidates old advice before permission resolves", async () => {
  const h = harness(); const permission = deferred(); h.navigator.mediaDevices.getUserMedia = () => permission.promise;
  h.run("cur = {id: 1};"); h.element("result").hidden = false;
  const started = h.element("btn-cam").listeners.click();
  assert.equal(h.run("cur"), null); assert.equal(h.element("result").hidden, true);
  permission.reject({ name: "NotAllowedError" }); await started;
});
test("retry updates only this application's registration and retries missing model", async () => {
  const h = harness(); const calls = [];
  h.navigator.serviceWorker.getRegistration = async (url) => { calls.push(["getRegistration", url]); return { scope: absolute("./"), active: worker(), update: async () => calls.push(["update"]) }; };
  h.navigator.serviceWorker.getRegistrations = async () => { throw new Error("must not enumerate unrelated registrations"); };
  h.context.record = (s) => calls.push([s]);
  h.run('rules = {}; loadModel = async () => record("model"); checkOffline = async () => record("offline");');
  await h.run("retryAll()"); await tick();
  assert.deepEqual(calls, [["getRegistration", absolute("sw.js")], ["update"], ["model"], ["offline"]]);
});
test("retry reloads app data when initial boot failed", async () => {
  const h = harness(); const calls = [];
  h.navigator.serviceWorker.getRegistration = async () => undefined;
  h.context.record = (s) => calls.push(s);
  h.run('boot = async () => record("boot"); loadModel = async () => record("model"); checkOffline = async () => record("offline");');
  await h.run("retryAll()"); await tick(); assert.deepEqual(calls, ["boot", "offline"]);
});
test("whenActive rejects failed initial install and times out a stalled worker", async () => {
  const h = harness(); const listeners = {};
  const installing = { state: "installing", addEventListener: (name, callback) => { listeners[name] = callback; } };
  h.context.reg = { installing }; const failed = h.run("whenActive(reg, 100)");
  installing.state = "redundant"; listeners.statechange(); await assert.rejects(failed, /install|redundant/);
  h.context.reg = { installing: { state: "redundant", addEventListener() {} } };
  await assert.rejects(h.run("whenActive(reg, 20)"), /install|redundant/);
  h.context.reg = { installing: { state: "installing", addEventListener() {} } };
  await assert.rejects(h.run("whenActive(reg, 5)"), /timeout/);
});
test("whenActive preserves an already active version during failed update", async () => {
  const h = harness(); h.context.reg = { active: worker(), installing: { state: "redundant", addEventListener() {} } };
  await h.run("whenActive(reg, 20)");
});


test("queued latest image runs after stale inference finishes without publishing its result", async () => {
  const h = harness(); const runs = inference(h);
  const old = h.run('classifyUrl("old.jpg", false)'); const oldLoaded = h.images[0].onload(); await tick();
  const latest = h.run('classifyUrl("latest.jpg", false)'); await h.images[1].onload(); await latest;
  assert.equal(runs.length, 1); assert.equal(h.run("pending.src"), h.images[1]);
  runs[0].resolve(result); await oldLoaded; await old; await tick();
  assert.equal(runs.length, 2); assert.equal(h.run("cur"), null);
  runs[1].resolve(result); await tick();
  assert.equal(h.run("cur.generation === inputGeneration"), true);
  assert.equal(h.element("result").hidden, false); assert.equal(h.run("busy"), false);
});
test("camera frame selection invalidates obsolete photo inference and stop invalidates the frame", async () => {
  const h = harness(); const runs = inference(h);
  const old = h.run('classifyUrl("old.jpg", false)'); const loaded = h.images[0].onload(); await tick();
  h.context.cameraStream = { getTracks: () => [{ stop() {} }] };
  h.run("stream = cameraStream;"); h.element("video").videoWidth = h.element("video").videoHeight = 224;
  h.element("btn-snap").listeners.click(); runs[0].resolve(result); await loaded; await old; await tick();
  assert.equal(runs.length, 2); assert.equal(h.run("cur"), null);
  h.run("stopCam()"); runs[1].resolve(result); await tick();
  assert.equal(h.run("cur"), null); assert.equal(h.element("result").hidden, true);
});
test("current user advice logs once while sample and abstained advice cannot log", async () => {
  const h = harness(); inference(h);
  for (const guards of ["isSample: true, answered: true", "isSample: false, answered: false"]) {
    h.run(`cur = {generation: inputGeneration, cls: "paper", stream: "dry", logged: false, ${guards}};`);
    h.buttons[0].listeners.click(); assert.equal(h.storage.size, 0);
  }
  h.run('cur = {generation: inputGeneration, cls: "paper", stream: "dry", logged: false, answered: true, isSample: false};');
  h.buttons[0].listeners.click(); h.buttons[0].listeners.click();
  const entries = JSON.parse(h.storage.get("kachrasort.log2")); assert.equal(entries.length, 1); assert.equal(entries[0].outcome, "agree");
});
test("offline readiness refuses malformed metadata, incomplete manifests and unsuccessful shell responses", async () => {
  for (const info of [null, { shell: "unrelated-cache", big: "kachrasort-big-1", core }, { shell: "kachrasort-v12", big: "kachrasort-big-old", core }, { shell: "kachrasort-v12", big: "kachrasort-big-1", core: [] }]) {
    const h = harness({ serviceWorker: { controller: worker(info) } }); completeCache(h);
    assert.equal(await h.run("offlineVerified()"), false);
  }
  for (const manifest of [[], {}, [{ nope: "file" }]]) {
    const h = harness(); completeCache(h); h.stores.get("kachrasort-v12").set(absolute("samples/index.json"), response(1, manifest));
    assert.equal(await h.run("offlineVerified()"), false);
  }
  const h = harness(); completeCache(h); h.stores.get("kachrasort-v12").set(absolute("app.js"), { ok: false });
  assert.equal(await h.run("offlineVerified()"), false);
});
test("cache metadata request is bounded if worker never replies", async () => {
  const h = harness(); h.context.silent = { postMessage() {} };
  await assert.rejects(h.run("cacheInfo(silent, 5)"), /timeout/);
});
test("readiness cannot publish a result for a controller replaced during verification", async () => {
  const h = harness(); completeCache(h); const original = h.stores.get("kachrasort-v12").get(absolute("samples/index.json"));
  original.json = async () => { h.navigator.serviceWorker.controller = worker(); return [{ file: "one.jpg" }]; };
  assert.equal(await h.run("offlineVerified()"), false);
});
test("retry neither updates a parent-scope registration nor stops recovery on update failure", async () => {
  for (const own of [false, true]) {
    const h = harness(); const calls = [];
    h.navigator.serviceWorker.getRegistration = async () => ({ scope: own ? absolute("./") : "https://example.test/", update: async () => { calls.push("update"); throw new Error("offline update failed"); } });
    h.context.record = (s) => calls.push(s);
    h.run('rules = {}; loadModel = async () => record("model"); checkOffline = async () => record("offline");');
    await h.run("retryAll()"); assert.deepEqual(calls, own ? ["update", "model", "offline"] : ["model", "offline"]);
  }
});


test("initial install failure exposes retry and scoped retry recovers offline-ready UI", async () => {
  const h = harness(); completeCache(h);
  const reg = { scope: absolute("./"), installing: { state: "redundant", addEventListener() {} }, update: async () => { reg.installing = null; reg.active = worker(); } };
  h.navigator.serviceWorker.controller = null;
  h.navigator.serviceWorker.register = async () => reg;
  h.navigator.serviceWorker.getRegistration = async () => reg;
  h.run("rules = {}; session = {};");
  await h.run("checkOffline()");
  assert.match(h.element("net").textContent, /offline setup failed/); assert.equal(h.element("btn-retry").hidden, false);
  await h.run("retryAll()");
  assert.equal(h.element("net").textContent, "offline-ready"); assert.equal(h.element("btn-retry").hidden, true);
});
test("failed worker update keeps the previous cached version offline-ready", async () => {
  const info = { shell: "kachrasort-v11", big: "kachrasort-big-1", core };
  const active = worker(info); const h = harness({ serviceWorker: { controller: active } }); completeCache(h, "kachrasort-v11");
  h.navigator.serviceWorker.register = async () => ({ active, installing: { state: "redundant", addEventListener() {} } });
  await h.run("checkOffline()");
  assert.equal(h.element("net").textContent, "offline-ready"); assert.equal(h.element("btn-retry").hidden, true);
});
test("late camera permission resolution or rejection cannot replace sample advice", async () => {
  for (const rejects of [false, true]) {
    const h = harness({ fetch: async () => response(1, [{ file: "one.jpg", cls: "paper" }]) }); const runs = inference(h);
    const permission = deferred(); let stopped = 0;
    h.navigator.mediaDevices.getUserMedia = () => permission.promise;
    const started = h.element("btn-cam").listeners.click();
    await h.run("renderSamples()");
    const sample = h.element("samples").children[0].listeners.click();
    const loaded = h.images[0].onload(); await tick(); runs[0].resolve(result); await loaded; await sample;
    const id = h.run("cur.id"), status = h.element("status").textContent;
    if (rejects) permission.reject({ name: "NotAllowedError" });
    else permission.resolve({ getTracks: () => [{ stop() { stopped++; } }] });
    await started;
    assert.equal(h.run("cur.id"), id); assert.equal(h.run("cur.isSample"), true);
    assert.equal(h.element("status").textContent, status); assert.equal(h.element("result").hidden, false);
    assert.equal(h.run("stream"), null); assert.equal(stopped, rejects ? 0 : 1);
    assert.equal(h.run("cameraRequest"), false);
  }
});

test("retry repairs evicted or truncated large cached assets even while model session is ready", async () => {
  const h = harness({ fetch: async (url) => response(sizes[new URL(url).pathname.split("/kachrasort/")[1]]) }); completeCache(h);
  h.stores.get("kachrasort-big-1").delete(absolute("model/kachrasort.onnx"));
  h.stores.get("kachrasort-big-1").set(absolute("vendor/ort/ort-wasm-simd-threaded.wasm"), response(3));
  h.navigator.serviceWorker.getRegistration = async () => undefined;
  h.context.record = () => {};
  h.run('rules = {}; session = {}; checkOffline = async () => record();');
  await h.run("retryAll()");
  assert.deepEqual(h.requests.sort(), Object.keys(sizes).map(absolute).sort());
  for (const [path, size] of Object.entries(sizes)) {
    const hit = await h.cache("kachrasort-big-1").match(absolute(path));
    assert.ok(hit); assert.equal((await hit.arrayBuffer()).byteLength, size);
  }
});

test("retry asks only its own active worker to repair an incomplete shell and recovers readiness", async () => {
  const h = harness(); completeCache(h); h.stores.get("kachrasort-v12").delete(absolute("samples/two.jpg"));
  const messages = [];
  const active = { state: "activated", postMessage(message, ports) {
    messages.push(message.type);
    if (message.type === "REPAIR_CACHE") {
      h.stores.get("kachrasort-v12").set(absolute("samples/two.jpg"), response()); ports[0].postMessage({ ok: true });
    } else ports[0].postMessage({ shell: "kachrasort-v12", big: "kachrasort-big-1", core });
  } };
  const reg = { scope: absolute("./"), active, update: async () => {} };
  h.navigator.serviceWorker.controller = active;
  h.navigator.serviceWorker.getRegistration = async () => reg;
  h.navigator.serviceWorker.register = async () => reg;
  h.run("rules = {}; session = {};"); await h.run("retryAll()");
  assert.deepEqual(messages, ["CACHE_INFO", "REPAIR_CACHE", "CACHE_INFO"]);
  assert.equal(h.element("net").textContent, "offline-ready"); assert.equal(h.element("btn-retry").hidden, true);
  assert.equal(h.requests.length, 0);
});
test("shell repair failure preserves an older controller's working offline fallback", async () => {
  const old = worker({ shell: "kachrasort-v11", big: "kachrasort-big-1", core });
  const h = harness({ serviceWorker: { controller: old } }); completeCache(h, "kachrasort-v11"); const messages = [];
  const active = { state: "activated", postMessage(message, ports) {
    messages.push(message.type);
    ports[0].postMessage(message.type === "REPAIR_CACHE" ? { ok: false, error: "offline" } : { shell: "kachrasort-v12", big: "kachrasort-big-1", core });
  } };
  const reg = { scope: absolute("./"), active, update: async () => {} };
  h.navigator.serviceWorker.getRegistration = async () => reg;
  h.navigator.serviceWorker.register = async () => reg;
  h.run("rules = {}; session = {};"); await h.run("retryAll()");
  assert.deepEqual(messages, ["CACHE_INFO", "REPAIR_CACHE"]);
  assert.equal(h.element("net").textContent, "offline-ready"); assert.equal(h.element("btn-retry").hidden, true);
  assert.ok(h.stores.get("kachrasort-v11").has(absolute("app.js")));
});
test("retry cannot request shell repair from another application's active registration", async () => {
  const h = harness(); completeCache(h); const messages = [];
  h.navigator.serviceWorker.getRegistration = async () => ({ scope: "https://example.test/", active: { postMessage: (message) => messages.push(message.type) }, update: async () => { throw new Error("unrelated update"); } });
  h.run("rules = {}; session = {}; checkOffline = async () => {};");
  await h.run("retryAll()"); assert.deepEqual(messages, []);
});

test("retry repairs a shell whose cached sample manifest is malformed JSON", async () => {
  const h = harness(); completeCache(h);
  h.stores.get("kachrasort-v12").set(absolute("samples/index.json"), { ok: true, json: async () => { throw new SyntaxError("truncated JSON"); } });
  const messages = [];
  const active = { state: "activated", postMessage(message, ports) {
    messages.push(message.type);
    if (message.type === "REPAIR_CACHE") {
      h.stores.get("kachrasort-v12").set(absolute("samples/index.json"), response(1, [{ file: "one.jpg" }, { file: "two.jpg" }]));
      ports[0].postMessage({ ok: true });
    } else ports[0].postMessage({ shell: "kachrasort-v12", big: "kachrasort-big-1", core });
  } };
  const reg = { scope: absolute("./"), active, update: async () => {} };
  h.navigator.serviceWorker.controller = active;
  h.navigator.serviceWorker.getRegistration = async () => reg;
  h.navigator.serviceWorker.register = async () => reg;
  h.run("rules = {}; session = {};"); await h.run("retryAll()");
  assert.deepEqual(messages, ["CACHE_INFO", "REPAIR_CACHE", "CACHE_INFO"]);
  assert.equal(h.element("net").textContent, "offline-ready");
});
test("a superseded asynchronous offline check cannot overwrite the latest failure UI", async () => {
  const h = harness(); const oldVerification = deferred(); let checks = 0;
  h.context.verify = () => { checks++; if (checks === 1) return oldVerification.promise; throw new Error("current cache unreadable"); };
  h.run("offlineVerified = verify;");
  const oldCheck = h.run("checkOffline()"); await tick(); assert.equal(checks, 1);
  await h.run("checkOffline()");
  assert.match(h.element("net").textContent, /offline setup failed/); assert.equal(h.element("btn-retry").hidden, false);
  oldVerification.resolve(true); await oldCheck;
  assert.match(h.element("net").textContent, /offline setup failed/); assert.equal(h.element("btn-retry").hidden, false);
});
// The shared harness returns one stub per tag name; give created elements their own identity for text checks.
const freshElements = (h) => h.run(`document.createElement = (tag) => ({ tag, children: [], style: {}, setAttribute() {}, append(...x) { this.children.push(...x); } })`);
test("a result explains itself: top guesses with real scores, the rule step and measured on-device time", async () => {
  const h = harness(); const runs = inference(h); freshElements(h);
  const done = h.run('classifyUrl("item.jpg", false)'); const loaded = h.images[0].onload(); await tick();
  runs[0].resolve(result); await loaded; await done;
  const top = JSON.parse(h.run("JSON.stringify(cur.top)"));
  assert.deepEqual(top.map((t) => t.cls), ["paper", "plastic"]);
  assert.ok(top[0].p > 0.99 && Math.abs(top[0].p + top[1].p - 1) < 1e-9, "scores are the softmax probabilities");
  assert.equal(typeof h.run("cur.ms"), "number");
  const why = h.element("why"); assert.equal(why.hidden, false);
  const texts = why.children.map((c) => c.textContent).join(" | ");
  assert.match(texts, /rules\.json maps it to Dry/); assert.match(texts, /on this device in \d+ ms/);
});
test("an abstained result explains the not-sure bar instead of naming a stream", async () => {
  const h = harness(); const runs = inference(h); freshElements(h);
  const done = h.run('classifyUrl("item.jpg", false)'); const loaded = h.images[0].onload(); await tick();
  runs[0].resolve({ logits: { data: [0.2, 0] } }); await loaded; await done;
  const texts = h.element("why").children.map((c) => c.textContent).join(" | ");
  assert.match(texts, /below the 80% "not sure" bar/); assert.doesNotMatch(texts, /maps it to/);
});
