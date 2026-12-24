"""The exact text encoder the page runs: pruned word table plus the id remap of web/lib/tokenizer.js."""
import json
from pathlib import Path

import numpy as np

from moments import Encoder


class WebText:
    def __init__(self, model_dir, web_models):
        import onnxruntime as ort
        web = Path(web_models)
        info = json.loads((web / "vocab.json").read_text())
        blob = b"".join((web / f"text.onnx.part{k}").read_bytes() for k in range(info["parts"]))
        self.session = ort.InferenceSession(blob, providers=["CPUExecutionProvider"])
        self.tok = Encoder(model_dir, vision=None, text=None)
        self.vocab = json.loads((Path(model_dir) / "tokenizer.json").read_text())["model"]["vocab"]
        self.token = {i: t for t, i in self.vocab.items()}
        self.row = {i: k for k, i in enumerate(info["kept"])}

    def rows(self, sentence):
        ids, out = self.tok.ids(sentence), []
        for i in ids:
            if i in self.row:
                out.append(self.row[i])
                continue
            chars, a = self.token.get(i, ""), 0
            while a < len(chars):
                b = len(chars)
                while b > a and self.vocab.get(chars[a:b]) not in self.row:
                    b -= 1
                out.append(self.row[self.vocab[chars[a:b]]] if b > a else self.row[3])
                a = max(b, a + 1)
        return out[:len(ids)]

    def texts(self, sentences):
        v = np.stack([self.session.run(["pooler_output"], {"input_ids": np.array([self.rows(s)], np.int64)})[0][0]
                      for s in sentences])
        return v / np.linalg.norm(v, axis=1, keepdims=True)
