// Tables are filled from the evaluation files, so the page cannot drift from them.
// The files hold four decimals, so ties are rounded up from the integer, not from the binary fraction.
const pct = (x) => (Math.round(Math.round(x * 10000) / 10) / 10).toLocaleString("en-GB") + "%";

function cell(row, value) {
  const td = row.insertCell();
  td.className = "n";
  if (Array.isArray(value)) td.append(pct(value[0]), Object.assign(document.createElement("small"), { textContent: `${pct(value[1])} – ${pct(value[2])}` }));
  else td.textContent = value;
}

function table(id, head, rows) {
  const t = document.getElementById(id);
  const tr = t.createTHead().insertRow();
  for (const h of head) tr.append(Object.assign(document.createElement("th"), { textContent: h }));
  const body = t.createTBody();
  for (const [name, ...values] of rows) {
    const row = body.insertRow();
    row.insertCell().textContent = name;
    values.forEach((v) => cell(row, v));
  }
}

const { bench, site } = await (await fetch("data/measured.json")).json();
const r = bench.results;
const vi = bench.vietnamese;
table("t-bench", ["Charades-STA, searching one video", "Right at rank 1", "Right in the top 5"], [
  ["This page (one frame every 4 seconds)", r.uniform_4s["R1@0.5"], r.uniform_4s["R5@0.5"]],
  ["Frames chosen by scene change", r.scene_4s["R1@0.5"], r.scene_4s["R5@0.5"]],
  ["Always guess the most common segment, video not looked at", r.dev_prior["R1@0.5"], r.dev_prior["R5@0.5"]],
  [`This page, ${vi.queries} of the sentences put into Vietnamese`, vi.vi["R1@0.5"], vi.vi["R5@0.5"]],
  [`The same ${vi.queries} sentences in English`, vi.en_same_queries["R1@0.5"], vi.en_same_queries["R5@0.5"]],
]);
document.getElementById("n-bench").textContent =
  `${bench.videos} videos held back, ${bench.queries} sentences, scored once; the times were set by the makers of the data set. Its videos are for research only, so they are not on this page.`;
// Every scene of the final test as one frame: shown and circled, circled as a guess, or refused.
const { en, vi: viet } = site.scenes;
const here = en.in_a_video;
const away = en.in_no_video;
const film = (counts, names) => {
  const strip = Object.assign(document.createElement("div"), { className: "film", ariaHidden: "true" });
  counts.forEach((n, i) => { for (let k = 0; k < n; k++) strip.append(Object.assign(document.createElement("i"), { className: names[i] })); });
  return strip;
};
const line = (html) => Object.assign(document.createElement("p"), { innerHTML: html });
document.getElementById("tally").append(
  film([here.sure[0], here.maybe[0], here.no[0]], ["moment", "video", ""]),
  line(`<b>${here.sure[1]} scenes that a video shows.</b> ${here.sure[0]} are marked as a match (red), ${here.maybe[0]} are offered as a guess (light) and ${here.no[0]} are wrongly refused (dark). The right video comes first for ${en.right_video_first[0]} of them.`),
  film([away.no[0], away.maybe[0], away.sure[0]], ["", "video", "moment"]),
  line(`<b>${away.no[1]} scenes that no video shows.</b> ${away.no[0]} are refused (dark), ${away.maybe[0]} ${away.maybe[0] === 1 ? "gets" : "get"} a guess (light) and ${away.sure[0]} are wrongly marked as a match (red).`),
);
const whole = ([k, n, share, low, high]) => [share, low, high];
table("t-scenes", ["Short questions, such as “locomotive” or “tornado”", "English", "Vietnamese"], [
  ["Right video first", whole(en.right_video_first), whole(viet.right_video_first)],
  ["In a video: marked, or offered as a guess", ...[en, viet].map((x) => pct(x.in_a_video.sure[2] + x.in_a_video.maybe[2]))],
  ["In no video: refused", whole(en.in_no_video.no), whole(viet.in_no_video.no)],
  ["In no video, yet marked as a match", whole(en.in_no_video.sure), whole(viet.in_no_video.sure)],
]);
const m = site.moments;
table("t-site", ["The exact moment, 40 longer sentences", "English", "Vietnamese", "Random scores"], [
  ["Right video at rank 1", "video@1"], ["Right video in the top 5", "video@5"], ["Right moment at rank 1", "R1@0.5"], ["Right moment in the top 5", "R5@0.5"], ["Starts inside the wanted scene", "start_inside@1"],
].map(([label, key]) => [label, m.en.results[key], m.vi.results[key], pct(m.random_scores[key])]));
document.getElementById("n-site").textContent =
  `When the video is right, the start is off by a median of ${m.en.start_error_median_s_when_video_right.toLocaleString("en-GB")} seconds. ${m.labelling}`;
document.getElementById("l-shown").textContent = `It can still be wrong about what is here: it refused ${here.no[0]} of ${here.no[1]} scenes that a video shows. Try other words, or open any frame yourself.`;
