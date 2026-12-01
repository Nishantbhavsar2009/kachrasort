"""External check (NOT training, NOT tuning): run the shipped ONNX on the validation split of a DIFFERENT public dataset
(dmedhi/garbage-image-classification-detection, CC-BY-4.0, Roboflow 'garbage-classifier') using the APP's preprocessing
(centre-crop to square, bilinear resize to 224, ImageNet normalisation, temperature, abstain bar).
Usage: python training/06_external_check.py <validation.parquet> <model_dir> <out.json>"""
import sys, io, json, numpy as np, pyarrow.parquet as pq, onnxruntime as ort
from PIL import Image
pqf, md, outp = sys.argv[1], sys.argv[2], sys.argv[3]
card = json.load(open(f"{md}/model_card.json")); C = card["classes"]; T = card["temperature"]; thr = card["test_selective"]["threshold"]
s = ort.InferenceSession(f"{md}/kachrasort.onnx"); mean = np.array([.485, .456, .406], np.float32).reshape(1, 3, 1, 1); std = np.array([.229, .224, .225], np.float32).reshape(1, 3, 1, 1)
t = pq.read_table(pqf).to_pydict()
MAP = {"Glass": "glass", "Paper": "paper", "Plastic": "plastic", "Metal": "metal", "Cardboard": "cardboard", "Trash": "trash"}  # 'Garbage' (9 imgs) is ambiguous: skipped
rows = []
for im, name in zip(t["image"], t["class_name"]):
    if name not in MAP: continue
    img = Image.open(io.BytesIO(im["bytes"])).convert("RGB"); w, h = img.size; m = min(w, h)
    img = img.crop(((w - m) // 2, (h - m) // 2, (w - m) // 2 + m, (h - m) // 2 + m)).resize((224, 224), Image.BILINEAR)
    x = ((np.asarray(img, np.float32).transpose(2, 0, 1)[None] / 255) - mean) / std
    l = s.run(None, {"input": x})[0][0] / T; p = np.exp(l - l.max()); p /= p.sum()
    rows.append((MAP[name], C[int(p.argmax())], float(p.max())))
mat = [r for r in rows if r[0] != "trash"]; tr = [r for r in rows if r[0] == "trash"]
ans = [r for r in mat if r[2] >= thr]
DRY = {"cardboard", "clothes", "glass", "metal", "paper", "plastic", "shoes"}
res = {"dataset": "dmedhi/garbage-image-classification-detection (validation, CC-BY-4.0)", "n_material": len(mat), "n_trash": len(tr),
       "material_top1": float(np.mean([a == b for a, b, _ in mat])), "material_abstained": 1 - len(ans) / len(mat),
       "material_top1_when_answered": float(np.mean([a == b for a, b, _ in ans])) if ans else None,
       "material_wrong_stream_when_answered": float(np.mean([(a in DRY) != (b in DRY) or b in ("biological", "battery", "trash") for a, b, _ in ans])) if ans else None,
       "trash_routed_to_checklist_or_unsure": float(np.mean([(b == "trash") or c < thr for _, b, c in tr])) if tr else None,
       "per_class_top1": {k: float(np.mean([a == b for a, b, _ in mat if a == k])) for k in sorted({r[0] for r in mat})}}
json.dump(res, open(outp, "w"), indent=1); print(json.dumps(res, indent=1))
