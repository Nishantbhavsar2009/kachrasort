# KachraSort - which bin does this go in?

**Live demo: https://kachrasort.vercel.app** (no sign-up). Tap **"Try it: a battery photo"**, any of the 20 sample photos, the camera, or upload a photo.
Arbiter Hacks V1, Theme track "Rethinking Waste". Built with Claude Code and Codex: AI assisted implementation and review; what was actually tested, and what still needs a human, is recorded below and in `CODEX_CHANGES.md`.

![One tap on "Try it: a battery photo" on the live site: the photo is classified in the browser as Special care waste, with the top-3 guesses and the rule step](docs/hero.gif)

*8-second clip of the live site in headless Chromium (bundled held-out sample, not a phone camera).*

## The problem
India's Solid Waste Management Rules, 2026 ask every household to separate waste at source into four streams: wet, dry, sanitary and special care. That decision happens at the bin, in a few seconds. Food in the dry stream spoils recoverable paper and plastic; a battery in ordinary waste is a fire and toxics risk. KachraSort gives an answer at that moment, on the phone, without uploading the photo.

## 30-second demo
1. Open the site. Tap **Try it: a battery photo** (a held-out test photo). The card says **Special care waste**.
2. Read **Why this answer** under it: the model's top 3 guesses with their scores, the rule step ("Battery -> rules.json maps it to Special care waste"), and how many milliseconds it took on this device.
3. Tap the **diaper** or **toothbrush** sample: the app gives a safety checklist instead of a bin, on purpose.
4. Type **tablet strip** (or *CFL bulb*, *diaper*) in **Can't photograph it?**: items the model has no class for get their stream from a keyword list in `rules.json`, clearly labelled "not the AI model".
5. Open **Model card** for the held-out confusion matrix and per-class table.

## How the AI works
Photo -> centre crop to 224 x 224 -> **MobileNetV3-Large fine-tuned on 10 waste classes** (16.8 MB ONNX) running in **ONNX Runtime Web (WASM) inside the browser** -> temperature-scaled probabilities -> if the top score is under the validation-chosen 0.63 bar the answer is **"Not sure"** and no stream is suggested -> otherwise `public/rules.json` maps the class to a stream -> a safety check is shown on every result. Downloads for on-device inference; offline use is available after the offline-ready indicator, while browser storage is retained. There is no backend; photos never leave the browser.

## Honest results
| What was measured | Result |
|---|---|
| Held-out test split of the training dataset (3,060 photos, near-duplicates kept in one split; not used to fit v1 or pick its settings, later reused once for the [v2 ship/no-ship decision](docs/MODEL_V2_EXPERIMENT.md)) | **96.8 % top-1**, 96.0 % macro-F1 over 10 classes |
| A different public dataset, no tuning (366 single-material photos) | **89.9 % top-1** |
| That dataset's 22 mixed "trash" photos sent to the checklist or "Not sure" | **only 50 %**; the rest were confidently called a material |
| Real household photos on a phone | **not measured yet** (template: `docs/HUMAN_EVALUATION_TEMPLATE.md`) |

## What it cannot do
A browser-only prototype for **10 dataset classes**: battery, biological, cardboard, clothes, glass, metal, paper, plastic, shoes and mixed “trash”. Camera frames, uploads or bundled samples are classified locally with ONNX Runtime Web (WASM). The app maps biological to wet, seven material classes to dry, and batteries to special-care handover using a simplified Indian waste-guidance framework.

**Sanitary waste, medicines, bulbs and general e-waste are manual checks, not recognised model classes.** They can be confidently misclassified as an ordinary material. Every result therefore carries a safety check. Mixed “trash” and low-confidence results give a checklist with no categorical stream; the checklist is not proof that an item was recognised safely. Guidance does not certify recyclability or local collection acceptance.

**Typed lookup ("Can't photograph it?")** covers some of these by name only: a fixed keyword list in `rules.json` (English or romanised names, plus a few Hindi words). It does not see the item. A sanitary or special-care word wins over a material ("pill bottle" goes to special care); a wet or dry answer needs every word in the phrase to be known; possibly hazardous items without checked guidance (syringe, paint, pesticide, thermometer) and any unknown word get the checklist. **Hazards not in the list are not recognised by name and fall to the checklist.**

## Deployment status
The live site is deployed from this repository's `master` branch with `vercel --prod --yes` (static files in `public/`). On 2 December 2026 the live site was checked against the latest commit: its files match and it serves service-worker shell `kachrasort-v14` (redeployed the same night after an accessibility/performance pass; the 15-test browser suite passed on the live URL). Earlier text in this README said review changes were "local and not deployed"; that is no longer true and was removed.

