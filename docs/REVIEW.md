# KachraSort — independent hackathon review

Reviewed **1 December 2026**, code at `kachrasort` commit `6730566`. Track: **Theme — Rethinking Waste**. **Verdict: not ready for submission.** The core ML implementation is credible, but disposal guidance, scoring controls and offline readiness need fixes. No retraining is needed for the recommendations below.

## Scope and verification

Read `../../AGENTS.md`, `../../CLAUDE.md`, the four project docs, application code, training/evaluation scripts and existing model artifacts. Checked the official hackathon pages, public GitHub repository and current government sources. Only this review file was created; no project fixes, dependency installs, dataset downloads, training, commits or pushes were performed.

| Check | Result |
|---|---|
| JavaScript syntax / Python training-script parsing | Passed for application, service worker, smoke test and all five Python scripts. Python scripts were parsed, not executed. |
| Existing split metadata | 13,679 train / 3,023 validation / 3,060 test; **zero recorded duplicate-group IDs cross splits**. This verifies the saved grouping, not that dHash finds every related image. |
| Published confusion matrix | Recomputed 96.7647% class accuracy and 98.5294% four-way dataset-stream accuracy; consistent with the model card. |
| Export identity | Public ONNX and existing training-output ONNX have identical SHA-256: `61faf9fa9333bb28ed87189adf5cb275261f79acfef2d68a20cb05285c8e1952`. |
| Bundled samples, existing ONNX on CPU | **19/20 correct class labels** using resized RGB images and the published normalization/temperature. `shoes_1.jpg` → clothes, 93.9% confidence; both map to dry. This small diagnostic is not a new benchmark or a browser test. |
| Failure-path checks | In-memory Node VM harness reproduced service-worker installation succeeding without a cached model, and an old bin result surviving an inference failure. These checks use mocks, not browser rendering. |
| Secrets | No common credential signatures found in tracked text files inspected. Not a comprehensive historical secret audit. |
| Interactive live demo / local server / browser smoke test | **Blocked by review environment, not established as project failures.** Local server binding was denied; installed Playwright Chromium failed to launch with macOS Mach-port permission denial. Chrome connector required unavailable approval; computer-use browser host was unavailable. Web fetch also could not retrieve the live demo. Consequently camera, browser inference, offline reload, Safari and phone performance remain independently unverified. `NOTES.md` reports earlier smoke/offline passes; those are author-reported results. |

Inspected the committed screenshot for layout and sample contents; it is not evidence of the current deployment. The static payload totals **32.33 MB**; the model alone is **16.85 MB**. A first uncontrolled visit can also fetch core assets again for service-worker precaching.

## Theme-track score

