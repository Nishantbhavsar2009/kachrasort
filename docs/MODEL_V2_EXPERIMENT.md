# Model v2 robustness experiment (2-3 Dec 2026): v2 did NOT ship

**Result: v1 stays live.** A robustness-augmented v2 made no difference on the external photos (89.9 % top-1 for both). It also routed slightly fewer unsafe items to the checklist on the internal test. It failed the decision rule we wrote before training.

## Question
Does much stronger augmentation make the same small in-browser model more robust to photos that do not look like the training set, without overfitting to our evaluation?

## Protocol (frozen before any v2 code was run)
The protocol was written into the project notes before training and has not changed since.
- **Test-only sets, never used for training, epoch/configuration selection or calibration.** They *were* used once, for the predeclared v1-versus-v2 ship/no-ship decision below (v2 was rejected and v1 kept), so they are no longer an untouched final check that is independent of release selection:
  - (a) the grouped held-out test split (3,060 photos; near-duplicate dHash groups never cross splits);
  - (b) the external CC-BY-4.0 set (dmedhi/garbage-image-classification-detection validation split: 366 single-material photos and 22 "trash" photos). This is the same file as the earlier 89.9 % check. The SHA-256 hashes of both sets and of the v1 model were recorded first.
- **Tuning data:** only the existing validation split (3,023 photos, carved from the training dataset) plus a seeded synthetic "val-shift" copy of it. The copy pastes photos onto cluttered synthetic backgrounds and adds exposure and white-balance shifts, blur and JPEG artefacts.
  - Epochs and configurations were chosen on the mean of clean-val macro-F1 and val-shift macro-F1.
  - Temperature and the "Not sure" bar were fit on clean validation with v1's rule: the smallest bar giving ≥ 98 % accuracy on answered photos.
- **One evaluation:** both models ran through the same script once, `training/08_compare.py`. Before v2 was scored, that script reproduced v1's published numbers exactly.
- **Decision rule:** ship v2 only if ALL of these hold:
  - external top-1 improves by at least 2 points;
  - external trash routing does not get worse, and internal unsafe routing drops by at most 1 point;
  - internal top-1 drops by at most 1 point.

## What v2 was
- **Model:** the same MobileNetV3-Large (ImageNet V2 weights) and the same 224 input. The ONNX export is the same size (16.8 MB), so it has the same browser cost.
- **Augmentation:**
  - 35 % of training images pasted with feathered edges onto synthetic cluttered backgrounds;
  - random-resized-crop (scale 0.3-1), flips and ±15° rotation;
  - colour jitter 0.4, 5 % grayscale, blur, JPEG re-encoding at quality 20-90, random erasing;
  - CutMix (30 % of batches), Mixup (20 % of batches), label smoothing 0.1, sqrt-inverse class weights.
- **Training:** 1 head epoch, then 10 full fine-tune epochs with AdamW and a one-cycle schedule. Seed 0. Apple M5 GPU (MPS), about 35 minutes per run.
- **Configurations:** three were tried. Their validation-only selection scores were:

  | Run | Change from A | Score |
  |---|---|---|
  | A | (full recipe above) | **0.921** |
  | C | 14 epochs, 50 % background paste, crop scale down to 0.2 | 0.920 |
  | B | no CutMix or Mixup | 0.918 |

  v1 scores 0.794 on the same validation sets. **Run A was picked before any v2 test number was seen.**
