"""Index images, find near-duplicates (dHash), and make a GROUP-AWARE train/val/test split so that
near-identical images never straddle splits (prevents the optimistic accuracy that plagues this dataset family).
Writes <cache_dir>/index.json and <cache_dir>/images_<S>.npy (uint8, squashed to SxS).
Usage: python training/02_prepare.py <parquet_dir> <cache_dir>"""
import sys, os, json, numpy as np
from pathlib import Path
from PIL import Image
from concurrent.futures import ThreadPoolExecutor

data, cache = Path(sys.argv[1]), Path(sys.argv[2]); cache.mkdir(parents=True, exist_ok=True)
S = 240
# class names come from the parquet's own ClassLabel metadata (NOTE: the dataset card lists a DIFFERENT order; the parquet metadata is authoritative)
import json as _j, pyarrow.parquet as _pq
HF_NAMES = _j.loads(_pq.read_schema(sorted(data.glob("*.parquet"))[0]).metadata[b"huggingface"])["info"]["features"]["label"]["names"]
CLASSES = sorted(n.lower() for n in HF_NAMES); assert CLASSES == [n.lower() for n in HF_NAMES]
import io, pyarrow.parquet as pq
files, labels, blobs = [], [], []
for pf in sorted(data.glob("*.parquet")):
    t = pq.read_table(pf).to_pydict()
    for im, lb in zip(t["image"], t["label"]):
        blobs.append(im["bytes"]); labels.append(CLASSES.index(HF_NAMES[lb].lower())); files.append(f"{pf.stem}/{len(files)}")
print(len(files), "images")

def load(i):
    try:
        im = Image.open(io.BytesIO(blobs[i])).convert("RGB")
    except Exception as e:
        return i, None, None
    a = np.asarray(im.resize((S, S), Image.BILINEAR), dtype=np.uint8)
    g = np.asarray(im.convert("L").resize((17, 16), Image.BILINEAR), dtype=np.float32)
    h = (g[:, 1:] > g[:, :-1]).flatten()          # 256-bit dHash
    return i, a, np.packbits(h)
imgs = np.zeros((len(files), S, S, 3), np.uint8); hashes = np.zeros((len(files), 32), np.uint8); ok = np.ones(len(files), bool)
with ThreadPoolExecutor(8) as ex:
    for k, (i, a, h) in enumerate(ex.map(load, range(len(files)))):
        if a is None: ok[i] = False; continue
        imgs[i] = a; hashes[i] = h
        if k % 3000 == 0: print(k, flush=True)
keep = np.where(ok)[0]
files = [files[i] for i in keep]; labels = np.array(labels)[keep]; imgs = imgs[keep]; hashes = hashes[keep]

# near-duplicate clustering: hamming distance <= 16 of 256 bits (dHash), union-find
H = np.unpackbits(hashes, axis=1).astype(np.int8)
n = len(files); parent = list(range(n))
def find(x):
    while parent[x] != x: parent[x] = parent[parent[x]]; x = parent[x]
    return x
for s in range(0, n, 512):
    d = (H[s:s+512, None, :] != H[None, :, :]).sum(-1)
    for a, b in zip(*np.where(d <= 16)):
        a += s
        if a < b:
            ra, rb = find(a), find(int(b))
            if ra != rb: parent[ra] = rb
groups = np.array([find(i) for i in range(n)])
ug, counts = np.unique(groups, return_counts=True)
print("groups", len(ug), "of", n, "images; images in a multi-image group:", int(counts[counts > 1].sum()))
# a group is always kept whole in one split (if it spans classes, the last class pass decides)
rng = np.random.default_rng(42)
split = np.zeros(n, np.int8)  # 0 train 1 val 2 test
for ci in range(len(CLASSES)):
    gids = np.unique(groups[labels == ci]); rng.shuffle(gids)
    sizes = {g: (groups == g).sum() for g in gids}; tot = sum(sizes.values()); acc = 0
    for g in gids:
        f = acc / tot; sp = 0 if f < 0.70 else (1 if f < 0.85 else 2)
        split[groups == g] = sp
        acc += sizes[g]
np.save(cache / f"images_{S}.npy", imgs)
json.dump({"classes": CLASSES, "files": files, "labels": labels.tolist(), "split": split.tolist(), "groups": groups.tolist(), "S": S},
          open(cache / "index.json", "w"))
for k, nm in enumerate(["train", "val", "test"]): print(nm, int((split == k).sum()))