Status on 3 December 2026: the round-4 fixes (`CODEX_CHANGES.md`, shell `kachrasort-v15`) were pushed to GitHub. The round-5 fixes (Retry restarts the model download at once; honest model-card wording about test-set reuse) use shell `kachrasort-v16` and were deployed with `vercel --prod --yes`; the browser suite was rerun against the live URL after that deploy (headless Chromium, not a real phone or Safari).

Status on 4 December 2026: branch `ecc-pass-4dec` adds the typed lookup and readable practice-log history (shell `kachrasort-v17`). It was tested locally only and is **not deployed**; the live site still serves `kachrasort-v16` until the owner merges and deploys.

---

# Details, evidence and caveats

## Recorded model evaluation
| | |
|---|---|
| Model | MobileNetV3-Large (torchvision, ImageNet-pretrained) fine-tuned end-to-end for 1 head epoch + 6 full epochs on an Apple-silicon Mac (MPS), exported to ONNX (16.8 MB) |
| Data | [omasteam/waste-garbage-management-dataset](https://huggingface.co/datasets/omasteam/waste-garbage-management-dataset) on Hugging Face, **MIT licence**, 19,762 images, 10 classes: battery, biological, cardboard, clothes, glass, metal, paper, plastic, shoes, trash. Raw data is not committed. |
| Split | Images that a perceptual hash (256-bit dHash, Hamming <= 16) flags as near-duplicates are clustered and each cluster stays in one split. The hash cannot catch every related image. Train 13,679 / val 3,023 / test 3,060. |
| Held-out test | **top-1 accuracy 96.8 %** and macro-F1 96.0 % over the 10 dataset classes. The test split was not used to train v1, choose its settings or calibrate it; it was reused once for the predeclared v2 ship/no-ship decision, which rejected v2 ([details](docs/MODEL_V2_EXPERIMENT.md)). A coarse dataset-group agreement of 98.5 % (wet / dry / hazardous / reject under our own mapping) is in the model card; it is NOT accuracy on the 2026 streams or on real disposal correctness. |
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
The service worker precaches the app shell and all samples; the page caches the large model/runtime separately. “offline-ready” requires the applicable worker's complete versioned shell/sample cache and the expected model/runtime cache. A failed first install offers Retry; a failed update preserves the previous working cache. Retry targets this application’s registration. Asset size/version checks detect incomplete or mismatched cached large assets; they are not cryptographic integrity checks.

Offline still depends on browser storage availability and retention. Do not claim real-phone or Safari support from Chromium emulation. Use the [unfilled device/household evaluation template](docs/HUMAN_EVALUATION_TEMPLATE.md) to record actual checks.

Binary downloads offer **Retry download after 30 seconds without a response or another body chunk**. Each incoming chunk resets the inactivity limit, so a progressing streamed download can take longer than 30 seconds overall. A stalled attempt is aborted, pending sibling downloads are cancelled, and completed cached files are retained for Retry. If streaming is unavailable, the complete `arrayBuffer()` body read has the same 30-second limit because progress cannot be observed. Online inference may still work when cache writes fail; that does not establish offline readiness.

## Run locally
```bash
cd public && python3 -m http.server 8080    # open http://localhost:8080  (camera works on localhost)
```
Run the automated checks described below. Deploy (owner's Vercel account): `vercel --prod --yes` from the repository root.

## Artifact identity and reproduction limits

[Artifact manifest](docs/artifact_manifest.json) records SHA-256 and byte sizes for the **existing** model, model card, runtime, sample index, split index, test predictions, training parquet files and external-check data. It also records all 20 sample source IDs. Replaying sample selection (NumPy seed 7, test split, two per class) and JPEG encoding against the existing cache produced byte-identical bundled samples. The saved split has no dHash group crossing train/validation/test; that does not prove all semantic near-duplicates were found.

The locally cached dataset card has revision `1022529d853bd0b86025876e3c2daee5d2357235`. **The historical converted-parquet revision is unknown.** The original downloader used the moving Hugging Face parquet API. A card checkout revision does not establish the conversion revision used for training. Hashes identify the available input files; fresh retrieval from today's API is not promised to recreate them. External-check export revision is also unknown.

Verified in the existing local `.venv` on 2 December 2026: Python **3.12.13**, torch **2.10.0**, torchvision **0.25.0**, onnx **1.23.2**, onnxruntime Python **1.32.0**, scikit-learn **1.9.1**, numpy **2.5.5**, Pillow **13.0.0**, pyarrow **26.0.1**, onnxscript **0.7.2**. Vendored ONNX Runtime **Web is 1.31.1**, byte-matched to the existing npm package. These installed versions were inspected now; there is no contemporaneous training lockfile proving every original training version.

For a future reproduction, preserve the manifest-matching input parquet files and the existing split index first. If retrieving a fresh dataset, resolve and record an immutable **converted-parquet commit** and per-file SHA-256 before training; retrieve with commit-specific `resolve/<commit>/<path>` URLs rather than `training/01_download.py`'s unpinned API. The card revision above is not a substitute. Compare resulting split counts and hashes; if they differ, report a new experiment. A future environment may start from these pinned versions:

```bash
uv venv --python 3.12.13 .venv-repro
uv pip install --python .venv-repro/bin/python torch==2.10.0 torchvision==0.25.0 onnx==1.23.2 onnxruntime==1.32.0 scikit-learn==1.9.1 numpy==2.5.5 Pillow==13.0.0 pyarrow==26.0.1 onnxscript==0.7.2
```

This pins direct dependencies, not every transitive package or platform/backend behavior. Freeze a full environment and record hardware before a new run. The scripts can then be run with **existing** data and fresh outputs (do not overwrite the shipped artifacts):

```bash
PY=.venv-repro/bin/python
D=/path/to/existing/manifest-matching/kachrasort_data
$PY training/02_prepare.py "$D/parquet" repro/cache
$PY training/03_train.py repro/cache repro/out 6
$PY training/05_calibrate.py repro/cache repro/out
$PY training/04_samples.py repro/cache repro/samples
$PY training/06_external_check.py "$D/ood/validation.parquet" repro/out repro/external_check.json
```

This is a future-run recipe, **not work performed during this review fix** and not a promise of bit-exact MPS retraining. The original checkpoint identity is in the manifest. Review new metrics and licenses before separately promoting any generated artifacts. The parquet ClassLabel metadata, not dataset-card display order, defines class labels. The ONNX check in `05_calibrate.py` compares aggregate accuracy, not per-image logits. Evaluation preprocessing (240-pixel squash → 224 resize) and browser preprocessing (square centre-crop → 224 resize) differ; the external check uses the latter but is not a household-phone evaluation.

## Tests

```bash
node --test tests/*.test.mjs
# In a separate terminal: cd public && python3 -m http.server 8080
node tests/smoke.mjs http://localhost:8080/
```

The browser suite needs Playwright and its Chromium browser. It can reuse an existing installation with `PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node tests/smoke.mjs http://localhost:8080/`; otherwise provision Playwright separately. There is no application npm dependency or build step. The unit suites cover static accessibility checks, input/result association and service-worker cache isolation, completeness, failed-update retention and retry scope. The browser suite exercises all 20 samples, safety and abstention, practice-log exclusions, Live with a fake camera, rapid input switches, cache failures/retry, offline reload and mobile viewport layouts. Read `CODEX_CHANGES.md` for actual results and execution blockers for this revision. Browser emulation and fake-camera tests do not establish physical-phone, Safari or household-image results.

Historical independent reviews are preserved in `docs/REVIEW.md` and `docs/REVIEW2.md`; they are not a fresh review of these fixes. An [unfilled human evaluation template](docs/HUMAN_EVALUATION_TEMPLATE.md) accompany this revision.

## Architecture
Static site only: `index.html` + `app.js` -> ONNX Runtime Web (vendored, single-threaded WASM) -> `model/kachrasort.onnx`. The page downloads the model and WASM runtime with a progress bar and tries to retain them in its own cache (`kachrasort-big-*`); valid cached files are reused. The two binary files total 31,698,220 bytes (about 31.7 MB uncompressed); no encoded network-transfer size is claimed. `sw.js` precaches the app shell, runtime notices and samples and serves the big files from the page's cache when offline. Offline use requires the offline-ready indicator and retained browser storage. COOP/COEP headers are set in `vercel.json`. Sample taps made while the model is still downloading are queued and answered when it is ready.
Camera frames and uploads never leave the browser; there is no backend.

## Third-party

See [third-party notices](docs/THIRD_PARTY_NOTICES.md) for MIT, Apache-2.0 and torchvision BSD texts, dataset attribution and remaining image/weight provenance limits. The unchanged ONNX Runtime Web 1.31.1 files now ship alongside their MIT licence, Apache-2.0 text, complete exact-release upstream third-party notice superset and distribution explanation, also cached offline and linked from the app. The [runtime notice audit](docs/runtime-notice-audit.json) records version-pinned sources, hashes and applicability limits; mirrored upstream release notices are not a minimal linked-component inventory. External evaluation data is CC BY 4.0 per its source card and is not bundled. Project code was written during the hackathon period.
