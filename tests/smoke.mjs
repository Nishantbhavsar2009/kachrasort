// Usage: node tests/smoke.mjs <base_url>   (needs: npm i playwright in a scratch dir, NODE_PATH set)
import { chromium } from "playwright";
const base = process.argv[2] || "http://localhost:8080/";
const b = await chromium.launch(); const p = await b.newPage(); const errs = [];
p.on("pageerror", (e) => errs.push(String(e))); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
await p.goto(base); await p.waitForFunction(() => document.getElementById("status").textContent.startsWith("Model ready"), null, { timeout: 60000 });
const samples = await (await p.request.get(base + "samples/index.json")).json(); let right = 0;
for (const s of samples) {
  await p.click(`#samples button[aria-label="Sample: ${s.cls}"] >> nth=${samples.filter(x=>x.cls===s.cls).indexOf(s)}`);
  await p.waitForFunction((n) => document.getElementById("itemname").textContent.length > 0, null);
  await p.waitForTimeout(400);
  const name = await p.textContent("#itemname"), bin = await p.textContent("#binname"), conf = await p.textContent("#conf");
  console.log(s.file.padEnd(16), "->", name, "|", bin, "|", conf.slice(0, 40)); if (name.toLowerCase().startsWith(s.cls.slice(0, 4))) right++;
}
console.log("loose name matches", right, "/", samples.length, "errors:", errs);
await p.screenshot({ path: "/tmp/kachra_scan.png", fullPage: true }); await b.close();
