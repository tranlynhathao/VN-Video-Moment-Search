// Computes the text vectors of the sample sentences with the page's own worker and model, in a headless browser,
// so that a click on a sample needs no model download. Usage: node scripts/make_examples.mjs
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { serve } from "../tests/server.mjs";

// The first one is shown when the page opens. Each names a clear scene in a different video.
const SENTENCES = [
  "thác nước đổ trắng xóa",
  "đám đông băng qua ngã tư",
  "bàn tay nặn nồi đất sét",
  "tên lửa rời bệ phóng trong đêm",
  "voi con nằm nghỉ",
  "cá voi mẹ và con bơi, nhìn từ trên cao",
];
const web = new URL("../web/", import.meta.url);
const sha = (...parts) => parts.reduce((h, p) => h.update(p), createHash("sha256")).digest("hex");
const read = (path) => readFileSync(new URL(path, web));
const { template } = JSON.parse(read("data/index.json"));
const vocab = JSON.parse(read("models/vocab.json"));
const worker = read("lib/worker.js").toString();

const server = await serve();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(server.url);
  const vectors = await page.evaluate(async (sentences) => {
    const w = new Worker("./lib/worker.js", { type: "module" });
    let id = 0;
    const ask = (type, body = {}) =>
      new Promise((resolve, reject) => {
        const mine = ++id;
        w.addEventListener("message", function on({ data }) {
          if (data.type !== "done" || data.id !== mine) return;
          w.removeEventListener("message", on);
          data.error ? reject(new Error(data.error)) : resolve(data.result);
        });
        w.postMessage({ type, id: mine, ...body });
      });
    await ask("load");
    const out = [];
    for (const sentence of sentences) out.push(Array.from(new Uint8Array((await ask("text", { sentence })).buffer)));
    return out;
  }, SENTENCES.map((s) => template.replace("{}", s.toLowerCase())));
  const data = {
    command: "node scripts/make_examples.mjs",
    model: {
      repo: "onnx-community/siglip2-base-patch16-224-ONNX",
      revision: worker.match(/resolve\/([0-9a-f]{40})/)[1],
      text_sha256: sha(...Array.from({ length: vocab.parts }, (_, i) => read(`models/text.onnx.part${i}`))),
      vocab_sha256: sha(read("models/vocab.json")),
    },
    runtime: `${worker.match(/onnxruntime-web@[\d.]+/)[0]} (wasm)`,
    template,
    items: SENTENCES.map((sentence, i) => ({ sentence, sha256: sha(sentence), vector: Buffer.from(vectors[i]).toString("base64") })),
  };
  writeFileSync(new URL("data/examples.json", web), JSON.stringify(data, null, 1) + "\n");
  console.log(`wrote ${data.items.length} sample vectors`);
} finally {
  await browser.close();
  server.close();
}
