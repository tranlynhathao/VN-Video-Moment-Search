// The loupe: a round lens while it travels over the film, a full 16:9 picture once it lands.
import { paint } from "./wall.js";

const calm = matchMedia("(prefers-reduced-motion: reduce)");

export function createLoupe(el, lens, wallRoot, wall) {
  const place = { x: 0, y: 0 };
  let travel = 0;
  let shown = null;

  const put = (x, y) => {
    place.x = x;
    place.y = y;
    el.style.transform = `translate(${x - el.offsetWidth / 2}px, ${y - el.offsetHeight / 2}px)`;
  };
  const show = (frame, sharp = false) => {
    if (!frame || (shown === frame && !sharp)) return;
    shown = frame;
    paint(lens, frame.video, frame.k, frame.video.vectors.length, sharp);
  };

  // Where the open picture sits: under the segment, or above it when the table ends.
  function rest(frame) {
    const { row, fh } = wall.grid;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const x = Math.min(Math.max(frame.x, w / 2), wallRoot.clientWidth - w / 2);
    const below = frame.y + fh / 2 + 16 + h / 2;
    const above = frame.y - fh / 2 - 22 - h / 2;
    return { x, y: below + h / 2 <= wallRoot.clientHeight + row || above < h / 2 ? below : above };
  }

  function glide(frame) {
    cancelAnimationFrame(travel);
    el.hidden = false;
    const end = rest(frame);
    if (calm.matches || !place.x) {
      if (!place.x) put(frame.x, frame.y);
      show(frame, true);
      put(end.x, end.y);
      el.classList.add("open");
      return Promise.resolve();
    }
    el.classList.remove("open");
    const from = { ...place };
    const far = Math.hypot(frame.x - from.x, frame.y - from.y);
    const ms = Math.min(1100, 420 + far * 0.7);
    return new Promise((done) => {
      const t0 = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - t0) / ms);
        const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
        put(from.x + (frame.x - from.x) * e, from.y + (frame.y - from.y) * e);
        show(wall.nearest(place.x, place.y));
        if (t < 1) return void (travel = requestAnimationFrame(step));
        show(frame, true);
        el.classList.add("landing", "open");
        put(end.x, end.y);
        setTimeout(() => el.classList.remove("landing"), 520);
        done();
      };
      travel = requestAnimationFrame(step);
    });
  }

  return { glide, rest: (frame) => { const p = rest(frame); put(p.x, p.y); } };
}

// A small lens that follows the pointer over the film.
export function createPeek(el, wallRoot, wall, onPick) {
  const glass = el.firstElementChild;
  const label = el.lastElementChild;
  if (!matchMedia("(hover: hover)").matches) {
    wallRoot.addEventListener("click", (e) => pick(e));
    return;
  }
  const local = (e) => {
    const r = wallRoot.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  function pick(e) {
    if (e.target.closest("#loupe, #results")) return;
    const frame = wall.nearest(...local(e));
    if (frame) onPick(frame);
  }
  wallRoot.addEventListener("pointermove", (e) => {
    const over = !e.target.closest("#loupe, #results");
    const [x, y] = local(e);
    const frame = over && wall.nearest(x, y);
    el.classList.toggle("on", Boolean(frame));
    if (!frame) return;
    el.style.transform = `translate(${x}px, ${y}px)`;
    paint(glass, frame.video, frame.k, frame.video.vectors.length, true);
    label.textContent = `${Math.floor(frame.second / 60)}:${String(frame.second % 60).padStart(2, "0")}`;
  });
  wallRoot.addEventListener("pointerleave", () => el.classList.remove("on"));
  wallRoot.addEventListener("click", (e) => {
    el.classList.remove("on");
    pick(e);
  });
}
