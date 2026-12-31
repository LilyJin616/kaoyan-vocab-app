# -*- coding: utf-8 -*-
"""零依赖本地/局域网手机真机预览服务（Python 3 内置标准库）"""
import functools
import http.server
import os
import socket
import socketserver
import sys

PORT = int(os.environ.get("PORT", "8080"))
WEB_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "www")


def get_lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def main():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=WEB_DIR)
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("0.0.0.0", PORT), handler) as httpd:
        lan_ip = get_lan_ip()
        print("=" * 56)
        print("  研词打卡 · 考研英语 SM-2 背词 App 本地预览服务已启动")
        print(f"  电脑浏览器访问 : http://127.0.0.1:{PORT}")
        print(f"  同WiFi手机访问 : http://{lan_ip}:{PORT}")
        print("  提示：手机 Safari / Chrome 打开后可「添加到主屏幕」离线使用")
        print("  按 Ctrl+C 停止服务")
        print("=" * 56)
        sys.stdout.flush()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n已停止预览服务。")


if __name__ == "__main__":
    main()
