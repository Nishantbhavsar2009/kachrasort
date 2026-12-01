"use strict";
const $ = (id) => document.getElementById(id);
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225], SIZE = 224;
let session = null, card = null, rules = null, busy = false, stream = null, liveTimer = null, last = null;

// ---------- tabs ----------
document.querySelectorAll("nav button").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("nav button").forEach((x) => x.setAttribute("aria-selected", x === b));
  document.querySelectorAll(".tab").forEach((t) => (t.hidden = t.id !== "tab-" + b.dataset.tab));
  if (b.dataset.tab === "score") renderScore();
}));

function setStatus(msg, err) { const s = $("status"); s.textContent = msg; s.classList.toggle("err", !!err); }
function el(tag, props = {}, kids = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === "text") e.textContent = v; else if (k === "style") e.style.cssText = v; else e.setAttribute(k, v); }
  kids.forEach((c) => e.append(c)); return e;
}

// ---------- boot ----------
async function boot() {
  try {
    [rules, card] = await Promise.all([fetch("rules.json").then((r) => r.json()), fetch("model/model_card.json").then((r) => r.json())]);
    renderRules(); renderCard(); renderSamples();
    const u = (f) => new URL("vendor/ort/" + f, location.href).href;
    ort.env.wasm.wasmPaths = { mjs: u("ort-wasm-simd-threaded.mjs"), wasm: u("ort-wasm-simd-threaded.wasm") }; ort.env.wasm.numThreads = 1;
    // no-store + ArrayBuffer: avoids Chromium incognito in-memory HTTP cache write failures on the 17 MB file (the service worker handles offline caching)
    const buf = await (await fetch("model/kachrasort.onnx", { cache: "no-store" })).arrayBuffer();
    session = await ort.InferenceSession.create(new Uint8Array(buf), { executionProviders: ["wasm"] });
    setStatus("Model ready. Everything runs on this device; no image leaves your browser.");
    $("btn-snap").disabled = !stream;
  } catch (e) { console.error(e); setStatus("Could not load the model: " + e.message, true); }
}

// ---------- inference ----------
function toTensor(canvas) {
  const d = canvas.getContext("2d").getImageData(0, 0, SIZE, SIZE).data, n = SIZE * SIZE, f = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) f[c * n + i] = (d[i * 4 + c] / 255 - MEAN[c]) / STD[c];
  return new ort.Tensor("float32", f, [1, 3, SIZE, SIZE]);
}
function drawSquare(src, w, h) {
  const cv = $("preview"), ctx = cv.getContext("2d"), s = Math.min(w, h);
  ctx.drawImage(src, (w - s) / 2, (h - s) / 2, s, s, 0, 0, SIZE, SIZE); return cv;
}
function softmax(l, T) { const m = Math.max(...l), e = Array.from(l, (x) => Math.exp((x - m) / T)), s = e.reduce((a, b) => a + b, 0); return e.map((x) => x / s); }
async function classify(src, w, h) {
  if (!session || busy) return null; busy = true;
  try {
    const cv = drawSquare(src, w, h); $("placeholder").hidden = true;
    const out = await session.run({ input: toTensor(cv) });
    const p = softmax(out.logits.data, card.temperature);
    const order = p.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
    last = { cls: card.classes[order[0][1]], conf: order[0][0], second: card.classes[order[1][1]], conf2: order[1][0] };
    showResult(last); return last;
  } catch (e) { console.error(e); setStatus("Inference failed: " + e.message, true); return null; } finally { busy = false; }
}

