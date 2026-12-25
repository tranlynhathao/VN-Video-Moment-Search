import { search, uniformKeyframes, budgetFor } from "./lib/moments.js";
import { loadIndex, loadExamples } from "./lib/index.js";
import { createWall, paint } from "./lib/wall.js";
import { createLoupe, createPeek } from "./lib/loupe.js";

const $ = (id) => document.getElementById(id);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const shortTitle = (t) => t.replace(/\.(webm|ogv|ogg|mp4|mov)$/i, "");
const waiting = new Map();
let seq = 0;
let worker, config, videos, examples, ready, wall, loupe, query, hits = [], current = null, turn = 0;
// What a sentence of the viewer's own makes the browser download, once: runtime, tokenizer and text model.
const DOWNLOAD_MB = 170;

// The worker pulls in the model runtime, so it only starts when a model is needed.
function startWorker() {
  worker = new Worker("./lib/worker.js", { type: "module" });
  worker.onmessage = ({ data }) => {
    if (data.type === "progress") return status(`Downloading ${data.label}: ${data.mb} MB`);
    const { resolve, reject } = waiting.get(data.id);
    waiting.delete(data.id);
    data.error ? reject(new Error(data.error)) : resolve(data.result);
  };
}
const ask = (type, body = {}, transfer = []) =>
  new Promise((resolve, reject) => {
    waiting.set(++seq, { resolve, reject });
    worker.postMessage({ type, id: seq, ...body }, transfer);
  });

function status(message, error = false) {
  $("status").textContent = message;
  $("status").classList.toggle("error", error);
}

async function init() {
  [{ config, videos }, examples] = await Promise.all([loadIndex(document.baseURI), loadExamples(document.baseURI)]);
  $("count").textContent = `${videos.length} videos, ${Math.round(videos.reduce((a, v) => a + v.duration, 0) / 60)} minutes,`;
  // Table order: the strips of the opening search lie on top, the rest alternate in colour.
  const order = ["falls", "whale", "pottery", "artemis", "shibuya", "elephant", "harvest", "train", "eggcake", "snow", "dogs", "antares", "quay", "workout", "station", "crossing", "bridge"];
  videos.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  wall = createWall($("wall"), $("marks"), config.spacing);
  loupe = createLoupe($("loupe"), $("lens"), $("wall"), wall);
  createPeek($("peek"), $("wall"), wall, (frame) => open(frame.video, null, true, frame));
  wall.layout(videos);
  credits();
  $("examples").replaceChildren(
    ...[...examples.keys()].map((sentence) =>
      Object.assign(document.createElement("button"), {
        type: "button",
        textContent: sentence,
        onclick: () => {
          $("q").value = sentence;
          $("form").requestSubmit();
        },
      }),
    ),
  );
  // Open on a finished search, so the page shows what it does before anything is typed.
  const [first] = examples.keys();
  $("q").value = first;
  await run(first, { play: !matchMedia("(prefers-reduced-motion: reduce)").matches, scroll: false });
}

function credits() {
  for (const v of videos) {
    const tr = $("credits").insertRow();
    const link = Object.assign(document.createElement("a"), { href: v.page, textContent: v.title, rel: "noopener" });
    tr.insertCell().append(link);
    tr.insertCell().textContent = v.author;
    const lic = tr.insertCell();
    lic.append(v.license_url ? Object.assign(document.createElement("a"), { href: v.license_url, textContent: v.license, rel: "noopener" }) : v.license);
    tr.insertCell().textContent = v.changes;
  }
}

