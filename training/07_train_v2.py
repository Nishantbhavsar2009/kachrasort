"""v2 robustness experiment: same MobileNetV3-Large base as v1, much stronger augmentation.
Uses ONLY the train split for weights and ONLY the validation split (clean + a seeded synthetic "val-shift" copy)
for epoch selection, temperature and the "Not sure" bar. The held-out TEST split and the external set are never read here.

Augmentation (per image, CPU workers): optional paste onto a synthetic cluttered background, random-resized-crop,
flip / small rotation, colour jitter, grayscale, blur, JPEG re-encoding, random erasing.
Batch level: CutMix or Mixup (soft labels), label smoothing, sqrt-inverse class weights (as v1).

Usage: python training/07_train_v2.py <cache_dir> <out_dir> [config.json overrides as k=v ...]
Writes <out_dir>/kachrasort.onnx, model_card.json (val-only numbers), config.json, train_log.jsonl, val_preds.npz"""
import sys, io, json, time, math, random, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from pathlib import Path
from PIL import Image, ImageFilter, ImageDraw
from torch.utils.data import Dataset, DataLoader
from torchvision.models import mobilenet_v3_large, MobileNet_V3_Large_Weights
import torchvision.transforms.v2 as T2
from sklearn.metrics import f1_score

CFG = dict(seed=0, epochs_head=1, epochs_ft=10, bs=64, lr_backbone=3e-4, lr_head=1e-3, wd=5e-4,
           p_bg=0.35, rrc_scale_min=0.30, p_jitter=0.8, jitter=0.4, p_gray=0.05, p_blur=0.25, p_jpeg=0.35,
           p_rot=0.3, p_erase=0.15, p_cutmix=0.3, p_mixup=0.2, mixup_alpha=0.4, cutmix_alpha=1.0,
           label_smoothing=0.1, workers=8, val_shift_seed=123)

MEAN = np.array([0.485, 0.456, 0.406], np.float32); STD = np.array([0.229, 0.224, 0.225], np.float32)


