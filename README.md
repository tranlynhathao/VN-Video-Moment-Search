# VN Video Moment Search

Describe a scene, such as "white water pouring over a waterfall", and jump to the moment in a set of videos. Each result has a start and an end second. If no video shows the scene, the page says so. The search runs in the browser, with no server and no API.

**Live demo:** https://tranlynhathao.github.io/VN-Video-Moment-Search/

The page is one screen. The moments found are listed on the left and the one you pick plays in the middle. Below, all 17 videos lie as strips of their 608 indexed frames, each with its match score over time. Found segments are framed on the strips, with a broken frame for a guess. When nothing fits, the page says so and marks nothing.

<p align="center"><img src="docs/img/search.png" width="830" alt="The page after a search for white water pouring over a waterfall: a list of five moments with their times on the left, the video at the first moment in the middle, and below it the strips of all videos with the found segments framed in red."></p>

It opens on a finished search. Seven sample sentences have their text vectors stored with the page, so they answer without loading the model. A sentence of your own loads the runtime, the tokenizer and the text model once, about 170 MB. You can also add a video from your own machine. It is not uploaded.

This is a second take on an earlier retrieval system, [AIC2025-Qualification](https://github.com/tranlynhathao/AIC2025-Qualification).

<p align="center"><img src="docs/diagrams/pipeline.svg" width="830" alt="Ahead of time: Commons videos are cut to 360p without audio, one frame is taken every 4 seconds, the SigLIP 2 image model turns each frame into a vector, and vectors and thumbnails form the index. At each search, in the browser: the sentence goes through a cut-down SigLIP 2 text model, every second of every video is scored against it, and the page returns segments with a start and an end, or says that the scene is in none of the videos."></p>

## Results

Brackets are 95% intervals.

### Does it find the scene, and does it say when there is none?

The first version of this page always showed eight moments. Asked for a tiger hunting, which no video shows, it showed street food and a rocket.

Two limits on the match score now decide. Above the upper one a moment is shown as a match, between the two it is offered as a guess, and below the lower one it is not shown. The limits were chosen on 160 scenes. Another 74 short questions, such as "locomotive" or "tornado", were labelled before the model saw them and scored once ([`eval/scenes.tsv`](eval/scenes.tsv), [`eval/site.json`](eval/site.json)):

| | English | Vietnamese |
| --- | --- | --- |
| **32 scenes that a video shows:** right video first | 91% (76 to 97) | 59% (42 to 74) |
| shown as a match | 21 of 32 | 13 of 32 |
| offered as a guess | 8 of 32 | 11 of 32 |
| wrongly refused | 3 of 32 | 8 of 32 |
| **42 scenes that no video shows:** refused | 41 of 42 | 38 of 42 |
| offered as a guess | 1 of 42 | 3 of 42 |
| wrongly shown as a match | 0 of 42 | 1 of 42 |

- When the page shows a match in English, the first one was in the right video 21 of 21 times.
- It wrongly refused "railway tracks", "trash can" and "sydney opera house".
- **Vietnamese is clearly worse.** The page is built for English.
- A first rule with a single limit was dropped: it refused 10 of 30 short questions about scenes that are there, "elephant" among them. Those questions then joined the 160.
- The questions were made up for this test. Nobody else has checked the labels, and no real users were asked.

### The exact moment

40 longer sentences with start and end times over 17 videos, 40.5 minutes ([`eval/queries_en.json`](eval/queries_en.json), [`eval/queries_vi.json`](eval/queries_vi.json)). A moment is correct when it and the true one have an intersection over union (IoU) of 0.5 or more.

| 40 sentences | English | Vietnamese | Random |
| --- | --- | --- | --- |
| Right video at rank 1 | 92.5% (82.5 to 100.0) | 75.0% (60.0 to 87.5) | 6.1% |
| Right video in top 5 | 100.0% (100.0 to 100.0) | 90.0% (80.0 to 97.5) | 27.1% |
| Right moment at rank 1 | 40.0% (25.0 to 55.0) | 30.0% (17.5 to 45.0) | 0.2% |
| Right moment in top 5 | 57.5% (42.5 to 72.5) | 45.0% (30.0 to 60.0) | 1.0% |
| Rank 1 starts inside the wanted scene (±4 s) | 52.5% (37.5 to 67.5) | 42.5% (27.5 to 57.5) | 1.5% |

Finding the video works much better than finding the exact moment. Many scenes last for minutes while the returned segment is shorter, so it misses IoU 0.5. When the video is right, the start is off by a median of 7.0 s.

The sentences and times were written from contact sheets (one frame every 4 s) before the model was run on these videos. They were made in one pass and have not been checked by a second person. Expect about 4 s of error in the times.

### Public benchmark: Charades-STA, search inside one video

Intervals here come from a bootstrap over videos.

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

## Limits

- The model looks at single frames. It does not hear the audio or follow the order of actions.
- Benchmark scores are low. This is a general image model, not trained to localise moments, and Charades-STA asks about short indoor actions.
- Wording matters. If a scene is refused, other words may find it.
- The page's own test is small: 32 scenes that are there and 42 that are not.
- Your own videos are read by an int8 version of the image model. Neither its accuracy nor the two limits have been checked on such videos.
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
- **Fonts:** Archivo (OFL).
