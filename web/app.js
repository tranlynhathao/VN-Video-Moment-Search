import { search, uniformKeyframes, budgetFor } from "./lib/moments.js";
import { loadIndex, loadExamples } from "./lib/index.js";
import { createWall, paint, plain as shortTitle } from "./lib/wall.js";

const $ = (id) => document.getElementById(id);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const waiting = new Map();
let seq = 0;
let worker, config, videos, examples, ready, wall, query, hits = [], current = null, turn = 0;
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
  $("count").textContent = `${videos.length} videos, ${Math.round(videos.reduce((a, v) => a + v.duration, 0) / 60)} minutes`;
  // Strips that no search has moved lie in this order, so that neighbours differ in colour.
  const order = ["falls", "whale", "pottery", "artemis", "shibuya", "elephant", "harvest", "train", "eggcake", "snow", "dogs", "antares", "quay", "workout", "station", "crossing", "bridge"];
  videos.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  wall = createWall($("wall"), config.spacing);
  wall.layout(videos);
  credits();
  $("examples").replaceChildren(
    ...[...examples.keys()].map((sentence) =>
      Object.assign(document.createElement("button"), {
        type: "button",
        textContent: sentence,
        title: sentence,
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
  await run(first, { play: !matchMedia("(prefers-reduced-motion: reduce)").matches });
  document.documentElement.dataset.ready = "true";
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

async function run(sentence, { play = true } = {}) {
  $("go").disabled = true;
  try {
    let vector = examples.get(sentence);
    const stored = Boolean(vector);
    if (!stored) {
      await ensureModel();
      status("Searching…");
      vector = await ask("text", { sentence: config.template.replace("{}", sentence.toLowerCase()) });
    }
    query = vector;
    const nearest = search(videos.filter((v) => !v.reading), query, config);
    hits = nearest.filter((hit) => hit.score >= config.maybe);
    const sure = hits.filter((hit) => hit.score >= config.sure).length;
    const source = stored ? `Samples are answered without the model; your own words download it once, about ${DOWNLOAD_MB} MB.` : "Your words were read by the model on your computer.";
    const moments = (n) => (n === 1 ? "One moment fits" : `${n} moments fit`);
    status(`${sure ? `${moments(sure)}.${hits.length > sure ? " The rest are guesses." : ""}`
      : hits.length ? "Not sure: these are the closest, but this scene may not be here at all."
      : `No video here shows “${sentence}”, so nothing is marked.`} ${source}`);
    for (const b of $("examples").children) b.setAttribute("aria-pressed", String(b.textContent === sentence));
    $("absent").hidden = hits.length > 0;
    $("absent").querySelector("b").textContent = `“${sentence}”`;
    results();
    if (hits.length) await open(hits[0].video, hits[0], play);
    else close();
  } catch (e) {
    status(`${e.message} Press Search to try again.`, true);
  } finally {
    $("go").disabled = false;
  }
}

function results() {
  wall.expose(query, hits.length > 0, config);
  wall.arrange(hits);
  const marks = wall.mark(hits, config.sure, (hit) => open(hit.video, hit, true));
  $("results").replaceChildren(
    ...hits.map((hit, rank) => {
      const li = document.createElement("li");
      const button = Object.assign(document.createElement("button"), { type: "button", onclick: () => open(hit.video, hit, true) });
      const level = hit.score >= config.sure ? "Strong match" : "A guess";
      const picture = document.createElement("span");
      picture.className = "picture";
      const frame = wall.middle(hit);
      paint(picture, hit.video, frame.k, frame.count);
      const words = document.createElement("span");
      words.className = "words";
      const when = document.createElement("span");
      when.append(
        Object.assign(document.createElement("b"), { textContent: `${rank + 1}. ${clock(hit.start)} – ${clock(hit.end)}` }),
        Object.assign(document.createElement("em"), { textContent: level }),
      );
      words.append(when, Object.assign(document.createElement("span"), { className: "of", textContent: shortTitle(hit.video.title) }));
      button.append(picture, words);
      li.append(button);
      li.hit = hit;
      li.mark = marks[rank];
      return li;
    }),
  );
  $("tally-found").textContent = hits.length ? String(hits.length) : "";
  $("prev").disabled = $("next").disabled = hits.length < 2;
}

// The player steps aside when no video shows the scene; any strip still opens one.
function close() {
  turn++;
  $("player").pause();
  $("stage").hidden = true;
  current = null;
  wall.head(null, 0);
}

// Opens a found segment, or a video at a second when hit is null.
async function open(video, hit, play, second = 0) {
  const mine = ++turn;
  const player = $("player");
  player.pause();
  player.classList.remove("ready");
  const at = hit ? hit.start : second;
  const changed = current?.video !== video;
  current = { video, hit };
  if (changed) player.src = video.src;
  $("stage").hidden = false;
  const seated = new Promise((resolve) => {
    const go = () => {
      player.addEventListener("seeked", resolve, { once: true });
      player.currentTime = at;
    };
    changed || !player.readyState ? player.addEventListener("loadedmetadata", go, { once: true }) : go();
  });
  $("title").textContent = shortTitle(video.title);
  $("span").textContent = hit ? `${clock(hit.start)} – ${clock(hit.end)}, moment ${hits.indexOf(hit) + 1} of ${hits.length}` : `from ${clock(at)}`;
  for (const li of $("results").children) {
    const now = li.hit === hit;
    li.firstChild.setAttribute("aria-current", String(now));
    li.mark.toggleAttribute("data-now", now);
    if (now) keep(li);
  }
  wall.head(video, at);
  wall.reveal(video);
  draw();
  await seated;
  if (mine !== turn) return;
  draw();
  player.classList.add("ready");
  if (play) player.play().catch(() => {});
}

// Scrolls only the list of moments, never the page.
function keep(li) {
  const list = $("results");
  const top = li.offsetTop - list.offsetTop;
  if (top < list.scrollTop) list.scrollTop = top;
  else if (top + li.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + li.offsetHeight - list.clientHeight;
}

// On a narrow screen the page is one column: a choice made further down brings the player back.
function show() {
  if ($("stage").getBoundingClientRect().top < 0 || $("stage").getBoundingClientRect().bottom > innerHeight) $("stage").scrollIntoView({ block: "nearest" });
}

function draw() {
  if (!current) return;
  const canvas = $("timeline");
  const { video, hit } = current;
  const scale = devicePixelRatio || 1;
  const w = (canvas.width = canvas.clientWidth * scale);
  const h = (canvas.height = canvas.clientHeight * scale);
  const g = canvas.getContext("2d");
  const line = h * 0.44;
  g.fillStyle = "#4a5157";
  g.fillRect(0, line, w, 4 * scale);
  if (hit) {
    g.fillStyle = "#ff4a50";
    g.fillRect((hit.start / video.duration) * w, line - 3 * scale, Math.max(4 * scale, ((hit.end - hit.start) / video.duration) * w), 10 * scale);
  }
  const t = $("player").currentTime;
  g.fillStyle = "#fff";
  g.fillRect((t / video.duration) * (w - 3 * scale), h * 0.14, 3 * scale, h * 0.72);
  wall.head(video, t);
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
    refresh();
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
      wall.size();
      vectors.push(await ask("image", { rgba }, [rgba.buffer]));
      $("own-status").textContent = `Reading frame ${i + 1} of ${keys.length}`;
    }
    own.reading = false;
    $("own-status").textContent = `"${file.name}" is now the top strip. It has not left your computer. Describe a scene and press Search.`;
    status("");
  } catch (e) {
    const half = videos.findIndex((v) => v.src === url);
    if (half >= 0) videos.splice(half, 1), wall.layout(videos), refresh();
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
  if (!current) return;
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
  const hit = i < 0 ? hits[0] : hits[(i + d + hits.length) % hits.length];
  if (hit) open(hit.video, hit, true);
};
$("prev").onclick = () => step(-1);
$("next").onclick = () => step(1);
const toggle = () => ($("player").paused ? replay() : $("player").pause());
function replay() {
  if (!current) return;
  const { hit } = current;
  if (hit && $("player").currentTime >= hit.end - 0.2 && $("player").currentTime < hit.end + 0.6) $("player").currentTime = hit.start;
  $("player").play().catch(() => {});
}
$("play").onclick = toggle;
$("player").onclick = toggle;
for (const ev of ["play", "pause"])
  $("player").addEventListener(ev, () => {
    const on = !$("player").paused;
    $("stage").classList.toggle("playing", on);
    $("play").setAttribute("aria-label", on ? "Pause" : "Play");
  });
let last = 0;
$("player").addEventListener("timeupdate", () => {
  if (!current) return;
  const { hit } = current;
  const t = $("player").currentTime;
  // Stops where the segment ends; pressing play again after that carries on.
  if (hit && last < hit.end && t >= hit.end && t - last < 1) $("player").pause();
  last = t;
  draw();
});
$("player").addEventListener("seeked", () => ((last = $("player").currentTime), current && draw()));

// Scores and marks again after a strip has come or gone.
function refresh() {
  if (!query) return;
  wall.expose(query, hits.length > 0, config);
  wall.arrange(hits);
  const marks = wall.mark(hits, config.sure, (hit) => open(hit.video, hit, true));
  [...$("results").children].forEach((li, i) => {
    li.mark = marks[i];
    li.mark.toggleAttribute("data-now", li.hit === current?.hit);
  });
}
new ResizeObserver(() => wall?.size()).observe($("wall"));
new ResizeObserver(() => draw()).observe($("timeline"));

// A click on a strip opens its video at that second; a pointer over it shows the frame first.
$("wall").onclick = (e) => {
  const spot = wall.at(e);
  const name = e.target.closest(".name");
  const video = name && videos.find((v) => v.id === name.parentElement.dataset.id);
  if (!spot && !video) return;
  $("peek").hidden = true;
  if (spot) open(spot.video, null, true, spot.second);
  else {
    const best = hits.find((h) => h.video === video);
    open(video, best ?? null, true);
  }
  show();
};
if (matchMedia("(hover: hover)").matches) {
  $("wall").addEventListener("pointermove", (e) => {
    const spot = wall.at(e);
    const peek = $("peek");
    peek.hidden = !spot;
    if (!spot) return;
    peek.style.left = `${Math.min(innerWidth - 108, Math.max(108, e.clientX))}px`;
    peek.style.top = `${e.clientY - 14}px`;
    paint(peek.firstElementChild, spot.video, spot.frame.k, spot.frame.count);
    peek.lastElementChild.textContent = clock(spot.second);
  });
  $("wall").addEventListener("pointerleave", () => ($("peek").hidden = true));
}

// The two tabs. The address keeps which one is open.
function tab(name, remember = true) {
  for (const b of document.querySelectorAll("[role=tab]")) {
    const on = b.dataset.tab === name;
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
    $(b.getAttribute("aria-controls")).hidden = !on;
  }
  if (name !== "search") $("player").pause();
  if (remember) history.replaceState(null, "", name === "search" ? location.pathname : `#${name}`);
}
for (const b of document.querySelectorAll("[role=tab]")) {
  b.onclick = () => tab(b.dataset.tab);
  b.onkeydown = (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const other = document.querySelector("[role=tab][aria-selected=false]");
    tab(other.dataset.tab);
    other.focus();
  };
}
tab(location.hash === "#accuracy" ? "accuracy" : "search", false);
$("own").onchange = (e) => e.target.files[0] && addVideo(e.target.files[0]);

init().catch(() => status("The video index did not load. Reload the page to try again.", true));
