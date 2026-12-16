#!/usr/bin/env python3
# SPEED117(요청 4488): 속도 재기(tests/app-e2e/speed-nav-benchmark.mjs) 전용 '운영처럼' 정적 서버. 화면 시험 서버(static-server.py)와 따로 둔다
# (그쪽은 표준 처리기에 머리글 하나만 더한 모양을 보안 시험이 지킨다).
# 운영(Cloudflare)처럼 글 파일을 gzip으로 줄여 보내고, HTML이 아닌 파일은 브라우저가 다시 묻지 않게(immutable) 한다
# (운영은 ?v= 번호가 붙은 파일만 1년 immutable — 시험 서버는 번호가 없으니 HTML만 늘 다시 묻는다). 읽기 전용, 127.0.0.1에만 연다.
#
# 사용: python3 tests/app-e2e/helpers/speed-static-server.py 8125   (저장소 루트에서 실행)
import functools
import gzip
import http.server
import os
import sys


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        super().end_headers()

    def do_GET(self):
        path = self.translate_path(self.path)
        if os.path.isdir(path):
            path = os.path.join(path, 'index.html')
        if not os.path.isfile(path) or 'gzip' not in (self.headers.get('Accept-Encoding') or ''):
            return super().do_GET()
        with open(path, 'rb') as f:
            body = f.read()
        ctype = self.guess_type(path)
        encoded = ctype.startswith('text/') or ctype in ('application/javascript', 'application/json', 'image/svg+xml')
        if encoded:
            body = gzip.compress(body, 6)
        self.send_response(200)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        if encoded:
            self.send_header('Content-Encoding', 'gzip')
        self.send_header('Cache-Control', 'no-cache' if path.endswith('.html') else 'public, max-age=31536000, immutable')
        self.end_headers()
        self.wfile.write(body)


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 256
    daemon_threads = True


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8125
    with Server(('127.0.0.1', port), functools.partial(Handler, directory='.')) as httpd:
        httpd.serve_forever()


if __name__ == '__main__':
    main()
