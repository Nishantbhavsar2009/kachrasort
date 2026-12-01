"""Fine-tune ImageNet-pretrained MobileNetV3-Large on the prepared waste images.
Selects the best epoch on the VALIDATION split, fits a temperature + abstain threshold on VALIDATION,
then reports metrics once on the held-out TEST split. Exports ONNX + model_card.json + confusion matrix.
Usage: python training/03_train.py <cache_dir> <out_dir>"""
import sys, json, time, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
import torchvision
from torchvision.models import mobilenet_v3_large, MobileNet_V3_Large_Weights
from sklearn.metrics import confusion_matrix, classification_report, f1_score
from pathlib import Path

cache, out = Path(sys.argv[1]), Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
EPOCHS_HEAD, EPOCHS_FT = 1, int(sys.argv[3]) if len(sys.argv) > 3 else 6
torch.manual_seed(0); np.random.seed(0)
idx = json.load(open(cache / "index.json")); CLASSES = idx["classes"]; S = idx["S"]
X = np.load(cache / f"images_{S}.npy", mmap_mode="r"); y = np.array(idx["labels"]); sp = np.array(idx["split"])
dev = torch.device("mps" if torch.backends.mps.is_available() else "cpu"); print("device", dev)
MEAN = torch.tensor([0.485, 0.456, 0.406], device=dev).view(1, 3, 1, 1); STD = torch.tensor([0.229, 0.224, 0.225], device=dev).view(1, 3, 1, 1)

def batch(ix, train):
    a = torch.from_numpy(np.stack([X[i] for i in ix])).to(dev).permute(0, 3, 1, 2).float() / 255.0
    if train:
        B = a.shape[0]; out_ = torch.empty(B, 3, 224, 224, device=dev)
        for b in range(B):
            sc = np.random.uniform(0.6, 1.0); w = int(S * sc); h = int(S * np.random.uniform(0.6, 1.0))
            x0 = np.random.randint(0, S - w + 1); y0 = np.random.randint(0, S - h + 1)
            c = a[b:b+1, :, y0:y0+h, x0:x0+w]
            c = F.interpolate(c, size=(224, 224), mode="bilinear", align_corners=False)
            if np.random.rand() < 0.5: c = c.flip(3)
            c = c * np.random.uniform(0.75, 1.25) + np.random.uniform(-0.08, 0.08)   # brightness/contrast-ish
            out_[b] = c[0].clamp(0, 1)
        a = out_
    else:
        a = F.interpolate(a, size=(224, 224), mode="bilinear", align_corners=False)
    return (a - MEAN) / STD

m = mobilenet_v3_large(weights=MobileNet_V3_Large_Weights.IMAGENET1K_V2)
m.classifier[3] = nn.Linear(m.classifier[3].in_features, len(CLASSES)); m = m.to(dev)
tr = np.where(sp == 0)[0]; va = np.where(sp == 1)[0]; te = np.where(sp == 2)[0]
cnt = np.bincount(y[tr], minlength=len(CLASSES)); w = torch.tensor((cnt.sum() / (len(CLASSES) * cnt)) ** 0.5, dtype=torch.float32, device=dev)
crit = nn.CrossEntropyLoss(weight=w, label_smoothing=0.1)

@torch.no_grad()
def logits_for(ix, bs=128):
    m.eval(); res = []
    for s in range(0, len(ix), bs): res.append(m(batch(ix[s:s+bs], False)).float().cpu())
    return torch.cat(res)

def run_epoch(opt, sched, bs=48):
    m.train(); perm = np.random.permutation(tr); tot = 0; t0 = time.time()
    for k, s in enumerate(range(0, len(perm) - bs + 1, bs)):
        ix = np.sort(perm[s:s+bs]); xb = batch(ix, True); yb = torch.from_numpy(y[ix]).to(dev)
        loss = crit(m(xb), yb); opt.zero_grad(); loss.backward(); opt.step(); sched.step() if sched else None; tot += loss.item()
        if k % 50 == 0: print(f"  step {k} loss {loss.item():.3f} {time.time()-t0:.0f}s", flush=True)
    return tot / (k + 1)

best, best_state = -1, None
# stage 1: head only
for p in m.features.parameters(): p.requires_grad = False
opt = torch.optim.AdamW(m.classifier.parameters(), lr=2e-3, weight_decay=1e-4)
for e in range(EPOCHS_HEAD):
    l = run_epoch(opt, None); acc = (logits_for(va).argmax(1).numpy() == y[va]).mean(); print(f"head ep{e} loss {l:.3f} val acc {acc:.4f}", flush=True)
