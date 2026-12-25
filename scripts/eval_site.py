"""Score the page on its own 17 videos, exactly as the page searches them.

1. eval/scenes.tsv: scenes with the videos that show them, or none. Does the page find them, and does it say so when no
   video shows the scene? The 160 `choose` scenes set `sure` and `maybe` in scripts/build_site.py. The 74 `final` ones
   were labelled before any model saw them and scored once.
2. eval/queries_en.json and queries_vi.json: 40 of the `choose` scenes with start and end times. How exact is the moment?

Usage: eval_site.py MODEL_DIR
"""
import csv, json, sys
from pathlib import Path

import numpy as np

import moments as m
from webmodel import WebText

web = Path("web")
index = json.loads((web / "data" / "index.json").read_text())
vectors = np.fromfile(web / "data" / "index.bin", "<f4").reshape(-1, index["dim"])
labels = json.loads(Path("eval/queries_en.json").read_text())
timed = {"en": labels["queries"], "vi": json.loads(Path("eval/queries_vi.json").read_text())["queries"]}
scenes = list(csv.DictReader(open("eval/scenes.tsv"), delimiter="\t"))
text = WebText(sys.argv[1], web / "models")
encode = lambda sentences: text.texts([index["template"].format(s.lower()) for s in sentences])


def search(scores, k=8):
    hits = []
    for v in index["videos"]:
        keys = m.uniform_keyframes(v["n"], v["count"])
        timeline = m.spread(scores[v["offset"]:v["offset"] + v["count"]], keys, v["n"])
        hits += [(score, v["id"], a, b) for a, b, score in m.propose(timeline, v["duration"], index["alpha"], index["radius"])]
    return sorted(hits, reverse=True)[:k]


def judge(hits, q):
    right = [h[1] == q["video"] for h in hits]
    moment = [h[1] == q["video"] and max(m.iou(h[2:], g) for g in q["gold"]) >= 0.5 for h in hits]
    start = hits[0][2]
    inside = right[0] and any(a - 4 <= start < b for a, b in q["gold"])   # labels are ±4 s
    err = min(abs(start - a) for a, _ in q["gold"]) if right[0] else np.nan
    return [right[0], any(right), moment[0], any(moment), inside, err]


def share(yes):
    """[count, of, share, low, high] with a Wilson 95% interval."""
    k, n, z = int(sum(yes)), len(yes), 1.96
    p = k / n
    half = z * (p * (1 - p) / n + z * z / 4 / n / n) ** 0.5
    return [k, n] + [round(x, 3) for x in (p, (p + z * z / 2 / n - half) / (1 + z * z / n), (p + z * z / 2 / n + half) / (1 + z * z / n))]


NAMES = ["video@1", "video@5", "R1@0.5", "R5@0.5", "start_inside@1"]
rng = np.random.default_rng(0)
report = {"videos": len(index["videos"]), "sure": index["sure"], "maybe": index["maybe"], "scenes": {}, "moments": {"labelling": labels["labelling"]}, "per_scene": {}}
for lang, column in (("en", "query"), ("vi", "vietnamese")):
    found = [search(vectors @ e) for e in encode([s[column] for s in scenes])]
    best = np.array([h[0][0] for h in found])
    verdict = np.where(best >= index["sure"], "sure", np.where(best >= index["maybe"], "maybe", "no"))
    first = np.array([h[0][1] in s["videos"].split(",") for h, s in zip(found, scenes)])
    shown, part = np.array([bool(s["videos"]) for s in scenes]), np.array([s["part"] for s in scenes])
    report["scenes"][lang] = {p: {
        "right_video_first": share(first[(part == p) & shown]),
        "in_a_video": {v: share(verdict[(part == p) & shown] == v) for v in ("sure", "maybe", "no")},
        "in_no_video": {v: share(verdict[(part == p) & ~shown] == v) for v in ("sure", "maybe", "no")},
        "sure_and_right_video": share(first[(part == p) & (verdict == "sure")]),
    } for p in ("choose", "final")}
    report["per_scene"][lang] = {s[column]: [str(v), found[i][0][1], round(float(best[i]), 3)] for i, (s, v) in enumerate(zip(scenes, verdict))}
    queries = timed[lang]
    rows = np.array([judge(search(vectors @ e, 5), q) for e, q in zip(encode([q["query"] for q in queries]), queries)], float)
    boot = np.array([rows[rng.integers(0, len(rows), len(rows)), :5].mean(0) for _ in range(4000)])
    lo, hi = np.percentile(boot, [2.5, 97.5], axis=0)
    errors = rows[:, 5][~np.isnan(rows[:, 5])]
    report["moments"][lang] = {
        "queries": len(queries), "results": {n: [round(float(x), 3), round(float(a), 3), round(float(b), 3)] for n, x, a, b in zip(NAMES, rows[:, :5].mean(0), lo, hi)},
        "start_error_median_s_when_video_right": round(float(np.median(errors)), 1), "n_video_right": len(errors),
        "per_query": [{"query": q["query"], "video": q["video"], "video_at_1": bool(r[0]), "moment_at_1": bool(r[2])} for q, r in zip(queries, rows)]}
chance = np.mean([[judge(search(rng.random(len(vectors)), 5), q)[:5] for q in timed["en"]] for _ in range(100)], axis=(0, 1))
report["moments"]["random_scores"] = {n: round(float(x), 3) for n, x in zip(NAMES, chance)}
Path("eval/site.json").write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n")
public = {"videos": report["videos"], "scenes": {k: v["final"] for k, v in report["scenes"].items()},
          "moments": {k: ({a: b for a, b in v.items() if a != "per_query"} if isinstance(v, dict) else v) for k, v in report["moments"].items()}}
bench = json.loads(Path("eval/charades_test.json").read_text())
(web / "data" / "measured.json").write_text(json.dumps({"bench": bench, "site": public}, ensure_ascii=False))
print(json.dumps(public, ensure_ascii=False))
