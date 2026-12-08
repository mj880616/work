#!/usr/bin/env python3
"""PHOTO-찾는말 ② 준비물 만들기 (설계 docs/design/photo-clip-words.md).

수동 실행 workflow(.github/workflows/photo-clip-build.yml)가 부른다. 비밀값을 쓰지 않는다.
1. 낱말 사전(app/photo-labels/ko-dict.tsv)을 읽는다.
2. 공개 모델(허용 라이선스만: apache-2.0·mit)을 Hugging Face에서 받고, 받은 판(커밋 sha)을 기록한다.
3. 사진 쪽 모델(vision tower)만 ONNX로 내보내고 fp16·int8 판을 만든다(폰에는 이것만 간다).
4. 낱말 숫자 묶음(글 임베딩)을 PC 쪽에서 세 가지 방법으로 미리 계산한다:
   ko  = 한국어 낱말을 다국어 글 모델로 바로, en = 영어 문장 틀("a photo of …"), mix = 둘의 평균.
5. 공개 사진 묶음(COCO val2017 일부, Food-101 validation 일부)으로 정확도 숫자를 낸다.
   폰과 같은 전처리(작은 그림 480 → 모델 크기)를 이 스크립트가 직접 해서, 폰이 받을 ONNX 파일 그대로 잰다.
6. 결과(모델 파일·낱말 숫자 묶음·manifest.json·report.md)를 --out 폴더에 둔다.

사진·결과는 공개 묶음뿐이고, 사용자 사진은 어디에도 없다. 로그에 사진 내용을 찍지 않는다(숫자만).
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import sys
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DICT_PATH = ROOT / 'app' / 'photo-labels' / 'ko-dict.tsv'
EVAL_MAP = Path(__file__).resolve().parent / 'eval-map.json'

ALLOWED_LICENSES = {'apache-2.0', 'mit'}

# 후보 모델. 기본(추천)은 siglip2-b32-256. 설계 2절 표와 같은 이름.
MODELS = {
    'siglip2-b32-256': {'repo': 'google/siglip2-base-patch32-256', 'kind': 'siglip', 'size': 256, 'multilingual': True},
    'siglip2-b16-224': {'repo': 'google/siglip2-base-patch16-224', 'kind': 'siglip', 'size': 224, 'multilingual': True},
    'siglip-b16-256-multi': {'repo': 'google/siglip-base-patch16-256-multilingual', 'kind': 'siglip', 'size': 256, 'multilingual': True},
    'clip-b32': {'repo': 'openai/clip-vit-base-patch32', 'kind': 'clip', 'size': 224, 'multilingual': False},
}

KO_TEMPLATES = ['{}', '{} 사진']
EN_TEMPLATES = ['a photo of {}.', 'a photo of the {}.', 'a close-up photo of {}.']
THUMB = 480  # 폰 PhotoWordsRules.THUMB와 같은 값(작은 그림 한 변)
KO_RE = re.compile(r'^[가-힣]+( [가-힣]+)*$')
EN_RE = re.compile(r'^[a-z][a-z -]*[a-z]$')
ID_RE = re.compile(r'^([a-z]+)-(\d{4})$')


def log(msg: str) -> None:
    print(time.strftime('%H:%M:%S'), msg, flush=True)


# ── 낱말 사전 ──

def load_dict(path: Path = DICT_PATH):
    """사전 읽기. 모양이 틀리면 ValueError (tests/photo-clip-dict.test.mjs와 같은 규칙)."""
    version = None
    rows = []
    seen_id, seen_ko = set(), set()
    for n, line in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
        if not line.strip():
            continue
        if line.startswith('#'):
            m = re.match(r'^# version (\d+)$', line)
            if m:
                version = int(m.group(1))
            continue
        p = line.split('\t')
        if len(p) != 5:
            raise ValueError(f'{n}: 칸 수')
        wid, cat, ko, en, also = p
        m = ID_RE.match(wid)
        if not m or m.group(1) != cat:
            raise ValueError(f'{n}: id')
        if not KO_RE.match(ko) or len(ko) > 15 or not EN_RE.match(en):
            raise ValueError(f'{n}: 낱말 모양')
        if wid in seen_id or ko in seen_ko:
            raise ValueError(f'{n}: 겹침')
        seen_id.add(wid)
        seen_ko.add(ko)
        rows.append({'id': wid, 'cat': cat, 'ko': ko, 'en': en, 'also': [a for a in also.split(';') if a]})
    if not version:
        raise ValueError('version 줄 없음')
    return version, rows


# ── 모델 받기·라이선스 ──

def resolve_model(key: str):
    from huggingface_hub import model_info
    spec = dict(MODELS[key])
    info = model_info(spec['repo'])
    lic = None
    if getattr(info, 'card_data', None) is not None:
        lic = getattr(info.card_data, 'license', None)
    if not lic:
        lic = next((t.split(':', 1)[1] for t in (info.tags or []) if t.startswith('license:')), None)
    lic = (lic or '').lower()
    if lic not in ALLOWED_LICENSES:
        raise SystemExit(f'라이선스 허용 밖: {spec["repo"]} = {lic or "모름"} (허용: {sorted(ALLOWED_LICENSES)})')
    spec.update(key=key, revision=info.sha, license=lic)
    return spec


def load_torch(spec):
    import torch
    from transformers import AutoModel, AutoProcessor
    model = AutoModel.from_pretrained(spec['repo'], revision=spec['revision'], torch_dtype=torch.float32).eval()
    proc = AutoProcessor.from_pretrained(spec['repo'], revision=spec['revision'])
    return model, proc


def preprocess_spec(spec, proc):
    ip = proc.image_processor
    mean = [float(x) for x in ip.image_mean]
    std = [float(x) for x in ip.image_std]
    # SigLIP: 가운데 자르기 없이 정사각형으로 늘림(bilinear). CLIP: 짧은 변 맞춘 뒤 가운데 자르기(bicubic).
    resize = 'squash' if spec['kind'] == 'siglip' else 'short_side_center_crop'
    return {'size': spec['size'], 'mean': mean, 'std': std, 'resize': resize, 'thumb': THUMB,
            'layout': 'NCHW', 'scale': 1 / 255}


def prep(img, pp):
    """폰과 같은 전처리: 작은 그림(긴 변 480 안) → 모델 크기 → 0~1 → (x-mean)/std → NCHW float32."""
    import numpy as np
    from PIL import Image
    img = img.convert('RGB')
    img.thumbnail((pp['thumb'], pp['thumb']), Image.BILINEAR)
    s = pp['size']
    if pp['resize'] == 'squash':
        img = img.resize((s, s), Image.BILINEAR)
    else:
        w, h = img.size
        r = s / min(w, h)
        img = img.resize((max(s, round(w * r)), max(s, round(h * r))), Image.BICUBIC)
        w, h = img.size
        left, top = (w - s) // 2, (h - s) // 2
        img = img.crop((left, top, left + s, top + s))
    a = np.asarray(img, dtype=np.float32) * pp['scale']
    a = (a - np.array(pp['mean'], dtype=np.float32)) / np.array(pp['std'], dtype=np.float32)
    return a.transpose(2, 0, 1)[None].astype(np.float32)


# ── 사진 쪽 ONNX ──

def export_vision(model, spec, out: Path):
    import torch

    class Vision(torch.nn.Module):
        def __init__(self, m):
            super().__init__()
            self.m = m

        def forward(self, pixel_values):
            f = self.m.get_image_features(pixel_values=pixel_values)
            return f / f.norm(dim=-1, keepdim=True)

    s = spec['size']
    fp32 = out / 'vision-fp32.onnx'
    torch.onnx.export(Vision(model), (torch.zeros(1, 3, s, s),), str(fp32), input_names=['pixel_values'],
                      output_names=['image_embeds'], dynamic_axes={'pixel_values': {0: 'n'}, 'image_embeds': {0: 'n'}},
                      opset_version=17, dynamo=False)
    files = {'fp32': fp32}
    import onnx
    # float16 바꾸기는 onnxruntime 안의 같은 도구를 쓴다(onnxconverter-common 1.14는 protobuf 3.20.2에 묶여 onnx 1.18과 함께 못 깔림).
    from onnxruntime.transformers.float16 import convert_float_to_float16
    m16 = convert_float_to_float16(onnx.load(str(fp32)), keep_io_types=True)
    files['fp16'] = out / 'vision-fp16.onnx'
    onnx.save(m16, str(files['fp16']))
    from onnxruntime.quantization import QuantType, quantize_dynamic
    files['int8'] = out / 'vision-int8.onnx'
    # 합성곱(Conv)까지 바꾸면 ConvInteger가 생겨 CPU 실행기가 못 돌린다(NOT_IMPLEMENTED) → 행렬곱만 8비트로.
    quantize_dynamic(str(fp32), str(files['int8']), weight_type=QuantType.QInt8, op_types_to_quantize=['MatMul', 'Gemm'])
    return files


# ── 낱말 숫자 묶음 ──

def text_embeds(model, proc, spec, rows, method):
    import numpy as np
    import torch
    tok = proc.tokenizer
    groups = []  # 낱말마다 계산할 글 목록
    for r in rows:
        ko = [t.format(w) for w in [r['ko']] + r['also'] for t in KO_TEMPLATES]
        en = [t.format(r['en']) for t in EN_TEMPLATES]
        groups.append({'ko': ko, 'en': en, 'mix': ko + en}[method])
    flat = [t for g in groups for t in g]
    kw = {'padding': 'max_length', 'max_length': 64, 'truncation': True} if spec['kind'] == 'siglip' else {'padding': True, 'truncation': True}
    outs = []
    with torch.no_grad():
        for i in range(0, len(flat), 128):
            enc = tok(flat[i:i + 128], return_tensors='pt', **kw)
            f = model.get_text_features(**enc)
            outs.append(torch.nn.functional.normalize(f, dim=-1).numpy())
    allv = np.concatenate(outs)
    res, k = [], 0
    for g in groups:
        v = allv[k:k + len(g)].mean(0)
        res.append(v / np.linalg.norm(v))
        k += len(g)
    return np.stack(res).astype(np.float32)


def score_params(model, spec):
    scale = float(model.logit_scale.exp().item())
    bias = float(model.logit_bias.item()) if spec['kind'] == 'siglip' else None
    return scale, bias


def probs(sims, scale, bias):
    import numpy as np
    z = sims * scale
    if bias is None:  # CLIP: 사전 전체 softmax(문턱 뜻이 다름 — 비교용)
        z = z - z.max(axis=1, keepdims=True)
        e = np.exp(z)
        return e / e.sum(axis=1, keepdims=True)
    return 1 / (1 + np.exp(-(z + bias)))


# ── 공개 사진 묶음 ──

def fetch(url, tries=3):
    import urllib.request
    for t in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                return r.read()
        except Exception:
            if t == tries - 1:
                raise
            time.sleep(2 * (t + 1))


def coco_samples(n, work: Path, mapping):
    """COCO val2017 앞쪽(사진 번호 순) n장: (그림, 정답 낱말 묶음 목록)."""
    from PIL import Image
    ann = work / 'instances_val2017.json'
    if not ann.exists():
        log('COCO 주석 받기')
        z = zipfile.ZipFile(io.BytesIO(fetch('http://images.cocodataset.org/annotations/annotations_trainval2017.zip')))
        ann.write_bytes(z.read('annotations/instances_val2017.json'))
    data = json.loads(ann.read_text())
    cats = {c['id']: c['name'] for c in data['categories']}
    per = {}
    for a in data['annotations']:
        per.setdefault(a['image_id'], set()).add(cats[a['category_id']])
    files = {im['id']: im['file_name'] for im in data['images']}
    ids = sorted(i for i in per if all(c in mapping for c in per[i]))[:n]

    def one(i):
        b = fetch(f'http://images.cocodataset.org/val2017/{files[i]}')
        return Image.open(io.BytesIO(b)), [mapping[c] for c in sorted(per[i])]

    with ThreadPoolExecutor(8) as ex:
        return list(ex.map(one, ids))


def food_samples(per_class, mapping):
    """Food-101 validation에서 사전에 있는 분류만 분류마다 per_class장."""
    from datasets import load_dataset
    ds = load_dataset('ethz/food101', split='validation', streaming=True)
    names = ds.features['label'].names
    need = {k: per_class for k in mapping}
    out = []
    for ex in ds:
        name = names[ex['label']]
        if need.get(name, 0) > 0:
            need[name] -= 1
            out.append((ex['image'], [mapping[name]]))
            if not any(need.values()):
                break
    return out


# ── 재기 ──

def rank_metrics(P, golds, ko_index, ks=(1, 5, 10)):
    """P: 사진×낱말 점수. golds: 사진마다 [정답 묶음(낱말 목록)…]. 묶음 안 낱말 하나라도 상위 k에 들면 맞음."""
    import numpy as np
    order = np.argsort(-P, axis=1)
    res = {}
    for k in ks:
        top = order[:, :k]
        hit_img, hit_obj, n_obj = 0, 0, 0
        for i, gs in enumerate(golds):
            tk = set(top[i].tolist())
            got = [any(ko_index[w] in tk for w in g) for g in gs]
            hit_img += any(got)
            hit_obj += sum(got)
            n_obj += len(gs)
        res[f'img@{k}'] = round(hit_img / max(1, len(golds)), 4)
        res[f'obj@{k}'] = round(hit_obj / max(1, n_obj), 4)
    return res


def threshold_scan(P, golds, ko_index, top_n=8, grid=(0.001, 0.003, 0.01, 0.03, 0.05, 0.1, 0.2, 0.3)):
    import numpy as np
    order = np.argsort(-P, axis=1)[:, :top_n]
    rows = []
    for t in grid:
        kept, hit, n_obj = 0, 0, 0
        for i, gs in enumerate(golds):
            ks = [j for j in order[i].tolist() if P[i, j] >= t]
            kept += len(ks)
            s = set(ks)
            hit += sum(any(ko_index[w] in s for w in g) for g in gs)
            n_obj += len(gs)
        rows.append({'t': t, 'words_per_photo': round(kept / max(1, len(golds)), 2), 'obj_recall': round(hit / max(1, n_obj), 4)})
    return rows


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', default='siglip2-b32-256', choices=sorted(MODELS))
    ap.add_argument('--coco', type=int, default=500)
    ap.add_argument('--food-per-class', type=int, default=20)
    ap.add_argument('--out', default='dist/photo-clip')
    ap.add_argument('--check-only', action='store_true', help='사전·평가표 모양만 확인(인터넷·모델 없음)')
    a = ap.parse_args(argv)

    version, rows = load_dict()
    ko_index = {r['ko']: i for i, r in enumerate(rows)}
    emap = json.loads(EVAL_MAP.read_text(encoding='utf-8'))
    for part in ('coco', 'food101'):
        for k, ws in emap[part].items():
            for w in ws:
                if w not in ko_index:
                    raise SystemExit(f'평가표 {part}/{k}: 사전에 없는 낱말')
    log(f'사전 판 {version}, 낱말 {len(rows)}개')
    if a.check_only:
        return 0

    import numpy as np
    import onnxruntime as ort

    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    work = out / '_work'
    work.mkdir(exist_ok=True)
    spec = resolve_model(a.model)
    log(f'모델 {spec["repo"]} @ {spec["revision"][:12]} ({spec["license"]})')
    model, proc = load_torch(spec)
    pp = preprocess_spec(spec, proc)
    scale, bias = score_params(model, spec)

    t0 = time.time()
    files = export_vision(model, spec, out)
    log(f'ONNX 내보내기 {time.time() - t0:.0f}초')

    methods = ['ko', 'en', 'mix'] if spec['multilingual'] else ['en']
    T = {}
    for m in methods:
        t0 = time.time()
        T[m] = text_embeds(model, proc, spec, rows, m)
        T[m].astype('<f2').tofile(out / f'words-{m}.f16')
        log(f'낱말 숫자 묶음 {m}: {T[m].shape} {time.time() - t0:.0f}초')

    sets = {}
    try:
        sets['coco'] = coco_samples(a.coco, work, emap['coco'])
    except Exception as e:  # 받기 실패는 그 묶음만 건너뛴다(보고에 적힘)
        log(f'COCO 건너뜀: {type(e).__name__}')
    try:
        sets['food101'] = food_samples(a.food_per_class, emap['food101'])
    except Exception as e:
        log(f'Food-101 건너뜀: {type(e).__name__}')

    # 폰이 받을 파일 그대로 잰다. 기준(전처리 확인): 토치+HF 전처리와 ONNX fp32+우리 전처리의 같은 사진 코사인.
    report = {'model': {k: spec[k] for k in ('key', 'repo', 'revision', 'license', 'size')}, 'dict_version': version,
              'words': len(rows), 'sizes_mb': {k: round(v.stat().st_size / 2**20, 1) for k, v in files.items()},
              'sets': {k: len(v) for k, v in sets.items()}, 'results': {}, 'threshold': {}, 'timing_ms': {}}
    import torch
    sample = [im for s in sets.values() for im, _ in s[:16]]
    if sample:
        with torch.no_grad():
            ref = model.get_image_features(**proc(images=[im.convert('RGB') for im in sample], return_tensors='pt'))
        ref = torch.nn.functional.normalize(ref, dim=-1).numpy()
    for prec, path in files.items():
        so = ort.SessionOptions()
        so.intra_op_num_threads = 4
        sess = ort.InferenceSession(str(path), so, providers=['CPUExecutionProvider'])
        for name, data in sets.items():
            X = [prep(im, pp) for im, _ in data]
            t0 = time.time()
            E = np.concatenate([sess.run(None, {'pixel_values': x})[0] for x in X])
            report['timing_ms'][f'{prec}/{name}'] = round((time.time() - t0) * 1000 / max(1, len(X)), 1)
            golds = [g for _, g in data]
            for m in methods:
                P = probs(E @ T[m].T, scale, bias)
                key = f'{prec}/{m}/{name}'
                report['results'][key] = rank_metrics(P, golds, ko_index)
                report['threshold'][key] = threshold_scan(P, golds, ko_index)
        if sample:
            E = np.concatenate([sess.run(None, {'pixel_values': prep(im, pp)})[0] for im in sample])
            report['results'][f'{prec}/prep_cos_vs_torch'] = round(float((E * ref).sum(1).mean()), 4)

    # 같은 뜻 후보: 낱말 숫자 묶음끼리 아주 가까운 쌍(사전에서 also로 묶을 후보)
    m0 = 'mix' if 'mix' in T else methods[0]
    S = T[m0] @ T[m0].T
    np.fill_diagonal(S, -1)
    iu = np.argwhere(np.triu(S > 0.95))
    pairs = sorted(((float(S[i, j]), rows[i]['ko'], rows[j]['ko']) for i, j in iu), reverse=True)[:80]
    report['near_duplicates'] = [{'cos': round(c, 3), 'a': x, 'b': y} for c, x, y in pairs]

    manifest = {
        'kind': 'photo-clip', 'model': report['model'], 'preprocess': pp,
        'score': {'type': 'sigmoid' if bias is not None else 'softmax', 'scale': scale, 'bias': bias},
        'dict': {'version': version, 'sha256': sha256(DICT_PATH), 'count': len(rows), 'ids_in_order': True},
        'files': {p.name: {'sha256': sha256(p), 'bytes': p.stat().st_size}
                  for p in sorted(out.iterdir()) if p.is_file() and p.suffix in ('.onnx', '.f16')},
        'words_dtype': 'float16-le', 'dim': int(next(iter(T.values())).shape[1]),
    }
    (out / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding='utf-8')
    (out / 'metrics.json').write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding='utf-8')
    (out / 'report.md').write_text(render(report), encoding='utf-8')
    for p in work.iterdir():
        p.unlink()
    work.rmdir()
    print(render(report))
    return 0


def render(r):
    L = [f"# 사진 낱말 모델 준비물 보고 — {r['model']['key']}", '',
         f"- 모델 `{r['model']['repo']}` 판 `{r['model']['revision'][:12]}` 라이선스 {r['model']['license']}",
         f"- 사전 판 {r['dict_version']}, 낱말 {r['words']}개, 사진 묶음 {r['sets']}",
         f"- 사진 쪽 파일 크기(MB): {r['sizes_mb']}", f"- 한 장 처리(ms, 깃허브 PC 4코어): {r['timing_ms']}", '',
         '## 순위 정확도(정답 낱말이 상위 k 안: img = 사진 기준, obj = 정답 물건 기준)', '', '| 판/방법/묶음 | 결과 |', '| --- | --- |']
    for k, v in r['results'].items():
        L.append(f'| {k} | {v} |')
    L += ['', '## 문턱 훑기(상위 8개 중 문턱 이상만 남길 때 사진당 낱말 수·정답 회수율)', '']
    for k, v in r['threshold'].items():
        L.append(f'- {k}: ' + ', '.join(f"t={x['t']}→{x['words_per_photo']}개/{x['obj_recall']}" for x in v))
    L += ['', '## 같은 뜻 후보(낱말 숫자 묶음 코사인 > 0.95, 위 80쌍)', '']
    L += [f"- {d['a']} / {d['b']} ({d['cos']})" for d in r['near_duplicates']] or ['- 없음']
    return '\n'.join(L) + '\n'


if __name__ == '__main__':
    sys.exit(main())