- **Calibration:** the run A model has temperature 0.525 and a "Not sure" bar of 0.74 (v1's bar is 0.63).

## Results (frozen test sets, one run)
| Metric | v1 (live) | v2 (run A) | Change |
|---|---|---|---|
| **External** top-1, 366 material photos | **89.9 %** | **89.9 %** | 0.0 (3 photos only v1 got right, 3 only v2; paired bootstrap 95 % CI -1.4 to +1.4 points) |
| External macro-F1, 5 materials | 90.7 % | 90.7 % | -0.1 |
| External dry-stream ("bin-level") accuracy | 98.4 % | 98.6 % | +0.3 |
| External coverage / accuracy when answered | 94.8 % / 91.6 % | 94.3 % / 93.6 % | -0.5 / +2.0 |
| External wrong stream when answered | 1.2 % | 0.9 % | -0.3 |
| **External trash routed to checklist or "Not sure"** (22 photos) | **50.0 %** (11/22) | **54.5 %** (12/22) | +4.5 (one photo) |
| **Internal** held-out top-1, 3,060 photos | **96.8 %** | **96.4 %** | -0.4 (44 only v1 right, 32 only v2; CI -0.9 to +0.2 points) |
| Internal macro-F1 | 96.0 % | 95.4 % | -0.6 |
| Internal bin-level accuracy (v1 card mapping) | 98.5 % | 98.4 % | -0.1 |
| Internal coverage / accuracy when answered | 98.0 % / 98.0 % | 96.5 % / 97.7 % | -1.5 / -0.3 |
| **Internal unsafe routing**, trash + battery (384 photos) | **97.9 %** | **96.6 %** | **-1.3** |
| (tuning data) clean validation accuracy | 97.2 % | 96.6 % | -0.6 |
| (tuning data) synthetic val-shift accuracy | 67.0 % | 93.0 % | +26.0 |

Raw output: `kachrasort_data/v2/compare_v1_v2.json` (parent folder, not committed).

### Decision rule
| Condition | Result |
|---|---|
| External top-1 at least +2 points | **FAIL** (+0.0) |
| External trash routing holds or improves | pass (+4.5, a single photo) |
| Internal unsafe routing drops by at most 1 point | **FAIL** (-1.3) |
| Internal top-1 drops by at most 1 point | pass (-0.4) |

**v2 does not ship. v1 remains the live model.**

## Honest reading
- **The synthetic shift gain did not transfer.** v2 went from 67 % to 93 % on our synthetic val-shift set, yet scored exactly the same on the real external photos. The augmentation taught the model to ignore our synthetic backgrounds and corruptions, but those corruptions are not what separates the external set from the training set. The external photos are also mostly single items on plain backgrounds; the difference is camera, framing and object style.
- **v2 is a little more careful when it does answer.** On external photos, accuracy when answered rose from 91.6 % to 93.6 %, and wrong-stream advice fell from 1.2 % to 0.9 %. Both changes are within noise for 366 photos.
- **Unsafe routing got slightly worse internally.** v2 sent 5 fewer of the 384 trash and battery test photos to the checklist or special care. That is the safety-relevant direction, and the rule rejects it.
- **The external trash result is mostly noise.** The trash set has only 22 photos, so its +4.5 points is one photo.
- **What did not change:** the problem the earlier check found is still there. About half of mixed "trash" photos from another source are confidently called a material. Augmentation alone does not fix this.
- **Likely next steps (not done):**
  - real cluttered or household photos for training and evaluation (the human evaluation template still applies);
  - a dedicated "unsure / other" signal, such as open-set or energy-based rejection;
  - more trash-like negatives.

## Reproduce
```bash
PY=.venv/bin/python; D=../kachrasort_data
$PY training/07_train_v2.py $D/cache $D/v2/runA                    # B: p_cutmix=0.0 p_mixup=0.0 ; C: epochs_ft=14 p_bg=0.5 rrc_scale_min=0.2
$PY training/08_compare.py $D/cache $D/ood/validation.parquet out.json \
    v1=public/model/kachrasort.onnx,public/model/model_card.json v2=$D/v2/runA/kachrasort.onnx,$D/v2/runA/val_card.json
```
Environment: torch 2.10.0, torchvision 0.25.0, onnxruntime 1.32.0, Python 3.12.13, Apple M5 (MPS). MPS training is not guaranteed to be bit-exact, even with fixed seeds.
- `training/09_sample_logits.py` (reference logits for the bundled samples) is committed with these scripts.
- The class-order test and browser-parity test written for a v2 release were not committed, because nothing was shipped. They are in `kachrasort_data/v2/unshipped_tests/` in the parent folder.

Built with Claude Code; the experiment was run autonomously overnight and every number above comes from the logged runs.
