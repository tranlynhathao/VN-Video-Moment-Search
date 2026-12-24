"""Record what the Python side computes, so the JavaScript side can be held to it.

Usage: make_fixtures.py MODEL_DIR
"""
import json, sys
from pathlib import Path

import numpy as np

sys.path.insert(0, "scripts")
import moments as m
from webmodel import WebText

text = WebText(sys.argv[1], "web/models")
queries = [q["query"] for q in json.loads(Path("eval/queries_vi.json").read_text())["queries"]]
extra = ["Người mặc áo đỏ băng qua đường!", "a photo of a red bus", "  hai   khoảng trắng  ", "Đà Nẵng 2026, giá 15.000đ",
         "emoji 🚀 và chữ Hán 火箭", "supercalifragilisticexpialidocious", "ô tô\ttải", "x" * 200]
sentences = queries + [f"a photo of {q}" for q in queries] + extra
tokens = [{"text": s, "ids": text.tok.ids(s), "rows": text.rows(s)} for s in sentences]

rng = np.random.default_rng(3)
proposals = []
for case in range(60):
    n = int(rng.integers(3, 90))
    keys = m.uniform_keyframes(n, max(1, round(n / 4)))
    scores = [round(float(x), 4) for x in rng.random(len(keys))]
    alpha, radius, dur = float(rng.choice([0.2, 0.5, 0.8])), int(rng.integers(0, 4)), n - 0.3
    proposals.append({"n": n, "keys": keys, "scores": scores, "alpha": alpha, "radius": radius, "duration": dur,
                      "out": m.propose(m.spread(scores, keys, n), dur, alpha, radius)})
Path("tests/fixtures.json").write_text(json.dumps({"tokens": tokens, "proposals": proposals}, ensure_ascii=False))
print(len(tokens), "sentences,", sum(any(i not in text.row for i in t["ids"]) for t in tokens), "with a dropped token")
