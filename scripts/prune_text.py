"""Shrink the SigLIP 2 text tower for the browser: keep only the Latin-script rows of its word table.

Usage: prune_text.py MODEL_DIR OUT_DIR
Writes text.onnx.part0.. (byte split, each under 90 MB) and vocab.json with the kept token ids.
"""
import json, re, sys, unicodedata
from pathlib import Path

import numpy as np
import onnx
from onnx import numpy_helper

src, out = Path(sys.argv[1]), Path(sys.argv[2])
N_LATIN, PART = 48000, 90 * 1000 * 1000
TABLE = "text_model.embeddings.token_embedding.weight_quantized"
VIETNAMESE = set("ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ")
# Any token shaped like a Vietnamese syllable is kept whatever its rank ("voi", "xanh", ...).
VOWELS = "aeiouy" + "".join(VIETNAMESE - {"đ"})
SYLLABLE = re.compile(f"▁?(ngh|ng|nh|ch|gh|gi|kh|ph|th|tr|qu|[bcdđfghjklmnprstvwxz])?[{VOWELS}]{{0,3}}(ng|nh|ch|[cmnptiouy])?")

vocab = json.loads((src / "tokenizer.json").read_text())["model"]["vocab"]


def latin(token):
    return all(c == "▁" or ord(c) < 128 or c in VIETNAMESE or unicodedata.category(c)[0] in "PN" for c in token)


keep = {i for i in range(5)} | {i for t, i in vocab.items() if t.startswith("<0x")}
ordered = sorted((i, t) for t, i in vocab.items() if latin(t))
keep |= {i for i, t in ordered[:N_LATIN]}
keep |= {i for i, t in ordered if len(t.lstrip("▁")) <= 1 or set(t) & VIETNAMESE}
keep |= {i for t, i in vocab.items() if SYLLABLE.fullmatch(t)}
keep = sorted(keep)

model = onnx.load(src / "onnx" / "text_model_quantized.onnx")
table = next(t for t in model.graph.initializer if t.name == TABLE)
table.CopyFrom(numpy_helper.from_array(numpy_helper.to_array(table)[np.array(keep)], TABLE))
del model.graph.value_info[:]
blob = model.SerializeToString()
out.mkdir(parents=True, exist_ok=True)
parts = [blob[i:i + PART] for i in range(0, len(blob), PART)]
for k, part in enumerate(parts):
    (out / f"text.onnx.part{k}").write_bytes(part)
(out / "vocab.json").write_text(json.dumps({"parts": len(parts), "kept": keep}, separators=(",", ":")))
print("kept", len(keep), "rows;", round(len(blob) / 1e6), "MB in", len(parts), "parts")