// ---------- result ----------
function showResult(r) {
  $("result").hidden = false;
  const unsure = r.conf < card.test_selective.threshold;
  const info = rules.classes[r.cls], st = rules.streams[info.stream];
  const bc = $("bincard");
  if (unsure) {
    bc.style.background = "#455a64"; $("binname").textContent = "Not sure"; $("binsub").textContent = "Try a closer shot, plain background, one item";
    $("itemname").textContent = "Best guess: " + info.label + "?";
    $("conf").textContent = `Confidence ${(r.conf * 100).toFixed(0)}% is below the ${(card.test_selective.threshold * 100).toFixed(0)}% bar, so KachraSort will not tell you a bin. Runner-up: ${rules.classes[r.second].label} (${(r.conf2 * 100).toFixed(0)}%).`;
    $("tip").textContent = ""; $("harm").textContent = "When in doubt, ask your ward waste collector. Do not put it in the wet bin."; $("ask").hidden = true; $("logged").hidden = true; return;
  }
  bc.style.background = st.colour; $("binname").textContent = st.name; $("binsub").textContent = st.bin;
  $("itemname").textContent = info.label; $("conf").textContent = `Confidence ${(r.conf * 100).toFixed(0)}% (temperature-calibrated)`;
  $("tip").textContent = info.tip; $("harm").textContent = info.harm; $("ask").hidden = false; $("logged").hidden = true;
}
document.querySelectorAll(".askbtns button").forEach((b) => b.addEventListener("click", () => {
  if (!last) return;
  const info = rules.classes[last.cls], right = streamKey(info.stream) === b.dataset.s;
  const h = loadLog(); h.push({ t: Date.now(), item: info.label, mine: b.dataset.s, correct: info.stream, ok: right }); saveLog(h);
  const lg = $("logged"); lg.hidden = false; $("ask").hidden = true;
  lg.textContent = right ? "Logged: you had it right." : `Logged: you were about to use the ${b.dataset.s} bin. That would have been a mis-sort. Prevented.`;
}));
const streamKey = (s) => (s === "reject" ? "dry" : s);   // reject goes with dry waste

// ---------- input: camera / upload / samples ----------
$("btn-cam").addEventListener("click", async () => {
  if (stream) { stopCam(); return; }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 960 } }, audio: false });
    const v = $("video"); v.srcObject = stream; v.hidden = false; await v.play(); $("placeholder").hidden = true;
    $("btn-cam").textContent = "Stop camera"; $("btn-snap").disabled = !session;
  } catch (e) { setStatus("Camera not available (" + (e.name || "error") + "). Use Upload photo or a sample instead.", true); }
});
function stopCam() {
  clearInterval(liveTimer); liveTimer = null; $("live").checked = false;
  if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null;
  $("video").hidden = true; $("btn-cam").textContent = "Start camera"; $("btn-snap").disabled = true;
}
$("btn-snap").addEventListener("click", () => { const v = $("video"); if (v.videoWidth) classify(v, v.videoWidth, v.videoHeight); });
$("live").addEventListener("change", (e) => {
  clearInterval(liveTimer); liveTimer = null;
  if (e.target.checked) { if (!stream) { e.target.checked = false; setStatus("Start the camera first.", true); return; }
    liveTimer = setInterval(() => { const v = $("video"); if (v.videoWidth) classify(v, v.videoWidth, v.videoHeight); }, 500); }
});
$("file").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  if (!f.type.startsWith("image/")) { setStatus("Please choose an image file.", true); return; }
  if (stream) stopCam();
  const url = URL.createObjectURL(f);
  try { await classifyUrl(url); } finally { URL.revokeObjectURL(url); e.target.value = ""; }
});
function classifyUrl(url) {
  return new Promise((res) => { const im = new Image(); im.onload = async () => { $("video").hidden = true; await classify(im, im.naturalWidth, im.naturalHeight); res(); };
    im.onerror = () => { setStatus("Could not read that image.", true); res(); }; im.src = url; });
}
async function renderSamples() {
  try {
    const list = await fetch("samples/index.json").then((r) => r.json()), box = $("samples");
    list.forEach((s) => {
      const b = el("button", { "aria-label": "Sample: " + s.cls }, [el("img", { src: "samples/" + s.file, alt: s.cls + " sample", loading: "lazy" }), el("span", { text: s.cls })]);
      b.addEventListener("click", async () => { if (stream) stopCam(); await classifyUrl("samples/" + s.file); }); box.append(b);
    });
  } catch (e) { console.warn("no samples", e); }
}

