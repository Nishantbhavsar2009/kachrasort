"""Write bundled sample images: 2 RANDOM (seeded, not cherry-picked) images per class from the held-out TEST split.
Usage: python training/04_samples.py <cache_dir> <out_dir>   (out_dir = public/samples)"""
import sys, json, numpy as np
from pathlib import Path
from PIL import Image
cache, out = Path(sys.argv[1]), Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
idx = json.load(open(cache / "index.json")); X = np.load(cache / f"images_{idx['S']}.npy", mmap_mode="r")
y = np.array(idx["labels"]); sp = np.array(idx["split"]); rng = np.random.default_rng(7); lst = []
for ci, c in enumerate(idx["classes"]):
    pool = np.where((sp == 2) & (y == ci))[0]
    for k, i in enumerate(sorted(rng.choice(pool, 2, replace=False))):
        fn = f"{c}_{k+1}.jpg"; Image.fromarray(np.asarray(X[i])).save(out / fn, quality=85); lst.append({"file": fn, "cls": c})
json.dump(lst, open(out / "index.json", "w"), indent=1); print(len(lst), "samples")
