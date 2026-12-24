// The page in a real browser. The first two tests need no model and run in CI. LIVE=1 adds the comparison with
// the real model, which downloads it from the page and from Hugging Face.
import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import { chromium } from "playwright";
import { serve } from "../server.mjs";

let server, browser;
before(async () => {
  server = await serve();
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.close();
});

async function fresh() {
  const context = await browser.newContext();
  const requests = [];
  context.on("request", (r) => requests.push(r.url()));
  const page = await context.newPage();
  const workers = [];
  const errors = [];
  page.on("worker", (w) => workers.push(w.url()));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(server.url);
  await page.locator("#results li").first().waitFor();
  return { context, page, requests, workers, errors };
}

const external = (url) => !url.startsWith(server.url) && !url.startsWith("blob:") && !url.startsWith("data:");
const assertNoModel = ({ requests, workers }) => {
  assert.deepEqual(requests.filter((u) => external(u) || u.includes("/models/")), []);
  assert.deepEqual(workers, []);
};

test("the page opens on a finished search, paused at the start of the best moment", async () => {
  const session = await fresh();
  const { page } = session;
  assert.equal(await page.inputValue("#q"), "thác nước đổ trắng xóa");
  assert.equal(await page.locator("#results li").count(), 8);
  const start = await page.locator("#results li").first().evaluate((li) => li.hit.start);
  await page.waitForFunction((t) => Math.abs(document.getElementById("player").currentTime - t) < 0.5, start);
  assert.equal(await page.evaluate(() => document.getElementById("player").paused), true);
  assertNoModel(session);
  assert.deepEqual(session.errors, []);
  await session.context.close();
});

test("every sample gives results without any model request", async () => {
  const session = await fresh();
  const { page } = session;
  const buttons = page.locator("#examples button");
  assert.equal(await buttons.count(), 6);
  for (let i = 0; i < 6; i++) {
    await page.evaluate(() => (document.getElementById("status").textContent = ""));
    await buttons.nth(i).click();
    await page.waitForFunction(() => document.getElementById("status").textContent.includes("Câu mẫu đã tính sẵn"));
    assert.equal(await page.locator("#results li").count(), 8);
  }
  assertNoModel(session);
  assert.deepEqual(session.errors, []);
  await session.context.close();
});

test("a sample changed by one letter goes to the model", async () => {
  const session = await fresh();
  const { context, page } = session;
  await context.route("**/models/**", (route) => route.abort());
  await context.route(/huggingface\.co/, (route) => route.abort());
  const wanted = context.waitForEvent("request", (r) => r.url().includes("/models/") || r.url().includes("jsdelivr"));
  await page.fill("#q", "thác nước đổ trắng xóá");
  await page.click("#go");
  await wanted;
  assert.equal(session.workers.length, 1);
  await context.close();
});

test("stored vectors rank exactly as the live model does", { skip: !process.env.LIVE, timeout: 900_000 }, async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const sizes = [];
  context.on("requestfinished", async (r) => {
    if (r.url().includes("/models/") || external(r.url())) sizes.push([r.url().split("/").pop(), (await r.sizes()).responseBodySize]);
  });
  await page.goto(server.url);
  await page.locator("#results li").first().waitFor();
  const rows = await page.evaluate(async () => {
    const { loadIndex, loadExamples } = await import("./lib/index.js");
    const { search } = await import("./lib/moments.js");
    const { config, videos } = await loadIndex(document.baseURI);
    const worker = new Worker("./lib/worker.js", { type: "module" });
    let id = 0;
    const ask = (type, body = {}) =>
      new Promise((resolve, reject) => {
        const mine = ++id;
        worker.addEventListener("message", function on({ data }) {
          if (data.type !== "done" || data.id !== mine) return;
          worker.removeEventListener("message", on);
          data.error ? reject(new Error(data.error)) : resolve(data.result);
        });
        worker.postMessage({ type, id: mine, ...body });
      });
    await ask("load");
    const top = (q) => search(videos, q, config, 10).map((h) => `${h.video.id} ${h.start}-${h.end}`);
    const out = [];
    for (const [sentence, stored] of await loadExamples(document.baseURI)) {
      const live = await ask("text", { sentence: config.template.replace("{}", sentence.toLowerCase()) });
      out.push({ sentence, stored: top(stored), live: top(live), diff: Math.max(...live.map((x, i) => Math.abs(x - stored[i]))) });
    }
    return out;
  });
  assert.equal(rows.length, 6);
  for (const row of rows) {
    console.log(`${row.sentence} | first: ${row.stored[0]} | largest vector difference ${row.diff}`);
    assert.equal(row.stored.length, 10);
    assert.deepEqual(row.stored, row.live, row.sentence);
  }
  console.log(sizes.map(([name, n]) => `${name} ${(n / 1e6).toFixed(1)} MB`).join(", "));
  console.log(`download total ${(sizes.reduce((a, [, n]) => a + n, 0) / 1e6).toFixed(1)} MB`);
  await context.close();
});