// ---------- score ----------
const loadLog = () => { try { const v = JSON.parse(localStorage.getItem("kachrasort.log") || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const saveLog = (h) => localStorage.setItem("kachrasort.log", JSON.stringify(h.slice(-200)));
function renderScore() {
  const h = loadLog(), n = h.length, ok = h.filter((x) => x.ok).length; let streak = 0;
  for (let i = n - 1; i >= 0 && h[i].ok; i--) streak++;
  $("k-n").textContent = n; $("k-prev").textContent = n - ok; $("k-streak").textContent = streak; $("k-score").textContent = n ? Math.round((100 * ok) / n) + "%" : "-";
  const ul = $("history"); ul.replaceChildren();
  h.slice(-10).reverse().forEach((x) => ul.append(el("li", { text: `${x.ok ? "Right" : "Mis-sort prevented"}: ${x.item} (you: ${x.mine}, rule: ${x.correct})` })));
}
$("btn-clear").addEventListener("click", () => { localStorage.removeItem("kachrasort.log"); renderScore(); });

// ---------- rules & model card ----------
function renderRules() {
  const box = $("rules"); box.replaceChildren();
  Object.values(rules.streams).forEach((s) => box.append(el("div", { class: "rule", style: "border-color:" + s.colour }, [el("strong", { text: s.name + " - " + s.bin }), el("div", { text: s.rule })])));
  box.append(el("p", { class: "muted small", text: rules.source }));
  $("notcov").textContent = rules.not_covered;
}
function renderCard() {
  const c = card, box = $("card"), pct = (x) => (100 * x).toFixed(1) + "%"; box.replaceChildren();
  box.append(el("p", { text: c.model + ". Dataset: " + c.dataset + "." }));
  box.append(el("p", { text: `Held-out TEST set (${c.n_test} images never used for training or model selection): top-1 accuracy ${pct(c.test_accuracy)}, macro-F1 ${pct(c.test_macro_f1)}, bin-level (wet / dry / hazardous / reject) accuracy ${pct(c.test_bin_accuracy_4_streams)}.` }));
  const s = c.test_selective;
  box.append(el("p", { text: `With the in-app "not sure" bar at ${(s.threshold * 100).toFixed(0)}% confidence (picked on the validation split), it answers ${pct(s.answered_fraction)} of test photos and is right on ${pct(s.accuracy_when_answered)} of those.` }));
  box.append(el("p", { class: "muted small", text: `Split: ${c.split}. Train ${c.n_train} / val ${c.n_val} / test ${c.n_test}.` }));
  const t = el("table"), hr = el("tr"); ["class", "precision", "recall", "F1", "n"].forEach((h) => hr.append(el("th", { text: h }))); t.append(hr);
  c.classes.forEach((k) => { const p = c.per_class[k], r = el("tr"); [k, p.precision, p.recall, p["f1-score"], p.support].forEach((v, i) => r.append(el("td", { text: i && i < 4 ? v.toFixed(3) : String(v) }))); t.append(r); });
  box.append(el("div", { class: "scroll" }, [t]));
  box.append(el("h3", { text: "Confusion matrix (rows = true, columns = predicted)" }));
  const m = el("table", { class: "cm" }), h2 = el("tr", {}, [el("th")]); c.classes.forEach((k) => h2.append(el("th", { text: k.slice(0, 4) }))); m.append(h2);
  c.confusion_matrix.forEach((row, i) => { const tr = el("tr", {}, [el("th", { text: c.classes[i] })]); const tot = row.reduce((a, b) => a + b, 0) || 1;
    row.forEach((v, j) => tr.append(el("td", { text: v, style: `background:rgba(123,224,164,${(v / tot).toFixed(2)});color:${v / tot > 0.5 ? "#06210f" : "inherit"}` }))); m.append(tr); });
  box.append(el("div", { class: "scroll" }, [m]));
  box.append(el("p", { class: "muted small", text: "Caveat: the test photos come from the same public dataset (single items, mostly plain backgrounds). Accuracy on your messy real-world bin will be lower. We have not measured it." }));
}

// ---------- offline ----------
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
function net() { const p = $("net"); p.textContent = navigator.onLine ? "on-device" : "offline - still works"; }
addEventListener("online", net); addEventListener("offline", net); net();
boot();
