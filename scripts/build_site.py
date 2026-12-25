"""Write the page's index: one vector per 4 s of every video, with the settings frozen on Charades dev.

Usage: build_site.py FEATS_DIR
"""
import io, json, subprocess, sys
from pathlib import Path

import numpy as np
from PIL import Image

import moments as m

web = Path("web")


def frames(key, seconds, width, target, quality):
    """One picture per indexed second, ten in a row."""
    height = width * 9 // 16
    sheet = Image.new("RGB", (width * 10, height * ((len(seconds) + 9) // 10)))
    for i, t in enumerate(seconds):
        raw = subprocess.check_output(["ffmpeg", "-v", "error", "-ss", str(t), "-i", str(web / "videos" / f"{key}.mp4"),
                                       "-frames:v", "1", "-vf", f"scale={width}:{height}:force_original_aspect_ratio=decrease",
                                       "-f", "image2pipe", "-c:v", "png", "-"])
        frame = Image.open(io.BytesIO(raw))
        sheet.paste(frame, (i % 10 * width + (width - frame.width) // 2, i // 10 * height + (height - frame.height) // 2))
    target.parent.mkdir(exist_ok=True)
    sheet.save(target, quality=quality)


feats = Path(sys.argv[1])
report = json.loads(Path("eval/charades_test.json").read_text())
_, alpha, radius = report["chosen_on_dev"]["uniform_4s"]
sources = json.loads((web / "data" / "sources.json").read_text())
videos, blocks, offset = [], [], 0
for key, meta in sources.items():
    f = np.load(feats / f"{key}.npz")
    n = len(f["v"])
    keys = m.uniform_keyframes(n, max(1, round(n / 4)))
    frames(key, keys, 160, web / "data" / "thumbs" / f"{key}.jpg", 72)   # the film on the table
    frames(key, keys, 320, web / "data" / "frames" / f"{key}.webp", 66)  # under the magnifier
    blocks.append(f["v"][keys].astype("<f4"))
    videos.append({"id": key, "n": n, "duration": round(float(f["dur"]), 2), "offset": offset, "count": len(keys), **meta})
    offset += len(keys)
np.concatenate(blocks).tofile(web / "data" / "index.bin")
config = {"spacing": 4, "alpha": alpha, "radius": radius, "dim": 768,
          "template": report["vietnamese"]["template_chosen_on_dev"],
          "sure": 0.119, "maybe": 0.104,   # chosen on the "choose" scenes of eval/scenes.tsv: scripts/eval_site.py
          "videos": videos}
(web / "data" / "index.json").write_text(json.dumps(config, ensure_ascii=False, indent=1))
print(len(videos), "videos", offset, "keyframes", round(sum(v["duration"] for v in videos) / 60, 1), "minutes")
