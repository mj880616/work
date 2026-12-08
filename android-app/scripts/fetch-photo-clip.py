#!/usr/bin/env python3
"""PHOTO-찾는말 ② PV2: 앱에 넣을 사진 뜻 모델 파일을 받아 지문(SHA-256)·크기를 확인한다.

모델 파일(약 178MB)은 깃(저장소)에 두지 않는다(파일 하나 100MB 한도·공개 저장소 크기). 대신
  1) 우리 저장소 공개 릴리스(lock.json의 release, 예 photo-clip-1)에서 받고,
  2) 릴리스가 아직 없으면 모델을 만든 workflow 실행(lock.json의 build_run)의 artifact에서 받는다(GITHUB_TOKEN, actions: read).
어디서 받든 lock.json(android-app/app/src/github/assets/photo-clip/lock.json)의 지문·크기와 같아야 쓴다. 다르면 멈춘다.
또 낱말 사전(app/photo-labels/ko-dict.tsv)이 모델을 만들 때의 사전과 같은지(지문) 본다 — 사전 줄 순서 = 낱말 숫자 묶음 줄 순서라서.

쓰는 법:
  python3 -I android-app/scripts/fetch-photo-clip.py                 # 빌드용: android-app/photo-clip-assets/photo-clip/ 에 둔다
  python3 -I android-app/scripts/fetch-photo-clip.py --source artifact --out dist/photo-clip   # 릴리스 올리기용(photo-clip-publish.yml)
비밀값을 출력하지 않는다. 사용자 사진·자료는 없다(공개 모델 파일뿐).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LOCK = ROOT / 'android-app' / 'app' / 'src' / 'github' / 'assets' / 'photo-clip' / 'lock.json'
DICT = ROOT / 'app' / 'photo-labels' / 'ko-dict.tsv'
OUT = ROOT / 'android-app' / 'photo-clip-assets' / 'photo-clip'
REPO = 'mj880616/work'
HEX = re.compile(r'^[0-9a-f]{64}$')
NAME = re.compile(r'^[a-z0-9][a-z0-9.-]{0,60}$')


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()


def load_lock(path: Path = LOCK) -> dict:
    lock = json.loads(path.read_text(encoding='utf-8'))
    files = lock.get('files') or {}
    if not files or not all(NAME.match(n) for n in files):
        raise SystemExit('lock.json files 모양')
    for k in ('release', 'artifact'):
        if not NAME.match(str(lock.get(k, ''))):
            raise SystemExit(f'lock.json {k} 모양')
    if not isinstance(lock.get('build_run'), int) or not HEX.match(lock.get('dict_sha256', '')):
        raise SystemExit('lock.json build_run·dict_sha256 모양')
    return lock


def ok(p: Path, spec: dict) -> bool:
    return p.is_file() and p.stat().st_size == spec['bytes'] and HEX.match(spec.get('sha256', '')) is not None and sha256(p) == spec['sha256']


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def get(url: str, dest: Path, token: str | None = None) -> bool:
    """url을 dest로 받는다. API 주소는 열쇠를 붙이되, 넘겨주는(302) 파일 저장 주소에는 열쇠를 보내지 않는다."""
    req = urllib.request.Request(url, headers={'User-Agent': 'web2-photo-clip-fetch'})
    if token:
        req.add_header('Authorization', f'Bearer {token}')
        req.add_header('Accept', 'application/vnd.github+json')
        try:
            with urllib.request.build_opener(NoRedirect).open(req, timeout=60) as r:
                return _save(r, dest)
        except urllib.error.HTTPError as e:
            if e.code not in (301, 302, 303, 307, 308):
                print(f'  받기 실패 HTTP {e.code}', flush=True)
                return False
            req = urllib.request.Request(e.headers['Location'], headers={'User-Agent': 'web2-photo-clip-fetch'})
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            print(f'  받기 실패 {type(e).__name__}', flush=True)
            return False
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return _save(r, dest)
    except urllib.error.HTTPError as e:
        print(f'  받기 실패 HTTP {e.code}', flush=True)
        return False
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        print(f'  받기 실패 {type(e).__name__}', flush=True)
        return False


def _save(r, dest: Path) -> bool:
    dest.parent.mkdir(parents=True, exist_ok=True)
    with open(dest, 'wb') as f:
        shutil.copyfileobj(r, f, 1 << 20)
    return True


def from_release(lock: dict, out: Path, names: list[str]) -> None:
    for n in names:
        url = f"https://github.com/{REPO}/releases/download/{lock['release']}/{n}"
        print(f'릴리스 {lock["release"]}에서 {n}', flush=True)
        if not get(url, out / n):
            (out / n).unlink(missing_ok=True)
            return


def from_artifact(lock: dict, out: Path, names: list[str]) -> None:
    token = os.environ.get('GITHUB_TOKEN', '')
    if not token:
        print('artifact 받기 건너뜀: GITHUB_TOKEN 없음', flush=True)
        return
    api = f"https://api.github.com/repos/{REPO}/actions/runs/{lock['build_run']}/artifacts?per_page=100"
    with tempfile.TemporaryDirectory() as td:
        listing = Path(td) / 'list.json'
        if not get(api, listing, token):
            return
        arts = [a for a in json.loads(listing.read_text())['artifacts'] if a['name'] == lock['artifact'] and not a['expired']]
        if not arts:
            print('artifact 없음(만료됐거나 이름이 다름)', flush=True)
            return
        z = Path(td) / 'a.zip'
        print(f"artifact {lock['artifact']} 받기({arts[0]['size_in_bytes'] // 2**20}MB)", flush=True)
        if not get(arts[0]['archive_download_url'], z, token):
            return
        with zipfile.ZipFile(z) as zf:
            have = set(zf.namelist())
            for n in names:
                if n in have:
                    with zf.open(n) as src, open(out / n, 'wb') as dst:
                        shutil.copyfileobj(src, dst, 1 << 20)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=str(OUT))
    ap.add_argument('--source', choices=['auto', 'release', 'artifact'], default='auto')
    a = ap.parse_args(argv)
    lock = load_lock()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)

    d = sha256(DICT)
    if d != lock['dict_sha256']:
        print(f'낱말 사전이 모델을 만들 때와 다르다(지금 {d}). 사전을 바꿨으면 photo-clip-build.yml을 다시 돌려 새 모델 판을 만들고 lock.json을 고친다.')
        return 1

    files = lock['files']
    need = [n for n, s in files.items() if not ok(out / n, s)]
    if need and a.source in ('auto', 'release'):
        from_release(lock, out, need)
        need = [n for n, s in files.items() if not ok(out / n, s)]
    if need and a.source in ('auto', 'artifact'):
        from_artifact(lock, out, need)

    bad = 0
    for n, s in files.items():
        p = out / n
        if not p.is_file():
            print(f'없음: {n}')
            bad += 1
            continue
        got, size = sha256(p), p.stat().st_size
        print(f'{n}: {size} bytes sha256 {got}')
        if got != s.get('sha256') or size != s['bytes']:
            print(f'  lock.json과 다름(lock: {s["bytes"]} bytes sha256 {s.get("sha256") or "(비어 있음)"}) — 쓰지 않는다')
            bad += 1
    if bad:
        for n in files:
            if (out / n).is_file() and not ok(out / n, files[n]):
                (out / n).unlink()
        return 1

    # 모델과 함께 나온 manifest가 lock과 같은 판·같은 사전·같은 파일을 가리키는지.
    m = json.loads((out / 'manifest.json').read_text(encoding='utf-8'))
    checks = [
        (m.get('kind') == 'photo-clip', 'kind'),
        (m.get('model', {}).get('key') == lock['model'], 'model'),
        (m.get('model', {}).get('license') in ('apache-2.0', 'mit'), 'license'),
        (m.get('dict', {}).get('sha256') == lock['dict_sha256'] and m.get('dict', {}).get('count') == lock['dict_count'], 'dict'),
        (m.get('score', {}).get('type') == 'sigmoid', 'score'),
        (m.get('preprocess', {}).get('resize') == 'squash' and m.get('preprocess', {}).get('layout') == 'NCHW', 'preprocess'),
        (m.get('words_dtype') == 'float16-le', 'words_dtype'),
    ]
    for n, s in files.items():
        if n != 'manifest.json':
            checks.append((m.get('files', {}).get(n, {}).get('sha256') == s['sha256'], f'files/{n}'))
    wrong = [k for good, k in checks if not good]
    if wrong:
        print('manifest.json이 lock.json과 맞지 않는다: ' + ', '.join(wrong))
        return 1
    dim = m.get('dim')
    if not isinstance(dim, int) or files[f"words-{lock['method']}.f16"]['bytes'] != lock['dict_count'] * dim * 2:
        print('낱말 숫자 묶음 크기가 사전 줄 수 × dim × 2와 다르다')
        return 1
    print(f"확인 끝: {lock['model']} {lock['precision']} {lock['method']} scan_version {lock['scan_version']}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
