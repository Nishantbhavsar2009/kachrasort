// Isolated service-worker regressions; no browser, network, model or dataset download.
import vm from "node:vm";
import fs from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

const source = fs.readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const SCOPE = "https://example.test/kachrasort/";
const SHELL = "kachrasort-v17", BIG = "kachrasort-big-1";
const BIG_FILES = { "model/kachrasort.onnx": 16849368, "vendor/ort/ort-wasm-simd-threaded.wasm": 14848852 };
const absolute = (input) => new URL(typeof input === "string" ? input : input.url, SCOPE).href;
const withoutSearch = (url) => { const u = new URL(url); u.search = ""; return u.href; };
const sizedResponse = (size, ok = true) => ({ ok, bodyUsed: false, clone: () => sizedResponse(size, ok), async arrayBuffer() { this.bodyUsed = true; return { byteLength: size }; } });

function worker({ fail, manifest = [{ file: "a.jpg" }], seed = {}, servedWorker = source } = {}) {
  const stores = new Map(Object.entries(seed).map(([name, entries]) => [name, new Map(Object.entries(entries).map(([u, r]) => [absolute(u), r]))]));
  const listeners = {}, fetched = [];
  const caches = {
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      return {
        put: async (u, r) => stores.get(name).set(absolute(u), r.clone()),
        match: async (u, opts = {}) => {
          const key = absolute(u);
          const hit = [...stores.get(name)].find(([stored]) => opts.ignoreSearch ? withoutSearch(stored) === withoutSearch(key) : stored === key);
          return hit?.[1].clone();
        },
      };
    },
    delete: async (name) => stores.delete(name),
    keys: async () => [...stores.keys()],
    // A global lookup intentionally models the unsafe old behavior.
    match: async (u, opts) => {
      for (const name of stores.keys()) { const hit = await (await caches.open(name)).match(u, opts); if (hit) return hit; }
    },
  };
  const fetch = async (u) => {
    const url = absolute(u); fetched.push(url);
    if (url === absolute(fail || "__never__")) return new Response("unavailable", { status: 503 });
    if (url === absolute("sw.js")) return new Response(servedWorker);
    if (url === absolute("samples/index.json")) return new Response(JSON.stringify(typeof manifest === "function" ? manifest() : manifest));
    return new Response("network:" + url);
  };
  const self = {
    registration: { scope: SCOPE },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => { self.skipped = true; },
    clients: { claim: () => { self.claimed = true; } },
  };
  vm.runInNewContext(source, { self, caches, fetch, URL, location: { origin: new URL(SCOPE).origin, href: SCOPE + "sw.js" } });
  const lifecycle = async (type) => { let pending; listeners[type]({ waitUntil: (p) => { pending = p; } }); await pending; };
  const request = async (path, method = "GET") => {
    let pending;
    listeners.fetch({ request: { url: absolute(path), method }, respondWith: (p) => { pending = p; } });
    return pending ? await pending : undefined;
  };
  const message = async (type) => {
    let pending, reply;
    listeners.message({ data: { type }, ports: [{ postMessage: (data) => { reply = data; } }], waitUntil: (p) => { pending = p; } });
    await pending;
    return reply;
  };
  return { stores, fetched, self, listeners, lifecycle, request, message };
}

