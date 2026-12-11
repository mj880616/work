#!/usr/bin/env python3
"""PHOTO-사람 ① 시험판(설계 docs/design/photo-people.md 2-2·6절): 앱에 넣을 얼굴 숫자값 모델을 받아 ONNX 한 파일로 맞추고,
실행해 모양을 확인한 뒤 manifest.json과 함께 dist/photo-face에 둔다.

모델: OpenCV Zoo SFace(face_recognition_sface, Apache-2.0) — 112×112 정렬 얼굴 → 128개 숫자. ArcFace 5점 기준 정렬과 같은 틀.
  설계 초안의 MobileFaceNet 후보(허깅페이스 qualcomm/MobileFaceNet)는 실제로는 640×640 '얼굴 찾기' 모델이라 같은 사람 판별에 못 써서 바꿨다
  (설계 2-2절 '막히면 후보 교체'). 입력은 OpenCV FaceRecognizerSF와 같이 RGB 0~255 그대로(나누기·빼기 없음).
- 받는 곳(앞에서부터 되는 것): ① 허깅페이스 opencv/face_recognition_sface ② OpenCV Zoo GitHub 저장소(LFS 파일 주소).
- 사용자 사진·얼굴은 쓰지 않는다(합성 무작위 입력으로만 모양·결정성 확인). 비밀값을 쓰지 않는다.
- 결과는 workflow artifact로만 둔다(앱 빌드는 android-app/scripts/fetch-photo-face.py가 lock.json 지문으로 받는다).

쓰는 법: python3 scripts/photo-face/build.py --out dist/photo-face
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
import tempfile
import urllib.request
from pathlib import Path

HF_REPO = 'opencv/face_recognition_sface'
ZOO_URL = 'https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx'
OUT_NAME = 'face.onnx'
SIDE = 112


def log(msg: str) -> None:
    print(msg, flush=True)


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()


def single_file(src: Path, dest: Path) -> None:
    """외부 자료(.data)로 나뉜 ONNX도 한 파일로 합친다(앱은 APK 안 한 파일을 메모리 지도로 연다)."""
    import onnx
    m = onnx.load(str(src), load_external_data=True)
    onnx.save_model(m, str(dest), save_as_external_data=False)


def from_hf(info: dict, work: Path, dest: Path) -> bool:
    from huggingface_hub import hf_hub_download, model_info
    mi = model_info(HF_REPO)
    lic = getattr(getattr(mi, 'card_data', None), 'license', None) or next((t.split(':', 1)[1] for t in (mi.tags or []) if t.startswith('license:')), None)
    files = sorted(s.rfilename for s in (mi.siblings or []))
    log(f'{HF_REPO} @ {mi.sha[:12]} 라이선스 표시 {lic} · 파일 {len(files)}개')
    for f in files:
        log(f'  - {f}')
    cands = [f for f in files if f.lower().endswith('.onnx') and 'sface' in f.lower()]
    # float 판 먼저(8비트 판은 정확도 시험 뒤에 고른다).
    cands.sort(key=lambda f: ('int8' in f.lower() or 'quant' in f.lower(), len(f)))
    if not cands:
        return False
    p = Path(hf_hub_download(HF_REPO, cands[0], revision=mi.sha, cache_dir=str(work / 'hf')))
    single_file(p, dest)
    info.update(repo=HF_REPO, revision=mi.sha, license=lic or 'unknown', source=f'hf:{cands[0]}')
    return True


def from_zoo(info: dict, work: Path, dest: Path) -> bool:
    p = work / 'zoo.onnx'
    req = urllib.request.Request(ZOO_URL, headers={'User-Agent': 'web2-photo-face-build'})
    with urllib.request.urlopen(req, timeout=300) as r, open(p, 'wb') as f:
        shutil.copyfileobj(r, f, 1 << 20)
    if p.stat().st_size < 1_000_000:
        log('  받은 파일이 너무 작다(LFS 안내 글일 수 있음)')
        return False
    single_file(p, dest)
    # OpenCV Zoo 모델 폴더의 라이선스는 Apache-2.0(models/face_recognition_sface/LICENSE).
    info.update(repo='opencv/opencv_zoo', revision='main', license='apache-2.0', source=f'zoo:{ZOO_URL.rsplit("/", 1)[1]}')
    return True


def inspect(path: Path) -> dict:
    """ONNX를 실행해 입력·출력 모양과 결정성을 본다. 입력은 [1,3,112,112](NCHW) 또는 [1,112,112,3](NHWC)."""
    import numpy as np
    import onnxruntime as ort
    s = ort.InferenceSession(str(path), providers=['CPUExecutionProvider'])
    ins, outs = s.get_inputs(), s.get_outputs()
    if len(ins) != 1:
        raise ValueError(f'입력이 하나가 아니다: {[i.name for i in ins]}')
    shape = [d if isinstance(d, int) else 1 for d in ins[0].shape]
    if shape == [1, 3, SIDE, SIDE]:
        layout = 'NCHW'
    elif shape == [1, SIDE, SIDE, 3]:
        layout = 'NHWC'
    else:
        raise ValueError(f'입력 모양이 112×112 얼굴이 아니다: {ins[0].shape}')
    rng = np.random.default_rng(7)
    a = (rng.random(shape, dtype=np.float32) * 255).astype(np.float32)
    b = (rng.random(shape, dtype=np.float32) * 255).astype(np.float32)
    ya = s.run(None, {ins[0].name: a})[0].reshape(-1)
    ya2 = s.run(None, {ins[0].name: a})[0].reshape(-1)
    yb = s.run(None, {ins[0].name: b})[0].reshape(-1)
    if not np.allclose(ya, ya2, atol=1e-5):
        raise ValueError('같은 입력에 다른 답(결정적이지 않음)')
    dim = int(ya.shape[0])
    if dim not in (128, 192, 256, 512):
        raise ValueError(f'숫자값 길이가 낯설다: {dim}')
    n = lambda v: v / (np.linalg.norm(v) + 1e-12)
    return {'input': {'name': ins[0].name, 'layout': layout, 'dtype': str(ins[0].type)},
            'output': {'name': outs[0].name, 'dim': dim},
            'check': {'norm_a': float(np.linalg.norm(ya)), 'cos_ab': float(np.dot(n(ya), n(yb)))}}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='dist/photo-face')
    a = ap.parse_args(argv)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    dest = out / OUT_NAME
    info: dict = {}
    shape = None
    with tempfile.TemporaryDirectory() as td:
        work = Path(td)
        for step in (from_hf, from_zoo):
            try:
                if step(info, work, dest):
                    shape = inspect(dest)
                    break
            except Exception as e:
                log(f'  실패 {type(e).__name__}: {str(e)[:200]}')
            dest.unlink(missing_ok=True)
    if shape is None:
        log('얼굴 숫자값 모델을 어느 길로도 못 받았다')
        return 1
    files = {OUT_NAME: {'sha256': sha256(dest), 'bytes': dest.stat().st_size}}
    # 입력 값 범위: OpenCV FaceRecognizerSF와 같이 RGB 0~255 그대로 — 앱은 0~1로 나눈 뒤 (x-mean)/std를 하므로 std = 1/255.
    manifest = {
        'kind': 'photo-face',
        'model': {'key': 'sface', 'repo': info['repo'], 'revision': info['revision'], 'license': info['license'], 'source': info['source']},
        'input': {**shape['input'], 'size': SIDE, 'order': 'RGB', 'mean': [0.0, 0.0, 0.0], 'std': [1 / 255, 1 / 255, 1 / 255]},
        'output': shape['output'],
        'files': files,
    }
    (out / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    files['manifest.json'] = {'sha256': sha256(out / 'manifest.json'), 'bytes': (out / 'manifest.json').stat().st_size}
    report = [
        '## 얼굴 숫자값 모델(PHOTO-사람 ① 시험판)', '',
        f"- 모델 `{info['repo']}` 판 `{str(info['revision'])[:12]}` 라이선스 표시 `{info['license']}` · 받은 길 `{info['source']}`",
        f"- 입력 `{shape['input']['name']}` {shape['input']['layout']} {shape['input']['dtype']} · 출력 `{shape['output']['name']}` {shape['output']['dim']}개",
        f"- 합성 입력 확인: 숫자값 길이 {shape['check']['norm_a']:.3f}, 서로 다른 무작위 입력 코사인 {shape['check']['cos_ab']:.3f}", '',
        'lock.json에 넣을 값:', '', '```json', json.dumps(files, indent=1), '```',
    ]
    (out / 'report.md').write_text('\n'.join(report) + '\n', encoding='utf-8')
    log('\n'.join(report))
    return 0


if __name__ == '__main__':
    sys.exit(main())
