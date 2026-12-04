"use strict";
const $ = (id) => document.getElementById(id);
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225], SIZE = 224;
let session = null, card = null, ext = null, rules = null, busy = false, pending = null, stream = null, liveTimer = null, cur = null, seq = 0, swReg = null, inputGeneration = 0;
const work = document.createElement("canvas"); work.width = work.height = SIZE;

// ---------- tabs ----------
function showTab(name) {
  document.querySelectorAll("nav button").forEach((x) => { const on = x.dataset.tab === name; x.setAttribute("aria-selected", on); x.tabIndex = on ? 0 : -1; });
  document.querySelectorAll(".tab").forEach((t) => (t.hidden = t.id !== "tab-" + name));
  if (name !== "scan") stopLive();
  if (name === "score") renderScore();
}
document.querySelectorAll("nav button").forEach((b, i, all) => {
  b.addEventListener("click", () => showTab(b.dataset.tab));
  b.addEventListener("keydown", (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = all[(i + d + all.length) % all.length]; n.focus(); showTab(n.dataset.tab); } });
});
showTab("scan");
function setStatus(msg, err) { const s = $("status"); s.textContent = msg; s.classList.toggle("err", !!err); }
function el(tag, props = {}, kids = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === "text") e.textContent = v; else if (k === "style") e.style.cssText = v; else e.setAttribute(k, v); }
  kids.forEach((c) => e.append(c)); return e;
}

