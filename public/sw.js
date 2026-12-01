const V = "kachrasort-v5";
const CORE = ["./", "index.html", "style.css", "app.js", "rules.json", "manifest.webmanifest", "icon.svg", "vendor/ort/ort.min.js", "vendor/ort/ort-wasm-simd-threaded.mjs", "vendor/ort/ort-wasm-simd-threaded.wasm", "model/kachrasort.onnx", "model/model_card.json", "samples/index.json"];
// no-store fetches: Chromium's in-memory HTTP cache (incognito) fails to write big responses (ERR_CACHE_WRITE_FAILURE)
const get = (u) => fetch(u, { cache: "no-store" });
async function put(c, u) { try { const r = await get(u); if (r.ok) await c.put(u, r); } catch {} }
self.addEventListener("install", (e) => e.waitUntil((async () => {
  const c = await caches.open(V);
  for (const u of CORE) await put(c, u);
  try { const list = await (await get("samples/index.json")).json(); for (const s of list) await put(c, "samples/" + s.file); } catch {}
  self.skipWaiting();
})()));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || get(e.request.url)));
});
