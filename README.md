# KachraSort - which bin does this go in?

On-device waste classifier for Indian household segregation. Point a phone camera (or upload a photo) at an item and get a
suggested stream under India's *Solid Waste Management Rules, 2026* (in force 1 April 2026, replacing the 2016 Rules): **wet, dry, sanitary or special care**, with a short "what goes wrong if you
mis-sort it" note. Items the model cannot safely decide (its dataset's mixed "trash" class, which includes diapers, masks and electronics) get a manual checklist, never a blanket "dry" answer. The model runs **in the browser** (ONNX Runtime Web, WASM), needs no server or API key, and, once the header shows "offline-ready", works offline.

- **Live demo:** https://kachrasort.vercel.app  (no sign-up; 20 bundled sample photos if you have no camera)
- **Hackathon:** Arbiter Hacks V1, Theme track "Rethinking Waste"
- Built with Claude Code and Codex; the team reviewed, directed and tested all code.

![screenshot](docs/screenshot.png)

## The ML (real, trained here, honest numbers)
| | |
|---|---|
| Model | MobileNetV3-Large (torchvision, ImageNet-pretrained) fine-tuned end-to-end for 1 head epoch + 6 full epochs on an Apple-silicon Mac (MPS), exported to ONNX (16.8 MB) |
| Data | [omasteam/waste-garbage-management-dataset](https://huggingface.co/datasets/omasteam/waste-garbage-management-dataset) on Hugging Face, **MIT licence**, 19,762 images, 10 classes: battery, biological, cardboard, clothes, glass, metal, paper, plastic, shoes, trash. Raw data is not committed. |
| Split | Images that a perceptual hash (256-bit dHash, Hamming <= 16) flags as near-duplicates are clustered and each cluster stays in one split. The hash cannot catch every related image. Train 13,679 / val 3,023 / test 3,060. |
| Held-out test | **top-1 accuracy 96.8 %** and macro-F1 96.0 % over the 10 dataset classes. A coarse dataset-group agreement of 98.5 % (wet / dry / hazardous / reject under our own mapping) is in the model card; it is NOT accuracy on the 2026 streams or on real disposal correctness. |
| Selective ("not sure") | Temperature scaling and the abstain bar (0.63) are fit on **validation** only. On test it answers 98.0 % of photos and is right on 98.0 % of those. |
| Confusion matrix + per-class table | In the app: **Model card** tab (also `public/model/model_card.json`) |
| External check | On the validation split of a *different* public dataset (dmedhi/garbage-image-classification-detection, CC-BY-4.0; 366 single-material photos; app preprocessing; no tuning): **89.9 % top-1** (glass 97 %, cardboard 98 %, metal 81 %, paper 87 %, plastic 86 %), abstained on 5.2 %, wrong dry/non-dry stream on 1.2 % of answered. **Its 22 "trash" photos reached the checklist or "Not sure" only 50 % of the time; the other half were confidently called a material.** Datasets may share upstream sources and these are not household phone photos. Script `training/06_external_check.py`, numbers `docs/external_check.json`. |
| Weak spot | glass precision is 87 % (other items get called glass), trash is the hardest class. |

**Caveats (please read).** The test photos come from the same public dataset: mostly single items on plain backgrounds, so real-world bins will score lower. We did
not measure real-world accuracy. Near-duplicate removal is a heuristic and cannot catch every related image. The dataset has no sanitary-waste, medicine or
general e-waste classes, so KachraSort cannot recognise those (the Rules tab says so). The dataset's "trash" class is a mixed bag (diapers, masks, a toothbrush) and is deliberately NOT mapped to a bin: it shows a manual checklist. Evaluation preprocessing (squash to 240, resize 224) differs slightly from the app (centre-crop, resize 224).

## Rules mapping (simplified, 2026 framework)
`public/rules.json` maps each class to a stream with a tip and a harm note. Basis: the Solid Waste Management Rules, 2026 (notified 27 Jan 2026, in force 1 April 2026, superseding the 2016 Rules), which require
four streams at source: wet, dry, sanitary, special care. We checked this against news and explainer coverage and a CEPT/CWAS summary (the PIB page returned HTTP 403 to our fetch tool). The guidance is paraphrased,
not legal advice, and we did not confirm the notified bin colours, so the colours in the app are only visual cues. Municipalities can edit the JSON, no retraining needed.
- biological -> wet; paper, cardboard, plastic, metal, glass, clothes, shoes -> dry; battery -> special care (authorised handover; see also the Battery Waste Management Rules, 2022).
- The dataset's "trash" class (a mixed bag including diapers, masks and a toothbrush) is **not** mapped to a bin: the app shows a checklist (sanitary: wrap and keep separate; electronics, bulbs, batteries, medicines: special care; only clean dry packaging: dry).
- Low-confidence results say "Not sure" and suggest no stream. The model has no sanitary, medicine or general e-waste class.

## Safety check on every result
Every result, confident or not, shows a safety line: sanitary items stay separate; medicines, bulbs, batteries and electronics go to special-care handover whatever the prediction. The model has no class for those and can mistake them for plastic, metal or paper. Low-confidence results give no categorical advice, only the checklist.

## Practice log
After an answered result from your own photo or camera (never a bundled sample) you can tell the app where you were about to put the item. It records whether your choice agreed with the app's suggestion, differed, or that you think the app is wrong.
It is stored only in localStorage, is self-reported, and is **not** a measure of verified waste diverted. Each result can be logged once.

## Offline
A service worker caches the app, model and runtime. The header pill says "offline-ready" only after every asset is verified in the cache. A failed download fails the install, keeps any previous cache, and offers a retry.

## Run locally
```bash
cd public && python3 -m http.server 8080    # open http://localhost:8080  (camera works on localhost)
```
Smoke test: `node tests/smoke.mjs http://localhost:8080/` (needs `npm i playwright`; classifies all 20 samples).
Deploy: static site, `vercel --prod` (config in `vercel.json`).

## Reproduce training
Versions used: Python 3.12, torch 2.10.0, torchvision 0.25.0, onnx 1.23.2, onnxruntime 1.32.0, scikit-learn 1.9.1, numpy 2.5.5. Dataset: the Hugging Face parquet export of omasteam/waste-garbage-management-dataset (revision not pinned).
```bash
uv venv --python 3.12 .venv && uv pip install torch torchvision onnx onnxruntime scikit-learn pillow numpy pyarrow onnxscript
PY=.venv/bin/python; D=../kachrasort_data
$PY training/01_download.py $D/parquet
$PY training/02_prepare.py $D/parquet $D/cache
$PY training/03_train.py $D/cache $D/out 6               # ~15 min on an M-series Mac; writes $D/out/*
$PY training/05_calibrate.py $D/cache $D/out             # abstain threshold + ONNX accuracy check, same output dir
cp $D/out/kachrasort.onnx $D/out/model_card.json public/model/   # explicit promotion of the new artifacts
$PY training/04_samples.py $D/cache public/samples
```
Lesson recorded: the dataset card lists classes in a different order from the parquet ClassLabel metadata; the scripts read the metadata. The ONNX check in `05_calibrate.py` compares aggregate accuracy, not per-image logits.

## Tests
`node tests/sw.test.mjs` (service-worker install atomicity, previous-cache retention) and `node tests/smoke.mjs <url>` (Playwright with a fake camera device: all 20 samples; diaper and toothbrush never get ordinary-dry advice; scoring hidden for samples and abstentions; one log per result; stale advice cleared on failure; offline reload after verified caching; safety strip on every result and forced abstention; Live mode with a fake camera stream; 360 px layout; failed first install -> Retry -> offline reload; model + runtime fetched exactly once on a first visit; on a Pixel-7-sized screen the sample photos are visible without scrolling and a tap made before the model is ready is answered once it loads; camera permission blocked gives plain-language guidance).
The independent review that drove these fixes is in `docs/REVIEW.md`.

## Architecture
Static site only: `index.html` + `app.js` -> ONNX Runtime Web (vendored, single-threaded WASM) -> `model/kachrasort.onnx`. On the first visit the page downloads the model and the WASM runtime **once** (about 19 MB over the wire, with a progress bar) into its own cache (`kachrasort-big-*`); `sw.js` precaches only the small app shell and samples and serves the big files from the page's cache when offline. (Earlier versions downloaded them twice, once for the page and once for the service worker.) COOP/COEP headers are set in `vercel.json`. Sample taps made while the model is still downloading are queued and answered when it is ready.
Camera frames and uploads never leave the browser; there is no backend.

## Third-party
ONNX Runtime Web (MIT, vendored in `public/vendor/ort`), PyTorch / torchvision, the dataset above (MIT licence per its Hugging Face page; credited to Suman Kunwar / D.Waste.app). Project code written during the hackathon period.
