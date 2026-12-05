// NOTE-사진자르기(명진 12/5 "사진 자르기 가능하게. 넣은 후 잘라서 본문에 쓰기"): 노트 본문 사진의 블록 메뉴 [자르기] → 이 창.
// 사진을 읽어 와(load) 자르기 틀을 보여 주고, [적용]을 누르면 틀 안만 다시 그린 JPEG 한 장을 만들어 commit(file)에 넘긴다.
// commit은 노트의 기존 [사진] 길(비공개 노트 첨부 올리기)이고, 성공하면 본문의 그 사진 마디가 새 파일을 가리키게 바뀐다(ed-editor.js).
// 원본 첨부는 그대로 남는다. 새 사진은 캔버스로 다시 그린 것이라 EXIF(찍은 곳·시각)는 옮기지 않고, 회전은 그림에 이미 반영한다.
// 기기에 저장하지 않는다(메모리에서만 그리고 버림). 틀 조작: 손잡이(크기)·안쪽 끌기(위치) — 마우스·손가락·펜 포인터 하나로, 방향키(1%, Shift 5%).
// 창 틀·뒤로가기·Esc·초점은 공용 작은 창(small-form-modal.js). 취소·뒤로가기·Esc·✕는 아무것도 바꾸지 않고 닫는다. 끌던 중 Esc는 그 끌기만 취소.
import {openFormModal} from './small-form-modal.js';
import {partStyles} from './part-styles.js';
import {waitEl, failEl} from './wait-state.js';
import {RATIOS, HANDLES, ratioValue, fullRect, isFull, clampRect, applyRatio, moveRect, resizeRect, keyRect, outputSize, fitScale, cropName, JPEG_QUALITY} from './note-image-crop-model.mjs';

await partStyles('note-image-crop');
const READ_MAX = 2400;           // 읽은 사진의 긴 변 상한(메모리 절약)
export const LOAD_MS = 25000, MAKE_MS = 30000, COMMIT_MS = 60000; // 무한 '처리 중' 금지: 이 시간 안에 못 하면 실패 안내
const HANDLE_NAME = {nw: '왼쪽 위', n: '위', ne: '오른쪽 위', e: '오른쪽', se: '오른쪽 아래', s: '아래', sw: '왼쪽 아래', w: '왼쪽'};
const withTimeout = (promise, ms, message) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(message)), ms);
  promise.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
});
const toBlob = (canvas, type, quality) => new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('blob'))), type, quality));

async function decode(address) {
  const response = await fetch(address);
  if (!response.ok) throw new Error('load');
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob, {imageOrientation: 'from-image'}); // 회전(EXIF)은 여기서 그림에 반영
  const k = Math.min(1, READ_MAX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * k)); canvas.height = Math.max(1, Math.round(bitmap.height * k));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas;
}

/**
 * @param {{load: () => Promise<string|null>, commit: (file: File) => Promise<true|string>, trigger?: Element}} o
 * load: 읽어 올 사진 주소(blob: 또는 https). commit: 올려서 본문에 쓰기 — 성공 true, 실패 일상어 한 줄.
 * @returns {Promise<boolean>} 적용했으면 true, 닫기·취소면 false.
 */