// ---------- boot ----------
// The page downloads the two big files (model + WASM runtime), reusing a page-owned cache when available.
// The service worker reads that cache instead of downloading a second copy. Bump BIG when either file changes.
const BIG = "kachrasort-big-1";
const BIG_FILES = { "model/kachrasort.onnx": 16849368, "vendor/ort/ort-wasm-simd-threaded.wasm": 14848852 };
const DOWNLOAD_IDLE_MS = 30000;
const got = {};
function showProgress() {
  const tot = Object.values(BIG_FILES).reduce((a, b) => a + b, 0), have = Object.values(got).reduce((a, b) => a + b, 0), pct = Math.min(99, Math.round((100 * have) / tot));
  // Own line, so it never overwrites status messages (queued tap, camera errors, results).
  $("dl").textContent = `Downloading for on-device inference: ${pct}%. Offline use is available after the offline-ready indicator, while browser storage is retained. You can tap a sample now.`;
  $("bar").value = pct; $("bar").hidden = false; $("dl").hidden = false;
}
// Bound each response/body wait, not the total transfer. Race explicitly so even a late response or
// reader that ignores abort cannot strand loading or publish into a newer attempt.
function downloadStep(receive, controller) {
  const { signal } = controller;
  return new Promise((resolve, reject) => {
    let timer, settled = false;
    const finish = (err, value) => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal.removeEventListener("abort", aborted);
      err ? reject(err) : resolve(value);
    };
    const aborted = () => finish(signal.reason);
    if (signal.aborted) return aborted();
    signal.addEventListener("abort", aborted, { once: true });
    timer = setTimeout(() => controller.abort(new Error("Download stalled: no data for 30 seconds")), DOWNLOAD_IDLE_MS);
    Promise.resolve().then(() => { signal.throwIfAborted(); return receive(); }).then((value) => finish(null, value), (err) => finish(err));
  });
}
async function bigAsset(path, controller = new AbortController()) {
  const { signal } = controller;
  const url = new URL(path, location.href).href;
  if ("caches" in window) {
    try {
      const c = await caches.open(BIG), hit = await c.match(url);
      if (hit && hit.ok) {
        const buf = await hit.arrayBuffer();
        if (buf.byteLength === BIG_FILES[path]) { signal.throwIfAborted(); got[path] = buf.byteLength; return buf; }
        await c.delete(url);
      }
    } catch (e) { console.warn("could not read cached asset", path, e); }
  }
  // no-store: avoids Chromium incognito in-memory HTTP cache write failures on big files (ERR_CACHE_WRITE_FAILURE)
  signal.throwIfAborted();
  const r = await downloadStep(() => fetch(url, { cache: "no-store", signal }), controller);
  if (!r.ok) throw new Error(path + " HTTP " + r.status);
  let buf;
  if (r.body && r.body.getReader) {
    const rd = r.body.getReader(), parts = []; let n = 0;
    const cancel = () => { rd.cancel(signal.reason).catch(() => {}); };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      for (;;) { const { done, value } = await downloadStep(() => rd.read(), controller); if (done) break; parts.push(value); n += value.length; got[path] = n; showProgress(); }
    } finally { signal.removeEventListener("abort", cancel); }
    const u8 = new Uint8Array(n); let o = 0; for (const x of parts) { u8.set(x, o); o += x.length; } buf = u8.buffer;
  } else buf = await downloadStep(() => r.arrayBuffer(), controller);
  signal.throwIfAborted();
  if (BIG_FILES[path] && buf.byteLength !== BIG_FILES[path]) throw new Error(path + " is incomplete (" + buf.byteLength + " bytes)");
  if ("caches" in window) { try { const c = await caches.open(BIG); signal.throwIfAborted(); await c.put(url, new Response(buf.slice(0), { headers: { "Content-Type": r.headers.get("Content-Type") || "application/octet-stream" } })); } catch (e) { console.warn("could not cache", path, e); } }
  signal.throwIfAborted();
  return buf;
}
async function boot() {
  try {
    [rules, card, ext] = await Promise.all([fetch("rules.json").then((r) => r.json()), fetch("model/model_card.json").then((r) => r.json()), fetch("model/external_check.json").then((r) => r.json()).catch(() => null)]);
    renderRules(); renderCard(); renderSamples();
  } catch (e) { console.error(e); setStatus("Could not load the app data: " + e.message + ". Check your connection and reload.", true); return; }
  return loadModel();
}
let loading = null, loadController = null, loadAttempt = 0;
// restart: abort any in-flight (possibly stalled) attempt and start a fresh one. Only the newest
// attempt may publish status, the session or the Retry button.
function loadModel(restart = false) {
  if (session) return Promise.resolve();
  if (restart && loading) { loadController?.abort(new Error("Download restarted")); loading = null; }
  if (!loading) { const p = loadModelOnce().finally(() => { if (loading === p) loading = null; }); loading = p; }
  return loading;
}
async function loadModelOnce() {
  $("btn-model-retry").hidden = true;
  const attempt = ++loadAttempt, controller = loadController = new AbortController();
  try {
    for (const path of Object.keys(BIG_FILES)) got[path] = 0;
    showProgress();
    const [model, wasm] = await Promise.all(Object.keys(BIG_FILES).map((path) => bigAsset(path, controller)));
    const u = (f) => new URL("vendor/ort/" + f, location.href).href;
    if (attempt !== loadAttempt) return;
    ort.env.wasm.wasmPaths = { mjs: u("ort-wasm-simd-threaded.mjs"), wasm: u("ort-wasm-simd-threaded.wasm") }; ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = wasm;
    const created = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ["wasm"] });
    if (attempt !== loadAttempt) return;
    session = created;
    $("bar").hidden = true; $("dl").hidden = true;
    // Do not overwrite a message the user still needs (e.g. camera blocked) with "Model ready".
    const prev = $("status").textContent;
    if (!pending && (!prev || /^Starting|^Could not load the model/.test(prev))) setStatus("Model ready. Everything runs on this device; no image leaves your browser. Tap \u201cTry it\u201d, a sample, the camera or upload.");
    $("btn-snap").disabled = !stream;
    if (stream) setStatus("Model ready. Point the camera at one item and tap Classify frame.");
    if (pending) { const n = pending; pending = null; classify(n); }
  } catch (e) { controller.abort(e); if (attempt !== loadAttempt) return; console.error(e); $("bar").hidden = true; $("dl").hidden = true; setStatus("Could not load the model (" + e.message + "). Check your connection, then tap Retry.", true); $("btn-model-retry").hidden = false; }
}

// ---------- state helpers ----------
function clearResult() { cur = null; $("result").hidden = true; $("logged").hidden = true; $("ask").hidden = true; }
function beginInput() { inputGeneration++; pending = null; clearResult(); return inputGeneration; }
function showBusy() { clearResult(); setStatus("Classifying..."); }

