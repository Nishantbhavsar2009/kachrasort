# PRD: KachraSort remaining review fixes

## 1. Problem
The reviews identify reliability, safety, reproducibility and claim-accuracy gaps in a household waste-guidance prototype. Many findings were fixed after REVIEW2; repeating those fixes would waste time. Current inspection still finds offline verification accepting assets from arbitrary cache versions and rapid-input paths capable of showing an obsolete prediction.

## 2. Goal
Finish the remaining locally actionable review work, preserving the existing model and static application. Make result/input association and offline readiness dependable, and make the supporting documentation auditable without claiming human testing or deployment of these changes.

## 3. Success Criteria
- Obsolete image loads and in-flight predictions cannot replace or log advice for the latest selected input.
- Offline-ready requires the applicable worker's complete shell/sample cache and the expected model/runtime cache, rather than a mixture of caches.
- Failed initial installation exposes recovery; failed updates preserve the previous working version. Retry affects only this application's registration.
- Cache activation leaves unrelated origin caches alone; big-asset cache hits are checked against expected size/version.
- Existing safety, abstention, Live, logging and mobile-layout regressions continue to pass.
- Every changed behavior has a regression test; all runnable project tests pass, with any execution-environment blocker stated precisely.
- README and a repository-local submission draft describe supported classes, manual checks, evaluation limitations and local-versus-deployed verification accurately.
- A compact manifest records actual existing model/split/sample identities. Unknown historical provenance remains explicitly unknown.
- CODEX_CHANGES.md records files, test results and skipped human work.

## 4. Users
Household users, hackathon judges inspecting the demo, and maintainers reproducing or auditing the model and tests.

## 5. Scope
In scope, ordered by expected score gain per hour:
1. Correct offline cache selection, readiness, failed-update/retry behavior and their tests (remaining REVIEW2 MUST FIX 2 acceptance gaps; top-three reliability recommendation).
2. Prevent stale advice during rapid image/camera transitions and test input/result association (original MUST FIX 5 and SHOULD FIX 3).
3. Tighten capability/evaluation wording and add complete notices for distributed third-party artifacts (SHOULD FIX 3–4).
4. Publish hashes, existing sample source IDs, verified environment versions and a reproducibility recipe that distinguishes recorded provenance from future pinned retrieval (both reviews' auditability recommendation).
5. Provide an unfilled household/phone evaluation recording template and explicit owner checklist; write CODEX_CHANGES.md.

Out of scope:
- Retraining, downloading datasets, replacing model weights or inventing evaluations.
- Recording/uploading video, user studies, independent disposal labels, language/clinician review, physical camera/phone or Safari claims.
- Deployment, git commit/push, Devpost registration/drafts/submission, paid services or credentials/configuration changes.

## 6. Existing System Check
- Static HTML/CSS/JavaScript with ONNX Runtime Web; no backend or build framework.
- public/app.js already has fixed Live toggling, universal safety details, noncategorical abstention, sample-log exclusion and a bounded worker wait.
- public/index.html already supplies upload keyboard access and tab/panel ARIA relationships; public/style.css wraps practice buttons.
- public/sw.js precaches shell/samples; the page caches large assets separately. Global caches.match and broad cleanup/retry operations leave version and isolation gaps.
- tests/sw.test.mjs covers four install/retention/activation scenarios. tests/smoke.mjs covers existing sample, camera, layout, offline and failure paths but not the remaining mixed-cache and rapid-input cases.
- README documents the preprocessing mismatch and aggregate-only export accuracy check; dataset revision is explicitly unpinned. No complete license notices or versioned evaluation manifest are present.
- Existing split index, predictions, parquet files and download metadata are available read-only outside the repository; no new data is needed.
- Parent NOTES.md records round-two and judge-pass fixes. Reviews are historical evidence and will not be rewritten as if independently re-reviewed.

## 7. Constraints
- Follow the supplied honesty, no-secret and never-register/submit rules.
- Preserve all existing model artifacts and reported metrics; no new performance/impact claim without evidence.
- Only this repository and temporary directories are writable. Parent SUBMISSION_PACKAGE.md, NOTES.md and sprint STATUS.md cannot be edited in this sandbox. Put the corrected submission draft in this repository and explicitly flag the parent copy for owner synchronization.
- Playwright is absent from project dependencies; an existing temporary installation/browser cache is available to attempt reuse. Local browser/server permission restrictions may block full E2E execution; a blocked test must never be reported as green.
- No extra application framework or runtime dependency is needed. Keep changes small and reviewable.

## 8. Proposed Approach
Extend the existing worker/page caching design with explicit version ownership and complete readiness verification. Add a generation identifier to image selection/inference so only the current input may publish advice. Extend existing tests using controlled stale-cache, failed-update and delayed-input scenarios. Use existing local artifacts for hashes and source IDs; verify license/source material against primary sources without downloading datasets. Preserve uncertainty where the historical dataset revision cannot be established.

## 9. Implementation Plan
1. Add failing regressions for cache-version isolation, sample completeness, failed-update retention, retry scope and outdated input completion.
2. Make the smallest app/worker changes to pass those regressions; bump the shell version for changed assets.
3. Run existing unit and browser suites locally; fix failures until green where execution is supported. Run syntax and Python parse checks without training.
4. Generate and verify an artifact manifest from existing data; add dependency-version documentation and appropriate third-party license texts/attributions.
5. Update README and the local submission draft, and add an unfilled human-evaluation template. Distinguish proposed video shots and owner checks from observed results.
6. Review the final diff, run the full applicable suite after the final behavior change, and write CODEX_CHANGES.md with exact results and remaining human/external steps.

## 10. Risks
- Worker updates span old and new clients; tests must prove fallback serves one coherent version and preserves a previous working cache.
- Cancellation must suppress obsolete results without leaving inference busy or breaking early sample taps.
- Local metadata may identify the dataset card revision but not the exact historical parquet export; do not conflate them.
- License notices must match the distributed runtime and attributed datasets, not an assumed latest version.
- This work remains local until the owner separately arranges deployment; no live-demo verification of new changes will be claimed.

## 11. Open Questions
No product choices are required beyond approval. Human evaluation, video and real-device results remain intentionally pending. Exact historical dataset revision will be marked unknown if evidence is insufficient.

## 12. Approval
Status: approved for implementation on 2 December 2026 by the owner’s orchestrator (Claude), as explicitly relayed in the user’s instruction. No further approval is required for this scoped local work. Commit, push, deployment, training and dataset downloads remain out of scope.
