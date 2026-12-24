import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createTokenizer, createRemap } from "../web/lib/tokenizer.js";
import { budgetFor, propose, spread, uniformKeyframes } from "../web/lib/moments.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const fixtures = read("./fixtures.json");
const file = process.env.TOKENIZER_JSON;

test("tokenizer and pruned-table remap give the same ids as Python", { skip: !(file && existsSync(file)) && "set TOKENIZER_JSON" }, () => {
  const json = JSON.parse(readFileSync(file, "utf8"));
  const tokenize = createTokenizer(json);
  const remap = createRemap(json, read("../web/models/vocab.json").kept);
  for (const t of fixtures.tokens) {
    assert.deepEqual(tokenize(t.text), t.ids, t.text);
    assert.deepEqual(remap(t.ids), t.rows, t.text);
  }
});

test("keyframes and moment proposals match Python", () => {
  for (const c of fixtures.proposals) {
    assert.deepEqual(uniformKeyframes(c.n, budgetFor(c.n, 4)), c.keys);
    const got = propose(spread(c.scores, c.keys, c.n), c.duration, c.alpha, c.radius);
    assert.equal(got.length, c.out.length);
    got.forEach((m, i) => {
      assert.equal(m.start, c.out[i][0]);
      assert.equal(m.end, c.out[i][1]);
      assert.ok(Math.abs(m.score - c.out[i][2]) < 1e-9);
    });
  }
});

test("the published index is consistent", () => {
  const index = read("../web/data/index.json");
  const total = index.videos.reduce((a, v) => a + v.count, 0);
  assert.equal(readFileSync(new URL("../web/data/index.bin", import.meta.url)).length, total * index.dim * 4);
  for (const v of index.videos) {
    assert.equal(uniformKeyframes(v.n, budgetFor(v.n, index.spacing)).length, v.count, v.id);
    for (const f of [`../web/videos/${v.id}.mp4`, `../web/data/thumbs/${v.id}.jpg`]) assert.ok(existsSync(new URL(f, import.meta.url)), f);
    assert.ok(v.author && v.license && v.page, v.id);
  }
});
