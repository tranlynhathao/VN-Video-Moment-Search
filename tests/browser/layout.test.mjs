// The page as a workspace: on a desktop it fits the window in every state, and on a phone it never scrolls sideways.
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

async function open(width, height) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
  await page.goto(server.url);
  await page.waitForSelector("html[data-ready=true]");
  return page;
}

const SAMPLES = 7;
async function* states(page) {
  for (let i = 0; i < SAMPLES; i++) {
    await page.locator("#examples button").nth(i).click();
    await page.waitForFunction((n) => document.querySelectorAll("#examples button")[n].getAttribute("aria-pressed") === "true" && !document.getElementById("go").disabled, i);
    yield `sample ${i + 1}`;
  }
  await page.click("#tab-accuracy");
  yield "accuracy";
}

const measure = (page) =>
  page.evaluate(() => {
    const written = [...document.querySelectorAll("body *")].filter((e) => e.checkVisibility() && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
    // inside the window and inside every box that would clip it
    const seen = (e) => {
      const r = e.getBoundingClientRect();
      let box = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
      for (let p = e.parentElement; p; p = p.parentElement) {
        if (getComputedStyle(p).overflowY === "visible") continue;
        const q = p.getBoundingClientRect();
        box = { left: Math.max(box.left, q.left), top: Math.max(box.top, q.top), right: Math.min(box.right, q.right), bottom: Math.min(box.bottom, q.bottom) };
      }
      return r.width > 0 && r.left >= box.left - 1 && r.right <= box.right + 1 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
    };
    return {
      strips: [...document.querySelectorAll(".strip")].filter((e) => e.checkVisibility() && seen(e)).length,
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
      sizes: [...new Set(written.map((e) => parseFloat(getComputedStyle(e).fontSize)))],
      hidden: [...document.querySelectorAll("#q, #go, #examples button, #results li, .mark, #stage, #play, #absent, label[for=own], [role=tab]")]
        .filter((e) => e.checkVisibility() && !seen(e))
        .map((e) => e.id || e.className || e.textContent.slice(0, 30)),
    };
  });

// "wide letters": another system draws the same font a little wider, and nothing may fall out of view for that
for (const [width, height, letters] of [[1440, 900], [2560, 1355], [1440, 900, "wide letters"]]) {
  test(`${width} by ${height}${letters ? `, ${letters}` : ""}: no page scroll, every result in view, at most five type sizes up to 20 px`, async () => {
    const page = await open(width, height);
    if (letters) await page.addStyleTag({ content: "body, button, input { letter-spacing: .03em !important }" });
    for await (const state of states(page)) {
      const got = await measure(page);
      assert.deepEqual([got.width, got.height], [width, height], state);
      assert.deepEqual(got.hidden, [], state);
      if (state !== "accuracy") assert.ok(got.strips >= (width > 2000 ? 17 : 12), `${state}: ${got.strips} of 17 videos in view`);
      assert.ok(got.sizes.length <= 5 && Math.max(...got.sizes) <= 20, `${state}: ${got.sizes}`);
    }
    await page.close();
  });
}

for (const width of [390, 320]) {
  test(`${width} px wide: nothing scrolls sideways`, async () => {
    const page = await open(width, 844);
    for await (const state of states(page)) assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, state);
    await page.close();
  });
}

test("the tabs and a strip's name work from the keyboard", async () => {
  const page = await open(1440, 900);
  await page.locator("#tab-search").focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator("#accuracy").isVisible(), true);
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.locator("#search").isVisible(), true);
  await page.locator('.strip[data-id="bridge"] .name').focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.getElementById("player").src.includes("bridge"));
  await page.close();
});
