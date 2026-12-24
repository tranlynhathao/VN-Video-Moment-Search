"""Frame features for every video in a folder: <out>/<name>.npz with v (vectors), th (thumbnails), dur."""
import subprocess, sys
from pathlib import Path

import numpy as np

from moments import Encoder, decode, thumbs

src, out, model = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
out.mkdir(parents=True, exist_ok=True)
enc = Encoder(model, text=None)
for i, video in enumerate(sorted(src.glob("*.mp4"))):
    target = out / f"{video.stem}.npz"
    if target.exists():
        continue
    frames = decode(video)
    dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                         "-of", "csv=p=0", str(video)]))
    np.savez_compressed(target, v=enc.images(frames).astype(np.float16), th=thumbs(frames), dur=dur)
    if i % 20 == 0:
        print(i, video.stem, len(frames), flush=True)
print("done")
