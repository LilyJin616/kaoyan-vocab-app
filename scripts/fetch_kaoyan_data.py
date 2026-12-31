import json
import os
import urllib.request
import urllib.error
import ssl

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "raw_data")
os.makedirs(OUT_DIR, exist_ok=True)

CANDIDATES = [
    # KyleBing/english-vocabulary Kaoyan full & simplified JSON
    (
        "kaoyan_kylebing_full.json",
        [
            "https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/json_original/json-full/KaoYan_2.json",
            "https://raw.githubusercontent.com/KyleBing/english-vocabulary/main/json_original/json-full/KaoYan_2.json",
            "https://ghproxy.net/https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/json_original/json-full/KaoYan_2.json",
        ],
    ),
    (
        "kaoyan_kylebing_luan.json",
        [
            "https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/json_original/json-full/KaoYanluan_2.json",
            "https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/json_original/json-full/KaoYan_3.json",
            "https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/json_original/json-full/KaoYan_1.json",
        ],
    ),
    (
        "kaoyan_redbook_5500.json",
        [
            "https://raw.githubusercontent.com/3056810551/2027-kaoyan-english-redbook-json/main/words.json",
            "https://raw.githubusercontent.com/3056810551/2027-kaoyan-english-redbook-json/master/words.json",
        ],
    ),
    # Also check KyleBing simplified 5-考研-顺序.json
    (
        "kaoyan_kylebing_simple.json",
        [
            "https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/json/5-%E8%80%83%E7%A0%94-%E9%A1%BA%E5%BA%8F.json",
            "https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/json/5-考研-顺序.json",
        ],
    ),
]

ctx = ssl.create_default_context()
headers = {"User-Agent": "Mozilla/5.0 (compatible; KaoyanVocabBuilder/1.0)"}

def fetch_url(url, dest):
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=30, context=ctx) as resp:
        data = resp.read()
        with open(dest, "wb") as f:
            f.write(data)
        return len(data)

def main():
    downloaded = []
    for filename, urls in CANDIDATES:
        dest = os.path.join(OUT_DIR, filename)
        if os.path.exists(dest) and os.path.getsize(dest) > 10000:
            print(f"[SKIP] Already exists: {filename} ({os.path.getsize(dest)} bytes)")
            downloaded.append(filename)
            continue
        ok = False
        for url in urls:
            try:
                print(f"[TRY] {filename} <- {url}")
                size = fetch_url(url, dest)
                print(f"[OK]  {filename}: {size:,} bytes")
                downloaded.append(filename)
                ok = True
                break
            except Exception as e:
                print(f"[ERR] {url}: {e}")
        if not ok:
            print(f"[FAIL] Could not download {filename}")
    print("Downloaded files:", downloaded)
    if not downloaded:
        raise SystemExit(1)

if __name__ == "__main__":
    main()
