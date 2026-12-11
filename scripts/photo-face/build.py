#!/usr/bin/env python3
"""PHOTO-사람 ① 시험판(설계 docs/design/photo-people.md 2-2·6절): 앱에 넣을 얼굴 숫자값 모델(MobileFaceNet, 112×112 얼굴 → 128개 숫자)을
받아 ONNX 한 파일로 맞추고, 실행해 모양을 확인한 뒤 manifest.json과 함께 dist/photo-face에 둔다.

- 받는 곳(앞에서부터 되는 것): ① 허깅페이스 qualcomm/MobileFaceNet 의 .onnx(.zip) ② 그 저장소 release_assets.json이 가리키는 공개 ONNX 묶음
  ③ 같은 곳의 .tflite → tf2onnx 변환(tf2onnx가 깔려 있을 때만). 어느 길로 받았는지·판(revision)·라이선스 표시를 manifest·report에 적는다.
- 사용자 사진·얼굴은 쓰지 않는다(합성 무작위 입력으로만 모양·결정성 확인). 비밀값을 쓰지 않는다.
- 결과는 workflow artifact로만 둔다(앱 빌드는 android-app/scripts/fetch-photo-face.py가 lock.json 지문으로 받는다).

쓰는 법: python3 scripts/photo-face/build.py --out dist/photo-face
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

REPO = 'qualcomm/MobileFaceNet'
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


def hf_info() -> dict:
    from huggingface_hub import model_info
    info = model_info(REPO)
    lic = None
    if getattr(info, 'card_data', None) is not None:
        lic = getattr(info.card_data, 'license', None)
    if not lic:
        lic = next((t.split(':', 1)[1] for t in (info.tags or []) if t.startswith('license:')), None)
    return {'repo': REPO, 'revision': info.sha, 'license': lic or 'unknown',
            'files': sorted(s.rfilename for s in (info.siblings or []))}


def single_file(src: Path, dest: Path) -> None:
    """외부 자료(.data)로 나뉜 ONNX도 한 파일로 합친다(앱은 APK 안 한 파일을 메모리 지도로 연다)."""
    import onnx
    m = onnx.load(str(src), load_external_data=True)
    onnx.save_model(m, str(dest), save_as_external_data=False)


def from_hf_onnx(info: dict, work: Path, dest: Path) -> bool:
    from huggingface_hub import hf_hub_download
    cands = [f for f in info['files'] if f.lower().endswith('.onnx')] + [f for f in info['files'] if f.lower().endswith('.onnx.zip')]
    # float 판 먼저(양자화 판은 정확도 시험 뒤에 고른다).
    cands.sort(key=lambda f: (('w8a8' in f.lower()) or ('quant' in f.lower()) or ('int8' in f.lower()), len(f)))
    for f in cands:
        log(f'허깅페이스 ONNX 후보: {f}')
        p = Path(hf_hub_download(REPO, f, revision=info['revision'], cache_dir=str(work / 'hf')))
        if f.lower().endswith('.zip'):
            x = work / 'unzip'
            shutil.rmtree(x, ignore_errors=True)
            with zipfile.ZipFile(p) as z:
                z.extractall(x)
            inner = sorted(x.rglob('*.onnx'))
            if not inner:
                continue
            p = inner[0]
        single_file(p, dest)
        info['source'] = f'hf-onnx:{f}'
        return True
    return False


def urls_in(v) -> list[str]:
    """JSON 안의 모든 http(s) 주소."""
    if isinstance(v, str):
        return [v] if v.startswith(('https://', 'http://')) else []
    if isinstance(v, dict):
        return [u for x in v.values() for u in urls_in(x)]
    if isinstance(v, list):
        return [u for x in v for u in urls_in(x)]
    return []


def from_hf_release_assets(info: dict, work: Path, dest: Path) -> bool:
    """허깅페이스 저장소의 release_assets.json(모델 파일이 있는 공개 주소 목록)에서 ONNX 묶음(.onnx.zip)을 받는다."""
    import urllib.request
    from huggingface_hub import hf_hub_download
    if 'release_assets.json' not in info['files']:
        return False
    meta = json.loads(Path(hf_hub_download(REPO, 'release_assets.json', revision=info['revision'], cache_dir=str(work / 'hf'))).read_text(encoding='utf-8'))
    log('release_assets.json:')
    log(json.dumps(meta, ensure_ascii=False, indent=1)[:4000])
    urls = [u for u in urls_in(meta) if 'onnx' in u.lower()]
    urls.sort(key=lambda u: (('w8a8' in u.lower()) or ('w8a16' in u.lower()) or ('quant' in u.lower()) or ('int8' in u.lower()), 'float' not in u.lower(), len(u)))
    for u in urls:
        log(f'ONNX 묶음 후보: {u}')
        z = work / 'asset.zip'
        req = urllib.request.Request(u, headers={'User-Agent': 'web2-photo-face-build'})
        with urllib.request.urlopen(req, timeout=300) as r, open(z, 'wb') as f:
            shutil.copyfileobj(r, f, 1 << 20)
        if not zipfile.is_zipfile(z):
            p = work / 'asset.onnx'
            z.rename(p)
        else:
            x = work / 'unzip'
            shutil.rmtree(x, ignore_errors=True)
            with zipfile.ZipFile(z) as zf:
                zf.extractall(x)
            inner = sorted((q for q in x.rglob('*.onnx') if q.is_file()), key=lambda q: len(str(q)))
            if not inner:
                log('  묶음 안에 .onnx 없음: ' + ', '.join(str(q.relative_to(x)) for q in x.rglob('*'))[:500])
                continue
            p = inner[0]
        single_file(p, dest)
        info['source'] = f'hf-release-assets:{u}'
        return True
    return False


def from_hf_tflite(info: dict, work: Path, dest: Path) -> bool:
    from huggingface_hub import hf_hub_download
    cands = [f for f in info['files'] if f.lower().endswith('.tflite')]
    cands.sort(key=lambda f: (('w8a8' in f.lower()) or ('quant' in f.lower()) or ('int8' in f.lower()), len(f)))
    for f in cands:
        log(f'허깅페이스 TFLite 후보: {f} → tf2onnx')
        p = Path(hf_hub_download(REPO, f, revision=info['revision'], cache_dir=str(work / 'hf')))
        r = subprocess.run([sys.executable, '-m', 'tf2onnx.convert', '--tflite', str(p), '--output', str(dest), '--opset', '17'])
        if r.returncode == 0 and dest.is_file():
            info['source'] = f'hf-tflite:{f}'
            return True
    return False


def inspect(path: Path) -> dict:
    """ONNX를 실행해 입력·출력 모양과 결정성을 본다. 입력은 [1,3,112,112](NCHW) 또는 [1,112,112,3](NHWC)."""
    import numpy as np
    import onnxruntime as ort
    s = ort.InferenceSession(str(path), providers=['CPUExecutionProvider'])
    ins, outs = s.get_inputs(), s.get_outputs()
    if len(ins) != 1:
        raise SystemExit(f'입력이 하나가 아니다: {[i.name for i in ins]}')
    shape = [d if isinstance(d, int) else 1 for d in ins[0].shape]
    if shape == [1, 3, SIDE, SIDE]:
        layout = 'NCHW'
    elif shape == [1, SIDE, SIDE, 3]:
        layout = 'NHWC'
    else:
        raise SystemExit(f'입력 모양이 112×112 얼굴이 아니다: {ins[0].shape}')
    rng = np.random.default_rng(7)
    a = rng.random(shape, dtype=np.float32)
    b = rng.random(shape, dtype=np.float32)
    ya = s.run(None, {ins[0].name: a})[0].reshape(-1)
    ya2 = s.run(None, {ins[0].name: a})[0].reshape(-1)
    yb = s.run(None, {ins[0].name: b})[0].reshape(-1)
    if not np.allclose(ya, ya2, atol=1e-5):
        raise SystemExit('같은 입력에 다른 답(결정적이지 않음)')
    dim = int(ya.shape[0])
    if dim not in (128, 192, 256, 512):
        raise SystemExit(f'숫자값 길이가 낯설다: {dim}')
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
    try:
        info = hf_info()
        log(f'{REPO} @ {info["revision"][:12]} 라이선스 표시 {info["license"]} · 파일 {len(info["files"])}개')
        for f in info['files']:
            log(f'  - {f}')
    except Exception as e:
        log(f'허깅페이스 정보 못 읽음: {type(e).__name__}')
        info = {'repo': REPO, 'revision': '', 'license': 'unknown', 'files': []}
    with tempfile.TemporaryDirectory() as td:
        work = Path(td)
        got = False
        steps = (lambda: from_hf_onnx(info, work, dest), lambda: from_hf_release_assets(info, work, dest), lambda: from_hf_tflite(info, work, dest))
        for step in steps:
            try:
                got = step()
            except SystemExit:
                raise
            except Exception as e:
                log(f'  실패 {type(e).__name__}: {str(e)[:200]}')
                got = False
            if got:
                break
    if not got:
        log('얼굴 숫자값 모델을 어느 길로도 못 받았다')
        return 1
    shape = inspect(dest)
    files = {OUT_NAME: {'sha256': sha256(dest), 'bytes': dest.stat().st_size}}
    # 입력 값 범위: Qualcomm AI Hub 판은 0~1 RGB를 받는다 [추정 — 모델 카드·qai-hub-models 설명]. 시험판 화면의 '뒤집기 거리·다른 얼굴 거리'로 맞는지 본다.
    manifest = {
        'kind': 'photo-face',
        'model': {'key': 'mobilefacenet', 'repo': info['repo'], 'revision': info['revision'], 'license': info['license'], 'source': info.get('source', '')},
        'input': {**shape['input'], 'size': SIDE, 'order': 'RGB', 'mean': [0.0, 0.0, 0.0], 'std': [1.0, 1.0, 1.0]},
        'output': shape['output'],
        'files': files,
    }
    (out / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    files['manifest.json'] = {'sha256': sha256(out / 'manifest.json'), 'bytes': (out / 'manifest.json').stat().st_size}
    report = [
        '## 얼굴 숫자값 모델(PHOTO-사람 ① 시험판)', '',
        f"- 모델 `{info['repo']}` 판 `{info['revision'][:12]}` 라이선스 표시 `{info['license']}` · 받은 길 `{info.get('source', '')}`",
        f"- 입력 `{shape['input']['name']}` {shape['input']['layout']} {shape['input']['dtype']} · 출력 `{shape['output']['name']}` {shape['output']['dim']}개",
        f"- 합성 입력 확인: 숫자값 길이 {shape['check']['norm_a']:.3f}, 서로 다른 무작위 입력 코사인 {shape['check']['cos_ab']:.3f}", '',
        'lock.json에 넣을 값:', '', '```json', json.dumps(files, indent=1), '```',
    ]
    (out / 'report.md').write_text('\n'.join(report) + '\n', encoding='utf-8')
    log('\n'.join(report))
    return 0


if __name__ == '__main__':
    sys.exit(main())
