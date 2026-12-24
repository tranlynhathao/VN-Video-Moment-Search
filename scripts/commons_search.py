"""List freely licensed Commons videos for a few search terms (prints duration, size, licence, title)."""
import json, re, sys, time, urllib.parse, urllib.request

UA = {"User-Agent": "video-moment-research/0.1"}


def api(params):
    params.update(format="json", action="query")
    url = "https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(params)
    return json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60))


for term in sys.argv[1:]:
    res = api({"generator": "search", "gsrsearch": f"filetype:video {term}", "gsrnamespace": 6,
               "gsrlimit": 12, "prop": "videoinfo", "viprop": "url|size|extmetadata"})
    print("##", term)
    for page in res.get("query", {}).get("pages", {}).values():
        info = page["videoinfo"][0]
        lic = info["extmetadata"].get("LicenseShortName", {}).get("value", "?")
        dur = info.get("duration", 0)
        if 40 <= dur <= 600 and re.match(r"(CC0|CC BY( |-SA )|Public domain)", lic) and info.get("height", 0) >= 360:
            print(f"{int(dur)}s {info['size'] // 1000000}MB {lic} | {page['title'][5:]}")
    time.sleep(8)
