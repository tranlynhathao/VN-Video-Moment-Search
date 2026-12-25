// Loads the video index the page searches. The tests load it the same way.
export async function loadIndex(base) {
  const get = async (path) => {
    const res = await fetch(new URL(path, base));
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return res;
  };
  const config = await (await get("data/index.json")).json();
  const all = new Float32Array(await (await get("data/index.bin")).arrayBuffer());
  const dim = config.dim;
  const videos = config.videos.map((v) => ({
    ...v,
    src: `videos/${v.id}.mp4`,
    thumbs: `data/thumbs/${v.id}.jpg`,
    frames: `data/frames/${v.id}.webp`,
    vectors: Array.from({ length: v.count }, (_, i) => all.subarray((v.offset + i) * dim, (v.offset + i + 1) * dim)),
  }));
  return { config, videos };
}

// Stored text vectors of the sample sentences, keyed by the exact sentence.
export async function loadExamples(base) {
  const data = await (await fetch(new URL("data/examples.json", base))).json();
  return new Map(data.items.map((x) => [x.sentence, new Float32Array(Uint8Array.from(atob(x.vector), (c) => c.charCodeAt(0)).buffer)]));
}
