# KachraSort - which bin does this go in?

On-device waste classifier for Indian household segregation. Point a phone camera (or upload a photo) at an item and get the
bin: **wet (green) / dry (blue) / domestic hazardous (red)** per the *Solid Waste Management Rules, 2016*, with a short "what goes wrong if you
mis-sort it" note. The model runs **in the browser** (ONNX Runtime Web, WASM), needs no server or API key, and works offline after the first load.

- **Live demo:** https://kachrasort.vercel.app  (no sign-up; 20 bundled sample photos if you have no camera)
- **Hackathon:** Arbiter Hacks V1, Theme track "Rethinking Waste"
- Built with Claude Code and Codex; the team reviewed, directed and tested all code.

![screenshot](docs/screenshot.png)

## The ML (real, trained here, honest numbers)
| | |
|---|---|
| Model | MobileNetV3-Large (torchvision, ImageNet-pretrained) fine-tuned end-to-end for 1 head epoch + 6 full epochs on an Apple-silicon Mac (MPS), exported to ONNX (16.8 MB) |
| Data | [omasteam/waste-garbage-management-dataset](https://huggingface.co/datasets/omasteam/waste-garbage-management-dataset) on Hugging Face, **MIT licence**, 19,762 images, 10 classes: battery, biological, cardboard, clothes, glass, metal, paper, plastic, shoes, trash. Raw data is not committed. |
| Split | Near-duplicate images (256-bit dHash, Hamming <= 16) are clustered and each cluster stays in one split, so near-copies cannot leak from train to test. Train 13,679 / val 3,023 / test 3,060. |
| Held-out test | **top-1 accuracy 96.8 %**, macro-F1 96.0 %, 4-stream bin accuracy (wet / dry / hazardous / reject) 98.5 % |
| Selective ("not sure") | Temperature scaling and the abstain bar (0.63) are fit on **validation** only. On test it answers 98.0 % of photos and is right on 98.0 % of those. |
| Confusion matrix + per-class table | In the app: **Model card** tab (also `public/model/model_card.json`) |
| Weak spot | glass precision is 87 % (other items get called glass), trash is the hardest class. |

**Caveats (please read).** The test photos come from the same public dataset: mostly single items on plain backgrounds, so real-world bins will score lower. We did
not measure real-world accuracy. Near-duplicate removal is a heuristic and cannot catch every related image. The dataset has no sanitary-waste, medicine or
general e-waste classes, so KachraSort cannot recognise those (the Rules tab says so). "Trash" in this dataset is a mixed bag (e.g. masks, toothbrushes) and is mapped to
"dry - non-recyclable (reject)".

## Rules mapping (simplified)
`public/rules.json` maps each class to a stream with a tip and a harm note. Source: SWM Rules 2016 rule 4(1)(a) (biodegradable / non-biodegradable / domestic hazardous).
Bin colours follow the common green/blue convention; the third-stream colour and collection schedule differ by city. **This is a simplification; follow your municipality.**
Municipalities can edit the JSON, no retraining needed. Batteries also fall under the Battery Waste Management Rules, 2022 (mentioned in the app, not modelled).

## Household segregation score
After each result you can tell the app where you were about to put the item. It compares that with the Rules stream and keeps a local score, mis-sorts prevented and
a streak (localStorage only, clearable, never uploaded).

## Run locally
```bash
cd public && python3 -m http.server 8080    # open http://localhost:8080  (camera works on localhost)
```
Smoke test: `node tests/smoke.mjs http://localhost:8080/` (needs `npm i playwright`; classifies all 20 samples).
Deploy: static site, `vercel --prod` (config in `vercel.json`).

## Reproduce training
```bash
uv venv --python 3.12 .venv && uv pip install torch torchvision onnx onnxruntime scikit-learn pillow numpy pyarrow onnxscript
python training/01_download.py ../kachrasort_data/parquet
python training/02_prepare.py ../kachrasort_data/parquet ../kachrasort_data/cache
python training/03_train.py ../kachrasort_data/cache ../kachrasort_data/out 6   # ~15 min on an M-series Mac
python training/05_calibrate.py ../kachrasort_data/cache public/model          # abstain threshold + ONNX parity check
python training/04_samples.py ../kachrasort_data/cache public/samples
```
Lesson recorded: the dataset card lists classes in a different order from the parquet ClassLabel metadata; the scripts read the metadata.

## Architecture
Static site only: `index.html` + `app.js` -> ONNX Runtime Web (vendored, single-threaded WASM, no COOP/COEP needed) -> `model/kachrasort.onnx`; `sw.js` caches everything for offline use.
Camera frames and uploads never leave the browser; there is no backend.

## Third-party
ONNX Runtime Web (MIT, vendored in `public/vendor/ort`), PyTorch / torchvision, the dataset above (MIT). Project code written during the hackathon period.
