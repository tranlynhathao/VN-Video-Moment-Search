import { search, uniformKeyframes, budgetFor } from "./lib/moments.js";
import { loadIndex, loadExamples } from "./lib/index.js";

const $ = (id) => document.getElementById(id);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const shortTitle = (t) => t.replace(/\.(webm|ogv|ogg|mp4|mov)$/i, "");
const waiting = new Map();
let seq = 0;
let worker, config, videos, examples, ready, hits = [], current = null;
// What a sentence of the viewer's own makes the browser download, once: runtime, tokenizer and text model.
const DOWNLOAD_MB = 170;

// The worker pulls in the model runtime, so it only starts when a model is needed.
function startWorker() {
  worker = new Worker("./lib/worker.js", { type: "module" });
  worker.onmessage = ({ data }) => {
    if (data.type === "progress") return status(`Đang tải ${data.label}: ${data.mb} MB`);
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
  $("count").textContent = `${videos.length} video, ${Math.round(videos.reduce((a, v) => a + v.duration, 0) / 60)} phút`;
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
  await run(first, false);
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

async function run(sentence, play = true) {
  $("go").disabled = true;
  try {
    let query = examples.get(sentence);
    const stored = Boolean(query);
    if (!stored) {
      await ensureModel();
      status("Đang tìm…");
      query = await ask("text", { sentence: config.template.replace("{}", sentence.toLowerCase()) });
    }
    hits = search(videos, query, config);
    const source = stored
      ? `Câu mẫu đã tính sẵn, không tải mô hình; câu tự gõ cần tải khoảng ${DOWNLOAD_MB} MB một lần.`
      : "Câu này được tính bằng mô hình trên máy bạn.";
    status(`${hits.length} đoạn gần nhất. ${source} Luôn có kết quả, kể cả khi không video nào có cảnh bạn tả.`);
    results();
    open(hits[0].video, hits[0], play);
  } catch (e) {
    status(`${e.message} Bấm Tìm để thử lại.`, true);
  } finally {
    $("go").disabled = false;
  }
}

function results() {
  $("empty").hidden = true;
  $("results").replaceChildren(
    ...hits.map((hit, rank) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      const keys = uniformKeyframes(hit.video.n, budgetFor(hit.video.n, config.spacing));
      const mid = (hit.start + hit.end) / 2;
      const k = keys.reduce((best, key, i) => (Math.abs(key - mid) < Math.abs(keys[best] - mid) ? i : best), 0);
      const thumb = document.createElement("span");
      thumb.className = "thumb";
      if (hit.video.thumbs) {
        const rows = Math.ceil(keys.length / 10);
        thumb.style.backgroundImage = `url("${hit.video.thumbs}")`;
        thumb.style.backgroundSize = `1000% ${rows * 100}%`;
        thumb.style.backgroundPosition = `${((k % 10) / 9) * 100}% ${rows > 1 ? (Math.floor(k / 10) / (rows - 1)) * 100 : 0}%`;
      }
      const label = document.createElement("span");
      label.append(
        Object.assign(document.createElement("strong"), { textContent: `${clock(hit.start)} – ${clock(hit.end)}` }),
        Object.assign(document.createElement("span"), { textContent: shortTitle(hit.video.title) }),
      );
      button.append(thumb, label);
      button.setAttribute("aria-label", `Kết quả ${rank + 1}: ${shortTitle(hit.video.title)}, từ ${clock(hit.start)} đến ${clock(hit.end)}`);
      button.onclick = () => open(hit.video, hit, true);
      li.append(button);
      li.hit = hit;
      return li;
    }),
  );
}

function open(video, hit, play) {
  const player = $("player");
  const changed = current?.video !== video;
  current = { video, hit };
  if (changed) player.src = video.src;
  const go = () => {
    if (hit) player.currentTime = hit.start;
    if (play) player.play().catch(() => {});
  };
  changed ? player.addEventListener("loadedmetadata", go, { once: true }) : go();
  $("title").textContent = shortTitle(video.title);
  $("span").textContent = hit ? `Đoạn khớp: giây ${Math.round(hit.start)} đến giây ${Math.round(hit.end)}` : "Gõ một câu để tìm đoạn khớp.";
  for (const li of $("results").children) li.firstChild.setAttribute("aria-current", String(li.hit === hit));
  draw();
}

function draw() {
  const canvas = $("timeline");
  const { video, hit } = current;
  const scale = devicePixelRatio || 1;
  const w = (canvas.width = canvas.clientWidth * scale);
  const h = (canvas.height = canvas.clientHeight * scale);
  const g = canvas.getContext("2d");
  if (hit) {
    // One height scale for the whole query, so a weak video looks weak.
    const all = hits.flatMap((x) => x.timeline);
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    const step = w / video.n;
    hit.timeline.forEach((s, i) => {
      const bar = Math.max(0.04, (s - lo) / (hi - lo || 1)) * h;
      g.fillStyle = i >= hit.start && i < hit.end ? "#f4c430" : "#56645e";
      g.fillRect(i * step, h - bar, Math.max(1, step - scale), bar);
    });
  }
  g.fillStyle = "#eef1ea";
  g.fillRect(($("player").currentTime / video.duration) * w, 0, 2 * scale, h);
  $("end").textContent = clock(video.duration);
  $("now").textContent = clock($("player").currentTime);
}

async function addVideo(file) {
  const url = URL.createObjectURL(file);
  const el = Object.assign(document.createElement("video"), { muted: true, preload: "auto", src: url, playsInline: true });
  const wait = (event) =>
    new Promise((resolve, reject) => {
      el.addEventListener(event, resolve, { once: true });
      el.addEventListener("error", () => reject(new Error("Trình duyệt không đọc được tệp này.")), { once: true });
    });
  $("own").disabled = true;
  try {
    await wait("loadeddata");
    const n = Math.floor(el.duration);
    if (!(n >= 1 && n <= 600)) throw new Error("Chọn video dài từ 1 giây đến 10 phút.");
    await ensureModel();
    const canvas = Object.assign(document.createElement("canvas"), { width: 224, height: 224 });
    const g = canvas.getContext("2d", { willReadFrequently: true });
    const keys = uniformKeyframes(n, budgetFor(n, config.spacing));
    const vectors = [];
    for (const [i, t] of keys.entries()) {
      const seeked = wait("seeked");
      el.currentTime = t + 0.01;
      await seeked;
      g.drawImage(el, 0, 0, 224, 224);
      const rgba = g.getImageData(0, 0, 224, 224).data;
      vectors.push(await ask("image", { rgba }, [rgba.buffer]));
      $("own-status").textContent = `Đang đọc khung ${i + 1}/${keys.length}`;
    }
    videos.push({ id: `own-${videos.length}`, title: file.name, n, duration: el.duration, src: url, vectors });
    $("own-status").textContent = `Đã thêm "${file.name}". Video không rời khỏi máy bạn. Gõ câu và bấm Tìm.`;
    status("");
  } catch (e) {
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
for (const ev of ["timeupdate", "seeked"]) $("player").addEventListener(ev, () => current && draw());
addEventListener("resize", () => current && draw());
$("own").onchange = (e) => e.target.files[0] && addVideo(e.target.files[0]);

init().catch(() => status("Không tải được chỉ mục video. Tải lại trang để thử lại.", true));