// ---------- inference ----------
function toTensor(canvas) {
  const d = canvas.getContext("2d").getImageData(0, 0, SIZE, SIZE).data, n = SIZE * SIZE, f = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) f[c * n + i] = (d[i * 4 + c] / 255 - MEAN[c]) / STD[c];
  return new ort.Tensor("float32", f, [1, 3, SIZE, SIZE]);
}
const now = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());
function softmax(l, T) { const m = Math.max(...l), e = Array.from(l, (x) => Math.exp((x - m) / T)), s = e.reduce((a, b) => a + b, 0); return e.map((x) => x / s); }
// input = { src, w, h, isVideo, isSample }. Latest input wins if one arrives while another is running.
async function classify(input) {
  const generation = input.generation ?? inputGeneration;
  input = { ...input, generation };
  if (generation !== inputGeneration) return;
  if (!session) { pending = input; if (!input.isVideo) { clearResult(); setStatus("Got it. This photo will be classified as soon as the model finishes downloading..."); } return; }
  if (busy) { pending = input; return; }
  busy = true; const id = ++seq;
  try {
    if (!input.isVideo) showBusy();
    const s = Math.min(input.w, input.h);
    work.getContext("2d").drawImage(input.src, (input.w - s) / 2, (input.h - s) / 2, s, s, 0, 0, SIZE, SIZE);
    if (!input.isVideo) { const pv = $("preview"); pv.getContext("2d").drawImage(work, 0, 0); pv.hidden = false; $("video").hidden = true; setEmpty(false); }
    const prevCls = cur && cur.cls;
    const t0 = now(), out = await session.run({ input: toTensor(work) }), ms = now() - t0;
    if (generation !== inputGeneration) return;
    const p = softmax(out.logits.data, card.temperature);
    const order = p.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
    cur = { id, generation, cls: card.classes[order[0][1]], conf: order[0][0], second: card.classes[order[1][1]], conf2: order[1][0], top: order.slice(0, 3).map(([v, i]) => ({ cls: card.classes[i], p: v })), ms, isSample: !!input.isSample, logged: false };
    showResult(cur);
    if (!input.isVideo || prevCls !== cur.cls) setStatus("Result: " + $("binname").textContent + " (" + $("itemname").textContent + ").");
    if (!input.isVideo) reveal();
  } catch (e) { if (generation !== inputGeneration) return; console.error(e); clearResult(); setStatus("Could not classify this image: " + e.message + ". No advice is shown.", true); }
  finally { busy = false; if (pending) { const n = pending; pending = null; classify(n); } }
}

