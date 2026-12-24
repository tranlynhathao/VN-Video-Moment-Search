"""Download the site videos from Wikimedia Commons and record author, licence and source per file.

Usage: get_commons.py OUT_DIR SOURCES.json
"""
import html, json, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

UA = {"User-Agent": "video-moment-research/0.1"}
TITLES = {
    "shibuya": "Shibuya Crossing.ogv",
    "bridge": "Crossing the Häme Bridge.webm",
    "crossing": "3 min pedestrian crossing Katella Avenue (Harbor Boulevard) Anaheim, California July 2022.webm",
    "pottery": "Pottery 02.webm",
    "eggcake": "Banh trung- Egg Taco - Vietnam Street Food Vietnam style - 계란빵.webm",
    "harvest": "Drone video of combine harvester and tractor on a field in Jõgevamaa, Estonia (July 2022).webm",
    "snow": "Snow plow b-roll 2.webm",
    "artemis": "Artemis I Launch from NASA Causeway (Slo Mo) (GX010506).webm",
    "antares": "Launch Replays of Antares Rocket with Cygnus OA-8 from Wallops.webm",
    "station": "2025 Space Station Science Snapshots (Best Science Images 2025-16x9).webm",
    "workout": "Astronaut Mike Hopkins- Workout in Space 1.webm",
    "whale": "Humpback whale mother and calf south of Gerringong Boat Harbour, NSW, Australia.webm",
    "quay": "Time-lapse of boat and ferry traffic at Circular Quay on Sydney Harbour.webm",
    "dogs": "DogParks.theora.ogv",
    "elephant": "A young African elephant resting.webm",
    "train": "Outbound train arriving at Worcester station.webm",
    "falls": "Pigeon River - High Falls - Drone Flyover.webm",
}


def get(url):
    for wait in (5, 30, 90, 180):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=300).read()
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            time.sleep(wait)
    raise RuntimeError("rate limited: " + url)


def plain(meta, key):
    return html.unescape(re.sub(r"<[^>]+>", "", meta.get(key, {}).get("value", ""))).strip()


out, sources = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
done = json.loads(sources.read_text()) if sources.exists() else {}
for key, title in TITLES.items():
    if key in done and (out / f"{key}.webm").exists():
        continue
    query = urllib.parse.urlencode({"action": "query", "format": "json", "titles": "File:" + title,
                                    "prop": "videoinfo", "viprop": "url|extmetadata|derivatives"})
    page = next(iter(json.loads(get("https://commons.wikimedia.org/w/api.php?" + query))["query"]["pages"].values()))
    info = page["videoinfo"][0]
    small = [d for d in info.get("derivatives", []) if 360 <= int(d.get("height") or 0) <= 480]
    url = max(small, key=lambda d: int(d["height"]))["src"] if small else info["url"]
    time.sleep(3)
    (out / f"{key}.webm").write_bytes(get(url))
    m = info["extmetadata"]
    done[key] = {"title": title, "author": plain(m, "Artist")[:120], "license": plain(m, "LicenseShortName"),
                 "license_url": plain(m, "LicenseUrl"), "page": info["descriptionurl"]}
    sources.write_text(json.dumps(done, indent=1, ensure_ascii=False))
    print(key, done[key]["license"], done[key]["author"][:40], flush=True)
    time.sleep(8)
