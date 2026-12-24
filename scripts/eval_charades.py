"""Moment retrieval inside one video on a Charades-STA subset.

Usage: eval_charades.py DATA_DIR MODEL_DIR OUT.json [--test]
Settings are chosen on the dev videos only; --test scores the held-out videos once.
"""
import json, random, sys
from pathlib import Path

import numpy as np

import moments as m

data, model, out = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3])
subset = json.loads((data / "charades" / "subset.json").read_text())
vids = sorted(subset)
random.Random(7).shuffle(vids)
dev, test = vids[:60], vids[60:]
TEMPLATES = ["{}", "a photo of {}", "this is a photo of {}."]
VI_TEMPLATES = ["{}", "a photo of {}", "bức ảnh {}"]
ALPHAS, RADII, SPACING = [0.2, 0.35, 0.5, 0.65, 0.8], [0, 1, 2, 3], [2, 4]

feats = {v: dict(np.load(data / "feats" / f"{v}.npz")) for v in vids}
cache = data / "text_cache.npz"
store = dict(np.load(cache)) if cache.exists() else {}
todo = [t.format(q["query"].rstrip(".").lower()) for v in vids for q in subset[v] for t in TEMPLATES]
vi = json.loads((data / "vi_queries.json").read_text())   # Vietnamese translations of 60 dev + 100 test queries
todo += [t.format(q["vi"].lower()) for part in vi.values() for q in part for t in VI_TEMPLATES]
todo = [s for s in dict.fromkeys(todo) if s not in store]
if todo:
    enc = m.Encoder(model, vision=None)
    store.update(zip(todo, enc.texts(todo).astype(np.float16)))
    np.savez_compressed(cache, **store)


def predict(v, sentence, kind, spacing, alpha, radius):
    f = feats[v]
    n, dur = len(f["v"]), float(f["dur"])
    budget = max(1, round(n / spacing))
    keys = m.select_keyframes(f["th"], budget) if kind == "scene" else m.uniform_keyframes(n, budget)
    scores = f["v"][keys].astype(np.float32) @ store[sentence].astype(np.float32)
    return [(a, b) for a, b, _ in m.propose(m.spread(scores, keys, n), dur, alpha, radius)]


def rows(videos, predictor):
    """One row per query: video, R1@0.3, R1@0.5, R5@0.5, IoU, start error."""
    res = []
    for v in videos:
        for q in subset[v]:
            gold = (q["start"], q["end"])
            p = predictor(v, q)
            top = m.iou(p[0], gold)
            res.append((v, top >= 0.3, top >= 0.5, any(m.iou(x, gold) >= 0.5 for x in p[:5]),
                        top, abs(p[0][0] - gold[0])))
    return res


NAMES = ["R1@0.3", "R1@0.5", "R5@0.5", "mIoU", "start_err_median_s"]


def summary(res, boot=2000):
    groups = {}
    for r in res:
        groups.setdefault(r[0], []).append([float(x) for x in r[1:]])
    g = [np.array(x) for x in groups.values()]
    stat = lambda a: [*a[:, :4].mean(0), np.median(a[:, 4])]
    rng = np.random.default_rng(0)
    bs = np.array([stat(np.concatenate([g[i] for i in rng.integers(0, len(g), len(g))])) for _ in range(boot)])
    lo, hi = np.percentile(bs, [2.5, 97.5], axis=0)
    return {k: [round(float(x), 4), round(float(a), 4), round(float(b), 4)]
            for k, x, a, b in zip(NAMES, stat(np.concatenate(g)), lo, hi)}


def paired(a, b, col=2, boot=4000):
    """Difference a - b with a 95% interval, resampling videos."""
    d = {}
    for x, y in zip(a, b):
        d.setdefault(x[0], []).append(float(x[col]) - float(y[col]))
    g = list(d.values())
    rng = np.random.default_rng(1)
    bs = [np.mean(np.concatenate([g[i] for i in rng.integers(0, len(g), len(g))])) for _ in range(boot)]
    return [round(float(v), 4) for v in (np.mean(np.concatenate(g)), *np.percentile(bs, [2.5, 97.5]))]


def run(kind, spacing, template, alpha, radius):
    return lambda v, q: predict(v, template.format(q["query"].rstrip(".").lower()), kind, spacing, alpha, radius)


chosen = {}
for kind in ["uniform", "scene"]:
    for sp in SPACING:
        grid = [(t, a, r) for t in TEMPLATES for a in ALPHAS for r in RADII]
        score = lambda c: np.mean([x[2] + x[4] for x in rows(dev, run(kind, sp, *c))])
        chosen[f"{kind}_{sp}s"] = max(grid, key=score)

# Baselines that never look at the video.
fracs = [(a / 20, b / 20) for a in range(20) for b in range(a + 1, 21)]
prior = lambda f: (lambda v, q: [(f[0] * float(feats[v]["dur"]), f[1] * float(feats[v]["dur"]))])
best_prior = max(fracs, key=lambda f: np.mean([x[2] + x[4] for x in rows(dev, prior(f))]))

split = test if "--test" in sys.argv else dev
methods = {"whole_video": prior((0.0, 1.0)), "dev_prior": prior(best_prior)}
for name, c in chosen.items():
    kind, sp = name.split("_")
    methods[name] = run(kind, int(sp[:-1]), *c)
res = {k: rows(split, p) for k, p in methods.items()}
report = {"split": "test" if "--test" in sys.argv else "dev", "videos": len(split),
          "queries": len(res["whole_video"]), "chosen_on_dev": chosen, "dev_prior": best_prior,
          "results": {k: summary(v) for k, v in res.items()},
          "paired_R1@0.5": {
              "scene_minus_uniform_2s": paired(res["scene_2s"], res["uniform_2s"]),
              "scene_minus_uniform_4s": paired(res["scene_4s"], res["uniform_4s"]),
              "scene_2s_minus_dev_prior": paired(res["scene_2s"], res["dev_prior"])}}


def vi_rows(part, template, language):
    """Same queries in Vietnamese or English, scored with the configuration frozen for English."""
    _, alpha, radius = chosen["uniform_4s"]
    res = []
    for r in vi[part]:
        v, q = r["video"], subset[r["video"]][r["index"]]
        assert q["query"] == r["en"]
        sentence = (template.format(r["vi"].lower()) if language == "vi" else
                    chosen["uniform_4s"][0].format(q["query"].rstrip(".").lower()))
        p = predict(v, sentence, "uniform", 4, alpha, radius)
        gold = (q["start"], q["end"])
        top = m.iou(p[0], gold)
        res.append((v, top >= 0.3, top >= 0.5, any(m.iou(x, gold) >= 0.5 for x in p[:5]), top, abs(p[0][0] - gold[0])))
    return res


vi_template = max(VI_TEMPLATES, key=lambda t: np.mean([x[2] + x[4] for x in vi_rows("dev", t, "vi")]))
part = report["split"]
a, b = vi_rows(part, vi_template, "vi"), vi_rows(part, vi_template, "en")
report["vietnamese"] = {"queries": len(a), "template_chosen_on_dev": vi_template, "vi": summary(a), "en_same_queries": summary(b),
                        "paired_vi_minus_en_R1@0.5": paired(a, b)}
out.write_text(json.dumps(report, indent=1))
for k, v in report["results"].items():
    print(f"{k:12s}", " ".join(f"{n}={v[n][0]:.3f}" for n in NAMES))
print(report["paired_R1@0.5"])
print(json.dumps(report["vietnamese"], ensure_ascii=False))
