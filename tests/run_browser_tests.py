# -*- coding: utf-8 -*-
"""使用本机 Headless Chrome 运行真实 V8 JS 单元测试并验证主页面完整渲染"""
import functools
import http.server
import os
import re
import socketserver
import subprocess
import threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def main():
    handler = functools.partial(QuietHandler, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    try:
        # 1. 运行 SM-2 / Quiz / Storage 浏览器单元测试
        res1 = subprocess.run(
            [
                CHROME,
                "--headless=new",
                "--disable-gpu",
                "--no-sandbox",
                "--virtual-time-budget=5000",
                "--dump-dom",
                f"http://127.0.0.1:{port}/tests/test_runner.html",
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=25,
        )
        m = re.search(r'<pre id="result">(.*?)</pre>', res1.stdout, re.S)
        assert m, f"No test output found. stderr={res1.stderr[:400]}"
        output = m.group(1).strip()
        print("=== BROWSER JS UNIT TESTS ===")
        print(output)
        assert output.startswith("ALL_JS_TESTS_PASSED"), "JS unit tests failed!"

        # 2. 验证主应用 index.html 完整加载与 DOM 渲染
        res2 = subprocess.run(
            [
                CHROME,
                "--headless=new",
                "--disable-gpu",
                "--no-sandbox",
                "--virtual-time-budget=5000",
                "--dump-dom",
                f"http://127.0.0.1:{port}/www/index.html",
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=25,
        )
        dom = res2.stdout
        loading_hidden = 'id="loadingView" class="loading-overlay hidden"' in dom
        home_new = re.findall(r'id="homeNewCount"[^>]*>([^<]+)<', dom)
        dict_cnt = re.findall(r'id="dictResultCount"[^>]*>([^<]+)<', dom)
        fc_cols = dom.count('class="fc-col')
        ov_core = re.findall(r'id="ovCore10yText"[^>]*>([^<]+)<', dom)
        ov_fu = re.findall(r'id="ovFuText"[^>]*>([^<]+)<', dom)

        print("=== MAIN APP DOM VERIFICATION ===")
        print("loadingView hidden:", loading_hidden)
        print("homeNewCount:", home_new)
        print("dictResultCount:", dict_cnt)
        print("forecast cols:", fc_cols)
        print("ovCore10yText:", ov_core, "ovFuText:", ov_fu)

        assert loading_hidden, "App stuck on loadingView!"
        assert home_new == ["20"], f"Unexpected homeNewCount: {home_new}"
        assert dict_cnt and "6,603" in dict_cnt[0], f"Unexpected dictResultCount: {dict_cnt}"
        assert fc_cols == 7, f"Expected 7 forecast columns, got {fc_cols}"
        print("[PASS] Headless Chrome end-to-end render verified!")
    finally:
        srv.shutdown()
        srv.server_close()


if __name__ == "__main__":
    main()
