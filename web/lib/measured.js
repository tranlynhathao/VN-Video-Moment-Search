// Tables are filled from the evaluation files, so the page cannot drift from them.
// The files hold four decimals, so ties are rounded up from the integer, not from the binary fraction.
const pct = (x) => (Math.round(Math.round(x * 10000) / 10) / 10).toLocaleString("vi-VN") + "%";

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
table("t-bench", ["Charades-STA, tìm trong một video", "Đúng ở hạng 1", "Đúng trong 5 hạng"], [
  ["Trang này (khung đều 4 giây), câu tiếng Anh", r.uniform_4s["R1@0.5"], r.uniform_4s["R5@0.5"]],
  ["Chọn khung theo cảnh, câu tiếng Anh", r.scene_4s["R1@0.5"], r.scene_4s["R5@0.5"]],
  ["Luôn đoán đoạn hay gặp nhất, không xem video", r.dev_prior["R1@0.5"], r.dev_prior["R5@0.5"]],
  [`Trang này, ${vi.queries} câu dịch sang tiếng Việt`, vi.vi["R1@0.5"], vi.vi["R5@0.5"]],
  [`Cùng ${vi.queries} câu đó bằng tiếng Anh`, vi.en_same_queries["R1@0.5"], vi.en_same_queries["R5@0.5"]],
]);
document.getElementById("n-bench").textContent =
  `${bench.videos} video giữ riêng, ${bench.queries} câu, chấm một lần; mốc giây do người làm bộ dữ liệu gán. Video của bộ này chỉ cho nghiên cứu nên không có trên trang.`;
// Forty questions as forty frames: how many reached the right video, and how many the right segment.
const share = (rate) => Math.round(rate * site.queries);
const [video, moment] = [share(site.results["video@1"][0]), share(site.results["R1@0.5"][0])];
const film = Object.assign(document.createElement("div"), { className: "film", ariaHidden: "true" });
for (let i = 0; i < site.queries; i++) film.append(Object.assign(document.createElement("i"), { className: i < moment ? "moment" : i < video ? "video" : "" }));
const words = document.createElement("p");
words.innerHTML = `Trên kho video của trang, kết quả đầu tiên đúng video ở <b>${video} trên ${site.queries} câu</b> (khung sáng). Đúng cả đoạn chỉ ở <b>${moment} câu</b> (khung viền đỏ).`;
document.getElementById("tally").append(film, words);
table("t-site", ["Kho video của trang, tìm qua mọi video", "Trang này", "Chấm ngẫu nhiên"], [
  ["Đúng video ở hạng 1", site.results["video@1"], pct(site.random_scores["video@1"])],
  ["Đúng video trong 5 hạng", site.results["video@5"], pct(site.random_scores["video@5"])],
  ["Đúng đoạn ở hạng 1", site.results["R1@0.5"], pct(site.random_scores["R1@0.5"])],
  ["Đúng đoạn trong 5 hạng", site.results["R5@0.5"], pct(site.random_scores["R5@0.5"])],
  ["Giây bắt đầu rơi vào cảnh cần tìm", site.results["start_inside@1"], pct(site.random_scores["start_inside@1"])],
]);
document.getElementById("n-site").textContent =
  `${site.queries} câu tiếng Việt trên ${site.videos} video. Khi đúng video, giây bắt đầu lệch trung vị ${site.start_error_median_s_when_video_right.toLocaleString("vi-VN")} giây (${site.n_video_right} câu). ${site.labelling}`;