// ---------- result ----------
function setEmpty(on) { $("placeholder").hidden = !on; $("stage").classList.toggle("empty", on); }
// After tapping a sample lower down the page, bring the photo + answer into view (phones).
function reveal() {
  const st = $("stage").getBoundingClientRect(), bc = $("bincard").getBoundingClientRect();
  if (st.top < 0 || bc.bottom > innerHeight) $("stage").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
function setText(id, t) { $(id).textContent = t; }
// "Why this answer": the model's top three classes with their (temperature-scaled) scores, then the rule step
// that turns the top class into a stream, then the measured on-device inference time. All values are real.
function renderWhy(r, unsure, info) {
  const box = $("why"), pc = (x) => (x > 0 && x < 0.005 ? "<1%" : x < 1 && x > 0.995 ? ">99%" : Math.round(x * 100) + "%"); box.replaceChildren();
  if (!r.top) { box.hidden = true; return; }
  box.append(el("p", { text: "Why this answer: the model's top 3 guesses" }));
  const ol = el("ol", { "aria-label": "Model's top 3 guesses" });
  r.top.forEach((t) => ol.append(el("li", {}, [el("span", { text: rules.classes[t.cls].label }), el("span", { class: "track", "aria-hidden": "true" }, [el("span", { class: "fill", style: "width:" + Math.max(1, Math.round(t.p * 100)) + "%" })]), el("span", { class: "pct", text: pc(t.p) })])));
  box.append(ol);
  const stream = !unsure && rules.streams[info.stream];
  box.append(el("p", { text: unsure ? `Top score ${pc(r.conf)} is below the ${pc(card.test_selective.threshold)} "not sure" bar, so no stream is suggested.`
    : info.stream === "check" ? `Top class "${info.label}" is a mixed category, so the rules give a checklist instead of a bin.`
    : `Top class "${info.label}" \u2192 rules.json maps it to ${stream.name}.` }));
  if (typeof r.ms === "number") box.append(el("p", { class: "muted small", text: `Computed on this device in ${Math.max(1, Math.round(r.ms))} ms. The photo was not uploaded.` }));
  box.hidden = false;
}
function showResult(r) {
  $("result").hidden = false; $("safety").open = false;
  const unsure = r.conf < card.test_selective.threshold, info = rules.classes[r.cls], bc = $("bincard");
  r.answered = false;
  if (unsure) {
    bc.style.background = "#455a64"; setText("binname", "Not sure"); setText("binsub", "No stream suggested");
    setText("itemname", "Best guess: " + info.label + "?");
    setText("conf", `Confidence ${(r.conf * 100).toFixed(0)}% is below the ${(card.test_selective.threshold * 100).toFixed(0)}% bar, so KachraSort will not suggest a stream. Runner-up: ${rules.classes[r.second].label} (${(r.conf2 * 100).toFixed(0)}%).`);
    setText("tip", "Do not act on this guess. Try a closer shot of one item on a plain background, or check the item yourself with the safety checklist below, or ask your local body or waste collector.");
    setText("harm", "A wrong guess can send sanitary or hazardous items into the wrong stream."); renderWhy(r, true, info); $("ask").hidden = true; $("logged").hidden = true; $("safety").open = true; return;
  }
  const st = rules.streams[info.stream]; r.answered = info.stream !== "check"; r.stream = info.stream;
  bc.style.background = st.colour; setText("binname", st.name); setText("binsub", st.bin);
  setText("itemname", info.label); setText("conf", `Model confidence ${(r.conf * 100).toFixed(0)}% (temperature-scaled; not a guarantee)`);
  setText("tip", info.tip); setText("harm", info.harm); renderWhy(r, false, info);
  if (info.stream === "check") $("safety").open = true;
  $("logged").hidden = true;
  const canLog = r.answered && !r.isSample;
  $("ask").hidden = !canLog;
  if (r.isSample) { $("logged").hidden = false; setText("logged", "Sample image: shown for demonstration, not counted in your practice log."); }
}
document.querySelectorAll(".askbtns button").forEach((b) => b.addEventListener("click", () => {
  const r = cur;
  if (!r || r.generation !== inputGeneration || !r.answered || r.isSample || r.logged) return;      // guards: abstained, sample, already logged
  r.logged = true; $("ask").hidden = true; stopLive();
  const info = rules.classes[r.cls], mine = b.dataset.s;
  const entry = { t: Date.now(), item: info.label, mine, suggested: r.stream };
  const lg = $("logged"); lg.hidden = false;
  if (mine === "wrong") { entry.outcome = "disputed"; lg.textContent = "Logged: you told us the suggestion is wrong. Not counted in agreement."; }
  else { entry.outcome = mine === r.stream ? "agree" : "differ"; lg.textContent = entry.outcome === "agree" ? "Logged: your choice agreed with the app's suggestion." : `Logged: your choice (${mine}) differed from the app's suggestion (${r.stream}). Check your local rules; this has not been verified by anyone.`; }
  const h = loadLog(); h.push(entry); saveLog(h);
}));

// ---------- typed lookup: items the model has no class for (medicines, bulbs, diapers...) ----------
// A fixed keyword list in rules.json, not the AI model. Whole words (plurals either way). Order of answers:
// 1. a possibly hazardous word with no checked guidance (syringe, paint...) -> checklist;
// 2. a sanitary or special-care word -> that stream (safer stream wins);
// 3. wet/dry only when EVERY word is a known keyword or neutral word, and not both wet and dry -> otherwise checklist.
const LOOKUP_ORDER = ["sanitary", "special", "wet", "dry"];
const words = (q) => String(q || "").normalize("NFKC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
const stem = (w) => w.length > 4 && w.endsWith("ies") ? w.slice(0, -3) + "y" : /(x|ch|sh)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
function lookupItem(q) {
  const t = words(q).map(stem); if (!t.length || !rules || !Array.isArray(rules.items)) return null;
  const starts = (phrase) => { const w = words(phrase).map(stem); return w.length ? t.map((_, i) => i).filter((i) => w.every((x, j) => t[i + j] === x)).map((i) => [i, w.length]) : []; };
  const caution = rules.lookup_caution;
  if (caution && caution.words.some((w) => starts(w).length)) return { ...caution, stream: "check", caution: true };
  let best = null, bestRank = null; const covered = new Set(), found = new Set();
  for (const it of rules.items) for (const w of it.words) {
    const hits = starts(w); if (!hits.length) continue;
    const rank = [LOOKUP_ORDER.indexOf(it.stream), -w.length];
    if (it.stream === "wet" || it.stream === "dry") { found.add(it.stream); hits.forEach(([i, n]) => { for (let k = i; k < i + n; k++) covered.add(k); }); }
    if (!bestRank || rank[0] < bestRank[0] || (rank[0] === bestRank[0] && rank[1] < bestRank[1])) { best = it; bestRank = rank; }
  }
  if (!best || best.stream === "sanitary" || best.stream === "special") return best;
  const neutral = new Set((rules.lookup_neutral || []).map(stem));
  if (found.size > 1 || t.some((w, i) => !covered.has(i) && !neutral.has(w))) return null;   // unknown word or mixed wet+dry: checklist
  return best;
}
function showLookup(q) {
  beginInput(); stopLive();
  const it = lookupItem(q), check = rules.classes.trash, st = rules.streams[it ? it.stream : "check"];
  $("result").hidden = false; $("why").hidden = true; $("ask").hidden = true; $("logged").hidden = true;
  $("bincard").style.background = st.colour; setText("binname", st.name); setText("binsub", st.bin);
  setText("itemname", it ? it.label : "\u201c" + Array.from(String(q).trim()).slice(0, 60).join("") + "\u201d is not in the list");
  setText("conf", "Looked up by name from KachraSort's rules list (not the AI model). Follow your local body's instructions.");
  setText("tip", it ? it.tip : check.tip); setText("harm", (it && rules.classes[it.cls] || check).harm);   // the class harm when the item maps to a model class, else the sanitary/e-waste harm
  $("safety").open = !it || it.stream !== "wet" && it.stream !== "dry";
  setStatus("Lookup: " + st.name + " (" + (it ? it.label : "not in the list") + ").");
}
$("lookup").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!rules) { setStatus("The rules are still loading. Try again in a moment.", true); return; }
  if (!words($("lookup-q").value).length) { setStatus("Type an item name to look it up, for example: tablet strip, CFL bulb, diaper.", true); return; }
  showLookup($("lookup-q").value);
});

