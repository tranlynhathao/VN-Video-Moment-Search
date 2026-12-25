// The light table: every indexed frame of every video, laid out as strips of film.
import { uniformKeyframes, budgetFor } from "./moments.js";

const NS = "http://www.w3.org/2000/svg";
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const plain = (t) => t.replace(/\.(webm|ogv|ogg|mp4|mov)$/i, "");

export function createWall(root, marks, spacing) {
  let frames = [];
  let grid = { cols: 0, fw: 0, fh: 0, row: 0, top: 0 };

  // One entry per frame, in table order. A cut strip leaves one empty place before the next.
  function layout(videos) {
    const width = root.clientWidth;
    const wide = width > 700;
    const cols = Math.max(8, Math.round(width / (wide ? 50 : 40)));
    const fw = width / cols;
    const fh = (fw * 9) / 16;
    const top = 13;
    const row = Math.round(fh + top + 7 + (wide ? 6 : 5));
    grid = { cols, fw, fh, row, top };
    const lit = new Map(frames.map((f) => [`${f.video.id}:${f.k}`, f.el]));
    frames = [];
    const strips = [];
    let at = 0;
    for (const video of videos) {
      const keys = uniformKeyframes(video.n, budgetFor(video.n, spacing));
      if (cols - (at % cols) < 4) at += cols - (at % cols);
      let strip = null;
      keys.forEach((second, k) => {
        const col = at % cols;
        const line = Math.floor(at / cols);
        if (!strip || col === 0) {
          strip = document.createElement("div");
          strip.className = "strip";
          strip.style.transform = `translate(${col * fw}px, ${line * row}px)`;
          strip.count = 0;
          const edge = document.createElement("span");
          edge.textContent = k ? clock(second) : plain(video.title);
          if (!k) edge.className = "name";
          strip.append(edge);
          strips.push(strip);
        }
        const el = lit.get(`${video.id}:${k}`) ?? tile(video, k, keys.length);
        el.style.left = `${strip.count * fw}px`;
        strip.append(el);
        strip.count++;
        strip.style.width = `${strip.count * fw}px`;
        frames.push({ video, k, second, el, x: (col + 0.5) * fw, y: line * row + top + fh / 2, line, col });
        at++;
      });
      if (at % cols) at++;
    }
    const height = Math.ceil(at / cols) * row;
    root.style.setProperty("--fw", `${fw}px`);
    root.style.setProperty("--fh", `${fh}px`);
    root.style.height = `${height}px`;
    root.querySelectorAll(".strip").forEach((s) => s.remove());
    root.prepend(...strips);
    marks.setAttribute("viewBox", `0 0 ${width} ${height}`);
  }

  // Brightness is the match score; the light spreads outwards from the best frame. When nothing fits, all film stays dark.
  function expose(query, best, found) {
    const scores = frames.map((f) => (f.score = f.video.reading ? -1 : f.video.vectors[f.k].reduce((a, x, i) => a + x * query[i], 0)));
    const sorted = [...scores].sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.55)];
    const hi = sorted[sorted.length - 3];
    for (const f of frames) {
      const t = Math.min(1, Math.max(0, (f.score - lo) / (hi - lo || 1)));
      f.el.style.transitionDelay = `${Math.min(420, Math.hypot(f.x - best.x, f.y - best.y) * 0.45)}ms`;
      f.el.style.opacity = found ? (0.34 + 0.66 * t).toFixed(3) : "0.3";
    }
  }

  const inside = (hit) => {
    const own = frames.filter((f) => f.video === hit.video);
    const got = own.filter((f) => f.second >= hit.start && f.second < hit.end);
    const mid = (hit.start + hit.end) / 2;
    return got.length ? got : [own.reduce((a, b) => (Math.abs(b.second - mid) < Math.abs(a.second - mid) ? b : a))];
  };
  const middle = (hit) => {
    const got = inside(hit);
    return got[Math.floor((got.length - 1) / 2)];
  };

  // A loop drawn by hand round each run of frames; a segment cut by the end of a row gets two. A guess gets a broken line.
  function circle(hits, sure) {
    marks.replaceChildren();
    return hits.map((hit, rank) => {
      const runs = new Map();
      for (const f of inside(hit)) runs.set(f.line, [...(runs.get(f.line) ?? []), f]);
      const group = document.createElementNS(NS, "g");
      group.style.setProperty("--wait", `${260 + rank * 110}ms`);
      group.toggleAttribute("data-guess", hit.score < sure);
      for (const run of runs.values()) {
        const path = document.createElementNS(NS, "path");
        path.setAttribute("d", loop(run[0].x - grid.fw / 2, run[0].y - grid.fh / 2, run.length * grid.fw, grid.fh, rank + run[0].line * 7));
        path.setAttribute("pathLength", "1");
        group.append(path);
      }
      marks.append(group);
      const [first] = inside(hit);
      return { group, x: first.x - grid.fw / 2, y: first.y - grid.fh / 2 };
    });
  }

  function nearest(x, y) {
    const line = Math.round((y - grid.top - grid.fh / 2) / grid.row);
    let best = null;
    for (const f of frames) if (f.line === line && (!best || Math.abs(f.x - x) < Math.abs(best.x - x))) best = f;
    return best && Math.abs(best.x - x) <= grid.fw * 0.75 ? best : null;
  }

  return { layout, expose, circle, nearest, middle, inside, get frames() { return frames; }, get grid() { return grid; } };
}

// A frame from a 10-column sheet, or from the picture of a frame that was just read.
export function paint(el, video, k, count, sharp = false) {
  if (video.tiles) {
    el.style.background = video.tiles[k] ? `#000 url("${video.tiles[k]}") center / contain no-repeat` : "#23282b";
    return;
  }
  const rows = Math.ceil(count / 10);
  el.style.backgroundImage = `url("${sharp ? video.frames : video.thumbs}")`;
  el.style.backgroundSize = `1000% ${rows * 100}%`;
  el.style.backgroundPosition = `${((k % 10) / 9) * 100}% ${rows > 1 ? (Math.floor(k / 10) / (rows - 1)) * 100 : 0}%`;
}

function tile(video, k, count) {
  const el = document.createElement("i");
  paint(el, video, k, count);
  return el;
}

function loop(x, y, w, h, seed) {
  let s = (seed + 1) * 9301;
  const r = (a) => ((s = (s * 9301 + 49297) % 233280) / 233280 - 0.5) * 2 * a;
  const pad = 7;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2 + pad;
  const ry = h / 2 + pad + 2;
  const at = (deg, grow) => {
    const a = (deg * Math.PI) / 180;
    const p = 0.42; // between an ellipse and a rounded box, so long runs stay inside
    const c = Math.cos(a);
    const n = Math.sin(a);
    return [cx + Math.sign(c) * Math.abs(c) ** p * (rx + grow) + r(1.6), cy + Math.sign(n) * Math.abs(n) ** (p + 0.25) * (ry + grow) + r(1.6)];
  };
  const pts = [];
  for (let d = -128; d <= 262; d += 30) pts.push(at(d, d > 200 ? 4 : 0));
  let d = `M${pts[0].map((v) => v.toFixed(1))}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const m = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
    d += `Q${pts[i].map((v) => v.toFixed(1))} ${m.map((v) => v.toFixed(1))}`;
  }
  return d;
}
