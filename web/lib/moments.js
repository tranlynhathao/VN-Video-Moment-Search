// Same rules as scripts/moments.py, at one candidate step per second.
export function uniformKeyframes(n, budget) {
  if (budget >= n) return Array.from({ length: n }, (_, i) => i);
  return [...new Set(Array.from({ length: budget }, (_, i) => Math.floor(((i + 0.5) * n) / budget)))];
}

// Python rounds halves to even.
export function budgetFor(n, spacing) {
  const x = n / spacing;
  const r = Math.round(x);
  return Math.max(1, r - x === 0.5 && r % 2 ? r - 1 : r);
}

export function spread(scores, keys, n) {
  return Array.from({ length: n }, (_, i) => {
    let best = 0;
    for (let k = 1; k < keys.length; k++) if (Math.abs(i - keys[k]) < Math.abs(i - keys[best])) best = k;
    return scores[best];
  });
}

export function smooth(x, radius) {
  return x.map((_, i) => {
    const w = x.slice(Math.max(0, i - radius), i + radius + 1);
    return w.reduce((a, b) => a + b, 0) / w.length;
  });
}

function median(x) {
  const s = [...x].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function propose(timeline, duration, alpha, radius, topK = 5) {
  const s = smooth(timeline, radius);
  const floor = median(s);
  const free = s.map(() => true);
  const out = [];
  while (out.length < topK && free.includes(true)) {
    let i = -1;
    for (let k = 0; k < s.length; k++) if (free[k] && (i < 0 || s[k] > s[i])) i = k;
    const limit = s[i] - alpha * Math.max(s[i] - floor, 0);
    let lo = i;
    let hi = i;
    while (lo > 0 && free[lo - 1] && s[lo - 1] >= limit) lo--;
    while (hi < s.length - 1 && free[hi + 1] && s[hi + 1] >= limit) hi++;
    free.fill(false, lo, hi + 1);
    out.push({ start: lo, end: Math.min(hi + 1, duration), score: s[i] });
  }
  return out;
}

export function normalise(v) {
  const n = Math.hypot(...v) || 1;
  return Float32Array.from(v, (x) => x / n);
}

// Best moments over every video: [{video, start, end, score, timeline}]
export function search(videos, query, { alpha, radius, spacing }, topK = 8) {
  const hits = [];
  for (const video of videos) {
    const scores = video.vectors.map((v) => v.reduce((a, x, i) => a + x * query[i], 0));
    const keys = uniformKeyframes(video.n, budgetFor(video.n, spacing));
    const timeline = spread(scores, keys, video.n);
    for (const m of propose(timeline, video.duration, alpha, radius)) hits.push({ ...m, video, timeline });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, topK);
}
