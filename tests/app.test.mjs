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
const core = ["index.html", "app.js", "rules.json", "vendor/ort/ort.min.js", "vendor/ort/ort-wasm-simd-threaded.mjs", "model/model_card.json", "model/external_check.json", "samples/index.json"];
const tick = () => new Promise((resolve) => setImmediate(resolve));
function deferred() { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
function clock() {
  let time = 0, next = 0;
  const timers = new Map();
  return {
    setTimeout(fn, ms) { const id = ++next; timers.set(id, { at: time + ms, fn }); return id; },
    clearTimeout(id) { timers.delete(id); },
    async advance(ms) {
      const end = time + ms;
      await tick();
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        time = due[1].at; timers.delete(due[0]); due[1].fn(); await tick();
      }
      time = end; await tick();
    },
    get size() { return timers.size; },
  };
}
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
    window: { caches }, caches, navigator, location: { href, origin: new URL(href).origin }, URL, Response, MessageChannel, AbortController,
    Image: class { constructor() { images.push(this); this.naturalWidth = this.naturalHeight = 224; } },
    fetch: async (url, init) => { requests.push(String(url)); if (options.fetch) return options.fetch(url, init); throw new Error("unexpected fetch: " + url); },
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    ort: { Tensor: class {} }, console: { warn() {}, error() {} }, addEventListener() {},
    setTimeout, clearTimeout, setInterval, clearInterval, ...options.timers, innerHeight: 1000, matchMedia: () => ({ matches: true }),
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
for (const phase of ["response", "stream", "arrayBuffer"]) {
  test(`a stalled model ${phase} exposes Retry in 30 seconds and ignores late completion after recovery`, async () => {
    const timers = clock(), late = deferred(); let online = false, signal, cancelled = 0, reads = 0, sessions = 0;
    const h = harness({ timers, fetch: async (url, init) => {
      if (online) return response(sizes["model/kachrasort.onnx"]);
      signal = init?.signal;
      if (phase === "response") return late.promise;
      if (phase === "arrayBuffer") return { ...response(), arrayBuffer: () => late.promise };
      return { ...response(), body: { getReader: () => ({
        read: () => ++reads === 1 ? Promise.resolve({ done: false, value: new Uint8Array(10) }) : late.promise,
        cancel: () => { cancelled++; return new Promise(() => {}); }, releaseLock() {},
      }) } };
    } });
    completeCache(h); h.stores.get("kachrasort-big-1").delete(absolute("model/kachrasort.onnx"));
    const workingWasm = h.stores.get("kachrasort-big-1").get(absolute("vendor/ort/ort-wasm-simd-threaded.wasm"));
    h.context.ort.env = { wasm: {} }; h.context.ort.InferenceSession = { create: async () => { sessions++; return {}; } };
    h.navigator.serviceWorker.getRegistration = async () => undefined;
    h.run("rules = {}; loadModel(); checkOffline();"); await tick();
    assert.equal(h.element("btn-model-retry").hidden, true);
    await timers.advance(29999);
    assert.equal(h.element("btn-model-retry").hidden, true, "do not time out early");
    await timers.advance(1);
    assert.equal(h.element("btn-model-retry").hidden, false, "a stalled download must expose Retry");
    assert.match(h.element("status").textContent, /30 seconds|stalled/i);
    assert.equal(signal.aborted, true); assert.equal(h.run("loading"), null);
    assert.equal(cancelled, phase === "stream" ? 1 : 0);
    assert.equal(h.stores.get("kachrasort-big-1").get(absolute("vendor/ort/ort-wasm-simd-threaded.wasm")), workingWasm);
    assert.equal(h.stores.get("kachrasort-big-1").has(absolute("model/kachrasort.onnx")), false);
    online = true; await h.element("btn-model-retry").listeners.click();
    assert.equal(sessions, 1); assert.equal(h.element("net").textContent, "offline-ready");
    const status = h.element("status").textContent, cached = h.stores.get("kachrasort-big-1").get(absolute("model/kachrasort.onnx"));
    late.resolve(phase === "response" ? response(sizes["model/kachrasort.onnx"]) : phase === "stream" ? { done: false, value: new Uint8Array(123) } : new ArrayBuffer(123));
    await tick(); await timers.advance(40000);
    assert.equal(sessions, 1); assert.equal(h.element("status").textContent, status);
    assert.equal(h.stores.get("kachrasort-big-1").get(absolute("model/kachrasort.onnx")), cached);
    assert.equal(h.element("dl").hidden, true); assert.equal(h.element("btn-model-retry").hidden, true);
    assert.equal(timers.size, 0);
  });
}
test("a slow binary stream can progress for over 30 seconds without timing out", async () => {
  const timers = clock(), chunks = []; let cancelled = 0;
  const h = harness({ timers, fetch: async () => ({ ...response(), body: { getReader: () => ({
    read: () => { const chunk = deferred(); chunks.push(chunk); return chunk.promise; },
    cancel: async () => { cancelled++; }, releaseLock() {},
  }) } }) });
  const download = h.run('bigAsset("model/kachrasort.onnx")'); await tick();
  for (const n of [10, 10, sizes["model/kachrasort.onnx"] - 20]) {
    await timers.advance(20000); chunks.shift().resolve({ done: false, value: new Uint8Array(n) }); await tick();
  }
  chunks.shift().resolve({ done: true });
  assert.equal((await download).byteLength, sizes["model/kachrasort.onnx"]);
  assert.equal(cancelled, 0); assert.equal(timers.size, 0);
});
test("a failed binary cancels its pending sibling and late data cannot update progress or cache", async () => {
  const timers = clock(), late = deferred(); let wasmSignal;
  const h = harness({ timers, fetch: async (url, init) => {
    if (String(url).endsWith(".onnx")) return response(3);
    wasmSignal = init.signal; return late.promise;
  } });
  await h.run("loadModel()");
  assert.equal(wasmSignal.aborted, true); assert.equal(h.run("loading"), null);
  const progress = h.element("dl").textContent;
  late.resolve(response(sizes["vendor/ort/ort-wasm-simd-threaded.wasm"])); await tick();
  assert.equal(h.element("dl").textContent, progress);
  assert.equal(h.stores.get("kachrasort-big-1").size, 0); assert.equal(timers.size, 0);
});
test("cache-write failure permits online inference but never advertises offline-ready", async () => {
  const timers = clock();
  const h = harness({ timers, fetch: async (url) => response(sizes[String(url).endsWith(".onnx") ? "model/kachrasort.onnx" : "vendor/ort/ort-wasm-simd-threaded.wasm"]) });
  completeCache(h); h.stores.set("kachrasort-big-1", new Map());
  const open = h.context.caches.open;
  h.context.caches.open = async (name) => ({ ...await open(name), put: async () => { throw new Error("storage quota exceeded"); } });
  h.context.ort.env = { wasm: {} }; h.context.ort.InferenceSession = { create: async () => ({}) };
  await h.run("loadModel()"); assert.equal(h.run("!!session"), true);
  const check = h.run("checkOffline()"); await timers.advance(10000); await check;
  assert.match(h.element("net").textContent, /incomplete/); assert.equal(h.element("btn-retry").hidden, false);
  h.run("showProgress()");
  assert.match(h.element("dl").textContent, /offline-ready.*storage.*retained/i);
  assert.doesNotMatch(h.element("dl").textContent, /first visit only|then it works offline|19 MB/i);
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
  assert.deepEqual(calls, [["getRegistration", absolute("sw.js")], ["model"], ["update"], ["offline"]]);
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
    await h.run("retryAll()"); assert.deepEqual(calls, own ? ["model", "update", "offline"] : ["model", "offline"]);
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

test("a stalled offline-binary repair preserves the ready session and recovers on the next Retry", async () => {
  const timers = clock(), late = deferred(); let online = false, abortedSignal;
  const h = harness({ timers, fetch: async (url, init) => {
    if (online) return response(sizes["model/kachrasort.onnx"]);
    abortedSignal = init.signal; return late.promise;
  } });
  completeCache(h); h.stores.get("kachrasort-big-1").delete(absolute("model/kachrasort.onnx"));
  h.navigator.serviceWorker.getRegistration = async () => undefined;
  h.run("rules = {}; session = {};"); const readySession = h.run("session");
  const stalled = h.run("retryAll()"); await timers.advance(40000); await stalled;
  assert.equal(abortedSignal.aborted, true); assert.equal(h.run("session"), readySession);
  assert.match(h.element("net").textContent, /incomplete/); assert.equal(h.element("btn-retry").hidden, false);
  online = true; await h.element("btn-retry").listeners.click();
  assert.equal(h.element("net").textContent, "offline-ready"); assert.equal(h.run("session"), readySession);
  const cached = h.stores.get("kachrasort-big-1").get(absolute("model/kachrasort.onnx"));
  late.resolve(response(3)); await tick();
  assert.equal(h.stores.get("kachrasort-big-1").get(absolute("model/kachrasort.onnx")), cached);
  assert.equal(h.element("dl").hidden, true); assert.equal(timers.size, 0);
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

test("Retry restarts the model download at once even while the worker update never settles", async () => {
  const timers = clock(), update = deferred(); let online = false, sessions = 0;
  const h = harness({ timers, fetch: async (url) => response(online ? sizes[String(url).endsWith(".onnx") ? "model/kachrasort.onnx" : "vendor/ort/ort-wasm-simd-threaded.wasm"] : 3) });
  h.context.ort.env = { wasm: {} }; h.context.ort.InferenceSession = { create: async () => { sessions++; return {}; } };
  const reg = { scope: absolute("./"), active: h.navigator.serviceWorker.controller, update: () => update.promise };
  h.navigator.serviceWorker.getRegistration = async () => reg; h.navigator.serviceWorker.register = async () => reg;
  h.run("rules = {};"); await h.run("loadModel()");
  assert.equal(h.element("btn-model-retry").hidden, false);
  online = true; const before = h.requests.length;
  const retry = h.element("btn-model-retry").listeners.click();
  await tick(); await tick();
  assert.equal(h.requests.length, before + 2, "binary downloads restart without waiting for the update");
  assert.equal(sessions, 1); assert.equal(h.element("btn-model-retry").hidden, true);
  completeCache(h);
  await timers.advance(10000);   // bounded update wait, then readiness check
  await retry;
  assert.equal(h.element("net").textContent, "offline-ready"); assert.equal(h.element("btn-retry").hidden, true);
  update.resolve(); await tick();
  assert.equal(h.element("net").textContent, "offline-ready"); assert.equal(sessions, 1);
  assert.equal(timers.size, 0);
});
test("Retry aborts a stalled in-flight model download, restarts it, and the stale attempt cannot publish", async () => {
  const timers = clock(), stalled = deferred(); let first = true, sessions = 0; const signals = [];
  const h = harness({ timers, fetch: async (url, init) => {
    signals.push(init.signal);
    if (first) return stalled.promise;
    return response(sizes[String(url).endsWith(".onnx") ? "model/kachrasort.onnx" : "vendor/ort/ort-wasm-simd-threaded.wasm"]);
  } });
  h.context.ort.env = { wasm: {} }; h.context.ort.InferenceSession = { create: async () => { sessions++; return {}; } };
  h.navigator.serviceWorker.getRegistration = async () => undefined;
  h.context.record = () => {};
  h.run('rules = {}; checkOffline = async () => record();');
  const old = h.run("loadModel()"); await tick();
  assert.equal(signals.length, 2);
  first = false;
  const retry = h.run("retryAll()"); await tick(); await tick();
  assert.ok(signals.slice(0, 2).every((s) => s.aborted), "stalled fetches are aborted");
  await retry; await old;
  assert.equal(sessions, 1); assert.equal(h.run("loading"), null);
  assert.equal(h.element("btn-model-retry").hidden, true);
  assert.doesNotMatch(h.element("status").textContent, /Could not load/);
  stalled.resolve(response(3)); await tick(); await timers.advance(40000);
  assert.equal(sessions, 1); assert.equal(h.element("btn-model-retry").hidden, true);
  assert.equal(timers.size, 0);
});

// ---------- typed item lookup (items the model has no class for) ----------
const realRules = JSON.parse(fs.readFileSync(new URL("../public/rules.json", import.meta.url), "utf8"));
function lookupHarness() { const h = harness(); h.context.realRules = realRules; h.run("rules = realRules;"); return h; }
const streamOf = (h, q) => { h.context.q = q; return h.run("lookupItem(q)?.stream ?? null"); };
test("lookup routes items the model cannot see to the stream rules.json already gives them", () => {
  const h = lookupHarness();
  const cases = { "diaper": "sanitary", "Used face MASK": "sanitary", "sanitary pads": "sanitary", "tissue": "sanitary",
    "expired medicine": "special", "tablet strip": "special", "CFL bulb": "special", "tube light": "special", "tubelight": "special",
    "old phone charger": "special", "earphones": "special", "AA batteries": "special", "power bank": "special",
    "banana peel": "wet", "leftover food": "wet", "tea leaves": "wet",
    "newspaper": "dry", "cardboard boxes": "dry", "plastic bottle": "dry", "broken glass": "dry", "old shoes": "dry", "tin can": "dry" };
  for (const [q, want] of Object.entries(cases)) assert.equal(streamOf(h, q), want, q);
});
test("lookup prefers the safer stream when a phrase names a hazard and an ordinary material", () => {
  const h = lookupHarness();
  assert.equal(streamOf(h, "plastic toy with battery"), "special");
  assert.equal(streamOf(h, "medicine in a plastic bottle"), "special");
  assert.equal(streamOf(h, "diaper in a paper bag"), "sanitary");
});
test("lookup matches whole words only and returns null for empty or unknown text", () => {
  const h = lookupHarness();
  for (const q of ["", "   ", "spaceship", "masking tape", "padlock", "canteen"]) assert.equal(streamOf(h, q), null, JSON.stringify(q));
});
test("REVIEW 4 Dec HIGH: hazards next to an ordinary material never get a confident dry bin", () => {
  const h = lookupHarness();
  const special = ["pill bottle", "tablet in plastic strip", "ointment tube plastic", "antibiotic bottle", "tablet", "pills", "eye drops bottle"];
  const checklist = ["used syringe in plastic bottle", "pesticide bottle", "paint tin", "razor blade tin", "thermometer glass", "needle", "lancet",
    "inhaler", "injection vial", "aerosol can", "mercury", "insect spray bottle", "rat poison box", "acid bottle", "leftover food in plastic box"];
  for (const q of special) assert.equal(streamOf(h, q), "special", q);
  for (const q of checklist) assert.ok([null, "check"].includes(streamOf(h, q)), q + " -> " + streamOf(h, q));
});
test("REVIEW 4 Dec: plural handling works both ways and look-alike words do not match materials", () => {
  const h = lookupHarness();
  for (const [q, want] of [["tablet", "special"], ["tablets", "special"], ["battery", "special"], ["batteries", "special"], ["box", "dry"], ["boxes", "dry"], ["peels", "wet"]]) assert.equal(streamOf(h, q), want, q);
  for (const q of ["paper napkin", "glasses", "spectacles", "ipad", "notepad", "plastic thing", "bottle of something"]) assert.equal(streamOf(h, q), null, q);
});
test("REVIEW 4 Dec MEDIUM: full-width and Hindi (Devanagari) input is normalised; unknown script text gets the checklist", () => {
  const h = lookupHarness();
  for (const [q, want] of [["ＭＥＤＩＣＩＮＥ", "special"], ["दवा", "special"], ["दवाई", "special"], ["बैटरी", "special"], ["डायपर", "sanitary"], ["पैड", "sanitary"], ["बल्ब", "special"]]) assert.equal(streamOf(h, q), want, q);
  assert.equal(streamOf(h, "कचरा"), null);
  h.element("lookup-q").value = "कचरा कुछ भी";
  h.element("lookup").listeners.submit({ preventDefault() {} });
  assert.equal(h.element("binname").textContent, "Check before binning");
  assert.match(h.element("itemname").textContent, /कचरा कुछ भी/);
});
test("empty or whitespace lookup asks for an item name instead of doing nothing", () => {
  const h = lookupHarness();
  for (const v of ["", "   ", "!!!"]) {
    h.element("status").textContent = ""; h.element("lookup-q").value = v;
    h.element("lookup").listeners.submit({ preventDefault() {} });
    assert.match(h.element("status").textContent, /Type an item name/, JSON.stringify(v));
    assert.equal(h.element("result").hidden, true);
  }
});
test("a possibly hazardous name without checked guidance says so and opens the safety check", () => {
  const h = lookupHarness();
  h.element("lookup-q").value = "used syringe";
  h.element("lookup").listeners.submit({ preventDefault() {} });
  assert.equal(h.element("binname").textContent, "Check before binning");
  assert.match(h.element("itemname").textContent, /hazardous/i);
  assert.match(h.element("tip").textContent, /Do not put it in the wet or dry bin/);
  assert.equal(h.element("safety").open, true);
});
test("an unknown name is shown by characters, not UTF-16 units, capped at 60", () => {
  const h = lookupHarness();
  h.element("lookup-q").value = "\u{1D49C}".repeat(70);   // a letter outside the BMP (two UTF-16 units each)
  h.element("lookup").listeners.submit({ preventDefault() {} });
  assert.equal(h.element("binname").textContent, "Check before binning");
  assert.equal(Array.from(h.element("itemname").textContent).filter((c) => c === "\u{1D49C}").length, 60);
});
test("every lookup item names a real stream, a tip and at least one keyword", () => {
  assert.ok(Array.isArray(realRules.items) && realRules.items.length >= 10);
  for (const it of realRules.items) {
    assert.ok(realRules.streams[it.stream] && it.stream !== "check", it.label);
    assert.ok(it.label && it.tip && Array.isArray(it.words) && it.words.length, it.label);
    if (it.cls) assert.equal(realRules.classes[it.cls].stream, it.stream, it.label + " harm text comes from a class in the same stream");
  }
});
test("a typed lookup shows the stream, says it is not the AI model, and cannot be logged as practice", () => {
  const h = lookupHarness();
  h.element("lookup-q").value = "medicine strip";
  h.element("lookup").listeners.submit({ preventDefault() {} });
  assert.equal(h.element("result").hidden, false);
  assert.equal(h.element("binname").textContent, "Special care waste");
  assert.match(h.element("conf").textContent, /not the AI model/i);
  assert.equal(h.element("why").hidden, true); assert.equal(h.element("ask").hidden, true);
  assert.match(h.element("status").textContent, /Special care waste/);
  assert.equal(h.element("harm").textContent, realRules.classes.trash.harm);
  assert.equal(h.run("cur"), null);
  h.buttons[0].listeners.click();
  assert.equal(h.storage.get("kachrasort.log2"), undefined);
});
test("an unknown typed item gives the checklist, not a bin, and a new lookup invalidates queued photos", () => {
  const h = lookupHarness();
  h.run('pending = {generation: inputGeneration};');
  h.element("lookup-q").value = "mystery object";
  h.element("lookup").listeners.submit({ preventDefault() {} });
  assert.equal(h.run("pending"), null);
  assert.equal(h.element("binname").textContent, "Check before binning");
  assert.match(h.element("tip").textContent, /SANITARY/);
  assert.equal(h.element("safety").open, true);
});
test("practice-log history shows stream names instead of internal keys", () => {
  const h = lookupHarness();
  h.storage.set("kachrasort.log2", JSON.stringify([{ t: 1, item: "Battery", mine: "dry", suggested: "special", outcome: "differ" }, { t: 2, item: "Paper", mine: "wrong", suggested: "dry", outcome: "disputed" }]));
  const items = []; h.element("history").append = (...x) => items.push(...x.map((e) => e.textContent));   // harness reuses one object per tag
  h.run("renderScore()");
  assert.equal(items.length, 2);
  assert.match(items[1], /^Battery: you chose Dry waste, app suggested Special care waste \(differed\)$/);   // newest first
  assert.match(items[0], /^Paper: you said the app was wrong; app suggested Dry waste \(disputed\)$/);
});
