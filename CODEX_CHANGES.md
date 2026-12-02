# KachraSort local review fixes — 2 December 2026

Implemented the approved `docs/PRD_REVIEW_REMAINDER.md` for arbiter-hacks-v1. All persistent changes are inside this repository. No training, dataset download, model replacement, commit, push, deployment, registration, external draft saving or submission was performed.

## Changes made and why

- **Offline cache ownership:** page readiness asks the applicable worker for its cache identities and requires its complete shell, cached sample manifest, every listed sample, and the expected model/runtime cache. Assets from older or unrelated caches cannot fill gaps. Controller changes and overlapping checks cannot publish obsolete readiness.
- **Worker isolation:** shell version is now `kachrasort-v12`. Fetches use that worker's own shell and the expected big-cache version. Activation removes only older numbered KachraSort shell caches, preserving unrelated caches and large-asset versions potentially needed by older clients.
- **Validated recovery:** initial installation failures expose Retry, including workers already redundant when observed. A failed update preserves the previous shell. Retry targets only this application's registration and retains its controller. It can refill missing/truncated binaries even with an already loaded inference session, and request a shell repair. Shell repair checks the server's worker version, stages all downloads before writes, and preserves surviving files on failed downloads. Invalid/empty sample manifests fail installation or repair.
- **Input/result association:** each image or camera selection invalidates older work immediately. Delayed image loads, image errors, inference results/errors and camera permission responses cannot replace the latest selection's advice. Superseded queued inputs are discarded and obsolete advice cannot be logged. Late camera streams are stopped.
- **Claims and evidence:** README, page descriptions and the local submission draft distinguish supported model classes from manual sanitary/special-care checks; dataset evaluations from unmeasured household accuracy; and local work from deployed behavior. Existing metrics, model, samples and runtime files are preserved.
- **Auditability:** added a manifest of existing artifact hashes, sample source IDs and currently verified dependency versions; a future reproduction recipe with explicit historical-provenance limits; confirmed license texts and attribution; and an unfilled household/device evaluation template.

## Files touched

- Application: `public/app.js`, `public/sw.js`, `public/index.html`.
- Tests: new `tests/app.test.mjs`; expanded `tests/sw.test.mjs` and `tests/smoke.mjs`. Smoke supports `PLAYWRIGHT_MODULE` to reuse an existing installation without adding an application dependency.
- Documentation: `README.md`, approval status in `docs/PRD_REVIEW_REMAINDER.md`, new `docs/artifact_manifest.json`, `docs/THIRD_PARTY_NOTICES.md`, `docs/SUBMISSION_DRAFT.md`, `docs/HUMAN_EVALUATION_TEMPLATE.md`, and this report.
- License texts: `docs/licenses/ONNX-Runtime-MIT.txt`, `Apache-2.0.txt`, `dataset-MIT.txt`, `torchvision-BSD-3-Clause.txt`.

## Tests and results

Final dependency-free suite, Node **v26.8.2**:

```sh
node --test --experimental-test-coverage tests/app.test.mjs tests/sw.test.mjs
```

**72 passed, 0 failed, 0 skipped, 0 cancelled**: 35 app tests and 37 worker tests. Tests exercise the actual application/worker source in Node VM contexts with controlled DOM, inference, image, camera, registration and cache doubles. They are not real-browser inference or device tests. Targeted regressions were observed failing against the prior implementation before their fixes, including cache isolation, stale input, ready-session recovery and malformed manifest cases.

