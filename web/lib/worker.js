// Runs the two SigLIP 2 towers off the main thread. Everything stays on the viewer's machine.
import * as ort from "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.wasm.min.mjs";
import { createTokenizer, createRemap } from "./tokenizer.js";
import { normalise } from "./moments.js";

ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/";
ort.env.logLevel = "error";
const HUB = "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/dedd1e35000301332db9d8d769b3c0f9d5af72ad/";
const SIZE = 224;
let text, vision, tokenize, remap;

async function bytes(url, label) {
  const cache = await caches.open("moment-models-v1").catch(() => null);
  let res = await cache?.match(url);
  if (!res) {
    res = await fetch(url);
    if (!res.ok) throw new Error(`Could not download ${label} (status ${res.status}).`);
    await cache?.put(url, res.clone()).catch(() => {});
  }
  const chunks = [];
  let got = 0;
  for (const reader = res.body.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    postMessage({ type: "progress", label, mb: Math.round(got / 1e6) });
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

async function loadText() {
  const base = new URL("../models/", import.meta.url).href;
  const info = JSON.parse(new TextDecoder().decode(await bytes(base + "vocab.json", "the word table")));
  const json = JSON.parse(new TextDecoder().decode(await bytes(HUB + "tokenizer.json", "the tokenizer")));
  tokenize = createTokenizer(json);
  remap = createRemap(json, info.kept);
  const parts = [];
  for (let i = 0; i < info.parts; i++) parts.push(await bytes(`${base}text.onnx.part${i}`, `the text model, part ${i + 1} of ${info.parts}`));
  const model = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  parts.reduce((at, p) => (model.set(p, at), at + p.length), 0);
  text = await ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
}

const handlers = {
  async load() {
    await loadText();
  },
  async text({ sentence }) {
    const ids = BigInt64Array.from(remap(tokenize(sentence)), BigInt);
    const out = await text.run({ input_ids: new ort.Tensor("int64", ids, [1, ids.length]) });
    return normalise(out.pooler_output.data);
  },
  async image({ rgba }) {
    vision ??= await ort.InferenceSession.create(await bytes(HUB + "onnx/vision_model_quantized.onnx", "the image model"), { executionProviders: ["wasm"] });
    const x = new Float32Array(3 * SIZE * SIZE);
    for (let p = 0; p < SIZE * SIZE; p++) for (let c = 0; c < 3; c++) x[c * SIZE * SIZE + p] = rgba[p * 4 + c] / 127.5 - 1;
    const out = await vision.run({ pixel_values: new ort.Tensor("float32", x, [1, 3, SIZE, SIZE]) });
    return normalise(out.pooler_output.data);
  },
};

let queue = Promise.resolve();
onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      postMessage({ type: "done", id: data.id, result: await handlers[data.type](data) });
    } catch (error) {
      postMessage({ type: "done", id: data.id, error: String(error.message ?? error) });
    }
  });
};