export async function openImageCrop({load, commit, trigger = document.activeElement}) {
  let source = null, W = 0, H = 0, rect = null, ratioKey = 'free', scale = 1, done = false, finish;
  const result = new Promise(resolve => { finish = value => { if (!done) { done = true; resolve(value); } }; });
  let stage, view, dim, box, status, ratioBar, hint, applyBtn;
  const ratio = () => ratioValue(ratioKey, W, H);
  const paint = () => {
    if (!box || !rect) return;
    for (const el of [box, dim]) { el.style.left = rect.x * scale + 'px'; el.style.top = rect.y * scale + 'px'; el.style.width = rect.w * scale + 'px'; el.style.height = rect.h * scale + 'px'; }
    box.setAttribute('aria-label', `자르기 틀 ${rect.w}×${rect.h} (화살표 키로 옮기기)`);
    if (hint) hint.textContent = `${rect.w} × ${rect.h}`;
  };
  const layout = () => {
    if (!stage?.isConnected || !source) return;
    const room = stage.parentElement.getBoundingClientRect();
    scale = fitScale(W, H, Math.max(120, room.width - 32), Math.max(160, Math.min(window.innerHeight * 0.6, 640)));
    view.width = Math.round(W * scale); view.height = Math.round(H * scale);
    stage.style.width = view.width + 'px'; stage.style.height = view.height + 'px';
    view.getContext('2d').drawImage(source, 0, 0, view.width, view.height);
    paint();
  };
  const crop = async () => {
    const size = outputSize(rect);
    const out = document.createElement('canvas'); out.width = size.width; out.height = size.height;
    const g = out.getContext('2d');
    g.fillStyle = 'white'; g.fillRect(0, 0, size.width, size.height); // 투명 PNG는 흰 바탕으로
    g.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, size.width, size.height);
    const blob = await withTimeout(toBlob(out, 'image/jpeg', JPEG_QUALITY), MAKE_MS, 'make');
    out.width = out.height = 0;
    return new File([blob], cropName(), {type: 'image/jpeg'});
  };
  const ui = openFormModal({
    id: 'noteCropModal', title: '사진 자르기', okLabel: '적용', className: 'ncrop', trigger,
    foot: '틀의 모서리·변을 끌어 크기를, 안쪽을 끌어 위치를 정해요. 원본 사진은 그대로 남아요.',
    fill(body) {
      body.innerHTML = `<div class="ncrop-wrap"><div class="ncrop-stage" data-ncrop-stage hidden><div class="ncrop-clip" aria-hidden="true"><canvas class="ncrop-view"></canvas><i class="ncrop-dim" data-ncrop-dim></i></div>
<div class="ncrop-box" data-ncrop-box tabindex="0" role="group">${HANDLES.map(h => `<span class="ncrop-h ncrop-h-${h}" data-ncrop-h="${h}" role="button" tabindex="0" aria-label="${HANDLE_NAME[h]} 손잡이 (화살표 키로 크기 바꾸기)"></span>`).join('')}</div></div>
<div class="ncrop-wait" data-ncrop-wait></div></div>
<div class="ncrop-bar" data-ncrop-bar hidden><span class="ncrop-ratios" role="group" aria-label="비율">${RATIOS.map(r => `<button type="button" class="ds-chip" data-ncrop-ratio="${r.key}" aria-pressed="${r.key === 'free'}">${r.text}</button>`).join('')}</span><span class="ncrop-size" data-ncrop-size aria-live="off"></span></div>`;
      stage = body.querySelector('[data-ncrop-stage]'); view = stage.querySelector('canvas'); dim = stage.querySelector('[data-ncrop-dim]'); box = stage.querySelector('[data-ncrop-box]');
      ratioBar = body.querySelector('[data-ncrop-bar]'); hint = body.querySelector('[data-ncrop-size]');
      return null;
    },
    async onSubmit() {
      if (!source || !rect) return '사진을 불러온 뒤에 눌러 주세요.';
      if (isFull(rect, W, H)) { finish(false); return true; } // 자를 곳이 없으면 아무것도 바꾸지 않고 닫는다
      let file;
      try { file = await crop(); } catch { return '자르지 못했어요. 다시 해 주세요.'; }
      let outcome;
      try { outcome = await withTimeout(Promise.resolve(commit(file)), COMMIT_MS, 'commit'); }
      catch { return '올리는 데 너무 오래 걸려 멈췄어요. 잠시 뒤 다시 눌러 주세요.'; }
      if (outcome !== true) return typeof outcome === 'string' && outcome ? outcome : '사진을 올리지 못했어요. 잠시 뒤 다시 눌러 주세요.';
      finish(true);
      return true;
    },
  });
  applyBtn = ui.modal.querySelector('[data-sfm-ok]'); status = ui.modal.querySelector('[data-sfm-status]');
  if (applyBtn) applyBtn.disabled = true;
  const wait = () => ui.modal.querySelector('[data-ncrop-wait]');
  wait()?.append(waitEl({rows: 1, h: 120})); // 공용 기다림(글자 없는 회색 줄, 화면 읽기용 이름은 부품이 붙임)
  const failLoad = text => wait()?.replaceChildren(failEl({text}));

  // ── 틀 조작: 포인터 하나로 마우스·손가락·펜. 끌던 중 Esc·취소(pointercancel)는 그 끌기만 되돌린다.
  let drag = null;
  const pt = e => ({x: e.clientX, y: e.clientY});
  const begin = (e, mode) => {
    if (!rect || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault(); e.stopPropagation();
    drag = {mode, id: e.pointerId, from: pt(e), start: {...rect}, target: e.currentTarget};
    try { box.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
    box.classList.add('is-drag');
  };
  const end = cancel => {
    if (!drag) return;
    if (cancel) { rect = drag.start; paint(); }
    drag = null; box.classList.remove('is-drag');
  };
  const onDown = e => {
    const h = e.target.closest?.('[data-ncrop-h]');
    if (h) { begin(e, h.dataset.ncropH); h.focus({preventScroll: true}); } else if (e.target === box) { begin(e, 'move'); box.focus({preventScroll: true}); }
  };
  const onMove = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = (e.clientX - drag.from.x) / scale, dy = (e.clientY - drag.from.y) / scale;
    rect = drag.mode === 'move' ? moveRect(drag.start, dx, dy, W, H) : resizeRect(drag.start, drag.mode, dx, dy, W, H, ratio());
    paint();
  };
  const onUp = e => { if (drag && e.pointerId === drag.id) end(e.type === 'pointercancel'); };
  const onKey = e => {
    if (e.key === 'Escape' && drag) { e.preventDefault(); e.stopPropagation(); end(true); return; }
    if (!rect || !/^Arrow/.test(e.key)) return;
    const h = e.target.closest?.('[data-ncrop-h]');
    if (!h && e.target !== box) return;
    e.preventDefault();
    if (h) {
      const step = Math.max(1, Math.round(Math.max(W, H) * (e.shiftKey ? 0.05 : 0.01)));
      const d = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[e.key];
      rect = resizeRect(rect, h.dataset.ncropH, d[0] * step, d[1] * step, W, H, ratio());
    } else rect = keyRect(rect, e.key, e.shiftKey, W, H, ratio(), 'move');
    paint();
  };
  const onRatio = e => {
    const b = e.target.closest?.('[data-ncrop-ratio]');
    if (!b || !rect) return;
    ratioKey = b.dataset.ncropRatio;
    for (const x of ratioBar.querySelectorAll('[data-ncrop-ratio]')) x.setAttribute('aria-pressed', String(x === b));
    rect = applyRatio(rect, ratio(), W, H); paint();
  };
  const onResize = () => layout();
  ui.modal.addEventListener('pointerdown', onDown, true);
  ui.modal.addEventListener('pointermove', onMove);
  ui.modal.addEventListener('pointerup', onUp); ui.modal.addEventListener('pointercancel', onUp);
  ui.modal.addEventListener('keydown', onKey, true);
  ui.modal.addEventListener('click', onRatio);
  window.addEventListener('resize', onResize);
  // 닫힘(✕·취소·뒤로가기·Esc): 공용 창이 숨기고 지운다 → 변경 없이 false.
  const gone = new MutationObserver(() => { if (!ui.modal.isConnected || ui.modal.classList.contains('hidden')) { gone.disconnect(); window.removeEventListener('resize', onResize); finish(false); } });
  gone.observe(ui.modal, {attributes: true, attributeFilter: ['class']});

  // ── 사진 읽기(시간 제한 안에서): 못 읽으면 일상어 안내, [적용]은 잠긴 채.
  (async () => {
    try {
      const address = await withTimeout(Promise.resolve(load()), LOAD_MS, 'load');
      if (!address) throw new Error('load');
      source = await withTimeout(decode(address), LOAD_MS, 'load');
    } catch { if (!done) failLoad('자를 사진을 읽지 못했어요. 닫고 다시 눌러 주세요.'); return; }
    if (done) { source.width = source.height = 0; return; }
    W = source.width; H = source.height; rect = fullRect(W, H);
    wait()?.remove(); stage.hidden = false; ratioBar.hidden = false; if (applyBtn) applyBtn.disabled = false;
    layout(); box.focus({preventScroll: true}); // 보이는 순간 크기까지 맞춘다(첫 그리기 전에 틀이 0 크기로 보이지 않게)
    requestAnimationFrame(layout);
  })();

  const value = await result;
  if (source) source.width = source.height = 0; // 메모리에서 버림
  return value;
}
