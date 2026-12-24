"""Contact sheets (one frame every STEP seconds, time printed on each) used to write the query labels.

Usage: sheets.py VIDEO_DIR OUT_DIR STEP
"""
import io, subprocess, sys
from pathlib import Path

from PIL import Image, ImageDraw

src, out, step = Path(sys.argv[1]), Path(sys.argv[2]), int(sys.argv[3])
out.mkdir(parents=True, exist_ok=True)
W, H, COLS, ROWS = 256, 144, 5, 6
for video in sorted(src.glob("*.mp4")):
    dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                         "-of", "csv=p=0", str(video)]))
    times = list(range(0, int(dur), step))
    for page in range(0, len(times), COLS * ROWS):
        sheet = Image.new("RGB", (W * COLS, H * ROWS))
        for i, t in enumerate(times[page:page + COLS * ROWS]):
            raw = subprocess.check_output(["ffmpeg", "-v", "error", "-ss", str(t), "-i", str(video), "-frames:v", "1",
                                           "-vf", f"scale={W}:{H}:force_original_aspect_ratio=decrease",
                                           "-f", "image2pipe", "-c:v", "png", "-"])
            frame = Image.open(io.BytesIO(raw))
            x, y = i % COLS * W, i // COLS * H
            sheet.paste(frame, (x + (W - frame.width) // 2, y + (H - frame.height) // 2))
            d = ImageDraw.Draw(sheet)
            d.rectangle([x, y, x + 34, y + 14], fill="black")
            d.text((x + 3, y + 2), f"{t}s", fill="yellow")
        sheet.save(out / f"{video.stem}-{page // (COLS * ROWS) + 1}.jpg", quality=80)