test("install caches the complete shell and every sample, without downloading big files", async () => {
  const w = worker({ manifest: [{ file: "a.jpg" }, { file: "b.jpg" }] });
  await w.lifecycle("install");
  const c = w.stores.get(SHELL);
  assert.ok(c, "installation uses the current shell version");
  for (const path of ["./", "index.html", "app.js", "rules.json", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png", "vendor/ort/ort.min.js", "vendor/ort/ort-wasm-simd-threaded.mjs", "vendor/ort/LICENSE", "vendor/ort/Apache-2.0.txt", "vendor/ort/ThirdPartyNotices.txt", "vendor/ort/NOTICE.txt", "model/model_card.json", "model/external_check.json", "samples/index.json", "samples/a.jpg", "samples/b.jpg"]) assert.ok(c.has(absolute(path)), path);
  for (const path of Object.keys(BIG_FILES)) assert.ok(!w.fetched.includes(absolute(path)), path);
  assert.ok(w.self.skipped);
});

test("sample installation uses the same manifest response stored in the shell", async () => {
  let reads = 0;
  const w = worker({ manifest: () => [{ file: ++reads === 1 ? "first.jpg" : "different.jpg" }] });
  await w.lifecycle("install");
  assert.equal(reads, 1, "do not refetch a potentially changed sample manifest");
  assert.ok(w.stores.get(SHELL).has(absolute("samples/first.jpg")));
});

for (const fail of ["app.js", "vendor/ort/ThirdPartyNotices.txt", "samples/index.json", "samples/a.jpg"]) {
  test(`failed initial download of ${fail} removes the partial shell`, async () => {
    const w = worker({ fail });
    await assert.rejects(w.lifecycle("install"));
    assert.equal(w.stores.size, 0);
    assert.ok(!w.self.skipped);
  });
}

test("failed update preserves the previous shell and unrelated caches", async () => {
  const w = worker({ fail: "samples/a.jpg", seed: { "kachrasort-v11": { "app.js": new Response("old app") }, "other-app": {} } });
  await assert.rejects(w.lifecycle("install"));
  assert.deepEqual([...w.stores.keys()], ["kachrasort-v11", "other-app"]);
  assert.ok(!w.self.skipped);
});

test("activation removes only old KachraSort shell versions", async () => {
  const w = worker({ seed: { "kachrasort-v11": {}, [SHELL]: {}, [BIG]: {}, "kachrasort-big-0": {}, "other-app-v1": {}, "kachrasort-not-a-version": {} } });
  await w.lifecycle("activate");
  assert.deepEqual([...w.stores.keys()], [SHELL, BIG, "kachrasort-big-0", "other-app-v1", "kachrasort-not-a-version"]);
  assert.ok(w.self.claimed);
});

test("fetch uses this worker's shell even when an older cache was inserted first", async () => {
  const w = worker({ seed: { "kachrasort-v11": { "app.js": new Response("old") }, [SHELL]: { "app.js": new Response("current") } } });
  assert.equal(await (await w.request("app.js?revision=1")).text(), "current");
});

test("fetch cannot assemble a shell from unrelated or older caches", async () => {
  const w = worker({ seed: { "kachrasort-v11": { "app.js": new Response("old") }, "other-app": { "rules.json": new Response("unrelated") } } });
  for (const path of ["app.js", "rules.json"]) assert.equal(await (await w.request(path)).text(), "network:" + absolute(path));
});

for (const [path, bytes] of Object.entries(BIG_FILES)) {
  test(`valid ${path} comes only from the expected big-cache version`, async () => {
    const valid = sizedResponse(bytes);
    const w = worker({ seed: { "kachrasort-big-0": { [path]: new Response("old") }, [SHELL]: { [path]: new Response("wrong shell entry") }, [BIG]: { [path]: valid } } });
    const response = await w.request(path + "?v=1");
    assert.ok(response.ok);
    assert.equal(response.bodyUsed, false, "validation must leave the returned body unread");
    assert.equal((await response.clone().arrayBuffer()).byteLength, bytes);
    assert.equal(w.fetched.length, 0);
  });
  for (const [label, response] of [["truncated", sizedResponse(bytes - 1)], ["HTTP error", sizedResponse(bytes, false)]]) {
    test(`${label} cached ${path} falls back to network`, async () => {
      const w = worker({ seed: { [BIG]: { [path]: response } } });
      assert.equal(await (await w.request(path)).text(), "network:" + absolute(path));
    });
  }
}

test("unreadable cached binary falls back to network", async () => {
  const path = "model/kachrasort.onnx";
  const unreadable = { ok: true, clone: () => unreadable, arrayBuffer: async () => { throw new Error("unreadable cached body"); } };
  const w = worker({ seed: { [BIG]: { [path]: unreadable } } });
  assert.equal(await (await w.request(path)).text(), "network:" + absolute(path));
});

test("an old big cache alone cannot satisfy the current binary request", async () => {
  const path = "model/kachrasort.onnx";
  const w = worker({ seed: { "kachrasort-big-0": { [path]: sizedResponse(BIG_FILES[path]) } } });
  assert.equal(await (await w.request(path)).text(), "network:" + absolute(path));
});

test("big cache cannot provide arbitrary shell files or a matching basename outside the scope", async () => {
  const w = worker({ seed: { [BIG]: { "app.js": new Response("wrong shell"), "../model/kachrasort.onnx": new Response("wrong scope") } } });
  for (const path of ["app.js", "../model/kachrasort.onnx"]) assert.equal(await (await w.request(path)).text(), "network:" + absolute(path));
});

test("worker advertises its own cache names and complete shell list over the requesting message port", () => {
  const w = worker(); let info;
  assert.equal(typeof w.listeners.message, "function");
  w.listeners.message({ data: { type: "CACHE_INFO" }, ports: [{ postMessage: (data) => { info = data; } }] });
  assert.equal(info.shell, SHELL); assert.equal(info.big, BIG);
  assert.ok(info.core.includes("samples/index.json")); assert.ok(info.core.includes("./")); assert.ok(info.core.includes("icon-512.png"));
  assert.doesNotThrow(() => w.listeners.message({ data: { type: "OTHER" }, ports: [] }));
  assert.doesNotThrow(() => w.listeners.message({ data: { type: "CACHE_INFO" }, ports: [] }));
});

test("non-GET and cross-origin requests are not intercepted", async () => {
  const w = worker();
  assert.equal(await w.request("app.js", "POST"), undefined);
  assert.equal(await w.request("https://elsewhere.test/app.js"), undefined);
  assert.equal(w.fetched.length, 0);
});


test("repair restores an evicted active shell and all samples without touching other caches", async () => {
  let reads = 0;
  const w = worker({ seed: { "other-app": { "app.js": new Response("other app") }, [BIG]: { "model/kachrasort.onnx": sizedResponse(BIG_FILES["model/kachrasort.onnx"]) } }, manifest: () => { reads++; return [{ file: "a.jpg" }, { file: "b.jpg" }]; } });
  const reply = await w.message("REPAIR_CACHE");
  assert.equal(reply?.ok, true);
  const shell = w.stores.get(SHELL);
  for (const path of ["./", "index.html", "app.js", "samples/index.json", "samples/a.jpg", "samples/b.jpg"]) assert.ok(shell.has(absolute(path)), path);
  assert.equal(reads, 1, "repair uses its staged manifest instead of refetching it");
  assert.equal(await w.stores.get("other-app").get(absolute("app.js")).text(), "other app");
  assert.ok(w.stores.get(BIG).has(absolute("model/kachrasort.onnx")));
  assert.ok(!w.self.skipped, "repair must not replace workers");
});

for (const fail of ["sw.js", "app.js", "vendor/ort/ThirdPartyNotices.txt", "samples/a.jpg"]) {
  test(`failed repair of ${fail} preserves the existing shell and unrelated caches`, async () => {
    const w = worker({ fail, seed: { [SHELL]: { "app.js": new Response("existing app") }, "other-app": {} } });
    const reply = await w.message("REPAIR_CACHE");
    assert.equal(reply?.ok, false);
    assert.ok(reply.error.includes(fail));
    assert.deepEqual([...w.stores.keys()], [SHELL, "other-app"]);
    assert.deepEqual([...w.stores.get(SHELL).keys()], [absolute("app.js")], "no staged responses are committed before every download succeeds");
    assert.equal(await w.stores.get(SHELL).get(absolute("app.js")).text(), "existing app");
  });
}

test("repair refuses a newer served worker so an old version cannot cache newer shell files", async () => {
  const w = worker({ servedWorker: source.replace('const V = "kachrasort-v17";', 'const V = "kachrasort-v18";'), seed: { [SHELL]: { "app.js": new Response("existing app") } } });
  const reply = await w.message("REPAIR_CACHE");
  assert.equal(reply?.ok, false);
  assert.match(reply.error, /version|update/i);
  assert.deepEqual(w.fetched, [absolute("sw.js")]);
  assert.equal(await w.stores.get(SHELL).get(absolute("app.js")).text(), "existing app");
});


for (const [label, manifest] of [["empty", []], ["non-array", {}], ["missing file", [{}]], ["blank file", [{ file: "" }]], ["path traversal", [{ file: "../app.js" }]], ["non-string file", [{ file: 5 }]]]) {
  test(`${label} sample manifest fails install and preserves the previous shell`, async () => {
    const w = worker({ manifest, seed: { "kachrasort-v11": { "app.js": new Response("previous app") } } });
    await assert.rejects(w.lifecycle("install"), /sample manifest/i);
    assert.deepEqual([...w.stores.keys()], ["kachrasort-v11"]);
    assert.ok(!w.self.skipped);
  });
  test(`${label} sample manifest fails repair without changing the active shell`, async () => {
    const w = worker({ manifest, seed: { [SHELL]: { "app.js": new Response("active app") }, "other-app": {} } });
    const reply = await w.message("REPAIR_CACHE");
    assert.equal(reply?.ok, false);
    assert.match(reply.error, /sample manifest/i);
    assert.deepEqual([...w.stores.keys()], [SHELL, "other-app"]);
    assert.deepEqual([...w.stores.get(SHELL).keys()], [absolute("app.js")]);
    assert.equal(await w.stores.get(SHELL).get(absolute("app.js")).text(), "active app");
  });
}