function ensureModel() {
  if (!worker) startWorker();
  ready ??= ask("load").catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

async function run(sentence, { play = true, scroll = true } = {}) {
  $("go").disabled = true;
  try {
    let vector = examples.get(sentence);
    const stored = Boolean(vector);
    if (!stored) {
      await ensureModel();
      status("Looking…");
      vector = await ask("text", { sentence: config.template.replace("{}", sentence.toLowerCase()) });
    }
    query = vector;
    const nearest = search(videos.filter((v) => !v.reading), query, config);
    hits = nearest.filter((hit) => hit.score >= config.maybe);
    const sure = hits.filter((hit) => hit.score >= config.sure).length;
    const source = stored ? `Samples are answered without the model; your own words download it once, about ${DOWNLOAD_MB} MB.` : "Your words were read by the model on your computer.";
    const moments = (n) => (n === 1 ? "One moment fits" : `${n} moments fit`);
    status(`${sure ? `${moments(sure)}.${hits.length > sure ? " A broken line marks a guess." : ""}`
      : hits.length ? "Not sure: a broken line marks the closest, but this scene may not be here at all."
      : `No video here shows “${sentence}”, so nothing is circled.`} ${source}`);
    for (const b of $("examples").children) b.setAttribute("aria-pressed", String(b.textContent === sentence));
    $("absent").hidden = hits.length > 0;
    $("absent").firstChild.textContent = `“${sentence}”`;
    results(nearest[0]);
    if (hits.length) await open(hits[0].video, hits[0], play, undefined, scroll);
    else {
      turn++;
      $("player").pause();
      $("loupe").hidden = true;
    }
  } catch (e) {
    status(`${e.message} Press Look to try again.`, true);
  } finally {
    $("go").disabled = false;
  }
}

function results(nearest) {
  wall.expose(query, wall.middle(nearest), hits.length > 0);
  const places = wall.circle(hits, config.sure);
  $("results").replaceChildren(
    ...hits.map((hit, rank) => {
      const li = document.createElement("li");
      const button = Object.assign(document.createElement("button"), { type: "button", textContent: rank + 1, onclick: () => open(hit.video, hit, true) });
      button.setAttribute("aria-label", `Moment ${rank + 1}: ${shortTitle(hit.video.title)}, from ${clock(hit.start)} to ${clock(hit.end)}`);
      button.style.setProperty("--wait", `${420 + rank * 110}ms`);
      li.style.transform = `translate(${places[rank].x}px, ${places[rank].y}px)`;
      li.append(button);
      li.hit = hit;
      li.mark = places[rank].group;
      return li;
    }),
  );
}

// Opens a found segment, or any frame of the table when hit is null.
async function open(video, hit, play, frame = wall.middle(hit), scroll = true) {
  const mine = ++turn;
  const player = $("player");
  player.pause();
  player.classList.remove("ready");
  const at = hit ? hit.start : frame.second;
  const changed = current?.video !== video;
  current = { video, hit, frame };
  if (changed) player.src = video.src;
  const seated = new Promise((resolve) => {
    const go = () => {
      player.addEventListener("seeked", resolve, { once: true });
      player.currentTime = at;
    };
    changed ? player.addEventListener("loadedmetadata", go, { once: true }) : go();
  });
  $("title").textContent = shortTitle(video.title);
  $("span").textContent = hit ? `${clock(hit.start)} – ${clock(hit.end)}, moment ${hits.indexOf(hit) + 1} of ${hits.length}` : `from ${clock(at)}`;
  for (const li of $("results").children) {
    const now = li.hit === hit;
    li.firstChild.setAttribute("aria-current", String(now));
    li.mark.toggleAttribute("data-now", now);
  }
  if (scroll) bring(frame);
  await loupe.glide(frame);
  if (mine !== turn) return;
  draw();
  await seated;
  if (mine !== turn) return;
  player.classList.add("ready");
  if (play) player.play().catch(() => {});
}

// Keeps the segment and the open picture in view when they lie outside the window.
function bring(frame) {
  const y = $("wall").getBoundingClientRect().top + frame.y;
  if (y > 70 && y + $("loupe").offsetHeight + 40 < innerHeight) return;
  scrollBy({ top: y - Math.max(90, (innerHeight - $("loupe").offsetHeight) / 3), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function draw() {
  const canvas = $("timeline");
  const { video, hit } = current;
  const scale = devicePixelRatio || 1;
  const w = (canvas.width = canvas.clientWidth * scale);
  const h = (canvas.height = canvas.clientHeight * scale);
  const g = canvas.getContext("2d");
  const line = h * 0.56;
  g.fillStyle = "#4a5157";
  g.fillRect(0, line, w, 3 * scale);
  if (hit) {
    g.fillStyle = "#ff4a50";
    g.fillRect((hit.start / video.duration) * w, line - 3 * scale, Math.max(4 * scale, ((hit.end - hit.start) / video.duration) * w), 9 * scale);
  }
  const t = $("player").currentTime;
  g.fillStyle = "#fff";
  g.fillRect((t / video.duration) * (w - 3 * scale), h * 0.18, 3 * scale, h * 0.76);
  canvas.setAttribute("aria-valuemax", String(Math.round(video.duration)));
  canvas.setAttribute("aria-valuenow", String(Math.round(t)));
  canvas.setAttribute("aria-valuetext", `${clock(t)} of ${clock(video.duration)}`);
}

async function addVideo(file) {
  const url = URL.createObjectURL(file);
  const el = Object.assign(document.createElement("video"), { muted: true, preload: "auto", src: url, playsInline: true });
  const wait = (event) =>
    new Promise((resolve, reject) => {
      el.addEventListener(event, resolve, { once: true });
      el.addEventListener("error", () => reject(new Error("The browser cannot read this file.")), { once: true });
    });
  $("own").disabled = true;
  try {
    await wait("loadeddata");
    const n = Math.floor(el.duration);
    if (!(n >= 1 && n <= 600)) throw new Error("Choose a video between 1 second and 10 minutes long.");
    await ensureModel();
    const canvas = Object.assign(document.createElement("canvas"), { width: 224, height: 224 });
    const g = canvas.getContext("2d", { willReadFrequently: true });
    const keys = uniformKeyframes(n, budgetFor(n, config.spacing));
    const vectors = [];
    const tiles = [];
    const own = { id: `own-${videos.length}`, title: file.name, n, duration: el.duration, src: url, vectors, tiles, reading: true };
    videos.unshift(own);
    wall.layout(videos);
    settle();
    const small = Object.assign(document.createElement("canvas"), { width: 320, height: 180 });
    const fit = Math.min(320 / el.videoWidth, 180 / el.videoHeight);
    for (const [i, t] of keys.entries()) {
      const seeked = wait("seeked");
      el.currentTime = t + 0.01;
      await seeked;
      g.drawImage(el, 0, 0, 224, 224);
      const rgba = g.getImageData(0, 0, 224, 224).data;
      small.getContext("2d").drawImage(el, 160 - (el.videoWidth * fit) / 2, 90 - (el.videoHeight * fit) / 2, el.videoWidth * fit, el.videoHeight * fit);
      tiles.push(small.toDataURL("image/jpeg", 0.8));
      paint(wall.frames.find((f) => f.video === own && f.k === i).el, own, i, keys.length);
      vectors.push(await ask("image", { rgba }, [rgba.buffer]));
      $("own-status").textContent = `Reading frame ${i + 1} of ${keys.length}`;
    }
    own.reading = false;
    $("own-status").textContent = `"${file.name}" now lies at the top of the table. It has not left your computer. Describe a scene and press Look.`;
    status("");
  } catch (e) {
    const half = videos.findIndex((v) => v.src === url);
    if (half >= 0) videos.splice(half, 1), wall.layout(videos), settle();
    $("own-status").textContent = e.message;
  } finally {
    $("own").disabled = false;
    $("own").value = "";
  }
}

$("form").onsubmit = (e) => {
  e.preventDefault();
  const sentence = $("q").value.trim();
  if (sentence && config) run(sentence);
};
$("timeline").onclick = (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  $("player").currentTime = ((e.clientX - r.left) / r.width) * current.video.duration;
};
$("timeline").onkeydown = (e) => {
  const d = { ArrowLeft: -5, ArrowRight: 5 }[e.key];
  if (d) {
    e.preventDefault();
    $("player").currentTime += d;
  }
};
const step = (d) => {
  const i = hits.indexOf(current?.hit);
  const hit = hits[(i + d + hits.length) % hits.length] ?? hits[0];
  if (hit) open(hit.video, hit, true);
};
$("prev").onclick = () => step(-1);
$("next").onclick = () => step(1);
const toggle = () => ($("player").paused ? replay() : $("player").pause());
function replay() {
  const { hit } = current;
  if (hit && $("player").currentTime >= hit.end - 0.2 && $("player").currentTime < hit.end + 0.6) $("player").currentTime = hit.start;
  $("player").play().catch(() => {});
}
$("play").onclick = toggle;
$("player").onclick = toggle;
for (const ev of ["play", "pause"])
  $("player").addEventListener(ev, () => {
    const on = !$("player").paused;
    $("loupe").classList.toggle("playing", on);
    $("play").setAttribute("aria-label", on ? "Pause" : "Play");
  });
let last = 0;
$("player").addEventListener("timeupdate", () => {
  const { hit } = current;
  const t = $("player").currentTime;
  // Stops where the segment ends; pressing play again after that carries on.
  if (hit && last < hit.end && t >= hit.end && t - last < 1) $("player").pause();
  last = t;
  draw();
});
$("player").addEventListener("seeked", () => ((last = $("player").currentTime), current && draw()));

// Puts marks, numbers and the open picture back in place after the strips have moved.
function settle() {
  if (!hits.length) return;
  const places = wall.circle(hits, config.sure);
  [...$("results").children].forEach((li, i) => {
    li.style.transform = `translate(${places[i].x}px, ${places[i].y}px)`;
    li.mark = places[i].group;
    li.mark.toggleAttribute("data-now", li.hit === current?.hit);
  });
  current.frame = wall.frames.find((f) => f.video === current.video && f.k === current.frame.k);
  loupe.rest(current.frame);
  draw();
}
let width = innerWidth;
addEventListener("resize", () => {
  if (innerWidth === width || !wall) return;
  width = innerWidth;
  wall.layout(videos);
  settle();
});
$("own").onchange = (e) => e.target.files[0] && addVideo(e.target.files[0]);

init().catch(() => status("The video index did not load. Reload the page to try again.", true));
