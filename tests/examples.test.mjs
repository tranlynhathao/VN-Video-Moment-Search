// The stored sample vectors belong to the model and index in this tree.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../web/${path}`, import.meta.url));
const sha = (...parts) => parts.reduce((h, p) => h.update(p), createHash("sha256")).digest("hex");

test("sample vectors match the sentences, the model files and the index template", () => {
  const data = JSON.parse(read("data/examples.json"));
  const vocab = JSON.parse(read("models/vocab.json"));
  const index = JSON.parse(read("data/index.json"));
  assert.equal(data.model.text_sha256, sha(...Array.from({ length: vocab.parts }, (_, i) => read(`models/text.onnx.part${i}`))));
  assert.equal(data.model.vocab_sha256, sha(read("models/vocab.json")));
  assert.ok(read("lib/worker.js").toString().includes(data.model.revision));
  assert.equal(data.template, index.template);
  assert.equal(data.items.length, 7);
  for (const item of data.items) {
    assert.equal(item.sha256, sha(item.sentence), item.sentence);
    const bytes = Buffer.from(item.vector, "base64");
    assert.equal(bytes.length, index.dim * 4);
    const v = Array.from({ length: index.dim }, (_, i) => bytes.readFloatLE(i * 4));
    assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-4, item.sentence);
  }
});
