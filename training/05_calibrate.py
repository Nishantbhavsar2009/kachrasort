"""Re-evaluate the exported ONNX file with onnxruntime (checks export parity) and choose the
abstain threshold on the VALIDATION split (smallest t with >=98% accuracy on answered val images),
then report selective accuracy on TEST. Updates model_card.json in place.
Usage: python training/05_calibrate.py <cache_dir> <model_dir>"""
import sys, json, numpy as np, onnxruntime as ort
from pathlib import Path
cache, md = Path(sys.argv[1]), Path(sys.argv[2])
idx = json.load(open(cache / "index.json")); X = np.load(cache / f"images_{idx['S']}.npy", mmap_mode="r")
y = np.array(idx["labels"]); sp = np.array(idx["split"]); card = json.load(open(md / "model_card.json")); T = card["temperature"]
s = ort.InferenceSession(str(md / "kachrasort.onnx")); mean = np.array([.485, .456, .406], np.float32).reshape(1, 3, 1, 1); std = np.array([.229, .224, .225], np.float32).reshape(1, 3, 1, 1)
import torch, torch.nn.functional as F
def probs(ix):
    out = []
    for a in range(0, len(ix), 1):
        b = torch.from_numpy(np.stack([X[i] for i in ix[a:a+1]])).permute(0, 3, 1, 2).float() / 255
        b = F.interpolate(b, size=(224, 224), mode="bilinear", align_corners=False).numpy()
        l = s.run(None, {"input": (b - mean) / std})[0] / T; l -= l.max(1, keepdims=True); e = np.exp(l); out.append(e / e.sum(1, keepdims=True))
    return np.concatenate(out)
va, te = np.where(sp == 1)[0], np.where(sp == 2)[0]
pv, pt = probs(va), probs(te)
print("onnx test acc", (pt.argmax(1) == y[te]).mean(), "(card:", card["test_accuracy"], ")")
cv, ok = pv.max(1), pv.argmax(1) == y[va]; thr = 0.99
for t in np.arange(0.30, 0.99, 0.01):
    m = cv >= t
    if m.sum() and ok[m].mean() >= 0.98: thr = float(round(t, 2)); break
ct, okt = pt.max(1), pt.argmax(1) == y[te]; m = ct >= thr
card["test_selective"] = {"threshold": thr, "answered_fraction": float(m.mean()), "accuracy_when_answered": float(okt[m].mean()), "rule": "smallest threshold with >=98% accuracy on answered VALIDATION images"}
card["onnx_parity_test_accuracy"] = float(okt.mean())
json.dump(card, open(md / "model_card.json", "w"), indent=1); print(card["test_selective"])
