const V = "kachrasort-v16";
// The page downloads these once. Cache names and byte sizes must match app.js;
// bump BIG whenever either distributed binary changes.
const BIG = "kachrasort-big-1";
const BIG_FILES = { "model/kachrasort.onnx": 16849368, "vendor/ort/ort-wasm-simd-threaded.wasm": 14848852 };
const CORE = ["./", "index.html", "app.js", "rules.json", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png", "vendor/ort/ort.min.js", "vendor/ort/ort-wasm-simd-threaded.mjs", "vendor/ort/LICENSE", "vendor/ort/Apache-2.0.txt", "vendor/ort/ThirdPartyNotices.txt", "vendor/ort/NOTICE.txt", "model/model_card.json", "model/external_check.json", "samples/index.json"];
// no-store avoids Chromium's in-memory HTTP-cache failures on large responses.
const get = (u) => fetch(u, { cache: "no-store" });
async function must(c, u) { const r = await get(u); if (!r.ok) throw new Error("cache fetch failed " + u + " " + r.status); await c.put(u, r); }
function sampleManifest(list) {
  if (!Array.isArray(list) || !list.length || list.some((s) => !s || typeof s.file !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(s.file))) {
    throw new Error("Invalid sample manifest: expected a nonempty list of safe filenames.");
  }
  return list;
}
// A partial new version must never replace the previous working shell.
self.addEventListener("install", (e) => e.waitUntil((async () => {
  try {
    const c = await caches.open(V);
    for (const u of CORE) await must(c, u);
    // Read the manifest we just cached: another fetch could return a newer list
    // whose samples would not match the manifest available after going offline.
    const list = sampleManifest(await (await c.match("samples/index.json")).json());
    for (const s of list) await must(c, "samples/" + s.file);
  } catch (err) { await caches.delete(V); throw err; }
  self.skipWaiting();
})()));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(
  ks.filter((k) => /^kachrasort-v\d+$/.test(k) && k !== V).map((k) => caches.delete(k))
)).then(() => self.clients.claim())));
// Repair an evicted active shell only when the server still serves this worker
// version. Stage every response before changing the working cache, so a failed
// network download leaves any surviving offline files intact.
async function repairShell() {
  const worker = await get("sw.js");
  if (!worker.ok) throw new Error("cache fetch failed sw.js " + worker.status);
  const version = (await worker.text()).match(/^const V = "([^"]+)";/m)?.[1];
  if (version !== V) throw new Error("Worker version changed; update before repairing offline files.");
  const staged = new Map();
  async function stage(u) {
    const r = await get(u);
    if (!r.ok) throw new Error("cache fetch failed " + u + " " + r.status);
    await r.clone().arrayBuffer(); // Verify the complete body before changing a cache.
    staged.set(u, r);
  }
  for (const u of CORE) await stage(u);
  const samples = sampleManifest(await staged.get("samples/index.json").clone().json());
  for (const s of samples) await stage("samples/" + s.file);
  const c = await caches.open(V);
  for (const [u, r] of staged) await c.put(u, r);
}
// Readiness is verified by the page against the worker applicable to its URL,
// rather than guessing cache versions or combining hits from arbitrary caches.
self.addEventListener("message", (e) => {
  if (e.data?.type === "CACHE_INFO" && e.ports?.[0]) e.ports[0].postMessage({ shell: V, big: BIG, core: CORE });
  if (e.data?.type === "REPAIR_CACHE" && e.ports?.[0]) e.waitUntil(repairShell().then(
    () => e.ports[0].postMessage({ ok: true }),
    (err) => e.ports[0].postMessage({ ok: false, error: err.message })
  ));
});
async function cachedResponse(request) {
  const u = new URL(request.url), scope = self.registration.scope;
  const bigPath = Object.keys(BIG_FILES).find((path) => u.origin + u.pathname === new URL(path, scope).href);
  if (bigPath) {
    const hit = await (await caches.open(BIG)).match(request, { ignoreSearch: true });
    if (hit?.ok) {
      try { if ((await hit.clone().arrayBuffer()).byteLength === BIG_FILES[bigPath]) return hit; }
      catch { /* Treat an unreadable cached body as a miss and fetch a fresh copy. */ }
    }
  } else {
    const hit = await (await caches.open(V)).match(request, { ignoreSearch: true });
    if (hit) return hit;
  }
  return get(request.url);
}
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(cachedResponse(e.request));
});
