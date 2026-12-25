# VN Video Moment Search

Type a sentence in Vietnamese, such as "thác nước đổ trắng xóa" (white water pouring over falls), and jump to the matching moment in a set of videos. Each result has a start and an end second. The search runs in the browser, with no server and no API.

**Live demo:** https://tranlynhathao.github.io/VN-Video-Moment-Search/

The page is a light table. All 608 indexed frames lie on it as strips of film, a frame is as bright as its score, the eight best segments are circled, and a magnifier travels to the one you pick and opens into the video. It opens on a finished search. Six sample sentences have their text vectors stored with the page, so they answer without loading the model. A sentence of your own loads the runtime, the tokenizer and the text model once, about 170 MB. You can also add a video from your own machine. It is not uploaded.

This is a second take on an earlier retrieval system, [AIC2025-Qualification](https://github.com/tranlynhathao/AIC2025-Qualification).

<p align="center"><img src="docs/diagrams/pipeline.svg" width="830" alt="Ahead of time: Commons videos are cut to 360p without audio, one frame is taken every 4 seconds, the SigLIP 2 image model turns each frame into a vector, and vectors and thumbnails form the index. At each search, in the browser: the Vietnamese sentence goes through a cut-down SigLIP 2 text model, every second of every video is scored against it, and the page returns segments with a start and an end."></p>

## Results

**With Vietnamese sentences, the first result on the Charades-STA benchmark is no better than always guessing the most common segment.** It is 26.0% on 100 Vietnamese queries, against 28.4% for the guess on the whole test set.

A result is correct when the returned segment and the true one have an intersection over union (IoU) of 0.5 or more. Brackets are 95% bootstrap intervals, resampled over videos for Charades-STA and over queries for the page's own videos.

### Charades-STA: search inside one video

140 held-out videos, 416 English queries, scored once. Source: [`eval/charades_test.json`](eval/charades_test.json).

| Method | Correct at rank 1 | Correct in top 5 |
| --- | --- | --- |
| **One frame every 4 s (in the page)** | 35.1% (29.2 to 41.3) | 44.2% (38.5 to 50.4) |
| One frame every 2 s | 38.0% (31.6 to 44.8) | 45.0% (38.7 to 51.6) |
| Frames chosen by scene change, 4 s budget | 35.6% (30.2 to 41.7) | 44.0% (38.1 to 50.4) |
| Frames chosen by scene change, 2 s budget | 38.0% (32.6 to 43.8) | 46.4% (41.0 to 52.1) |
| Most common segment, video not looked at | 28.4% (22.7 to 34.5) | 28.4% (22.7 to 34.5) |
| Whole video | 0.5% (0.0 to 1.6) | 0.5% (0.0 to 1.6) |

- Settings were chosen on 60 other videos. Sampling every 4 s was fixed before the test set was opened.
- Choosing frames by scene change did not beat even sampling: +0.5 points (−6.2 to +7.1) at the 4 s budget. The page uses even sampling because it is simpler.
- The margin over the guess is small. Only the 2 s scene variant has a paired test against it: +9.6 points (+1.1 to +17.6).

### The same benchmark in Vietnamese

100 test queries were translated into Vietnamese. The true segments are those of the dataset.

| 100 queries | Correct at rank 1 | Correct in top 5 |
| --- | --- | --- |
| Vietnamese | 26.0% (17.4 to 35.0) | 35.0% (25.8 to 44.5) |
| English | 29.0% (19.2 to 39.6) | 40.0% (29.4 to 51.1) |

Vietnamese minus English at rank 1: −3.0 points (−13.3 to +6.7). The translations were made in one pass and have not been checked by real users or a second reader.

### The page's videos: search across all of them

40 Vietnamese queries over 17 videos, 40.5 minutes. Source: [`eval/site.json`](eval/site.json), queries in [`eval/queries_vi.json`](eval/queries_vi.json).

| 40 queries | This page | Random |
| --- | --- | --- |
| Right video at rank 1 | 75.0% (60.0 to 87.5) | 6.1% |
| Right video in top 5 | 90.0% (80.0 to 97.5) | 26.8% |
| Right segment (IoU 0.5) at rank 1 | 30.0% (15.0 to 45.0) | 0.4% |
| Right segment (IoU 0.5) in top 5 | 45.0% (30.0 to 60.0) | 1.1% |
| Rank 1 starts inside the wanted scene (±4 s) | 42.5% (27.5 to 57.5) | 2.0% |

Finding the video works much better than finding the segment. Many scenes last for minutes while the returned segment is shorter, so it misses IoU 0.5. When the video is right (30 queries), the median error of the start second is 7.0 s.

The queries and their segments were written from contact sheets (one frame every 4 s) before the model was run on these videos. They were made in one pass and have not been checked by real users or a second person. Expect about 4 s of error in the segments.

## Limits

- The model looks at single frames. It does not hear the audio or follow the order of actions.
- Benchmark scores are low. This is a general image model, not trained to localise moments, and Charades-STA asks about short indoor actions.
- There is always a result, even when no video shows what you describe.
- Two of the six sample sentences are wrong at rank 1 and are kept as they are. "voi con nằm nghỉ" (baby elephant resting) returns a street scene, and the elephant video comes eighth. "tên lửa rời bệ phóng trong đêm" (rocket leaving the pad at night) returns a launch under a dim sky. The night launch comes third.
- Wording matters. "voi con nằm nghỉ trên đất đỏ" (resting on red soil) does find the elephant.
- The sample on the site's own videos is small: 40 queries.
- Your own videos are read by an int8 version of the image model. Its accuracy has not been measured.
- The page loads ONNX Runtime Web from jsDelivr and the tokenizer and image model from Hugging Face.

## Run

The page needs no build step.

```bash
python3 scripts/serve.py 8813     # then open http://127.0.0.1:8813/
```

Tests need Node 22, Python 3.12 and NumPy:

```bash
npm ci && npx playwright install chromium
python -m unittest discover -s tests -p "test_*.py"
TOKENIZER_JSON=models/siglip2/tokenizer.json npm test
npm run test:browser              # LIVE=1 also compares the stored vectors with the live model
```

Rebuild the index, the models and the results (also needs ffmpeg):

```bash
pip install -r requirements.txt
hf download onnx-community/siglip2-base-patch16-224-ONNX --revision dedd1e35000301332db9d8d769b3c0f9d5af72ad --local-dir models/siglip2 \
  --include tokenizer.json onnx/vision_model.onnx onnx/text_model_quantized.onnx

python scripts/get_charades.py data/charades 200   # benchmark videos, non-commercial research use only
python scripts/features.py data/charades data/feats models/siglip2
# eval_charades.py also reads data/vi_queries.json (160 translations, not in the repo because they derive from Charades)
python scripts/eval_charades.py data models/siglip2 eval/charades_test.json --test

python scripts/features.py web/videos data/site_feats models/siglip2
python scripts/build_site.py data/site_feats
python scripts/prune_text.py models/siglip2 web/models
python scripts/eval_site.py models/siglip2
node scripts/make_examples.mjs                     # stored vectors of the sample sentences
```

## Sources and licences

Code: [Apache 2.0](LICENSE). Videos, images, data, models and fonts keep their own licences.

- **Model:** [SigLIP 2 base](https://huggingface.co/google/siglip2-base-patch16-224) (Apache 2.0), ONNX export by onnx-community. The text model in `web/models` has its word table cut to Latin-script entries and Vietnamese syllables.
- **Videos and thumbnails:** Wikimedia Commons, each under its own licence, listed on the page and in [`web/data/sources.json`](web/data/sources.json). Videos were scaled to 360p and the audio removed.
- **Benchmark:** Charades and Charades-STA, for non-commercial research only. Not included.
- **Runtime:** [ONNX Runtime Web](https://onnxruntime.ai/) 1.31.1 (MIT).
- **Fonts:** Be Vietnam Pro and Chivo Mono (OFL).