Provisional code-and-artifact assessment, with presentation assessed from the screenshot and draft script because interactive testing was blocked. Weights verified against the [official rubric](https://arbiter-hacks-v1.devpost.com/rules).

| Criterion | Weight | Score / 10 | Weighted points | Reason |
|---|---:|---:|---:|---|
| Impact on the waste problem | 35 | **5** | 17.5 | Clear household decision point and sensible proposed pilot, but no measured impact and shipped examples give unsuitable disposal instructions. |
| Technical execution | 25 | **7** | 17.5 | Real exported model, group-aware splits, validation-based calibration and transparent metrics; browser-state defects and evaluation/application mismatch weaken reliability. |
| Feasibility | 20 | **6** | 12.0 | Static, private, key-free architecture is practical; outdated rules, partial offline installation and unverified phone performance block deployment confidence. |
| Presentation and demo clarity | 20 | **6** | 12.0 | Coherent interface and useful sample/model-card paths; draft video is missing and several claims are stronger than the evidence. |
| **Total** | **100** | | **59 / 100** | **Promising prototype; not currently a strong placing submission.** |

## MUST FIX

### 1. Correct the rule basis and unsafe sample-to-disposal mapping — high

**Evidence:** `public/rules.json:2–21`, `public/app.js:62–72`, README opening/rules section, and the submission description/script all present the 2016 framework. The 2026 rules superseded it and took effect **1 April 2026**, before this hackathon. They specify wet, dry, sanitary and special-care streams. See the [Ministry's parliamentary answer](https://sansad.in/getFile/loksabhaquestions/annex/187/AU5893_8A0WSk.pdf?source=pqals) and [July 2026 Ministry confirmation](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2288317&lang=1&reg=3). Calling the old framework “simplified” does not make it current.

The bundled `trash_1.jpg` visibly contains diapers and `trash_2.jpg` an electric toothbrush. CPU inference predicts **trash at 96.1% and 99.6%**, respectively. The rules then instruct users to dry and bag both with ordinary dry reject. The committed screenshot actually features the electric toothbrush with that instruction. A dataset's “trash” label is not a safe disposal category. The no-sanitary/general-e-waste limitation in another tab does not prevent these confident answers. Also, `rules.json:21` incorrectly describes sanitary waste as domestic hazardous under the *2016* rules; historical rule 4(1)(b) separately addressed wrapped sanitary waste and dry/non-biodegradable collection ([government-hosted text](https://hspcb.gov.in/uploads/laws/MSW_Rules.pdf)).

**Required:** update the dated national guidance, distinguish sanitary from special care, and preserve separate battery/e-waste handover guidance. Replace unconditional “trash → dry reject” instructions with a manual safety decision for sanitary/electronic/other special items. Explain the model's restricted scope beside the result. Review the shipped samples and screenshot rather than merely hiding difficult examples. This is a rules/UI correction, not a request to retrain.

**Acceptance:** the diaper and toothbrush examples never receive unconditional ordinary-dry disposal advice; current terminology and limitations agree across UI, README and submission. Do not relabel the existing 98.5% statistic as accuracy on the new regulatory streams: its four groups are **wet / dry / hazardous / reject**, not the four 2026 streams.

### 2. Make hidden scoring controls actually hide and prevent duplicate/abstained logs — high

**Evidence:** `public/style.css:24` declares `.result{display:grid}` and `:30` declares `.ask{display:flex}`. These author styles override the browser's ordinary `hidden` styling. Explicit hidden rules exist for tabs, video and placeholder, but not result/ask. Thus `app.js:68` setting `ask.hidden = true` after “Not sure”, and `:78` doing so after logging, do not remove those controls from layout. The click handler at `:74–79` only checks that `last` exists: it checks neither confidence nor whether this result was already logged.

**Consequence:** a user can log an abstained guess or repeatedly count the same result, inflating the household score and “mis-sorts prevented.” The empty result area can also appear before classification. This is a source-level CSS/handler finding; browser rendering could not be exercised here.

**Required:** explicit hidden styling and handler guards for answered confidence, current prediction identity and already-logged state. **Acceptance:** “Not sure” has no scoring buttons; one result produces at most one log entry even under repeated activation.

### 3. Tie offline claims to successful asset caching — high

**Evidence:** `public/sw.js:5–10` suppresses individual cache/download errors and still calls `skipWaiting`; `:12` then removes previous caches. Cache misses at `:16` go to the network without repairing the cache. `public/app.js:162–164` suppresses registration errors and displays “offline - still works” solely from `navigator.onLine`.

**Reproduction:** a VM simulation that interrupts only the model request still completes installation successfully, leaving 12 core entries and **no cached model**. The app has no “offline ready” signal. “Model ready” only proves the inference session loaded, potentially before precaching finishes. This does not establish that every offline visit fails; it establishes a broken interrupted-download path.

**Required:** verify essential assets before activating/replacing a known-good cache; surface cache readiness/failure and provide recovery. Distinguish inference-ready from offline-ready. **Acceptance:** clean visit → verified cache ready → disconnect → reload → classify an unvisited sample. Repeat with an interrupted model download: no success indicator, previous working cache retained, retry possible.

### 4. Stop calling model agreement a verified prevented mis-sort — medium

**Evidence:** `public/app.js:74–79,125–132` treats the predicted class's stream as truth and calls every disagreement “Prevented.” No item verification or actual disposal is recorded, and bundled samples enter the same household history. The submitted pilot paragraph proposes using this count as a success measure.

**Required:** label it as self-reported disagreement with the app's suggestion, keep demo samples out of household impact totals, and provide an incorrect-prediction path. Retain weighed contamination audits as the primary pilot outcome. **Acceptance:** the app never claims physical waste diversion from a button press or counts sample practice as household waste prevented.

### 5. Clear stale advice when inference fails or a new input starts — medium

**Evidence:** `public/app.js:46–55` updates the preview before awaiting inference, but its catch only changes status. The previous bin, tip and `last` remain. A forced failure after a battery result left that battery instruction visible. Rapid input while `busy` also returns silently (`:47`).

**Required:** invalidate previous advice/logging while processing a different input; show progress and a clear failure state. **Acceptance:** success on item A followed by failed inference on item B never shows A's bin as B's answer.

### 6. Add the required working demo-video link before submission — eligibility blocker

`SUBMISSION_PACKAGE.md` contains a script and unchecked recording/upload tasks, but no YouTube/Vimeo link. The [official requirements](https://arbiter-hacks-v1.devpost.com/) require a public repository, working-demo video of at most three minutes, written description and Theme problem/measurement paragraph; absence of repo or video makes an entry ineligible. Record the final corrected deployment, stay below 3:00, and test the link signed out. This is pending owner work, not a requirement for an already-published video today.

## SHOULD FIX — ordered by likely score gain per hour

1. **Do a small, honest real-phone evaluation (1–2 hours).** Use the existing model on 20–30 newly photographed household items, including clutter and unsupported items. Record item/class, suggested disposal, abstention and latency on a named device/browser. Show failures. A diagnostic like this is not a contamination-reduction pilot, but supplies better feasibility evidence than more model tuning. Do not tune against it and still call it untouched test data.
2. **Repair camera preview layering (about 30 minutes).** In `index.html:31–32`, canvas follows video; `style.css:14` positions both across the same stage. After a sample/photo fills the canvas, `app.js:88` reveals video without hiding/clearing the foreground canvas. Source predicts a frozen image covering the camera. Explicitly switch preview layers and stop live capture when leaving Scan. Verify sample → camera → frame → upload on a real phone; this path is not browser-reproduced in this review.
3. **Make the smoke test fail meaningfully (30–60 minutes).** `tests/smoke.mjs:10–16` waits on an item name that may already belong to the previous result, then sleeps 400 ms. It prints errors/mismatches without assertions or nonzero exit status. Await completion of each new inference; assert correct input/result association and intended bin/abstention behavior. Include the identified failure paths rather than forcing all samples to have correct class predictions.
4. **Fix the reproduction recipe (15–30 minutes).** `README.md:47–52` installs into `.venv` but invokes plain `python`; training exports to `../kachrasort_data/out`, while calibration reads `public/model`. A new run would calibrate the shipped old model rather than its new output. Use the intended interpreter, calibrate the same output directory, then document explicit artifact promotion. Pin dependency/runtime versions and the dataset revision. No rerun is requested for this review.
5. **Qualify evaluation and abstention claims (30–60 minutes).** Browser preprocessing center-crops originals (`app.js:41–43`); offline evaluation first squashes images to 240×240 (`02_prepare.py:29`) and resizes to 224 (`03_train.py:33`, `05_calibrate.py:15–17`). Public samples are already square, so their test cannot expose this difference. Document it and later evaluate the existing export through the actual upload path. The parity script compares aggregate accuracy, not per-image logits, so call it an exported-model accuracy check unless stronger evidence is added. Replace absolute duplicate-exclusion wording with “dHash-detected groups were kept together.” Calibration is validation-based, but confidence alone does not reliably reject every unseen item type.
6. **Move the first useful action up and sharpen accessibility (30–60 minutes).** The committed desktop screenshot places samples below a large preview/result. Add a prominent sample shortcut for a judge without a camera. Make upload keyboard-operable: the current label targets a hidden file input without its own keyboard behavior. Add tab/panel relationships and expected tab keyboard navigation.
7. **Improve auditability and attribution (about 30 minutes).** Publish a compact versioned evaluation manifest with split/model hashes and sample source IDs, without publishing raw data. The dataset page labels the dataset MIT and requests attribution to Suman Kunwar / D.Waste.app; add that attribution and complete third-party license notices. Avoid asserting broader provenance guarantees from a hosting-page license tag alone. [Dataset card](https://huggingface.co/datasets/omasteam/waste-garbage-management-dataset).

## Compliance and claim check

| Requirement / claim | Assessment |
|---|---|
| Theme central; one track | Pass in project scope and drafted track selection. Registration/actual selection not verified. |
| Required sponsor technology | None stated on inspected official pages; no sponsor integration needed. |
| Public repository | Verified [public GitHub repository](https://github.com/Nishantbhavsar2009/kachrasort). |
| Written description and Theme measurement paragraph | Present as drafts; revise rules, safety and counter claims above. No real-world impact is claimed as already measured, which is appropriate. |
| AI disclosure | Present in README, app and submission draft. Official pages inspected do not state a specific AI policy. |
| Fresh code | Local history contains four commits dated 1 December 2026; consistent with fresh work, but history alone cannot prove originality or event-period eligibility. |
| No image upload/backend/API keys | Consistent with inspected application code; no inference upload path found. Network traffic was not observed live. |
| “About a second”; low-end phones; Chrome/Safari/Firefox | Not independently verified. Label latency/device results precisely and avoid implying cross-browser testing already happened. |
| Deadline | Official page confirms **20 December 2026, 21:00 PST = 21 December 2026, 10:30 IST**, matching the package. |

## Write-up and video script edits

Use these as editorial drafts after the relevant fixes; describe only the final verified behavior.

**Sharper opening:** “A wet food scrap can ruin a bag of recyclable paper. A battery needs a separate collection route. KachraSort brings disposal guidance to the moment a household decides where an item goes.”

**Replace blanket capability wording:** “KachraSort is an on-device prototype for ten dataset classes. It combines material predictions with disposal guidance and manual checks for unsupported items. It does not certify that an item is recyclable or suitable for a particular municipal collection.”

**Replace the ML/video claim:** “Our classifier scored 96.8% on 3,060 held-out dataset images. Detected near-duplicate groups stayed within one split. The 98.5% figure measures agreement with our original dataset-to-stream mapping, not real-world disposal correctness. Field accuracy is unmeasured.”

**Replace the score claim:** “The local practice log compares your choice with the app's suggestion. It is not a count of verified waste diverted.”

**Theme measurement paragraph:** keep the kitchen-bin problem, then say: “We propose a four-to-six-week hostel or housing-society pilot, subject to participation and consent. The primary measure would be contamination mass divided by total audited bin mass, measured before and during use with the same audit method. Separately, we would report independently labelled photo accuracy, abstention and usage. No pilot or measured contamination reduction has taken place.”

**Video pacing:** put the first successful result inside 20 seconds, reduce narration of model loading, and demonstrate one supported wet item, one dry item and battery handover. Then show a genuine unsupported/uncertain case and its manual guidance. Demonstrate offline use by **waiting for verified cache readiness, disconnecting and reloading**, not merely scanning with an already-loaded session. Spend about 25 seconds on metrics/limitations and 15 on the proposed audit; close with URL, repo and disclosure. Target **2:40–2:50**; the current table runs to 2:55 despite its “target 2:30” heading. Avoid “nobody knows,” guaranteed uncertainty detection, and automatic claims that every plastic item is recyclable.

## Placing verdict

I would not currently put this in the Theme-track winners: the clearest waste-impact evidence is still hypothetical, while its own demo examples expose incorrect disposal advice. There is a credible technical foundation for Best ML Usage consideration—real on-device inference, grouped splits and visible limitations—but those do not establish practical waste impact. The highest-return work is to correct the rule/safety mapping, fix scoring and offline failure states, then record a short real-phone demonstration with honest results. Keep the existing model; reliable guidance and evidence are the bottleneck.
