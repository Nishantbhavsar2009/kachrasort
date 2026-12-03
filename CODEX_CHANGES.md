# KachraSort — round-4 fixes

Recorded 3 December 2026. Local implementation pass for MUST FIX **#2, #3 and #4** in `../REVIEW4.md`, with `../NOTES.md` and the root `CLAUDE.md`/`AGENTS.md` read first. The owner explicitly pre-approved implementation and overwriting this file. This report replaces the earlier report; historical browser/deployment results in other documents are not results of this pass.

## Changes made and why

### #2 — stalled binary downloads recover through Retry

- Added a **30,000 ms inactivity limit** to the model/WASM response wait and each streamed body read. A streamed download may take longer overall as long as another chunk arrives within the limit.
- Timeout aborts the attempt and cancels a pending reader without waiting for cancellation to settle. Both files in a model-load attempt share cancellation, so a failed binary cannot leave its sibling running indefinitely.
- Explicit promise settlement guards handle even mocked fetch/read operations that ignore abort: their late resolution cannot update progress, write stale data to the cache or initialise another inference session.
- Failure hides progress, exposes **Retry download**, and releases `loading`. Retry starts a fresh attempt and reuses completed, correctly sized cached files. No working cache is cleared by the timeout.
- Applied the same cancellation to binary-cache recovery when an inference session already exists. Its failed offline verification exposes **Retry offline setup** while preserving the session.
- Reset byte progress for each model-load attempt. Existing queued-input behavior is retained.
- If streaming is unavailable, the `arrayBuffer()` read has a 30-second bound because intermediate progress cannot be observed. Browser timers require the page to be executing; this is not a guarantee of wall-clock UI updates in a suspended tab.

### #3 — primary offline wording is conditional

- The initial progress explanation and first README explanation now state that downloads support on-device inference and offline use requires the **offline-ready indicator and retained browser storage**.
- Removed the unsupported 19 MB encoded-transfer figure and permanently one-time-download wording from README/app copy.
- The architecture description instead records the measured binary file total: **31,698,220 bytes, about 31.7 MB uncompressed**. This is not a network-transfer measurement.
- A cache-write-failure regression confirms online inference can succeed while offline readiness remains incomplete and Retry remains available.

### #4 — runtime notices accompany the shipped files

- Checked the exact **onnxruntime-web 1.31.1** package identity against the existing tarball integrity and independently served npm file metadata. All three runtime file hashes match.
- Inspected version-pinned upstream WebAssembly build/dependency definitions and the bundled JavaScript's Google helper notices.
- Added `LICENSE`, `Apache-2.0.txt`, full upstream `ThirdPartyNotices.txt` and an authored `NOTICE.txt` under `public/vendor/ort/`.
- Preserved the **complete release-wide upstream notice superset**, including native dependency/build-support notices. This avoids removing potentially applicable notices based on an incomplete link-map inference. It does not claim that optional native-platform components are in the browser binary or that a minimal SBOM was reconstructed.
- Linked all four documents from Rules & about and included them in the offline shell.
- Recorded source URLs, hashes, applicability and evidence limits in `docs/runtime-notice-audit.json`; retained the upstream dependency archive list in `docs/runtime-build-deps-1.31.1.txt`.
- Updated the prior attribution document and manifest's obsolete unresolved-runtime-notice statement. No Python ONNX Runtime 1.32.0 notices were substituted.
- Direct GitHub release resources returned 404 during inspection. The version-pinned jsDelivr GitHub mirror supplied the exact v1.31.1 upstream texts. Registry metadata supplied no source `gitHead`; no unavailable immutable build commit is claimed. Image/dataset/weight provenance limits remain explicitly separate.

### Cache version

`public/sw.js` shell version is now **kachrasort-v15** (previously v14). All four runtime notice files are in CORE. `kachrasort-big-1` is unchanged because neither binary changed. Worker tests were updated for v15 and verify failed notice installation/repair preserves prior working state.

## Files touched

- Application: `public/app.js`, `public/index.html`, `public/sw.js`.
- Runtime notice additions: `public/vendor/ort/LICENSE`, `public/vendor/ort/Apache-2.0.txt`, `public/vendor/ort/ThirdPartyNotices.txt`, `public/vendor/ort/NOTICE.txt`.
- Regression suites: `tests/app.test.mjs`, `tests/static.test.mjs`, `tests/sw.test.mjs`, new `tests/runtime-notices.test.mjs`.
- Documentation/evidence: `README.md`, `docs/THIRD_PARTY_NOTICES.md`, `docs/artifact_manifest.json`, new `docs/runtime-notice-audit.json`, new `docs/runtime-build-deps-1.31.1.txt`, this `CODEX_CHANGES.md`.

## Verification

- Baseline: `node --test tests/*.test.mjs` — **78 passed**.
- New timeout/claim regressions were run against the original implementation first: **5 failed**, exposing the hidden-Retry stall, missing cancellation and unconditional offline wording. Implemented the fixes and reran the full suite through green.
- Final: `node --test tests/*.test.mjs` — **91 passed, 0 failed, 0 skipped**.
- Added regressions cover a stalled response, a stream stalled after its first chunk, a stalled fallback body read, successful Retry after connectivity returns, late completions, sibling cancellation, completed-cache retention, a progressing 60-second stream, cache-write failures, stalled repair with an existing session, primary copy, notice identity/distribution and failed notice install/repair retention.
- Read-only code review found no blocking issues. Its suggested existing-session repair regression was added and passes.
- `git diff --check` passes.
- Model SHA-256 remains **61faf9fa9333bb28ed87189adf5cb275261f79acfef2d68a20cb05285c8e1952**. The three existing runtime files retain their original hashes; the notice tests pin them. No model, model card, sample, rule mapping or training file changed. No retraining or new ML evaluation was performed.

## Browser verification limits

Tried the existing local browser suite without installing dependencies:

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory public
PLAYWRIGHT_MODULE=/private/tmp/pw/node_modules/playwright/index.mjs node tests/smoke.mjs http://127.0.0.1:8080/
```

The server was blocked at socket bind with `PermissionError: [Errno 1] Operation not permitted`. Chromium failed before navigation with `bootstrap_check_in ... Permission denied (1100)`. Therefore **no browser smoke tests completed in this pass**. The Node VM/static regressions do not establish physical-phone/Safari behavior, real download timings, household accuracy or 80% application coverage. No fresh live-site verification is claimed.

## Scope and next step

Changes are local only. **No commit, push, deployment, registration, terms acceptance, draft submission or final submission occurred.** No credentials were changed and no secrets were added. MUST FIX #1 (owner's public video) is outside this requested pass and remains pending.

Next recommended step: review this diff and run the existing browser suite in an environment that permits localhost and Chromium. On a real target browser, stall the binary response and then its body separately, confirm Retry, restore connectivity, and check offline-ready before an offline reload. Any eventual publication remains an owner action.
