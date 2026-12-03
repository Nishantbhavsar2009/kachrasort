# Third-party artifacts and attribution

Recorded 2 December 2026; runtime distribution notices checked and supplemented 3 December 2026. These notices cover the identified distributed artifacts and distinguish unresolved provenance. They do not establish rights to every upstream image or certify license compliance.

## ONNX Runtime Web 1.31.1

Distributed files: `public/vendor/ort/ort.min.js`, `ort-wasm-simd-threaded.mjs`, and `ort-wasm-simd-threaded.wasm`. All three byte-match the **existing** npm `onnxruntime-web@1.31.1` tarball; its SHA-512 integrity and their SHA-256 hashes are in [artifact_manifest.json](artifact_manifest.json). The JS banner and package metadata identify the version and MIT license.

Copyright (c) Microsoft Corporation. All rights reserved. The complete [Microsoft MIT license](../public/vendor/ort/LICENSE) now accompanies the runtime and matches the [version-pinned upstream v1.31.1 license via its CDN mirror](https://cdn.jsdelivr.net/gh/microsoft/onnxruntime@v1.31.1/LICENSE). It is also byte-identical to the previously retained [MIT license text](licenses/ONNX-Runtime-MIT.txt).

The JS bundle additionally preserves notices for **Copyright 2019, 2020 and 2021 Google LLC. All Rights Reserved.** Licensed under Apache License 2.0. Complete [Apache-2.0 text beside the runtime](../public/vendor/ort/Apache-2.0.txt), identical to the existing [documentation copy](licenses/Apache-2.0.txt); [official license](https://www.apache.org/licenses/LICENSE-2.0). Original embedded notices remain in the distributed bundle. The exact npm source map's complete source-path list identifies six Google-derived `3rd-party` WebGPU helper files. They are distributed in `ort.min.js` even though this app requests the WASM provider, so their attribution is retained.

**Exact-release runtime notice check completed:** the full, unabridged upstream [v1.31.1 ThirdPartyNotices](https://cdn.jsdelivr.net/gh/microsoft/onnxruntime@v1.31.1/ThirdPartyNotices.txt) is now [distributed beside the runtime](../public/vendor/ort/ThirdPartyNotices.txt), with a [distribution/source explanation](../public/vendor/ort/NOTICE.txt). The exact npm registry integrity matches the original manifest, and independently served npm file metadata matches all three distributed runtime sizes and SHA-256 hashes. The npm file inventory contains no license/notice file or build commit, so the upstream release texts supplement that package rather than being described as tarball contents. The separately installed Python ONNX Runtime 1.32.0 notices were not used as a substitute.

The release's WebAssembly CMake target explicitly links protobuf, ONNX, ONNX Runtime common/FlatBuffers/graph/framework/session/MLAS, and re2; the external dependency setup also identifies Abseil, Eigen and other dependencies. XNNPACK and platform-specific providers are conditional. The retained release-wide file includes native dependency and build-support notices such as protobuf (BSD), ONNX/FlatBuffers/Abseil/re2 (their included terms), Eigen (MPL-2.0), Microsoft GSL/SafeInt/emsdk (MIT), plus optional/native-platform dependencies. **The complete upstream superset is retained deliberately; inclusion of MKL, CUDA, CoreML or another notice does not assert that component is in the browser binary.** This closes the missing release-notice distribution gap without pretending to have reconstructed a minimal linker SBOM.

See [runtime-notice-audit.json](runtime-notice-audit.json) for source URLs, file sizes, hashes, source inspection and limits; [runtime-build-deps-1.31.1.txt](runtime-build-deps-1.31.1.txt) preserves the upstream version-pinned dependency archive list. Direct GitHub resources returned 404 during this check; the version-pinned jsDelivr GitHub mirror supplied the upstream texts. No unavailable immutable build commit is invented. The four notice/license files ship under `public/vendor/ort/` and are included in the offline app shell; keep them alongside the three runtime artifacts when redistributing.

## Waste images and trained model

Source: [omasteam/waste-garbage-management-dataset](https://huggingface.co/datasets/omasteam/waste-garbage-management-dataset). Attribution requested by its dataset card: **Suman Kunwar / D.Waste.app**, associated with “Managing Household Waste Through Transfer Learning” and [Deep Waste](https://play.google.com/store/apps/details?id=com.hai.deep_waste&hl=en).

The [dataset card](https://huggingface.co/datasets/omasteam/waste-garbage-management-dataset/raw/main/README.md) declares **MIT**. Complete [MIT terms and preserved attribution](licenses/dataset-MIT.txt). The card supplies no separate copyright year/notice; none is invented here. This is the distributor's declared license, not an independent audit of original image rights.

Twenty derivative images are bundled in `public/samples`: RGB images squashed to 240×240 with bilinear resizing and re-encoded as JPEG quality 85. The manifest identifies every sample by cache row and source ID, and verifies byte-identical reproduction using the existing `training/04_samples.py` procedure. Raw parquet data and the 240-pixel image cache are not distributed in this repository. `public/model/kachrasort.onnx` is a fine-tuned model derived from that data and the pretrained checkpoint described below. Exact historical parquet revision is **unknown**; hashes identify the available files, not the historic download revision.

## torchvision architecture and pretrained checkpoint

Training uses torchvision 0.25.0 MobileNetV3-Large and `MobileNet_V3_Large_Weights.IMAGENET1K_V2`. Copyright (c) Soumith Chintala 2016. All rights reserved. Complete [BSD 3-Clause text](licenses/torchvision-BSD-3-Clause.txt), copied from the installed 0.25.0 package and checked against its [official tagged license](https://raw.githubusercontent.com/pytorch/vision/v0.25.0/LICENSE).

The existing checkpoint filename, full hash and official download URL are in the manifest. The original checkpoint is not redistributed here. The torchvision software license does not itself establish rights to every ImageNet source image; historical pretraining-data provenance and any separate weight-use restrictions have not been independently audited. [Official model source](https://github.com/pytorch/vision/blob/v0.25.0/torchvision/models/mobilenetv3.py).

## External evaluation source (not redistributed)

[dmedhi/garbage-image-classification-detection](https://huggingface.co/datasets/dmedhi/garbage-image-classification-detection), declared **CC BY 4.0** by its dataset card; credited there to the Roboflow garbage-classifier source. [Complete CC BY 4.0 legal text](https://creativecommons.org/licenses/by/4.0/legalcode.txt). Its validation data was used only for the recorded external check in `docs/external_check.json`, not for training or tuning. No external-dataset images are bundled in this repository; no claim of upstream source independence is made. The available validation parquet hash is recorded; historical export revision is unknown.

PyTorch, NumPy, Pillow, PyArrow, scikit-learn, ONNX and ONNX Runtime Python are local training/evaluation tools, not shipped as browser dependencies. Their currently installed versions are recorded in the manifest; this is not a historical training lockfile. No third-party author endorses this project.
