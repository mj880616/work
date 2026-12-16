#!/usr/bin/env python3
"""PHOTO-사람 ① 시험판: 앱에 넣을 얼굴 숫자값 모델 파일(OpenCV Zoo SFace ONNX, 수십 MB)을 받아 지문(SHA-256)·크기를 확인한다.

사진 뜻 모델(fetch-photo-clip.py)과 같은 길이다: 우리 저장소 공개 릴리스(lock.json의 release, 예 photo-face-1)에서 받고,
없으면 모델을 만든 workflow 실행(lock.json의 build_run, photo-face-build.yml)의 artifact에서 받는다(GITHUB_TOKEN, actions: read).
어디서 받든 lock.json(android-app/app/src/github/assets/photo-face/lock.json)의 지문·크기와 같아야 쓴다. 다르면 멈춘다.
lock.json files가 비어 있으면(아직 모델을 만들지 않음) 아무것도 받지 않고 끝낸다 — 앱은 모델 없이 빌드되고 시험판은 얼굴 찾기 숫자만 보인다.

쓰는 법: python3 -I android-app/scripts/fetch-photo-face.py
비밀값을 출력하지 않는다. 사용자 사진·얼굴은 없다(공개 모델 파일뿐).
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LOCK = ROOT / 'android-app' / 'app' / 'src' / 'github' / 'assets' / 'photo-face' / 'lock.json'
OUT = ROOT / 'android-app' / 'photo-face-assets' / 'photo-face'


def clip_helpers():
    """받기·지문 도구는 fetch-photo-clip.py 한 곳을 같이 쓴다(복사 없음)."""
    spec = importlib.util.spec_from_file_location('fetch_photo_clip', Path(__file__).with_name('fetch-photo-clip.py'))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def load_lock(path: Path, h) -> dict:
    lock = json.loads(path.read_text(encoding='utf-8'))
    files = lock.get('files')
    if not isinstance(files, dict) or not all(h.NAME.match(n) for n in files):
        raise SystemExit('lock.json files 모양')
    for k in ('release', 'artifact'):
        if not h.NAME.match(str(lock.get(k, ''))):
            raise SystemExit(f'lock.json {k} 모양')
    if not str(lock['release']).startswith('photo-face-'):
        raise SystemExit('lock.json release 이름 모양')
    if not isinstance(lock.get('build_run'), int):
        raise SystemExit('lock.json build_run 모양')
    if files and set(files) != {'face.onnx', 'manifest.json'}:
        raise SystemExit('lock.json files는 face.onnx·manifest.json 두 개')
    return lock


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=str(OUT))
    ap.add_argument('--source', choices=['auto', 'release', 'artifact'], default='auto')
    a = ap.parse_args(argv)
    h = clip_helpers()
    lock = load_lock(LOCK, h)
    files = lock['files']
    if not files:
        print('얼굴 숫자값 모델: lock.json files가 비어 있음 — 모델 없이 빌드(시험판은 얼굴 찾기 숫자만)')
        return 0
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    need = [n for n, s in files.items() if not h.ok(out / n, s)]
    if need and a.source in ('auto', 'release'):
        h.from_release(lock, out, need)
        need = [n for n, s in files.items() if not h.ok(out / n, s)]
    if need and a.source in ('auto', 'artifact'):
        h.from_artifact(lock, out, need)
    bad = 0
    for n, s in files.items():
        p = out / n
        if not h.ok(p, s):
            print(f'없음 또는 lock.json과 다름: {n}')
            p.unlink(missing_ok=True)
            bad += 1
        else:
            print(f'{n}: {s["bytes"]} bytes sha256 {s["sha256"]}')
    if bad:
        return 1
    m = json.loads((out / 'manifest.json').read_text(encoding='utf-8'))
    checks = [
        (m.get('kind') == 'photo-face', 'kind'),
        (m.get('model', {}).get('key') == lock['model'], 'model'),
        (m.get('input', {}).get('size') == 112 and m.get('input', {}).get('order') == 'RGB', 'input'),
        (m.get('input', {}).get('layout') in ('NCHW', 'NHWC'), 'layout'),
        (m.get('output', {}).get('dim') in (128, 192, 256, 512), 'dim'),
        (m.get('files', {}).get('face.onnx', {}).get('sha256') == files['face.onnx']['sha256'], 'files/face.onnx'),
    ]
    wrong = [k for good, k in checks if not good]
    if wrong:
        print('manifest.json이 lock.json과 맞지 않는다: ' + ', '.join(wrong))
        return 1
    print(f"확인 끝: {lock['model']} 출력 {m['output']['dim']}개")
    return 0


if __name__ == '__main__':
    sys.exit(main())