// ---------- input: camera / upload / samples ----------
function stopLive() { clearInterval(liveTimer); liveTimer = null; $("live").checked = false; }
function camUi(on) { $("btn-snap").hidden = !on; $("live-wrap").hidden = !on; $("btn-snap").disabled = !on || !session; $("btn-cam").textContent = on ? "Stop camera" : "Start camera"; }
function stopCam() { beginInput(); stopLive(); if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; $("video").hidden = true; camUi(false); if ($("preview").hidden) setEmpty(true); }
const CAM_ERR = {
  NotAllowedError: "Camera permission was blocked. To use it, allow the camera for this site in your browser settings and tap Start camera again. Meanwhile, Upload photo or a sample works without it.",
  SecurityError: "The browser blocked the camera on this page. Upload photo or a sample works without it.",
  NotFoundError: "No camera was found on this device. Use Upload photo or tap a sample instead.",
  OverconstrainedError: "No suitable camera was found. Use Upload photo or tap a sample instead.",
  NotSupportedError: "This browser could not open the camera here. Use Upload photo (it can open your phone camera app) or tap a sample.",
  NotReadableError: "The camera is busy (another app may be using it). Close that app and try again, or use Upload photo.",
};
let cameraRequest = false;
$("btn-cam").addEventListener("click", async () => {
  if (stream || cameraRequest) { cameraRequest = false; stopCam(); return; }
  const generation = beginInput();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setStatus("This browser cannot open the camera here. Use Upload photo (your phone's camera app) or tap a sample.", true); return; }
  cameraRequest = true;
  let acquired = null;
  try {
    setStatus("Asking for camera permission...");
    acquired = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 960 } }, audio: false });
    if (generation !== inputGeneration) { acquired.getTracks().forEach((t) => t.stop()); return; }
    stream = acquired;
    const v = $("video"); v.srcObject = stream; await v.play();
    if (generation !== inputGeneration) { acquired.getTracks().forEach((t) => t.stop()); return; }
    v.hidden = false; $("preview").hidden = true; setEmpty(false); camUi(true);
    setStatus(session ? "Camera on. Point it at one item and tap Classify frame, or tick Live mode." : "Camera on. The model is still downloading; Classify frame unlocks when it is ready.");
  } catch (e) {
    if (acquired) acquired.getTracks().forEach((t) => t.stop());
    if (generation !== inputGeneration) return;
    stream = null; camUi(false); setStatus(CAM_ERR[e && e.name] || "Camera not available (" + ((e && e.name) || "error") + "). Use Upload photo or a sample instead.", true);
  } finally { if (generation === inputGeneration) cameraRequest = false; }
});
const snap = () => { const v = $("video"); if (stream && v.videoWidth) { const generation = beginInput(); classify({ src: v, w: v.videoWidth, h: v.videoHeight, isVideo: true, generation }); } };
$("btn-snap").addEventListener("click", snap);
$("live").addEventListener("change", (e) => {
  const want = e.target.checked; clearInterval(liveTimer); liveTimer = null;   // do not call stopLive(): it would untick the box we just ticked
  if (!want) return;
  if (!stream) { e.target.checked = false; setStatus("Start the camera first.", true); return; }
  liveTimer = setInterval(() => { const v = $("video"); if (stream && v.videoWidth && !busy) snap(); }, 500);
});
$("btn-up").addEventListener("click", () => $("file").click());
// One tap to the "wow" moment for judges and first-time visitors: a held-out test photo of a battery.
$("btn-demo").addEventListener("click", async () => { if (stream || cameraRequest) { cameraRequest = false; stopCam(); } await classifyUrl("samples/battery_1.jpg", true); });
$("file").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  if (!f.type.startsWith("image/")) { setStatus("Please choose an image file.", true); return; }
  if (stream || cameraRequest) { cameraRequest = false; stopCam(); }
  const url = URL.createObjectURL(f);
  try { await classifyUrl(url, false); } finally { URL.revokeObjectURL(url); e.target.value = ""; }
});
function classifyUrl(url, isSample) {
  const generation = beginInput(); setStatus("Loading image...");
  return new Promise((res) => {
    const im = new Image();
    im.onload = async () => { if (generation === inputGeneration) await classify({ src: im, w: im.naturalWidth, h: im.naturalHeight, isSample, generation }); res(); };
    im.onerror = () => { if (generation === inputGeneration) { clearResult(); setStatus("Could not read that image.", true); } res(); };
    im.src = url;
  });
}
async function renderSamples() {
  try {
    const list = await fetch("samples/index.json").then((r) => r.json()), box = $("samples");
    list.forEach((s) => {
      const b = el("button", { "aria-label": "Sample: " + s.cls }, [el("img", { src: "samples/" + s.file, alt: s.cls + " sample", loading: "lazy", decoding: "async", width: "240", height: "240" }), el("span", { text: s.cls })]);
      b.addEventListener("click", async () => { if (stream || cameraRequest) { cameraRequest = false; stopCam(); } await classifyUrl("samples/" + s.file, true); }); box.append(b);
    });
  } catch (e) { console.warn("no samples", e); }
}

