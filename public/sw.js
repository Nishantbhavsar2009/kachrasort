const V = "kachrasort-v10";
// The two big files (model/kachrasort.onnx, vendor/ort/ort-wasm-simd-threaded.wasm) are NOT precached here: the page
// downloads them once, with a progress bar, into its own "kachrasort-big-*" cache, which this worker keeps and serves.
const CORE = ["./", "index.html", "style.css", "app.js", "rules.json", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png", "vendor/ort/ort.min.js", "vendor/ort/ort-wasm-simd-threaded.mjs", "model/model_card.json", "model/external_check.json", "samples/index.json"];
// no-store fetches: Chromium's in-memory HTTP cache (incognito) fails to write big responses (ERR_CACHE_WRITE_FAILURE)
const get = (u) => fetch(u, { cache: "no-store" });
async function must(c, u) { const r = await get(u); if (!r.ok) throw new Error("cache fetch failed " + u + " " + r.status); await c.put(u, r); }
// Installation FAILS if any asset cannot be cached, so a broken download never replaces a known-good cache
// (the previous worker and its cache stay active) and the page never reports offline-ready.
self.addEventListener("install", (e) => e.waitUntil((async () => {
  try {
    const c = await caches.open(V);
    for (const u of CORE) await must(c, u);
    const list = await (await get("samples/index.json")).json();
    for (const s of list) await must(c, "samples/" + s.file);
  } catch (err) { await caches.delete(V); throw err; }
  self.skipWaiting();
})()));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V && !k.startsWith("kachrasort-big-")).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || get(e.request.url)));
});