| Check | Result |
|---|---|
| App regressions | **35/35 PASS**: named-cache completeness, old-controller fallback, exact-size assets, stale loads/errors/inference, queued latest selection, camera transitions, log guards, failed installation/retry UI, scoped retries, cache repair, concurrent readiness checks. |
| Worker regressions | **37/37 PASS**: complete installation, cached-manifest consistency, partial-install failure, failed-update retention, cache isolation, binary validation/fallback, metadata protocol, same-version staged repair, invalid sample manifests. |
| JavaScript syntax | **PASS**: `node --check` for app, worker and all three test files. |
| Python syntax | **PASS**: `ast.parse` for all six `training/*.py` scripts using system Python 3.15.2; no training/download/evaluation scripts executed. |
| Public JSON | **PASS**: all `public/**/*.json` parse. |
| Artifact identity | **PASS**: all 14 artifact entries and 20 sample entries match the manifest's byte sizes and SHA-256 values. The shipped ONNX remains `61faf9fa9333bb28ed87189adf5cb275261f79acfef2d68a20cb05285c8e1952`. |
| Existing sample/split audit | **PASS**: all 20 sample JPEGs reproduced byte-identically in memory from existing cached data and seeded selection; split counts 13,679 / 3,023 / 3,060; no saved dHash group crosses splits; saved test indices match the split. This is not proof of semantic independence or a new accuracy evaluation. |
| Runtime attribution | **PASS**: three vendored runtime files byte-match the existing official npm 1.31.1 tarball; current local Python/package versions recorded. Exact transitive-notice limitation below. |
| Patch whitespace | **PASS**: `git diff --check`. |

**Coverage limitation:** Node's experimental coverage command printed an empty source-file table and an aggregate 100%. These VM tests did not produce usable application coverage instrumentation; that number is not a coverage result. An 80% application coverage target has **not** been established.

## Browser suite — blocked, not green

Attempted the full supplied suite, including the new delayed-inference selection regression, by reusing the existing Playwright installation:

```sh
PLAYWRIGHT_MODULE=/tmp/pw/node_modules/playwright/index.mjs node tests/smoke.mjs http://127.0.0.1:8080/
```

It exits **1 before test execution**. Chromium aborts at `base/apple/mach_port_rendezvous_mac.cc:159`: `bootstrap_check_in ... Permission denied (1100)`. Separately, `python3 -m http.server 8080 --bind 127.0.0.1 --directory public` exits **1**, with `PermissionError: [Errno 1] Operation not permitted` at socket bind. No dependencies or browsers were installed. No approval escalation or deployment was attempted to bypass these restrictions.

The full project suite therefore cannot honestly be called all-green in this environment. Real browser sample inference, Live/fake-camera behavior, offline reload, first-visit request counts, mobile layout and the added browser race regression remain unverified for this revision. Historical smoke/live observations in reviews do not substitute for this run.

## Skipped items and reasons

- **Exact ONNX Runtime Web 1.31.1 transitive notices:** the existing npm tarball contains neither LICENSE nor ThirdPartyNotices. Exact-tag upstream retrieval could not be verified here. Complete confirmed MIT/Apache/BSD texts and embedded attribution are retained; the installed Python runtime's different-version notices were not presented as the Web release's notices. Resolve the remaining inventory before publication; see `docs/THIRD_PARTY_NOTICES.md`.
- **Historical converted-parquet revision / training lockfile:** unavailable from existing evidence. The manifest records hashes and the known dataset-card revision separately, with unknown historical export revision explicitly null. No invented pin or bit-exact retraining claim.
- **Household evaluation, independent disposal labels, real camera/phone/Safari checks, language review, timing and waste-reduction evidence:** require actual owner-run observation; template deliberately unfilled. No participants or measurements fabricated.
- **Parent `SUBMISSION_PACKAGE.md`, `NOTES.md`, sprint `STATUS.md`:** outside the authorized writable folder. Corrected submission copy is `docs/SUBMISSION_DRAFT.md`; parent synchronization remains owner work. Historical reviews were preserved.
- **Video, deployment and external submission:** explicitly outside scope. No live verification of these changes, video recording/upload, Devpost interaction, commit or push.

## Risks and next recommended step

Cache version and size checks are not cryptographic content validation. Shell repair assumes the host serves assets consistently for a worker version; future shell changes must bump that version and binary changes must bump BIG. Browser storage can still be evicted or unavailable. Dataset accuracy is not household handling accuracy; unsupported items can remain confidently misclassified despite the manual warning.

Run `node tests/app.test.mjs`, `node tests/sw.test.mjs` and the full browser suite in an environment that permits Chromium and a localhost server. Then record actual device/household checks in the template, resolve exact-release runtime notices, synchronize the parent draft, and arrange deployment/video separately. Those steps require new evidence; they are not completed here.
