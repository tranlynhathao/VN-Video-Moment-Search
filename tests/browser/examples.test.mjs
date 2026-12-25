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

async function fresh(options) {
  const context = await browser.newContext(options);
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

test("the page opens on a finished search and plays the best moment", async () => {
  const session = await fresh();
  const { page } = session;
  assert.equal(await page.inputValue("#q"), "thác nước đổ trắng xóa");
  assert.equal(await page.locator("#results li").count(), 8);
  const { start, end } = await page.locator("#results li").first().evaluate((li) => ({ start: li.hit.start, end: li.hit.end }));
  await page.waitForFunction(() => !document.getElementById("player").paused);
  const now = await page.evaluate(() => document.getElementById("player").currentTime);
  assert.ok(now >= start - 0.1 && now < end, `${now} is outside ${start}-${end}`);
  await page.click("#play");
  assert.equal(await page.evaluate(() => document.getElementById("player").paused), true);
  assertNoModel(session);
  assert.deepEqual(session.errors, []);
  await session.context.close();
});

test("with reduced motion the page opens paused at the start of the best moment", async () => {
  const session = await fresh({ reducedMotion: "reduce" });
  const { page } = session;
  const start = await page.locator("#results li").first().evaluate((li) => li.hit.start);
  await page.waitForFunction((t) => Math.abs(document.getElementById("player").currentTime - t) < 0.5, start);
  assert.equal(await page.evaluate(() => document.getElementById("player").paused), true);
  await session.context.close();
});

test("the table holds every indexed frame, and the loops lie on the frames of their segment", async () => {
  const session = await fresh();
  const { page } = session;
  const { frames, indexed } = await page.evaluate(async () => ({
    frames: document.querySelectorAll(".strip > i").length,
    indexed: (await (await fetch("data/index.json")).json()).videos.reduce((a, v) => a + v.count, 0),
  }));
  assert.equal(frames, indexed);
  assert.equal(await page.locator("#marks g").count(), 8);
  // The first loop must surround the brightest film: its frames are lit more than the median frame.
  const [marked, median] = await page.evaluate(() => {
    const box = document.querySelector("#marks g path").getBoundingClientRect();
    const all = [...document.querySelectorAll(".strip > i")];
    const light = (el) => Number(el.style.opacity);
    const inside = all.filter((el) => { const r = el.getBoundingClientRect(); return r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom; });
    const sorted = all.map(light).sort((a, b) => a - b);
    return [inside.map(light), sorted[sorted.length >> 1]];
  });
  assert.ok(marked.length > 0);
  assert.ok(Math.min(...marked) > median, `${marked} against ${median}`);
  await session.context.close();
});

test("a frame of the table opens its own video at its own second, and a phone never scrolls sideways", async () => {
  const session = await fresh({ viewport: { width: 390, height: 844 } });
  const { page } = session;
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  const strip = page.locator(".strip", { hasText: "Crossing the H" }).first();
  await strip.locator("i").first().click();
  await page.waitForFunction(() => document.getElementById("player").src.includes("bridge") && document.getElementById("player").readyState >= 2);
  assert.ok((await page.evaluate(() => document.getElementById("player").currentTime)) < 6);
  assert.match(await page.textContent("#title"), /Crossing the H/);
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

test("a video of the viewer's own is laid on top of the table and can be found", async () => {
  // A stand-in for the models: every picture and every sentence gets the same vector, so the new video ties for first.
  const worker = `onmessage = ({ data }) => {
    const v = new Float32Array(768); v[0] = 1;
    setTimeout(() => postMessage({ type: "done", id: data.id, result: data.type === "load" ? undefined : v }), 20);
  };`;
  const context = await browser.newContext();
  await context.route("**/lib/worker.js", (route) => route.fulfill({ contentType: "text/javascript", body: worker }));
  const page = await context.newPage();
  await page.goto(server.url);
  await page.locator("#results li").first().waitFor();
  const before = await page.locator(".strip > i").count();
  await page.setInputFiles("#own", new URL("../../web/videos/elephant.mp4", import.meta.url).pathname);
  await page.waitForFunction(() => document.getElementById("own-status").textContent.includes("trên cùng của bàn"));
  assert.equal(await page.locator(".strip > i").count(), before + 12);
  assert.equal(await page.locator(".strip .name").first().textContent(), "elephant");
  assert.equal(await page.locator(".strip").first().locator("i").evaluateAll((all) => all.filter((el) => el.style.background.includes("data:image")).length), 12);
  await page.fill("#q", "con voi nào đó");
  await page.click("#go");
  await page.waitForFunction(() => document.getElementById("title").textContent === "elephant");
  assert.ok((await page.evaluate(() => document.getElementById("player").src)).startsWith("blob:"));
  await context.close();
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
