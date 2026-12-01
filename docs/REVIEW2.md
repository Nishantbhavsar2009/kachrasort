# KachraSort — independent re-review after fixes

Reviewed **1 December 2026**. Track: **Theme — Rethinking Waste**. Previous commit: `6730566`; reviewed commit: `3a85194`. Previous score **59/100** → **69/100**. **Verdict: materially improved, but not submission-ready or a likely Theme winner yet.** Keep the model; reliability and evidence are the bottlenecks.

## Scope and verification

Read `../../AGENTS.md`, `../../CLAUDE.md`, `BRIEF.md`, `SPEC.md`, `SUBMISSION_PACKAGE.md`, `NOTES.md`, both copies of the previous review, the changed application/tests/docs, and relevant training code. The previous review copies are identical. Only `REVIEW2.md` was written; no application files were changed, dependencies installed, datasets downloaded, training run, commits made or pushes performed.

| Check | Independently observed result |
|---|---|
| Live deployment | Opened and exercised https://kachrasort.vercel.app through the Yab browser connector after the initial browser host failed. Reached model-ready and offline-ready. SHA-256 of deployed `app.js`, `sw.js` and `rules.json` matches local source. |
| All 20 live samples | **19/20 class labels correct**; `shoes_1.jpg` is called clothes, which still maps to dry. All 18 non-trash examples received the intended stream; both trash examples received a checklist. Scoring controls hidden for every sample. This is a bundled-sample diagnostic, not a field benchmark. |
| Diaper / electric toothbrush | Both visibly show **Check before binning**, sanitary/special-care instructions, and no unconditional dry-bin advice. |
| Upload and repeated scoring | Uploaded the existing food sample through the real file picker. Three scoring activations produced exactly **one** practice entry; controls then disappeared. Practice page describes agreement, not waste prevented. The test entry was cleared. |
| Forced abstention and inference failure | Independent in-memory Node VM checks: confidence 0.50 hides scoring and cannot log; battery success followed by forced inference failure hides advice/scoring and clears the current prediction. These are mocked state tests, not browser inference-failure tests. |
| Service-worker unit test | `node kachrasort/tests/sw.test.mjs` passes clean install and failed-model-download cases. JavaScript syntax checks pass. Live cache inventory contains the model, runtime, app assets and all 20 sample files, with an active controlling worker. |
| Offline reload | **Not independently demonstrated with networking disabled.** The cache was inspected, but that is weaker evidence than a disconnected reload. Author-reported local/live smoke passes in `NOTES.md` remain author-reported. |
| Supplied browser test / local server | Direct smoke invocation lacks project-local Playwright. An existing temporary Playwright installation was found, but Chromium launch is denied by macOS Mach-port permissions. Local server binding is also denied. No install was performed. These are environment limits, not project failures; manual live checks above succeeded separately. |
| Camera, phone, Safari | No physical camera or real-phone test performed. Do not infer support or phone latency from the successful desktop sample/upload path. |
| Model / previous ML evidence | Shipped ONNX hash remains `61faf9fa9333bb28ed87189adf5cb275261f79acfef2d68a20cb05285c8e1952`, matching the previous review. No new held-out evaluation or split audit was run. |

## Updated Theme scores

