# Household photo and device evaluation — unfilled template

**Status: not run.** This file contains a proposed protocol and blank records only. No participant, household photo, phone/browser measurement, independent handling label or waste-reduction result is recorded here. Automated sample tests and fake-camera tests are separate evidence.

## Protocol to complete before testing

- Evaluation date/time and evaluator: __________
- App URL and deployed/local revision; model SHA-256 (compare manifest): __________
- Device, OS, browser/version: __________
- Model temperature/threshold; network and cache state: __________
- Photo consent/storage/deletion plan; avoid faces and identifying details: __________
- Independent labeler and evidence for handling routes (local collection guidance/date): __________

Choose 20–30 real household items before looking at predictions. Include supported materials, clutter, poor light, multiple items, sanitary items, a medicine strip, a bulb and an electronic item. Avoid touching hazardous waste. Have the independent labeler record the item identity and appropriate local handling route **before** the app is used. Keep these photos out of tuning; if they influence a later change, disclose that and collect a fresh evaluation set.

Record every prediction including confident mistakes and failures. An abstention or checklist is not automatically a correct disposal answer. Measure cold load, warm inference and any network/cache preparation separately; do not turn one selected run into a general speed claim.

| ID | Actual item / supported? | Scene / light | Independent route + source | App class / confidence | Stream, checklist or abstain | Safety check shown? | Label agreement / reason | Warm latency ms / timing method | Error / notes |
|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | |

## Device flow checks

Record pass/fail and observed behavior for each device; leave unchecked until actually run.

| Device + browser/version | Local/deployed revision | Cold load / network | Upload | Camera + frame | Live on/off | Rapid sample/upload/camera switch | Offline-ready → airplane mode → reload + inference | Failure/retry | Notes |
|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | |

## Results to fill only after testing

- Total images; supported / unsupported counts: __________
- Dataset-class accuracy among independently class-labelled supported photos (correct / total): __________
- Abstentions; checklist outcomes; confident wrong classifications: __________
- Handling-route agreements / disagreements; independent label method: __________
- Unsupported items confidently assigned a material class: __________
- Latency median/range, sample count, device and measurement method: __________
- Failed cases and limitations, including any missing classes or ambiguous labels: __________

Report denominators and raw rows. Do not call agreement with the app's own mapping independent ground truth. Do not infer waste reduction, safer disposal or population accuracy from this convenience sample.

## Optional future impact pilot — not conducted

A separately consented hostel/housing-society pilot could compare contamination mass / total audited bin mass before and during use using the same audit method, while recording changes in collection and participation. It requires an agreed protocol, actual weighed audits and attention to confounders. The local practice log alone cannot measure diversion or causal impact.
