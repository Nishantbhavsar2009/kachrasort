import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

test("exact runtime release and every distributed license/notice stay pinned together", async () => {
  const audit = JSON.parse(await read("docs/runtime-notice-audit.json"));
  assert.equal(audit.version, "1.31.1");
  assert.equal(audit.distribution_policy, "Preserve the full upstream release notice superset.");
  assert.equal(audit.runtime_files.length, 3);
  assert.equal(audit.notice_files.length, 4);
  for (const file of [...audit.runtime_files, ...audit.notice_files]) {
    const bytes = await read(file.path);
    assert.equal(bytes.byteLength, file.bytes, file.path + " byte count");
    assert.equal(sha256(bytes), file.sha256, file.path + " hash");
    assert.ok(file.source_url.startsWith("https://") || (file.source_kind === "locally_authored" && file.source_url === "local:" + file.path), file.path + " source");
  }
  assert.match(audit.package.integrity, /^sha512-/);
  assert.equal(audit.package.integrity, "sha512-5GeH+bWQ+HxM10z7erGlsWqryrwMbSvm/1tkIsKTT48g0fI19VXVVC435t4t7VsPdSQeS7NmuZPXrQ73k82URw==");
});

test("release-wide notices and bundled Google notices accompany the static runtime", async () => {
  const notices = (await read("public/vendor/ort/ThirdPartyNotices.txt")).toString();
  for (const component of ["protocolbuffers/protobuf", "Eigen", "Microsoft GSL", "google/re2", "google/flatbuffers", "abseil-cpp", "dcleblanc/SafeInt", "emsdk"]) {
    assert.ok(notices.includes(component), component);
  }
  assert.match((await read("public/vendor/ort/LICENSE")).toString(), /Copyright \(c\) Microsoft Corporation/);
  assert.match((await read("public/vendor/ort/Apache-2.0.txt")).toString(), /Version 2\.0, January 2004/);
  const js = (await read("public/vendor/ort/ort.min.js")).toString();
  for (const year of [2019, 2020, 2021]) assert.ok(js.includes("Copyright " + year + " Google LLC"));
  const notice = (await read("public/vendor/ort/NOTICE.txt")).toString();
  assert.match(notice, /conservative release-wide superset/);
  assert.match(notice, /Python ONNX Runtime 1\.32\.0 were used as a replacement/);
});

test("runtime notices are linked from the visible app and retained for offline distribution", async () => {
  const html = (await read("public/index.html")).toString();
  assert.match(html, /href=["']vendor\/ort\/NOTICE\.txt["']/);
  const sw = (await read("public/sw.js")).toString();
  for (const file of ["LICENSE", "Apache-2.0.txt", "ThirdPartyNotices.txt", "NOTICE.txt"]) {
    assert.ok(sw.includes('"vendor/ort/' + file + '"'), file + " must be in the shell cache");
  }
});
