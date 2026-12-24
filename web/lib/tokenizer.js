// Gemma BPE over the whole sentence, matching the Python `tokenizers` output used for every measurement.
const LENGTH = 64;

export function createTokenizer(json) {
  const vocab = new Map(Object.entries(json.model.vocab));
  const ranks = new Map(json.model.merges.map((m, i) => [Array.isArray(m) ? m.join(" ") : m, i]));
  const encoder = new TextEncoder();

  function bpe(text) {
    let parts = Array.from(text);
    for (;;) {
      let best = Infinity;
      let pair = null;
      for (let i = 0; i + 1 < parts.length; i++) {
        const rank = ranks.get(`${parts[i]} ${parts[i + 1]}`);
        if (rank !== undefined && rank < best) [best, pair] = [rank, [parts[i], parts[i + 1]]];
      }
      if (!pair) return parts;
      const next = [];
      for (let i = 0; i < parts.length; i++) {
        if (parts[i] === pair[0] && parts[i + 1] === pair[1]) {
          next.push(pair[0] + pair[1]);
          i++;
        } else next.push(parts[i]);
      }
      parts = next;
    }
  }

  function tokenIds(token) {
    if (vocab.has(token)) return [vocab.get(token)];
    return Array.from(encoder.encode(token), (b) => vocab.get(`<0x${b.toString(16).toUpperCase().padStart(2, "0")}>`));
  }

  return function ids(sentence) {
    const text = sentence.normalize("NFC").toLowerCase().replaceAll(" ", "▁");
    const out = bpe(text).flatMap(tokenIds).slice(0, LENGTH - 1);
    out.push(1);
    while (out.length < LENGTH) out.push(0);
    return out;
  };
}

// Original token ids -> rows of the pruned word table. A dropped token is spelled with kept, shorter ones.
export function createRemap(json, kept) {
  const row = new Map(kept.map((id, i) => [id, i]));
  const vocab = new Map(Object.entries(json.model.vocab));
  const text = new Map(Array.from(vocab, ([t, i]) => [i, t]));

  return function remap(ids) {
    const out = [];
    for (const id of ids) {
      if (row.has(id)) {
        out.push(row.get(id));
        continue;
      }
      const chars = Array.from(text.get(id) ?? "");
      for (let i = 0; i < chars.length; ) {
        let j = chars.length;
        while (j > i && !row.has(vocab.get(chars.slice(i, j).join("")))) j--;
        out.push(j > i ? row.get(vocab.get(chars.slice(i, j).join(""))) : row.get(3));
        i = Math.max(j, i + 1);
      }
    }
    while (out.length > ids.length) out.pop();
    return out;
  };
}
