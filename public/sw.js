const V = "kachrasort-v3";
const CORE = ["./", "index.html", "style.css", "app.js", "rules.json", "manifest.webmanifest", "icon.svg", "vendor/ort/ort.min.js", "vendor/ort/ort-wasm-simd-threaded.mjs", "vendor/ort/ort-wasm-simd-threaded.wasm", "model/kachrasort.onnx", "model/model_card.json", "samples/index.json"];
self.addEventListener("install", (e) => e.waitUntil((async () => {
  const c = await caches.open(V); await c.addAll(CORE);
  try { const list = await (await fetch("samples/index.json")).json(); await c.addAll(list.map((s) => "samples/" + s.file)); } catch {}
  self.skipWaiting();
})()));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { const cp = r.clone(); caches.open(V).then((c) => c.put(e.request, cp)); return r; })));
});
