// Static accessibility / offline-shell checks that need no browser.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const pub = (p) => new URL("../public/" + p, import.meta.url);
const html = fs.readFileSync(pub("index.html"), "utf8");
const rules = JSON.parse(fs.readFileSync(pub("rules.json"), "utf8"));
const sw = fs.readFileSync(pub("sw.js"), "utf8");

// WCAG 2.x relative luminance and contrast ratio.
function lum(hex) {
  const [r, g, b] = hex.replace("#", "").match(/../g).map((x) => parseInt(x, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test("white result-card text meets 4.5:1 on every stream colour and the 'Not sure' grey", () => {
  for (const [k, s] of Object.entries(rules.streams)) assert.ok(contrast("#ffffff", s.colour) >= 4.5, `${k} ${s.colour} ${contrast("#ffffff", s.colour).toFixed(2)}`);
  assert.ok(contrast("#ffffff", "#455a64") >= 4.5);
  assert.doesNotMatch(html, /\.binsub\{[^}]*opacity/, "translucent sub-line drops below 4.5:1 on the dry-waste blue");
});

test("tabs sit inside a navigation landmark instead of replacing it", () => {
  assert.doesNotMatch(html, /<nav[^>]*role="tablist"/);
  assert.match(html, /<nav aria-label="Sections"><div role="tablist"/);
});

test("no render-blocking stylesheet request; styles are inline", () => {
  assert.doesNotMatch(html, /<link[^>]+rel="stylesheet"/);
  assert.match(html, /<style>[\s\S]*\[hidden\]\{display:none!important\}[\s\S]*<\/style>/);
});

test("every file the service worker precaches exists in public/", () => {
  const core = JSON.parse(sw.match(/const CORE = (\[[^\]]+\]);/)[1]);
  for (const p of core) if (p !== "./") assert.ok(fs.existsSync(pub(p)), "missing precached file " + p);
});

test("primary offline copy requires readiness and retained storage without an unmeasured transfer claim", () => {
  const readme = fs.readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const app = fs.readFileSync(pub("app.js"), "utf8");
  assert.match(readme.split("## Honest results")[0], /offline use is available after the offline-ready indicator, while browser storage is retained/i);
  for (const copy of [readme, app]) assert.doesNotMatch(copy, /first visit only|then (?:the app |it )?works offline|about 19 MB|19 MB over the wire/i);
});

test("model card discloses the one-time test-set reuse for the v2 release decision", () => {
  const app = fs.readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  assert.doesNotMatch(app, /not used for training or model selection/);
  assert.match(app, /v2 experiment used these test images once/);
  assert.match(app, /MODEL_V2_EXPERIMENT\.md/);
  assert.doesNotMatch(fs.readFileSync(new URL("../docs/MODEL_V2_EXPERIMENT.md", import.meta.url), "utf8"), /never used for training, selection or calibration/);
});
