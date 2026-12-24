"""Core of the system: frame features, keyframe selection, text encoding and moment proposals.

web/lib/moments.js mirrors uniform_keyframes, spread, smooth and propose; tests keep the two in step.
"""
import subprocess
import unicodedata
from pathlib import Path

import numpy as np

FPS = 1.0          # candidate frames per second
SIZE = 224         # model input
THUMB = 16         # side of the thumbnail used for scene change


def decode(video, fps=FPS):
    """Return uint8 frames [n, SIZE, SIZE, 3] sampled at `fps` (squashed, as the model expects)."""
    cmd = ["ffmpeg", "-v", "error", "-i", str(video), "-vf", f"fps={fps}:round=down,scale={SIZE}:{SIZE}:flags=bilinear",
           "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    raw = subprocess.run(cmd, check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, SIZE, SIZE, 3)


def thumbs(frames):
    """THUMB x THUMB x 3 block means in [0, 1]."""
    k = SIZE // THUMB
    n = len(frames)
    return (frames.reshape(n, THUMB, k, THUMB, k, 3).mean(axis=(2, 4)) / 255).astype(np.float32).reshape(n, -1)


def select_keyframes(th, budget):
    """Pick `budget` frame indices, spending them where the picture changes.

    Cumulative change (plus a floor so static scenes are still covered) is cut into equal parts.
    """
    n = len(th)
    if budget >= n:
        return list(range(n))
    step = np.abs(np.diff(th, axis=0)).mean(axis=1)
    weight = step + max(float(step.mean()), 1e-6)
    cum = np.concatenate([[0.0], np.cumsum(weight)])
    targets = (np.arange(budget) + 0.5) / budget * cum[-1]
    return sorted({int(min(np.searchsorted(cum, t, side="right"), n - 1)) for t in targets})


def uniform_keyframes(n, budget):
    if budget >= n:
        return list(range(n))
    return sorted({int((i + 0.5) * n / budget) for i in range(budget)})


def spread(scores, keys, n):
    """Score timeline at FPS: every candidate second takes the score of the nearest keyframe."""
    keys = np.asarray(keys)
    nearest = np.abs(np.arange(n)[:, None] - keys[None, :]).argmin(axis=1)
    return np.asarray(scores)[nearest]


def smooth(x, radius):
    if radius <= 0:
        return np.asarray(x, dtype=float)
    return np.array([np.mean(x[max(0, i - radius):i + radius + 1]) for i in range(len(x))])


def propose(timeline, duration, alpha, radius, top_k=5):
    """Peaks of the smoothed timeline, grown while the score stays above a share of the peak's prominence.

    Returns [(start_s, end_s, score)] best first, with no two segments overlapping.
    """
    s = smooth(timeline, radius)
    floor = float(np.median(s))
    free = np.ones(len(s), bool)
    out = []
    while free.any() and len(out) < top_k:
        i = int(np.where(free, s, -np.inf).argmax())
        limit = s[i] - alpha * max(s[i] - floor, 0.0)
        lo = hi = i
        while lo > 0 and free[lo - 1] and s[lo - 1] >= limit:
            lo -= 1
        while hi < len(s) - 1 and free[hi + 1] and s[hi + 1] >= limit:
            hi += 1
        free[lo:hi + 1] = False
        out.append((lo / FPS, min((hi + 1) / FPS, duration), float(s[i])))
    return out


def iou(a, b):
    inter = max(0.0, min(a[1], b[1]) - max(a[0], b[0]))
    union = max(a[1], b[1]) - min(a[0], b[0])
    return inter / union if union > 0 else 0.0


class Encoder:
    """SigLIP 2 (ONNX): normalised image and text vectors."""

    def __init__(self, model_dir, vision="vision_model.onnx", text="text_model_quantized.onnx"):
        import onnxruntime as ort
        from tokenizers import Tokenizer
        d = Path(model_dir)
        o = ort.SessionOptions()
        o.intra_op_num_threads = 4
        load = lambda f: ort.InferenceSession(str(d / "onnx" / f), o, providers=["CPUExecutionProvider"]) if f else None
        self.vision, self.text = load(vision), load(text)
        self.tok = Tokenizer.from_file(str(d / "tokenizer.json"))
        self.tok.no_padding(), self.tok.no_truncation()  # the file pads to 64, which would put <eos> after the padding

    def images(self, frames, batch=8):
        out = []
        for i in range(0, len(frames), batch):
            x = frames[i:i + batch].astype(np.float32).transpose(0, 3, 1, 2) / 127.5 - 1
            out.append(self.vision.run(["pooler_output"], {"pixel_values": x})[0])
        v = np.concatenate(out)
        return v / np.linalg.norm(v, axis=1, keepdims=True)

    def ids(self, sentence, length=64):
        ids = self.tok.encode(unicodedata.normalize("NFC", sentence).lower(), add_special_tokens=False).ids[:length - 1] + [1]  # <eos>
        return ids + [0] * (length - len(ids))

    def texts(self, sentences):
        out = [self.text.run(["pooler_output"], {"input_ids": np.array([self.ids(s)], np.int64)})[0][0]
               for s in sentences]
        v = np.stack(out)
        return v / np.linalg.norm(v, axis=1, keepdims=True)
