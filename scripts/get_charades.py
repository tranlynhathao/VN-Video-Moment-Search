"""Fetch a video-level subset of the Charades-STA test split (research use only).

Videos are read one by one from the official 480p archive with HTTP range requests.
"""
import json, random, sys
from collections import defaultdict
from pathlib import Path

from huggingface_hub import hf_hub_download
from remotezip import RemoteZip

ZIP = "https://ai2-public-datasets.s3-us-west-2.amazonaws.com/charades/Charades_v1_480.zip"
data, n_videos, seed = Path(sys.argv[1]), int(sys.argv[2]), 13

ann = hf_hub_download("jwnt4/charades-sta-test", "charades_sta_test.txt", repo_type="dataset", local_dir=data)
queries = defaultdict(list)
for line in Path(ann).read_text().splitlines():
    head, text = line.split("##", 1)
    vid, start, end = head.split()
    if float(end) > float(start):
        queries[vid].append({"query": text.strip(), "start": float(start), "end": float(end)})

vids = sorted(random.Random(seed).sample(sorted(queries), n_videos))
(data / "subset.json").write_text(json.dumps({v: queries[v] for v in vids}, indent=1))
with RemoteZip(ZIP) as z:
    for i, v in enumerate(vids):
        out = data / f"{v}.mp4"
        if not out.exists():
            out.with_suffix(".part").write_bytes(z.read(f"Charades_v1_480/{v}.mp4"))
            out.with_suffix(".part").rename(out)
        if i % 25 == 0:
            print(i, v, flush=True)
print("queries", sum(len(queries[v]) for v in vids), "of videos", len(vids), "/", len(queries))
