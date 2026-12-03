"""Frozen v1-vs-v2 comparison on the two TEST-ONLY sets (run once per final candidate; never used for tuning).
Internal: held-out test split (split==2), v1 card preprocessing (240 squash -> bilinear 224).
External: dmedhi validation parquet, app preprocessing (centre-crop square -> bilinear 224); 'Garbage' skipped as in 06.
Each model is given as name=onnx_path,card_json (card must hold 'temperature' and either 'threshold' or test_selective.threshold).
Usage: python training/08_compare.py <cache_dir> <external.parquet> <out.json> v1=a.onnx,a.json v2=b.onnx,b.json"""
import sys, io, json, numpy as np, onnxruntime as ort, pyarrow.parquet as pq, torch, torch.nn.functional as F
from PIL import Image
from sklearn.metrics import f1_score

cache, extp, outp = sys.argv[1], sys.argv[2], sys.argv[3]
MEAN = np.array([.485, .456, .406], np.float32).reshape(1, 3, 1, 1); STD = np.array([.229, .224, .225], np.float32).reshape(1, 3, 1, 1)
idx = json.load(open(f"{cache}/index.json")); C = idx["classes"]; X = np.load(f"{cache}/images_{idx['S']}.npy", mmap_mode="r")
y = np.array(idx["labels"]); te = np.where(np.array(idx["split"]) == 2)[0]; yt = y[te]
DRY = {"cardboard", "clothes", "glass", "metal", "paper", "plastic", "shoes"}
BIN = {"battery": "hazardous", "biological": "wet", "trash": "reject"}; bin_of = lambda c: BIN.get(c, "dry")

# external inputs, prepared once
t = pq.read_table(extp).to_pydict(); MAP = {"Glass": "glass", "Paper": "paper", "Plastic": "plastic", "Metal": "metal", "Cardboard": "cardboard", "Trash": "trash"}
ext_x, ext_y = [], []
for im, name in zip(t["image"], t["class_name"]):
    if name not in MAP: continue
    img = Image.open(io.BytesIO(im["bytes"])).convert("RGB"); w, h = img.size; m = min(w, h)
    img = img.crop(((w - m) // 2, (h - m) // 2, (w - m) // 2 + m, (h - m) // 2 + m)).resize((224, 224), Image.BILINEAR)
    ext_x.append(((np.asarray(img, np.float32).transpose(2, 0, 1)[None] / 255) - MEAN) / STD); ext_y.append(MAP[name])
ext_y = np.array(ext_y)


def softmax(l): l = l - l.max(1, keepdims=True); e = np.exp(l); return e / e.sum(1, keepdims=True)


def run(onnx, card):
    c = json.load(open(card)); T = c["temperature"]; thr = c.get("threshold") or c["test_selective"]["threshold"]
    s = ort.InferenceSession(onnx, providers=["CPUExecutionProvider"])
    L = []
    for i in te:
        b = torch.from_numpy(np.asarray(X[i])[None]).permute(0, 3, 1, 2).float() / 255
        b = F.interpolate(b, size=(224, 224), mode="bilinear", align_corners=False).numpy()
        L.append(s.run(None, {"input": ((b - MEAN) / STD).astype(np.float32)})[0])
    p = softmax(np.concatenate(L) / T); pred = p.argmax(1); conf = p.max(1); ans = conf >= thr; pc = np.array(C)[pred]; tc = np.array(C)[yt]
    unsafe = [(pc[k] == "trash" or not ans[k]) if tc[k] == "trash" else (pc[k] in ("battery", "trash") or not ans[k]) for k in range(len(te)) if tc[k] in ("trash", "battery")]
    internal = {"n": int(len(te)), "top1": float((pred == yt).mean()), "macro_f1": float(f1_score(yt, pred, average="macro")),
                "bin_acc": float(np.mean([bin_of(a) == bin_of(b) for a, b in zip(pc, tc)])),
                "coverage": float(ans.mean()), "acc_when_answered": float((pred == yt)[ans].mean()),
                "unsafe_routing": float(np.mean(unsafe)), "n_unsafe": len(unsafe),
                "trash_routing": float(np.mean([(pc[k] == "trash" or not ans[k]) for k in range(len(te)) if tc[k] == "trash"])),
                "battery_routing": float(np.mean([(pc[k] in ("battery", "trash") or not ans[k]) for k in range(len(te)) if tc[k] == "battery"]))}
    pe = softmax(np.concatenate([s.run(None, {"input": x.astype(np.float32)})[0] for x in ext_x]) / T); epc = np.array(C)[pe.argmax(1)]; ec = pe.max(1); ea = ec >= thr
    mat = ext_y != "trash"; tr = ext_y == "trash"; mats = sorted(set(ext_y[mat]))
    correct = epc == ext_y
    external = {"n_material": int(mat.sum()), "n_trash": int(tr.sum()), "top1": float(correct[mat].mean()),
                "macro_f1_5_materials": float(f1_score(ext_y[mat], epc[mat], labels=mats, average="macro", zero_division=0)),
                "bin_acc": float(np.mean([p in DRY for p in epc[mat]])),
                "coverage": float(ea[mat].mean()), "acc_when_answered": float(correct[mat & ea].mean()),
                "wrong_stream_when_answered": float(np.mean([p not in DRY for p in epc[mat & ea]])),
                "trash_routing": float(np.mean((epc[tr] == "trash") | ~ea[tr])),
                "per_class_top1": {k: float(correct[ext_y == k].mean()) for k in mats}}
    return {"onnx": onnx, "card": card, "temperature": T, "threshold": thr, "internal": internal, "external": external,
            "_correct_ext": correct[mat].tolist(), "_correct_int": (pred == yt).tolist()}


res = {}
for a in sys.argv[4:]:
    name, v = a.split("="); o, cj = v.split(","); res[name] = run(o, cj); print(name, json.dumps({k: res[name][k] for k in ("threshold", "internal", "external")}, indent=1), flush=True)
if "v1" in res and "v2" in res:
    rng = np.random.default_rng(0)
    for setname in ("ext", "int"):
        a, b = np.array(res["v1"][f"_correct_{setname}"]), np.array(res["v2"][f"_correct_{setname}"])
        diff = [(b[ix].mean() - a[ix].mean()) for ix in (rng.integers(0, len(a), len(a)) for _ in range(5000))]
        res[f"paired_{setname}"] = {"v2_minus_v1": float(b.mean() - a.mean()), "boot95": [float(np.percentile(diff, 2.5)), float(np.percentile(diff, 97.5))],
                                    "only_v1_right": int((a & ~b).sum()), "only_v2_right": int((~a & b).sum())}
    v1, v2 = res["v1"], res["v2"]
    rule = {"ext_top1_+2pts": v2["external"]["top1"] - v1["external"]["top1"] >= 0.02,
            "ext_trash_routing_holds": v2["external"]["trash_routing"] >= v1["external"]["trash_routing"],
            "int_unsafe_routing_within_1pt": v2["internal"]["unsafe_routing"] >= v1["internal"]["unsafe_routing"] - 0.01,
            "int_top1_within_1pt": v2["internal"]["top1"] >= v1["internal"]["top1"] - 0.01}
    res["decision"] = {"rule": rule, "ship_v2": all(rule.values())}; print(json.dumps({k: res[k] for k in ("paired_ext", "paired_int", "decision")}, indent=1))
for k in res:
    if isinstance(res[k], dict): res[k].pop("_correct_ext", None); res[k].pop("_correct_int", None)
json.dump(res, open(outp, "w"), indent=1)
