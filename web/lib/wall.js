// Every video as one strip: its indexed frames in time order, the match score over time under them, and the found segments marked.
import { uniformKeyframes, budgetFor, spread, smooth } from "./moments.js";

const NS = "http://www.w3.org/2000/svg";
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const plain = (t) => t.replace(/\.(webm|ogv|ogg|mp4|mov)$/i, "");
const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);
// A position on the time axis of a strip, as a share of its track.
const along = (share) => `calc(var(--label) + var(--track) * ${share.toFixed(5)})`;
const across = (share) => `calc(var(--track) * ${share.toFixed(5)})`;

function path(name, d) {
  const node = document.createElementNS(NS, "path");
  node.setAttribute("class", name);
  node.setAttribute("d", d);
  return node;
}

export function createWall(root, spacing) {
  let frames = [];
  const strips = new Map();
  const order = []; // the videos in the order they were first laid out

  function strip(video) {
    const node = el("div", { className: "strip" });
    node.dataset.id = video.id;
    const name = el("button", { type: "button", className: "name", textContent: plain(video.title), title: plain(video.title) });
    const about = el("span", { className: "about", textContent: clock(video.duration) });
    const trace = document.createElementNS(NS, "svg");
    trace.setAttribute("class", "trace");
    trace.setAttribute("preserveAspectRatio", "none");
    trace.setAttribute("aria-hidden", "true");
    const keys = uniformKeyframes(video.n, budgetFor(video.n, spacing));
    const own = keys.map((second, k) => {
      const tile = el("i");
      tile.style.left = along(k / keys.length);
      tile.style.width = across(1 / keys.length);
      tile.dataset.k = k;
      return { video, k, second, el: tile, count: keys.length };
    });
    node.append(name, about, ...own.map((f) => f.el), trace, el("u", { className: "head", hidden: true }));
    return { node, frames: own, trace, about, video, keys };
  }

  // Puts the picture of each frame into its slice: cropped at the sides, never squeezed.
  function size() {
    for (const s of strips.values()) {
      const first = s.frames[0]?.el;
      const w = first?.offsetWidth;
      const h = first?.offsetHeight;
      if (!w) continue;
      const tw = Math.max((h * 16) / 9, w);
      const th = (tw * 9) / 16;
      for (const f of s.frames) {
        if (f.video.tiles) {
          f.el.style.background = f.video.tiles[f.k] ? `#000 url("${f.video.tiles[f.k]}") center / cover no-repeat` : "#23282b";
          continue;
        }
        const rows = Math.ceil(f.count / 10);
        f.el.style.backgroundImage = `url("${f.video.thumbs}")`;
        f.el.style.backgroundSize = `${tw * 10}px ${th * rows}px`;
        f.el.style.backgroundPosition = `${-(f.k % 10) * tw - (tw - w) / 2}px ${-Math.floor(f.k / 10) * th - (th - h) / 2}px`;
      }
    }
  }

  function layout(videos) {
    for (const v of videos) if (!strips.has(v)) strips.set(v, strip(v));
    for (const v of strips.keys()) if (!videos.includes(v)) strips.delete(v);
    for (const v of videos) if (!order.includes(v)) order.push(v);
    frames = videos.flatMap((v) => strips.get(v).frames);
    root.replaceChildren(...videos.map((v) => strips.get(v).node));
    size();
  }

  // Videos of the viewer's own stay on top, then the videos with a found moment, best first, then the rest.
  function arrange(hits) {
    const found = [...new Set(hits.map((h) => h.video))];
    const own = order.filter((v) => v.tiles && strips.has(v)).reverse();
    const rest = order.filter((v) => !v.tiles && !found.includes(v));
    for (const v of [...own, ...found.filter((v) => !v.tiles), ...rest]) if (strips.has(v)) root.append(strips.get(v).node);
    root.scrollTop = 0;
  }

  // Brightness of a frame is its match score; when nothing fits, all frames stay dim.
  // The line under the frames is the score the search thresholds: every second, smoothed over its neighbours.
  function expose(query, found, { radius, maybe, sure }) {
    const scores = frames.map((f) => (f.score = f.video.reading ? -1 : f.video.vectors[f.k].reduce((a, x, i) => a + x * query[i], 0)));
    const sorted = [...scores].sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.55)];
    const hi = sorted[sorted.length - 3];
    for (const f of frames) {
      const t = Math.min(1, Math.max(0, (f.score - lo) / (hi - lo || 1)));
      f.el.style.opacity = found ? (0.5 + 0.5 * t).toFixed(3) : "0.62";
    }
    const lines = [...strips.values()].filter((s) => !s.video.reading).map((s) => [s, smooth(spread(s.frames.map((f) => f.score), s.keys, s.video.n), radius)]);
    // One scale for all strips. Far below the lowest score shown there is nothing to tell apart, so it ends there.
    const roof = Math.max(sure + 0.01, ...lines.flatMap(([, x]) => x));
    const floor = maybe - 2 * (roof - maybe);
    const y = (v) => (100 - ((Math.max(v, floor) - floor) / (roof - floor)) * 100).toFixed(1);
    for (const [s, line] of lines) {
      s.trace.setAttribute("viewBox", `0 0 ${line.length} 100`);
      s.trace.replaceChildren(path("limit", `M0 ${y(maybe)}H${line.length}`), path("score", `M${line.map((v, i) => `${i + 0.5} ${y(v)}`).join("L")}`));
    }
  }

  const inside = (hit) => {
    const own = strips.get(hit.video).frames;
    const got = own.filter((f) => f.second >= hit.start && f.second < hit.end);
    const mid = (hit.start + hit.end) / 2;
    return got.length ? got : [own.reduce((a, b) => (Math.abs(b.second - mid) < Math.abs(a.second - mid) ? b : a))];
  };
  const middle = (hit) => {
    const got = inside(hit);
    return got[Math.floor((got.length - 1) / 2)];
  };

  // A frame round the pictures of each found segment; a guess gets a broken one. Returns the marks in rank order.
  function mark(hits, sure, onPick) {
    root.querySelectorAll(".mark").forEach((m) => m.remove());
    for (const s of strips.values()) s.about.textContent = clock(s.video.duration);
    const marks = hits.map((hit, rank) => {
      const s = strips.get(hit.video);
      const got = inside(hit);
      const b = el("button", { type: "button", className: "mark", textContent: rank + 1 });
      b.setAttribute("aria-label", `Moment ${rank + 1} on the strip of ${plain(hit.video.title)}`);
      b.toggleAttribute("data-guess", hit.score < sure);
      b.style.left = along(got[0].k / got[0].count);
      b.style.width = across(got.length / got[0].count);
      b.onclick = (e) => {
        e.stopPropagation();
        onPick(hit);
      };
      s.node.append(b);
      const n = hits.filter((h) => h.video === hit.video).length;
      s.about.textContent = `${clock(hit.video.duration)} · ${n} ${n === 1 ? "moment" : "moments"}`;
      return b;
    });
    return marks;
  }

  // The second under the pointer on a strip, with the frame that stands for it; null off the track.
  function at(event) {
    const node = event.target.closest(".strip");
    const s = node && [...strips.values()].find((x) => x.node === node);
    if (!s) return null;
    const a = s.frames[0].el.getBoundingClientRect();
    const z = s.frames.at(-1).el.getBoundingClientRect();
    const share = (event.clientX - a.left) / (z.right - a.left);
    if (share < 0 || share > 1) return null;
    const frame = s.frames[Math.min(s.frames.length - 1, Math.floor(share * s.frames.length))];
    return { frame, video: s.video, second: Math.min(s.video.duration - 0.5, share * s.video.duration) };
  }

  // Where the video that is open stands on its strip.
  function head(video, second) {
    for (const s of strips.values()) {
      const u = s.node.querySelector(".head");
      u.hidden = s.video !== video;
      s.node.toggleAttribute("data-open", s.video === video);
      if (!u.hidden) u.style.left = along(Math.min(1, second / video.duration));
    }
  }

  // Scrolls only the panel of strips, never the page.
  function reveal(video) {
    const node = strips.get(video)?.node;
    if (!node) return;
    const top = node.offsetTop - root.offsetTop;
    if (top < root.scrollTop) root.scrollTop = top;
    else if (top + node.offsetHeight > root.scrollTop + root.clientHeight) root.scrollTop = top + node.offsetHeight - root.clientHeight;
  }

  return { layout, size, arrange, expose, mark, at, head, reveal, inside, middle, get frames() { return frames; } };
}

// One frame, whole, from a 10-column sheet or from the picture of a frame that was just read.
export function paint(node, video, k, count) {
  if (video.tiles) {
    node.style.background = video.tiles[k] ? `#000 url("${video.tiles[k]}") center / contain no-repeat` : "#23282b";
    return;
  }
  const rows = Math.ceil(count / 10);
  node.style.backgroundImage = `url("${video.thumbs}")`;
  node.style.backgroundSize = `1000% ${rows * 100}%`;
  node.style.backgroundPosition = `${((k % 10) / 9) * 100}% ${rows > 1 ? (Math.floor(k / 10) / (rows - 1)) * 100 : 0}%`;
}
