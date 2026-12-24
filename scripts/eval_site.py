"""Search the 40 labelled Vietnamese queries over all site videos, exactly as the page does.

Usage: eval_site.py MODEL_DIR
"""
import json, sys
from pathlib import Path

import numpy as np

import moments as m
from webmodel import WebText

web = Path("web")
index = json.loads((web / "data" / "index.json").read_text())
vectors = np.fromfile(web / "data" / "index.bin", "<f4").reshape(-1, index["dim"])
labels = json.loads(Path("eval/queries_vi.json").read_text())
queries = labels["queries"]
text = WebText(sys.argv[1], web / "models")
encoded = text.texts([index["template"].format(q["query"].lower()) for q in queries])


def search(scores):
    hits = []
    for v in index["videos"]:
        keys = m.uniform_keyframes(v["n"], v["count"])
        timeline = m.spread(scores[v["offset"]:v["offset"] + v["count"]], keys, v["n"])
        hits += [(score, v["id"], a, b) for a, b, score in m.propose(timeline, v["duration"], index["alpha"], index["radius"])]
    return sorted(hits, reverse=True)[:5]


def judge(hits, q):
    right = [h[1] == q["video"] for h in hits]
    moment = [h[1] == q["video"] and max(m.iou(h[2:], g) for g in q["gold"]) >= 0.5 for h in hits]
    start = hits[0][2]
    inside = right[0] and any(a - 4 <= start < b for a, b in q["gold"])   # labels are ±4 s
    err = min(abs(start - a) for a, _ in q["gold"]) if right[0] else np.nan
    return [right[0], any(right), moment[0], any(moment), inside, err]


NAMES = ["video@1", "video@5", "R1@0.5", "R5@0.5", "start_inside@1"]
rows = np.array([judge(search(vectors @ e), q) for e, q in zip(encoded, queries)], float)
rng = np.random.default_rng(0)
boot = np.array([rows[rng.integers(0, len(rows), len(rows)), :5].mean(0) for _ in range(4000)])
lo, hi = np.percentile(boot, [2.5, 97.5], axis=0)
chance = np.mean([[judge(search(rng.random(len(vectors))), q)[:5] for q in queries] for _ in range(100)], axis=(0, 1))
errors = rows[:, 5][~np.isnan(rows[:, 5])]
report = {"queries": len(queries), "videos": len(index["videos"]), "labelling": labels["labelling"],
          "results": {n: [round(float(x), 3), round(float(a), 3), round(float(b), 3)]
                      for n, x, a, b in zip(NAMES, rows[:, :5].mean(0), lo, hi)},
          "random_scores": {n: round(float(x), 3) for n, x in zip(NAMES, chance)},
          "start_error_median_s_when_video_right": round(float(np.median(errors)), 1), "n_video_right": len(errors),
          "per_query": [{"query": q["query"], "video": q["video"], "video_at_1": bool(r[0]), "moment_at_1": bool(r[2])}
                        for q, r in zip(queries, rows)]}
Path("eval/site.json").write_text(json.dumps(report, ensure_ascii=False, indent=1))
print(json.dumps({k: v for k, v in report.items() if k not in ("per_query", "labelling")}, ensure_ascii=False))
public = {k: v for k, v in report.items() if k != "per_query"}
bench = json.loads(Path("eval/charades_test.json").read_text())
(web / "data" / "measured.json").write_text(json.dumps({"bench": bench, "site": public}, ensure_ascii=False))