Weights rechecked against the [official Theme rubric](https://arbiter-hacks-v1.devpost.com/rules). Scores assess the current prototype and draft presentation, not an unseen final video or the competing field.

| Criterion | Weight | Previous /10 | Now /10 | Previous → current weighted points | Reason |
|---|---:|---:|---:|---:|---|
| Impact on the waste problem | 35 | 5 | **6** | 17.5 → **21.0** | Unsafe bundled examples are corrected and impact claims are honest; actual household decision improvement and contamination reduction remain unmeasured. |
| Technical execution | 25 | 7 | **8** | 17.5 → **20.0** | Real browser inference now independently observed; log guards, failure clearing and install rejection work. Broken Live mode and incomplete offline recovery prevent a higher score. |
| Feasibility | 20 | 6 | **7** | 12.0 → **14.0** | Current rule framework, working static deployment and populated offline cache strengthen deployment credibility; phone/camera evidence and interrupted-install recovery remain missing. |
| Presentation and demo clarity | 20 | 6 | **7** | 12.0 → **14.0** | Sample shortcut, keyboard upload, readable safety checklist and qualified model card are improvements. No final video, plus mobile layout and capability wording still need work. |
| **Total** | **100** | | | **59 → 69 /100** | **+10 points; credible prototype, incomplete winning case.** |

## Which previous MUST FIX items are truly fixed?

| Previous item | Status | Evidence / remaining work |
|---|---|---|
| 1. Current rules and safe disposal mapping | **Mostly fixed; one safety requirement remains** | 2026 framework is consistent in current app/README/submission. Diaper and toothbrush checklists verified live. Old 98.5% metric explicitly describes the original dataset grouping. However, ordinary predictions still lack the requested adjacent unsupported-item warning; see MUST FIX 3. |
| 2. Hidden scoring, duplicate and abstained logs | **Fixed** | `public/style.css:44` enforces hidden state. `public/app.js:93–102` guards abstention, sample and already-logged results. Live repeat-click and VM low-confidence checks pass. |
| 3. Offline readiness and failed-install recovery | **Partly fixed** | Install now rejects on a missing asset, and the live clean cache is complete. First-install failure can still strand the page without Retry; see MUST FIX 2. |
| 4. False “mis-sorts prevented” counter | **Fixed** | Practice log uses self-reported agreement/disagreement, excludes sample-button runs, and offers App is wrong. Submission uses weighed contamination audits as proposed primary outcome and explicitly says no pilot has occurred. |
| 5. Stale advice after failed inference | **Fixed for the reported path** | `clearResult()` runs on new image loading and inference failure (`app.js:42,67,132–135`). Forced-failure VM check clears advice and logging. This does not establish every rapid-input/camera transition. |
| 6. Required demo-video link | **Still pending; submission blocker** | Package contains a script and an unchecked upload task, not a working YouTube/Vimeo link. |

Other previous recommendations: camera canvas/video visibility switching is fixed in source (`app.js:112–113`), but needs a real camera check. Upload is now a keyboard-operable button and tabs support arrow navigation; tab/panel ARIA relationships remain incomplete. Training instructions use the intended interpreter and calibrate the new output before promotion. Preprocessing mismatch, imperfect duplicate detection, aggregate-only ONNX comparison and unmeasured field accuracy are disclosed. Dataset attribution was added. Dataset revision pinning, an evaluation manifest, complete third-party license notices and real-phone evidence remain outstanding.

## Remaining or NEW MUST FIX

### 1. NEW: Live mode cannot be enabled — high, broken advertised feature

**Evidence:** `kachrasort/public/app.js:106,119–122`. The change handler calls `stopLive()`, which sets the same checkbox to false, then immediately tests `e.target.checked` and returns. The interval is never created, even with a camera stream available.

**Reproduction:** VM with a stream present: checking Live ends with `checked=false` and zero timer starts. On the live page without a camera, clicking Live also immediately unchecks it and fails to show the intended Start camera first message. The physical-camera case was not exercised in the browser.

**Required:** preserve the requested checked state before stopping the old timer, then start/stop accordingly. Add a regression that actually enables Live with a supplied test stream. **Acceptance:** checkbox stays on and inference repeats; turning it off, logging, or leaving Scan stops repetition. Verify sample → camera → classify frame → Live on/off → upload on a phone.

### 2. Remaining: failed first offline installation has no recovery UI — high

**Evidence:** `public/app.js:191–201`. Registration can resolve successfully before installation finishes. If first installation then fails, no active worker exists and `await navigator.serviceWorker.ready` at line 196 can remain pending indefinitely. The ten-iteration check and error display are never reached; Retry remains hidden from the earlier preparing state.

**Reproduction:** independent VM with registration succeeding and readiness remaining unresolved reproduces preparing offline mode indefinitely with no Retry. The unit test establishes that the worker rejects failed downloads, but does not connect that rejection to the page's state. This is a reproduced state-machine defect, not a failed live-network experiment.

**Required:** bound readiness waiting, observe installer failure/redundancy, expose retry, and verify the cache belonging to the applicable active worker. Keep a previous working version on update failure. **Acceptance:** interrupt the initial model download → show failure and Retry → restore network → retry succeeds → disconnect and reload → classify a sample not previously selected. Repeat with an older working cache already present.

### 3. Remaining: unsafe item types still lack a warning beside ordinary results — high

**Evidence:** `public/app.js:75–87` shows an ordinary stream and class-specific advice for any confident non-trash prediction. The general unsupported-item limitation is still in another tab (`index.html` limits list; `rules.not_covered`). The metal tip has a useful override, but paper/plastic/glass and other results do not. Confidence not a guarantee does not tell a household what to do with a medicine pack, sanitary item or electronic object confidently mistaken for a supported material.

The previous request was broader than correcting the two trash examples. Those examples are fixed; automatic detection of every unsupported item was never established and should not be promised.

**Required:** put a short safety override/manual-check link beside **every** suggestion: sanitary items stay separate; medicines, bulbs, batteries and electronics need the appropriate special collection route regardless of the prediction. Provide the full checklist for abstentions too. Remove the abstention tip's unconditional Do not put it in the wet bin (`app.js:81`): an uncertain food photo may actually be wet waste. Say not to act until the item is checked.

**Acceptance:** a deliberately forced confident plastic prediction cannot conceal the unsupported-item warning; a low-confidence organic photo gets no categorical disposal instruction. No retraining is needed. Use the [Ministry's parliamentary explanation](https://sansad.in/getFile/loksabhaquestions/annex/187/AU5893_8A0WSk.pdf?source=pqals) and [Ministry confirmation of the four streams](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2288317&lang=1&reg=3) as primary references; item-specific guidance still needs checking against the applicable rules/local collection process.

### 4. Still required before submission: publish and link the working video — eligibility blocker

`SUBMISSION_PACKAGE.md:73–80` still leaves recording/upload unfinished. The [official submission requirements](https://arbiter-hacks-v1.devpost.com/) require a public repository, a working-demo video linked from YouTube/Vimeo, a description and the Theme measurement paragraph; a missing video makes the entry ineligible. Record the corrected deployment, target 2:40–2:50, stay under 3:00 and test the link signed out. This is pending owner work, not evidence that the project is already disqualified today.

## SHOULD FIX — ordered by impact per hour

1. **Repair the mobile practice buttons.** `style.css:30` wraps the outer ask container but not the five-button `.askbtns` row; the result card also clips overflow. A browser-rendered clone of the current result with original CSS in an approximately 390px iframe placed the row's right edge at 417.5px against a 386px content viewport. This was a narrow-layout diagnostic, not a phone test. Wrap the buttons and verify every action, particularly App is wrong, at 360/390px.
2. **Make tests cover the defects they claim to cover.** The new assertions/nonzero exit are real improvements. However, `tests/smoke.mjs:37–43` mentions abstention without forcing one; it never tests Live/camera or failed-install retry. Its offline case runs after all samples were selected. `sw.test.mjs` starts with empty caches and does not test previous-version retention. Add these targeted regressions before claiming those recovery paths are covered.
3. **Tighten current capability wording.** The elevator pitch lists four streams as if all are automatically recognized, although sanitary has no model class. Use: “Suggests wet, dry or battery handover for supported classes; provides manual sanitary/special-care checks for other items.” Replace the Rules tab claim that uncertain items get a checklist until the actual abstention UI does so. README's unconditional after first load wording should match the later after offline-ready qualification.
4. **Finish auditability without another training run.** Pin the dataset revision and dependency versions in the reproducibility recipe; publish a compact manifest of existing model/split hashes and sample source IDs. Add the required license texts for distributed third-party code. Keep the documented preprocessing mismatch visible until an actual upload-path evaluation is available.

## Compliance and claim check

| Requirement / claim | Current assessment |
|---|---|
| Theme central; one track | Fits the waste theme; actual registration/track selection is owner work and was not inspected. |
| Sponsor integration | No mandatory sponsor technology stated on inspected official pages. |
| Public repository | Verified public. A fresh GitHub connector read confirms the corrected 2026 README is published; a web-cached older README was not treated as current evidence. [Repository](https://github.com/Nishantbhavsar2009/kachrasort). |
| Description, Theme measurement paragraph, AI disclosure | Present in the package; disclosure also in README/app. Primary pilot measure is appropriately separate from the practice counter. |
| Model accuracy claims | 96.8% is dataset-class accuracy, not field disposal accuracy. Current model card correctly qualifies the 98.5% historical grouping statistic. No new benchmark substantiates real-phone or real-world performance. |
| Privacy / backend | Inspected application uses local browser inference with no image-upload endpoint. File picker input was processed locally in the live app. This is not a comprehensive traffic/security audit. |
| Eligibility / freshness | Student profile appears consistent with the published participation restrictions; registration, team declarations and originality are not independently certified. Local history is dated 1 December 2026. |
| Deadline | Official page still lists **20 December 2026, 21:00 PST = 21 December 2026, 10:30 IST**. |

## Top 3 changes most likely to move it toward the winners

1. **Produce real household and phone evidence, not another model run.** Use the existing export on 20–30 new household photos spanning supported items, clutter, sanitary items, medicines and electronics. Have a person independently label the appropriate handling route; record wrong confident advice, abstention/checklist coverage, and latency on a named phone/browser. Publish the complete table, including failures. If a small user session is practical, compare the same participants' sorting decisions before/after guidance and report the method and sample size. Do not describe this as measured waste reduction. This addresses the 35-point impact criterion and the feasibility gap most directly.
2. **Make the full phone/offline path reliable.** Fix Live, first-install recovery, universal safety checks and button wrapping, then prove the critical sequence on a phone and a fresh browser profile. Capture offline-ready → disconnect → reload → classify an unselected sample, plus interrupted setup → recover. Existing inference is sufficient; reliable behavior around it is now the technical differentiator.
3. **Deliver a 2:40–2:50 evidence-led video.** First useful result inside 20 seconds; show actual phone wet/dry/battery examples, the diaper/toothbrush checklist, and an actual failure or abstention. Demonstrate the disconnected reload, show a compact real-phone results table, then briefly distinguish dataset metrics from field results and the proposed weighed-audit pilot. Put the final video URL into the package and Devpost entry through the owner. A polished script alone cannot satisfy eligibility or presentation judging.

**Suggested capability sentence:** “KachraSort suggests a handling route for supported waste classes on your device, and gives manual safety checks for items the model does not cover. Our dataset accuracy is 96.8%; field accuracy and waste reduction have not yet been measured.” Update the final clause only after collecting the corresponding evidence.

## Placing verdict

I would not currently put this in the Theme winners. The fixes remove several credibility problems, and the live sample/upload flow is now demonstrably useful. Best ML Usage remains a plausible angle, but a clean-dataset classifier with no field evidence and a broken advertised mode is not a strong winning case. The next investment should be a short reliability pass, independent household/phone evidence, and the final working video. More architecture or retraining would have lower return at this stage.
