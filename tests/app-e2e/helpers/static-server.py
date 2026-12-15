#!/usr/bin/env python3
# 화면 시험(app-e2e-check.yml)용 정적 서버. `python3 -m http.server`와 같은 파일을 같은 방식으로 내준다(읽기 전용, 머리글 하나 더함 — 아래).
#
# 바꾼 것은 접속 대기 줄(listen backlog) 하나다. 기본 http.server는 대기 줄이 5칸이라, --workers=2로 브라우저 둘이
# 앱 모듈 수백 개를 한꺼번에 받으면 줄이 넘쳐 리눅스가 새 접속(SYN)을 버린다. 브라우저는 1초·2초 뒤에야 다시 접속하므로
# 앱 시작(kptu-ui-ready)·늦게 불러오는 모듈이 가끔 2~4초씩 늦어져 5초 기다림을 넘겼다(STAB-화면시험간헐).
# 대기 줄을 넓히면 버려지는 접속이 없어진다. 시험이 기다리는 조건·시간은 바꾸지 않는다.
#
# LIB-편집열기느림(S55-15): 운영 GitHub Pages처럼 모든 응답에 `Access-Control-Allow-Origin: *`를 붙인다. 자료실이 HWP 자료를 보면
# 칸막이 frame(고유 origin)으로 편집기 부품을 미리 받는데(app/hwp-warm.js), 이 머리글이 없으면 시험에서만 CORS로 막혀 콘솔 오류가 난다.
#
# 사용: python3 tests/app-e2e/helpers/static-server.py 8123   (저장소 루트에서 실행, 127.0.0.1에만 연다)
#       python3 tests/app-e2e/helpers/static-server.py 8125 --speed   (속도 재기용 — 아래 SpeedHandler)
import functools
import gzip
import http.server
import os
import sys


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        super().end_headers()


# SPEED117(요청 #4488): 속도 재기(tests/app-e2e/speed-nav-benchmark.mjs)용 '운영처럼' 모드 — `--speed`를 줄 때만 쓴다(화면 시험은 그대로).
# 운영(Cloudflare)처럼 글 파일을 gzip으로 줄여 보내고, HTML이 아닌 파일은 브라우저가 다시 묻지 않게(immutable) 한다
# (운영은 ?v= 번호가 붙은 파일만 1년 immutable — 시험 서버는 번호가 없으니 HTML만 늘 다시 묻는다).
class SpeedHandler(Handler):
    def do_GET(self):
        path = self.translate_path(self.path)
        if os.path.isdir(path):
            path = os.path.join(path, 'index.html')
        if not os.path.isfile(path) or 'gzip' not in (self.headers.get('Accept-Encoding') or ''):
            return super().do_GET()
        with open(path, 'rb') as f:
            body = f.read()
        ctype = self.guess_type(path)
        if ctype.startswith('text/') or ctype in ('application/javascript', 'application/json', 'image/svg+xml'):
            body = gzip.compress(body, 6)
            encoded = True
        else:
            encoded = False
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
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    port = int(args[0]) if args else 8123
    handler = functools.partial(SpeedHandler if '--speed' in sys.argv else Handler, directory='.')
    with Server(('127.0.0.1', port), handler) as httpd:
        httpd.serve_forever()


if __name__ == '__main__':
    main()