def synth_background(rng, S):
    """A cluttered, non-object background: smooth colour field or gradient, plus random shapes/lines (table, floor, bag...)."""
    kind = rng.integers(3)
    if kind == 0:   # smooth noise colour field
        small = rng.integers(0, 256, (rng.integers(2, 8), rng.integers(2, 8), 3), dtype=np.uint8)
        bg = Image.fromarray(small).resize((S, S), Image.BICUBIC)
    elif kind == 1:  # linear gradient between two colours
        c1, c2 = rng.integers(0, 256, 3), rng.integers(0, 256, 3); t = np.linspace(0, 1, S)[:, None, None]
        a = (c1 * (1 - t) + c2 * t).astype(np.uint8).repeat(S, 1); bg = Image.fromarray(a if rng.random() < .5 else a.transpose(1, 0, 2))
    else:            # stripes / wood / tiles
        c1, c2 = rng.integers(0, 256, 3), rng.integers(0, 256, 3); w = int(rng.integers(6, 40))
        x = (np.arange(S) // w) % 2; a = np.where(x[None, :, None] if rng.random() < .5 else x[:, None, None], c1, c2).astype(np.uint8)
        bg = Image.fromarray(np.broadcast_to(a, (S, S, 3)).copy())
    d = ImageDraw.Draw(bg)
    for _ in range(int(rng.integers(0, 9))):
        col = tuple(int(v) for v in rng.integers(0, 256, 3)); x0, y0 = rng.integers(0, S, 2); x1, y1 = x0 + rng.integers(8, S // 2), y0 + rng.integers(8, S // 2)
        r = rng.random()
        if r < .4: d.rectangle([x0, y0, x1, y1], fill=col)
        elif r < .8: d.ellipse([x0, y0, x1, y1], fill=col)
        else: d.line([x0, y0, x1, y1], fill=col, width=int(rng.integers(1, 6)))
    noise = rng.normal(0, rng.uniform(0, 12), (S, S, 3))
    return Image.fromarray(np.clip(np.asarray(bg, np.float32) + noise, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(float(rng.uniform(0, 2))))


def paste_on_background(img, rng):
    """Shrink the (single-object, plain-background) photo and paste it with feathered edges onto a synthetic cluttered background."""
    S = img.size[0]; bg = synth_background(rng, S); s = rng.uniform(0.45, 0.85); w = h = int(S * s)
    obj = img.resize((w, int(h * rng.uniform(0.85, 1.15))), Image.BILINEAR); h = obj.size[1]
    mask = Image.new("L", (w, h), 0); f = max(2, int(min(w, h) * 0.08)); ImageDraw.Draw(mask).rectangle([f, f, w - f, h - f], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(f / 2))
    x0, y0 = int(rng.integers(0, S - w + 1)), int(rng.integers(0, max(1, S - h + 1)))
    bg.paste(obj, (x0, y0), mask); return bg


def jpeg(img, q):
    b = io.BytesIO(); img.save(b, "JPEG", quality=int(q)); b.seek(0); return Image.open(b).convert("RGB")


class TrainSet(Dataset):
    def __init__(self, npy, ix, labels, cfg):
        self.npy, self.ix, self.labels, self.c, self.X = npy, ix, labels, cfg, None
        self.rrc = T2.RandomResizedCrop(224, scale=(cfg["rrc_scale_min"], 1.0), ratio=(3 / 4, 4 / 3), antialias=True)
        self.jit = T2.ColorJitter(cfg["jitter"], cfg["jitter"], cfg["jitter"] * 0.75, 0.03)
        self.rot = T2.RandomRotation(15); self.erase = T2.RandomErasing(p=cfg["p_erase"], scale=(0.02, 0.15), value=0)

    def __len__(self): return len(self.ix)

    def __getitem__(self, k):
        if self.X is None: self.X = np.load(self.npy, mmap_mode="r")
        rng = np.random.default_rng((torch.initial_seed() + k * 7919) % 2**32)   # per-worker, per-sample, reproducible under fixed seeds
        c = self.c; img = Image.fromarray(np.asarray(self.X[self.ix[k]]))
        if rng.random() < c["p_bg"]: img = paste_on_background(img, rng)
        img = self.rrc(img)
        if rng.random() < 0.5: img = img.transpose(Image.FLIP_LEFT_RIGHT)
        if rng.random() < c["p_rot"]: img = self.rot(img)
        if rng.random() < c["p_jitter"]: img = self.jit(img)
        if rng.random() < c["p_gray"]: img = img.convert("L").convert("RGB")
        if rng.random() < c["p_blur"]: img = img.filter(ImageFilter.GaussianBlur(float(rng.uniform(0.3, 2.0))))
        if rng.random() < c["p_jpeg"]: img = jpeg(img, rng.integers(20, 90))
        x = torch.from_numpy(((np.asarray(img, np.float32) / 255 - MEAN) / STD).transpose(2, 0, 1).copy())
        return self.erase(x), int(self.labels[self.ix[k]])


def make_val_shift(X, ix, seed):
    """Deterministic shifted copy of the VALIDATION images (tuning only): background paste, lighting, blur, JPEG. Returns uint8 Nx224x224x3."""
    rng = np.random.default_rng(seed); out = np.zeros((len(ix), 224, 224, 3), np.uint8)
    for n, i in enumerate(ix):
        img = Image.fromarray(np.asarray(X[i]))
        if rng.random() < 0.6: img = paste_on_background(img, rng)
        a = np.asarray(img, np.float32) * rng.uniform(0.6, 1.3) + rng.uniform(-30, 30) + rng.normal(0, 4, 3)   # exposure / white balance
        img = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        if rng.random() < 0.4: img = img.filter(ImageFilter.GaussianBlur(float(rng.uniform(0.5, 1.8))))
        img = jpeg(img.resize((224, 224), Image.BILINEAR), rng.integers(25, 80))
        out[n] = np.asarray(img)
    return out


def main():
    cache, out = Path(sys.argv[1]), Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
    cfg = dict(CFG)
    for kv in sys.argv[3:]:
        k, v = kv.split("="); cfg[k] = type(CFG[k])(v)
    random.seed(cfg["seed"]); np.random.seed(cfg["seed"]); torch.manual_seed(cfg["seed"])
    idx = json.load(open(cache / "index.json")); CLASSES = idx["classes"]; S = idx["S"]; npy = str(cache / f"images_{S}.npy")
    X = np.load(npy, mmap_mode="r"); y = np.array(idx["labels"]); sp = np.array(idx["split"])
    tr, va = np.where(sp == 0)[0], np.where(sp == 1)[0]          # TEST (sp==2) is deliberately never touched in this script
    dev = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    cfg.update(device=str(dev), torch=torch.__version__, classes=CLASSES, n_train=int(len(tr)), n_val=int(len(va)))
    json.dump(cfg, open(out / "config.json", "w"), indent=1); print(json.dumps(cfg), flush=True)

    vs_path = cache.parent / "v2" / f"val_shift_{cfg['val_shift_seed']}.npy"; vs_path.parent.mkdir(exist_ok=True)
    if vs_path.exists(): Vs = np.load(vs_path)
    else: Vs = make_val_shift(X, va, cfg["val_shift_seed"]); np.save(vs_path, Vs)
    Vc = np.stack([np.asarray(Image.fromarray(np.asarray(X[i])).resize((224, 224), Image.BILINEAR)) for i in va])  # NB: v1 eval uses torch bilinear (no antialias); minor
    yv = y[va]

    m = mobilenet_v3_large(weights=MobileNet_V3_Large_Weights.IMAGENET1K_V2)
    m.classifier[3] = nn.Linear(m.classifier[3].in_features, len(CLASSES)); m = m.to(dev)
    cnt = np.bincount(y[tr], minlength=len(CLASSES)); cw = torch.tensor((cnt.sum() / (len(CLASSES) * cnt)) ** 0.5, dtype=torch.float32, device=dev)
    g = torch.Generator(); g.manual_seed(cfg["seed"])
    dl = DataLoader(TrainSet(npy, tr, y, cfg), batch_size=cfg["bs"], shuffle=True, drop_last=True, num_workers=cfg["workers"],
                    persistent_workers=True, generator=g, prefetch_factor=4)
    nC = len(CLASSES); ls = cfg["label_smoothing"]; mrng = np.random.default_rng(cfg["seed"] + 1)

    def soft_ce(logits, target):
        return -(target * F.log_softmax(logits, 1) * cw[None]).sum(1).mean() / (target * cw[None]).sum(1).mean()

    def mix(xb, yb):
        t = F.one_hot(yb, nC).float() * (1 - ls) + ls / nC; r = mrng.random()
        if r < cfg["p_cutmix"]:
            lam = mrng.beta(cfg["cutmix_alpha"], cfg["cutmix_alpha"]); p = torch.randperm(xb.shape[0], device=xb.device)
            H = W = 224; ch, cw_ = int(H * math.sqrt(1 - lam)), int(W * math.sqrt(1 - lam)); cy, cx = mrng.integers(H), mrng.integers(W)
            y0, y1, x0, x1 = max(cy - ch // 2, 0), min(cy + ch // 2, H), max(cx - cw_ // 2, 0), min(cx + cw_ // 2, W)
            xb = xb.clone(); xb[:, :, y0:y1, x0:x1] = xb[p, :, y0:y1, x0:x1]; lam = 1 - (y1 - y0) * (x1 - x0) / (H * W)
            t = lam * t + (1 - lam) * t[p]
        elif r < cfg["p_cutmix"] + cfg["p_mixup"]:
            lam = mrng.beta(cfg["mixup_alpha"], cfg["mixup_alpha"]); p = torch.randperm(xb.shape[0], device=xb.device)
            xb = lam * xb + (1 - lam) * xb[p]; t = lam * t + (1 - lam) * t[p]
        return xb, t

    @torch.no_grad()
    def logits_u8(A, bs=128):
        m.eval(); res = []
        for s in range(0, len(A), bs):
            a = torch.from_numpy(((A[s:s + bs].astype(np.float32) / 255 - MEAN) / STD).transpose(0, 3, 1, 2).copy()).to(dev)
            res.append(m(a).float().cpu())
        return torch.cat(res)

    log = open(out / "train_log.jsonl", "w")

    def run_epoch(opt, sched, tag):
        m.train(); t0 = time.time(); tot = 0; n = 0
        for k, (xb, yb) in enumerate(dl):
            xb, yb = xb.to(dev, non_blocking=True), yb.to(dev); xb, t = mix(xb, yb)
            loss = soft_ce(m(xb), t); opt.zero_grad(); loss.backward(); opt.step()
            if sched: sched.step()
            tot += loss.item(); n += 1
            if k % 50 == 0: print(f"  {tag} step {k}/{len(dl)} loss {loss.item():.3f} {time.time() - t0:.0f}s", flush=True)
        lc, lsft = logits_u8(Vc), logits_u8(Vs); pc, ps = lc.argmax(1).numpy(), lsft.argmax(1).numpy()
        r = dict(tag=tag, loss=tot / n, secs=round(time.time() - t0), val_acc=float((pc == yv).mean()), val_f1=float(f1_score(yv, pc, average="macro")),
                 vshift_acc=float((ps == yv).mean()), vshift_f1=float(f1_score(yv, ps, average="macro")))
        r["select"] = (r["val_f1"] + r["vshift_f1"]) / 2; print(json.dumps(r), flush=True); log.write(json.dumps(r) + "\n"); log.flush()
        return r

    for p in m.features.parameters(): p.requires_grad = False
    opt = torch.optim.AdamW(m.classifier.parameters(), lr=2e-3, weight_decay=1e-4)
    for e in range(cfg["epochs_head"]): run_epoch(opt, None, f"head{e}")
    for p in m.parameters(): p.requires_grad = True
    opt = torch.optim.AdamW([{"params": m.features.parameters(), "lr": cfg["lr_backbone"]}, {"params": m.classifier.parameters(), "lr": cfg["lr_head"]}], weight_decay=cfg["wd"])
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=[cfg["lr_backbone"], cfg["lr_head"]], total_steps=cfg["epochs_ft"] * len(dl) + 5, pct_start=0.15)
    best, best_state, best_ep = -1, None, None
    for e in range(cfg["epochs_ft"]):
        r = run_epoch(opt, sched, f"ft{e}")
        if r["select"] > best: best, best_ep, best_state = r["select"], r, {k: v.detach().cpu().clone() for k, v in m.state_dict().items()}
    m.load_state_dict(best_state); m.to(dev); print("best epoch", json.dumps(best_ep), flush=True)

    # temperature on clean VALIDATION; abstain bar with v1's rule (smallest t with >=98% accuracy on answered val)
    lv = logits_u8(Vc); Tp = torch.nn.Parameter(torch.ones(1)); o = torch.optim.LBFGS([Tp], lr=0.1, max_iter=100); yvt = torch.from_numpy(yv)
    def closure(): o.zero_grad(); l = F.cross_entropy(lv / Tp, yvt); l.backward(); return l
    o.step(closure); Tv = float(Tp.detach())
    pv = F.softmax(lv / Tv, 1).numpy(); cv, ok = pv.max(1), pv.argmax(1) == yv; thr = 0.99
    for t in np.arange(0.30, 0.99, 0.01):
        s = cv >= t
        if s.sum() and ok[s].mean() >= 0.98: thr = float(round(t, 2)); break
    ps_ = F.softmax(logits_u8(Vs) / Tv, 1).numpy()
    np.savez(out / "val_preds.npz", val=pv, val_shift=ps_, y=yv)
    card = {"model": "MobileNetV3-Large (torchvision, ImageNet-pretrained V2 weights) fine-tuned end-to-end, 224x224 input; v2 robustness augmentation",
            "dataset": "omasteam/waste-garbage-management-dataset (MIT) - 10 classes", "classes": CLASSES, "temperature": Tv,
            "val_selection": best_ep, "val_threshold_rule": "smallest threshold with >=98% accuracy on answered VALIDATION images", "threshold": thr,
            "val_answered_fraction": float((cv >= thr).mean()), "val_shift_answered_fraction": float((ps_.max(1) >= thr).mean()),
            "val_shift_acc_when_answered": float((ps_.argmax(1) == yv)[ps_.max(1) >= thr].mean())}
    json.dump(card, open(out / "val_card.json", "w"), indent=1); print(json.dumps(card), flush=True)
    m.eval().cpu()
    torch.onnx.export(m, torch.randn(1, 3, 224, 224), out / "kachrasort.onnx", input_names=["input"], output_names=["logits"], opset_version=17, dynamo=False)
    torch.save(best_state, out / "best_state.pt"); print("exported", (out / "kachrasort.onnx").stat().st_size / 1e6, "MB")


if __name__ == "__main__":
    main()
