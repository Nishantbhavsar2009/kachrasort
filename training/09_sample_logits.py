"""Reference logits for the bundled samples, computed by Python onnxruntime with the app's preprocessing
(centre-crop to square, bilinear resize to 224, ImageNet normalisation). Used by tests/model.test.mjs (class order)
and tests/parity.mjs (browser vs Python). Usage: python training/09_sample_logits.py <public_dir> <out.json>"""
import sys, json, hashlib, numpy as np, onnxruntime as ort
from pathlib import Path
from PIL import Image
pub, outp = Path(sys.argv[1]), sys.argv[2]
card = json.load(open(pub / "model/model_card.json")); s = ort.InferenceSession(str(pub / "model/kachrasort.onnx"), providers=["CPUExecutionProvider"])
mean = np.array([.485, .456, .406], np.float32).reshape(1, 3, 1, 1); std = np.array([.229, .224, .225], np.float32).reshape(1, 3, 1, 1)
rows = []
for smp in json.load(open(pub / "samples/index.json")):
    img = Image.open(pub / "samples" / smp["file"]).convert("RGB"); w, h = img.size; m = min(w, h)
    img = img.crop(((w - m) // 2, (h - m) // 2, (w - m) // 2 + m, (h - m) // 2 + m)).resize((224, 224), Image.BILINEAR)
    x = ((np.asarray(img, np.float32).transpose(2, 0, 1)[None] / 255) - mean) / std
    l = s.run(None, {"input": x})[0][0]; p = np.exp((l - l.max()) / card["temperature"]); p /= p.sum()
    rows.append({"file": smp["file"], "true": smp["cls"], "logits": [round(float(v), 5) for v in l], "pred": card["classes"][int(p.argmax())], "conf": round(float(p.max()), 5)})
out = {"model_sha256": hashlib.sha256((pub / "model/kachrasort.onnx").read_bytes()).hexdigest(), "classes": card["classes"], "temperature": card["temperature"], "samples": rows}
json.dump(out, open(outp, "w"), indent=1); print(sum(r["pred"] == r["true"] for r in rows), "of", len(rows), "samples: python top-1 == folder label")
