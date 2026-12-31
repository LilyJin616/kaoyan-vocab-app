# -*- coding: utf-8 -*-
"""
端到端自动化验证脚本：
1. 验证 6,603 考研词库 JSON 结构、唯一性、近10年重点标注与编码质量
2. 验证 HTML/CSS/JS/Manifest/ServiceWorker 所有静态引用路径与 DOM ID 一致性
3. 启动内置本地预览服务器并实测所有核心资源 HTTP 200 响应
"""
import functools
import http.server
import json
import os
import re
import socketserver
import threading
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WWW = os.path.join(ROOT, "www")


def test_dataset():
    data_path = os.path.join(WWW, "data", "kaoyan_words.json")
    meta_path = os.path.join(WWW, "data", "kaoyan_meta.json")
    assert os.path.exists(data_path), "kaoyan_words.json missing"
    assert os.path.exists(meta_path), "kaoyan_meta.json missing"

    with open(data_path, "r", encoding="utf-8") as f:
        words = json.load(f)
    with open(meta_path, "r", encoding="utf-8") as f:
        meta = json.load(f)

    assert len(words) >= 5500, f"Expected >=5500 Kaoyan words, got {len(words)}"
    ids = set()
    lowers = set()
    k10_count = 0
    fu_count = 0
    kangxi_bad = 0

    for w in words:
        assert w["id"] not in ids, f"Duplicate id {w['id']}"
        ids.add(w["id"])
        lw = w["w"].strip().lower()
        assert lw and lw not in lowers, f"Duplicate/empty word {w['w']}"
        lowers.add(lw)
        assert w["qm"].strip(), f"Empty quiz meaning for {w['w']}"
        assert w["m"].strip(), f"Empty full meaning for {w['w']}"

        for ch in w["qm"] + w["m"]:
            if 0x2F00 <= ord(ch) <= 0x2FDF:
                kangxi_bad += 1

        if w.get("k10"):
            k10_count += 1
            assert w.get("km"), f"Missing km for k10 word {w['w']}"
            assert isinstance(w.get("yrs"), list) and len(w["yrs"]) >= 1, f"Missing yrs for {w['w']}"
            assert all(2017 <= y <= 2026 for y in w["yrs"]), f"Year out of 10y range: {w['yrs']}"
            assert w.get("tip"), f"Missing exam tip for {w['w']}"
        if w.get("fu"):
            fu_count += 1

    assert kangxi_bad == 0, f"Found {kangxi_bad} Kangxi radical OCR artifacts"
    assert k10_count >= 250, f"Expected >=250 10y key words, got {k10_count}"
    assert fu_count >= 100, f"Expected >=100 familiar-uncommon words, got {fu_count}"

    # 抽查典型熟词僻义
    by_word = {w["w"].lower(): w for w in words}
    for probe in ["address", "subject", "yield", "compromise", "champion", "undermine", "skeptical"]:
        assert probe in by_word and by_word[probe].get("k10") == 1, f"Missing 10y highlight for {probe}"

    print(f"[PASS] Dataset: {len(words)} words | 10y-core={k10_count} | familiar-uncommon={fu_count} | Kangxi=0")


def test_dom_ids_and_assets():
    html = open(os.path.join(WWW, "index.html"), "r", encoding="utf-8").read()
    app_js = open(os.path.join(WWW, "js", "app.js"), "r", encoding="utf-8").read()

    # 检查 app.js 中所有 $("...") 引用的 ID 都存在于 index.html
    html_ids = set(re.findall(r'id="([^"]+)"', html))
    js_ids = set(re.findall(r'\$\("([^"]+)"\)', app_js))
    missing_ids = sorted(js_ids - html_ids)
    assert not missing_ids, f"DOM IDs referenced in app.js but missing in index.html: {missing_ids}"

    # 检查 index.html 引用的本地 href/src 文件均存在
    refs = re.findall(r'(?:src|href)="(\./[^"]+)"', html)
    for rel in refs:
        full = os.path.normpath(os.path.join(WWW, rel))
        assert os.path.exists(full), f"Asset referenced in index.html missing: {rel}"

    # 检查 sw.js 中缓存列表均存在
    sw = open(os.path.join(WWW, "sw.js"), "r", encoding="utf-8").read()
    sw_assets = re.findall(r'"(\./[^"]+)"', sw)
    for rel in sw_assets:
        if rel == "./":
            continue
        full = os.path.normpath(os.path.join(WWW, rel))
        assert os.path.exists(full), f"Asset in sw.js missing: {rel}"

    # 检查 Capacitor 与 GitHub Actions 配置
    cap_cfg = json.load(open(os.path.join(ROOT, "capacitor.config.json"), "r", encoding="utf-8"))
    assert cap_cfg["webDir"] == "www"
    assert os.path.exists(os.path.join(ROOT, ".github", "workflows", "build-android-apk.yml"))

    print(f"[PASS] DOM ID integrity ({len(js_ids)} IDs matched) & all {len(refs)} assets verified")


def test_http_server():
    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, format, *args):
            pass

    handler = functools.partial(QuietHandler, directory=WWW)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    try:
        for path in [
            "/",
            "/index.html",
            "/css/style.css",
            "/js/sm2.js",
            "/js/storage.js",
            "/js/quiz.js",
            "/js/app.js",
            "/data/kaoyan_words.json",
            "/manifest.json",
            "/assets/icon.svg",
        ]:
            url = f"http://127.0.0.1:{port}{path}"
            with urllib.request.urlopen(url, timeout=5) as resp:
                body = resp.read()
                assert resp.status == 200 and len(body) > 0, f"Failed GET {path}"
        print(f"[PASS] Live HTTP server probe on 127.0.0.1:{port} (all 10 endpoints HTTP 200)")
    finally:
        httpd.shutdown()
        httpd.server_close()


if __name__ == "__main__":
    test_dataset()
    test_dom_ids_and_assets()
    test_http_server()
    print("ALL VERIFICATION CHECKS PASSED!")
