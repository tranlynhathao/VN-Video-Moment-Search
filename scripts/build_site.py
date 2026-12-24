"""Write the page's index: one vector per 4 s of every video, with the settings frozen on Charades dev.

Usage: build_site.py FEATS_DIR
"""
import io, json, subprocess, sys
from pathlib import Path

import numpy as np
from PIL import Image

import moments as m

feats, web = Path(sys.argv[1]), Path("web")
report = json.loads(Path("eval/charades_test.json").read_text())
_, alpha, radius = report["chosen_on_dev"]["uniform_4s"]
sources = json.loads((web / "data" / "sources.json").read_text())
videos, blocks, offset = [], [], 0
for key, meta in sources.items():
    f = np.load(feats / f"{key}.npz")
    n = len(f["v"])
    keys = m.uniform_keyframes(n, max(1, round(n / 4)))
    sheet = Image.new("RGB", (160 * 10, 90 * ((len(keys) + 9) // 10)))
    for i, t in enumerate(keys):   # one thumbnail per indexed second
        raw = subprocess.check_output(["ffmpeg", "-v", "error", "-ss", str(t), "-i", str(web / "videos" / f"{key}.mp4"),
                                       "-frames:v", "1", "-vf", "scale=160:90:force_original_aspect_ratio=decrease",
                                       "-f", "image2pipe", "-c:v", "png", "-"])
        frame = Image.open(io.BytesIO(raw))
        sheet.paste(frame, (i % 10 * 160 + (160 - frame.width) // 2, i // 10 * 90 + (90 - frame.height) // 2))
    (web / "data" / "thumbs").mkdir(exist_ok=True)
    sheet.save(web / "data" / "thumbs" / f"{key}.jpg", quality=72)
    blocks.append(f["v"][keys].astype("<f4"))
    videos.append({"id": key, "n": n, "duration": round(float(f["dur"]), 2), "offset": offset, "count": len(keys), **meta})
    offset += len(keys)
np.concatenate(blocks).tofile(web / "data" / "index.bin")
config = {"spacing": 4, "alpha": alpha, "radius": radius, "dim": 768,
          "template": report["vietnamese"]["template_chosen_on_dev"], "videos": videos}
(web / "data" / "index.json").write_text(json.dumps(config, ensure_ascii=False, indent=1))
print(len(videos), "videos", offset, "keyframes", round(sum(v["duration"] for v in videos) / 60, 1), "minutes")