// ---------- practice log ----------
const loadLog = () => { try { const v = JSON.parse(localStorage.getItem("kachrasort.log2") || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const saveLog = (h) => { try { localStorage.setItem("kachrasort.log2", JSON.stringify(h.slice(-200))); } catch {} };
function renderScore() {
  const h = loadLog(), judged = h.filter((x) => x.outcome === "agree" || x.outcome === "differ"), ok = judged.filter((x) => x.outcome === "agree").length; let streak = 0;
  for (let i = judged.length - 1; i >= 0 && judged[i].outcome === "agree"; i--) streak++;
  setText("k-n", h.length); setText("k-prev", judged.length - ok); setText("k-streak", streak); setText("k-score", judged.length ? Math.round((100 * ok) / judged.length) + "%" : "-");
  const ul = $("history"); ul.replaceChildren();
  const name = (k) => (rules && rules.streams[k] ? rules.streams[k].name : k), said = { agree: "agreed", differ: "differed", disputed: "disputed" };
  h.slice(-10).reverse().forEach((x) => ul.append(el("li", { text: `${x.item}: ${x.mine === "wrong" ? "you said the app was wrong;" : "you chose " + name(x.mine) + ","} app suggested ${name(x.suggested)} (${said[x.outcome] || x.outcome})` })));
}
$("btn-clear").addEventListener("click", () => { try { localStorage.removeItem("kachrasort.log2"); } catch {} renderScore(); });

// ---------- rules & model card ----------
function renderRules() {
  const box = $("rules"); box.replaceChildren();
  Object.values(rules.streams).forEach((s) => box.append(el("div", { class: "rule", style: "border-color:" + s.colour }, [el("strong", { text: s.name + " - " + s.bin }), el("div", { text: s.rule })])));
  box.append(el("p", { class: "muted small", text: rules.source }));
  if (rules.items_note) box.append(el("p", { class: "muted small", text: rules.items_note + " Covered names: " + rules.items.map((x) => x.label).join(", ") + "." }));
  setText("notcov", rules.not_covered);
}
function renderCard() {
  const c = card, box = $("card"), pct = (x) => (100 * x).toFixed(1) + "%"; box.replaceChildren();
  box.append(el("p", { text: c.model + ". Dataset: " + c.dataset + "." }));
  box.append(el("p", { text: `Held-out TEST set (${c.n_test} images; not used to train this model (v1), choose its training settings or fit its calibration): top-1 accuracy ${pct(c.test_accuracy)}, macro-F1 ${pct(c.test_macro_f1)}. Later, a model v2 experiment used these test images once, under a rule fixed in advance, to decide whether to replace v1. v2 failed the rule and was rejected, so the test set is no longer an untouched final check. Details: docs/MODEL_V2_EXPERIMENT.md in the source repository.` }));
  box.append(el("p", { text: `Dataset-group agreement ${pct(c.test_bin_accuracy_4_streams)}: how often the predicted class falls in the same coarse group (wet / dry / hazardous / reject) as the true class under OUR dataset-to-group mapping. This is not accuracy on the 2026 rule streams and says nothing about real-world disposal correctness.` }));
  const s = c.test_selective;
  box.append(el("p", { text: `"Not sure" bar: ${(s.threshold * 100).toFixed(0)}% confidence, picked on the validation split. On test it answers ${pct(s.answered_fraction)} of photos and is right on ${pct(s.accuracy_when_answered)} of those. Confidence does not reliably reject item types the model never saw.` }));
  box.append(el("p", { class: "muted small", text: `Split: ${c.split}. Train ${c.n_train} / val ${c.n_val} / test ${c.n_test}. Preprocessing differs slightly between evaluation (squash to 240, resize 224) and the app (centre-crop to a square, resize 224).` }));
  if (ext) box.append(el("p", { text: `External check on a DIFFERENT public dataset (${ext.dataset}; ${ext.n_material} single-material photos, app preprocessing, no tuning): top-1 ${pct(ext.material_top1)}, abstained on ${pct(ext.material_abstained)}, ${pct(ext.material_top1_when_answered)} right when it answered. Its ${ext.n_trash} "trash" photos were sent to the checklist or "Not sure" only ${pct(ext.trash_routed_to_checklist_or_unsure)} of the time: the rest were confidently called a material. The two datasets may share upstream sources, and these are still not household phone photos.` }));
  const t = el("table"), hr = el("tr"); ["class", "precision", "recall", "F1", "n"].forEach((h) => hr.append(el("th", { text: h }))); t.append(hr);
  c.classes.forEach((k) => { const p = c.per_class[k], r = el("tr"); [k, p.precision, p.recall, p["f1-score"], p.support].forEach((v, i) => r.append(el("td", { text: i && i < 4 ? v.toFixed(3) : String(v) }))); t.append(r); });
  box.append(el("div", { class: "scroll", tabindex: "0", role: "region", "aria-label": "Per-class precision, recall and F1 (scrolls sideways)" }, [t]));
  box.append(el("h3", { text: "Confusion matrix (rows = true, columns = predicted)" }));
  const m = el("table", { class: "cm" }), h2 = el("tr", {}, [el("th", {}, [el("span", { class: "sr", text: "True class" })])]); c.classes.forEach((k) => h2.append(el("th", { text: k.slice(0, 4) }))); m.append(h2);
  c.confusion_matrix.forEach((row, i) => { const tr = el("tr", {}, [el("th", { text: c.classes[i] })]); const tot = row.reduce((a, b) => a + b, 0) || 1;
    row.forEach((v, j) => tr.append(el("td", { text: v, style: `background:rgba(123,224,164,${(v / tot).toFixed(2)});color:${v / tot > 0.5 ? "#06210f" : "inherit"}` }))); m.append(tr); });
  box.append(el("div", { class: "scroll", tabindex: "0", role: "region", "aria-label": "Confusion matrix (scrolls sideways)" }, [m]));
  box.append(el("p", { class: "muted small", text: "Caveat: the test photos come from the same public dataset (single items, mostly plain backgrounds). Accuracy on a messy real-world bin will be lower and has not been measured. Near-duplicate groups found by a perceptual hash were kept together; the hash cannot catch every related image." }));
}

// ---------- offline readiness (only claimed after the cache is verified) ----------
function setNet(txt, warn) { const p = $("net"); p.textContent = txt; p.classList.toggle("warn", !!warn); $("btn-retry").hidden = !warn; }
// Ask the worker actually serving this page which caches belong to it. An installing
// update is never combined with an older controller's shell.
function workerRequest(worker, type, ms) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const finish = (err, data) => { clearTimeout(timer); channel.port1.close(); channel.port2.close(); err ? reject(err) : resolve(data); };
    const timer = setTimeout(() => finish(new Error("worker cache metadata timeout")), ms);
    channel.port1.onmessage = (e) => finish(null, e.data);
    try { worker.postMessage({ type }, [channel.port2]); } catch (e) { finish(e); }
  });
}
function cacheInfo(worker, ms = 2000) { return workerRequest(worker, "CACHE_INFO", ms); }
async function shellVerified(info) {
  try {
    if (!info || !/^kachrasort-v\d+$/.test(info.shell) || info.big !== BIG || !Array.isArray(info.core) || !info.core.length) return false;
    if (!(await caches.keys()).includes(info.shell)) return false;
    const shell = await caches.open(info.shell);
    const match = (path) => shell.match(new URL(path, location.href).href);
    for (const path of info.core) { const hit = await match(path); if (!hit || !hit.ok) return false; }
    const manifest = await match("samples/index.json");
    if (!manifest || !manifest.ok) return false;
    const samples = await manifest.json();
    if (!Array.isArray(samples) || !samples.length) return false;
    for (const sample of samples) {
      if (!sample || typeof sample.file !== "string") return false;
      const hit = await match("samples/" + sample.file); if (!hit || !hit.ok) return false;
    }
    return true;
  } catch { return false; }
}
async function offlineVerified() {
  if (!("caches" in window) || !("serviceWorker" in navigator)) return false;
  const worker = navigator.serviceWorker.controller || (swReg && swReg.active);
  if (!worker || worker.state !== "activated") return false;
  try {
    const info = await cacheInfo(worker);
    if (!await shellVerified(info) || !(await caches.keys()).includes(BIG)) return false;
    const big = await caches.open(BIG);
    for (const [path, size] of Object.entries(BIG_FILES)) {
      const hit = await big.match(new URL(path, location.href).href);
      if (!hit || !hit.ok || (await hit.arrayBuffer()).byteLength !== size) return false;
    }
    // A takeover during verification requires a fresh check of the new controller.
    return worker === (navigator.serviceWorker.controller || (swReg && swReg.active));
  } catch (e) { console.warn("offline verification incomplete", e); return false; }
}
function whenActive(reg, ms) {   // resolves when a worker is activated; rejects if installation fails (redundant) or times out
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error("timeout")), ms);
    const watch = (w) => { if (!w) return; if (w.state === "redundant") { clearTimeout(t); rej(new Error("install failed")); return; } if (w.state === "activated") { clearTimeout(t); res(); return; }
      w.addEventListener("statechange", () => { if (w.state === "activated") { clearTimeout(t); res(); } else if (w.state === "redundant") { clearTimeout(t); rej(new Error("install failed")); } }); };
    if (reg.active && reg.active.state === "activated") { clearTimeout(t); res(); } else watch(reg.installing || reg.waiting || reg.active);
  });
}
let offlineCheck = 0;
async function checkOffline() {
  const check = ++offlineCheck;
  if (!("serviceWorker" in navigator)) return setNet("online only (no service worker)", true);
  setNet("preparing offline mode...", false);
  try {
    swReg = await navigator.serviceWorker.register("sw.js");
    await whenActive(swReg, 90000);
    await booting; await (loading || Promise.resolve()).catch(() => {});   // the big files are cached by the page's own download
    for (let i = 0; i < 10; i++) {
      if (check !== offlineCheck) return;
      const verified = await offlineVerified();
      if (check !== offlineCheck) return;
      if (verified) return setNet(navigator.onLine ? "offline-ready" : "offline (cached copy running)", false);
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (check !== offlineCheck) return;
    setNet("offline setup incomplete - tap retry", true);
  } catch (e) { if (check !== offlineCheck) return; console.warn(e); setNet("offline setup failed - tap retry", true); }
}
// Optional worker update/repair. Bounded, and run beside model recovery so a stalled
// registration.update() can never delay the model download.
const UPDATE_WAIT_MS = 10000;
function bounded(promise, ms, what) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(what + " timed out")), ms); })]).finally(() => clearTimeout(timer));
}
async function refreshWorker() {
  // Keep a working controller during retries. Never unregister other applications.
  try {
    const scope = new URL("./", location.href).href;
    const reg = await bounded(navigator.serviceWorker.getRegistration(new URL("sw.js", location.href).href), UPDATE_WAIT_MS, "worker lookup");
    if (reg && reg.scope === scope) {
      await bounded(Promise.resolve().then(() => reg.update()), UPDATE_WAIT_MS, "worker update");
      if (reg.active && "caches" in window) {
        const info = await cacheInfo(reg.active);
        if (!await shellVerified(info)) {
          const repaired = await workerRequest(reg.active, "REPAIR_CACHE", 90000);
          if (!repaired?.ok) throw new Error(repaired?.error || "shell repair failed");
        }
      }
    }
  } catch (e) { console.warn("offline update retry", e); }
}
let retryRun = 0;
async function retryAll() {
  const run = ++retryRun;
  $("btn-retry").hidden = true; $("btn-model-retry").hidden = true;
  const refreshing = "serviceWorker" in navigator ? refreshWorker() : Promise.resolve();
  if (!rules) await boot(); else if (!session) await loadModel(true);
  else if ("caches" in window) {
    const controller = new AbortController();
    try { await Promise.all(Object.keys(BIG_FILES).map((path) => bigAsset(path, controller))); }
    catch (e) { controller.abort(e); console.warn("offline binary recovery", e); }
    finally { $("bar").hidden = true; $("dl").hidden = true; }
  }
  await refreshing;
  if (run !== retryRun) return;   // a newer Retry owns the readiness indicator
  return checkOffline();
}
$("btn-retry").addEventListener("click", retryAll); $("btn-model-retry").addEventListener("click", retryAll);
addEventListener("online", () => offlineVerified().then((ok) => ok && setNet("offline-ready", false)));
addEventListener("offline", () => offlineVerified().then((ok) => setNet(ok ? "offline (cached copy running)" : "offline - not cached", !ok)));
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("controllerchange", () => checkOffline());
const booting = boot().catch(() => {}); checkOffline();