# stage 2: full fine-tune
for p in m.parameters(): p.requires_grad = True
opt = torch.optim.AdamW([{"params": m.features.parameters(), "lr": 3e-4}, {"params": m.classifier.parameters(), "lr": 1e-3}], weight_decay=1e-4)
steps = EPOCHS_FT * (len(tr) // 48)
sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=[3e-4, 1e-3], total_steps=steps + 5, pct_start=0.15)
for e in range(EPOCHS_FT):
    l = run_epoch(opt, sched); lv = logits_for(va); pred = lv.argmax(1).numpy()
    acc = (pred == y[va]).mean(); mf = f1_score(y[va], pred, average="macro"); print(f"ft ep{e} loss {l:.3f} val acc {acc:.4f} macroF1 {mf:.4f}", flush=True)
    if mf > best: best = mf; best_state = {k: v.detach().cpu().clone() for k, v in m.state_dict().items()}
m.load_state_dict(best_state); m.to(dev)

# temperature scaling + abstain threshold on VALIDATION only
lv = logits_for(va); T = torch.nn.Parameter(torch.ones(1)); o = torch.optim.LBFGS([T], lr=0.1, max_iter=100)
yv = torch.from_numpy(y[va])
def closure(): o.zero_grad(); l = F.cross_entropy(lv / T, yv); l.backward(); return l
o.step(closure); T = float(T.detach()); print("temperature", T)
pv = F.softmax(lv / T, 1).numpy(); conf = pv.max(1); corr = pv.argmax(1) == y[va]
thr = 0.5
for t in np.arange(0.3, 0.95, 0.01):
    sel = conf >= t
    if sel.sum() and corr[sel].mean() >= 0.95: thr = float(round(t, 2)); break
print("abstain threshold (val: >=95% acc on answered)", thr)

# held-out TEST (touched once)
lt = logits_for(te); pt = F.softmax(lt / T, 1).numpy(); pred = pt.argmax(1); yt = y[te]; ct = pt.max(1)
acc = float((pred == yt).mean()); mf = float(f1_score(yt, pred, average="macro"))
cm = confusion_matrix(yt, pred, labels=list(range(len(CLASSES))))
rep = classification_report(yt, pred, target_names=CLASSES, output_dict=True, zero_division=0)
ans = ct >= thr
BIN = {"battery": "hazardous", "biological": "wet", "trash": "reject"}
bin_of = lambda c: BIN.get(CLASSES[c], "dry")
bin_acc = float(np.mean([bin_of(a) == bin_of(b) for a, b in zip(pred, yt)]))
card = {
  "model": "MobileNetV3-Large (torchvision, ImageNet-pretrained V2 weights) fine-tuned end-to-end, 224x224 input",
  "dataset": "omasteam/waste-garbage-management-dataset (MIT) - 10 classes",
  "classes": CLASSES, "n_train": int(len(tr)), "n_val": int(len(va)), "n_test": int(len(te)),
  "split": "near-duplicate groups (dHash hamming<=16 of 256) kept whole inside one split; stratified by class ~70/15/15; seed 42",
  "test_accuracy": acc, "test_macro_f1": mf, "test_bin_accuracy_4_streams": bin_acc,
  "test_selective": {"threshold": thr, "answered_fraction": float(ans.mean()), "accuracy_when_answered": float((pred[ans] == yt[ans]).mean()) if ans.any() else None},
  "temperature": T, "per_class": {c: {k: float(rep[c][k]) for k in ("precision", "recall", "f1-score")} | {"support": int(rep[c]["support"])} for c in CLASSES},
  "confusion_matrix": cm.tolist(), "epochs_head": EPOCHS_HEAD, "epochs_finetune": EPOCHS_FT,
}
json.dump(card, open(out / "model_card.json", "w"), indent=1); print(json.dumps({k: card[k] for k in ("test_accuracy", "test_macro_f1", "test_bin_accuracy_4_streams", "test_selective")}, indent=1))

# export ONNX (logits; temperature applied in JS)
m.eval().cpu(); dummy = torch.randn(1, 3, 224, 224)
torch.onnx.export(m, dummy, out / "kachrasort.onnx", input_names=["input"], output_names=["logits"], opset_version=17, dynamo=False)
print("exported", (out / "kachrasort.onnx").stat().st_size / 1e6, "MB")
# save which test images (for samples)
json.dump({"test_idx": te.tolist(), "pred": pred.tolist(), "conf": ct.tolist()}, open(out / "test_preds.json", "w"))
