// NOTE-사진자르기(명진 12/5 "사진 자르기 가능하게. 넣은 후 잘라서 본문에 쓰기"): 자르기 틀의 순수 계산.
// DOM·네트워크 없음(node --test). 화면은 note-image-crop.js, 잘린 사진은 노트의 기존 [사진] 길(비공개 노트 첨부)로 올라간다.
// 틀은 {x, y, w, h}(읽어 온 사진 픽셀). 손잡이 이름: nw n ne e se s sw w.

export const MIN_SIDE = 24;      // 틀 한 변 최소(px)
export const OUT_MAX = 2000;     // 잘린 사진의 긴 변 상한(px)
export const JPEG_QUALITY = 0.9;
export const RATIOS = Object.freeze([
  {key: 'free', text: '자유'}, {key: '1:1', text: '1:1', value: 1}, {key: '4:3', text: '4:3', value: 4 / 3},
  {key: '16:9', text: '16:9', value: 16 / 9}, {key: 'orig', text: '원본 비율'},
]);
export const HANDLES = Object.freeze(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finite = v => typeof v === 'number' && Number.isFinite(v);

/** 고른 비율 key → 숫자(가로/세로) 또는 null(자유). */
export function ratioValue(key, width, height) {
  if (key === 'orig') return width > 0 && height > 0 ? width / height : null;
  const r = RATIOS.find(x => x.key === key);
  return r && r.value ? r.value : null;
}
export const fullRect = (W, H) => ({x: 0, y: 0, w: W, h: H});
export const isFull = (r, W, H) => !!r && r.x === 0 && r.y === 0 && r.w === W && r.h === H;

/** 틀을 사진 안·최소 크기로. */
export function clampRect(r, W, H, min = MIN_SIDE) {
  const m = Math.min(min, W, H);
  const w = clamp(Math.round(r.w), m, W), h = clamp(Math.round(r.h), m, H);
  return {x: clamp(Math.round(r.x), 0, W - w), y: clamp(Math.round(r.y), 0, H - h), w, h};
}
/** 비율을 정하면 그 비율로 가장 큰 틀(가운데 기준, 지금 틀 안에서). 자유(null)면 그대로. */
export function applyRatio(r, ratio, W, H, min = MIN_SIDE) {
  if (!ratio) return clampRect(r, W, H, min);
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  let w = r.w, h = r.w / ratio;
  if (h > r.h) { h = r.h; w = h * ratio; }
  return fit({x: cx - w / 2, y: cy - h / 2, w, h}, ratio, W, H, min);
}
// 비율을 지키며 사진 안에 들어가게(넘치면 줄이고, 최소보다 작으면 키운다).
function fit(r, ratio, W, H, min) {
  let {w, h} = r;
  if (w > W) { w = W; h = w / ratio; }
  if (h > H) { h = H; w = h * ratio; }
  const m = Math.min(min, W, H);
  if (w < m) { w = m; h = w / ratio; }
  if (h < m) { h = m; w = h * ratio; }
  w = Math.min(w, W); h = Math.min(h, H);
  return {x: clamp(Math.round(r.x), 0, W - Math.round(w)), y: clamp(Math.round(r.y), 0, H - Math.round(h)), w: Math.round(w), h: Math.round(h)};
}
/** 안쪽을 끌어 옮기기. */
export function moveRect(r, dx, dy, W, H) {
  return {...r, x: clamp(Math.round(r.x + dx), 0, W - r.w), y: clamp(Math.round(r.y + dy), 0, H - r.h)};
}
/** 손잡이를 (dx, dy)만큼 끌기. ratio가 있으면 그 비율을 지킨다(반대쪽 모서리·변 가운데가 고정). */
export function resizeRect(r, handle, dx, dy, W, H, ratio = null, min = MIN_SIDE) {
  const m = Math.min(min, W, H);
  let L = r.x, T = r.y, R = r.x + r.w, B = r.y + r.h;
  if (handle.includes('w')) L = clamp(L + dx, 0, R - m);
  if (handle.includes('e')) R = clamp(R + dx, L + m, W);
  if (handle.includes('n')) T = clamp(T + dy, 0, B - m);
  if (handle.includes('s')) B = clamp(B + dy, T + m, H);
  if (!ratio) return {x: Math.round(L), y: Math.round(T), w: Math.round(R - L), h: Math.round(B - T)};
  const side = handle.length === 1; // 변 손잡이: 그 변만 움직이고 다른 쪽은 비율로 따라온다(가운데 기준)
  let w = R - L, h = B - T;
  if (side && (handle === 'n' || handle === 's')) w = h * ratio;
  else if (side) h = w / ratio;
  else if (w / h > ratio) w = h * ratio; else h = w / ratio;
  // 고정점: 끄는 모서리의 반대쪽(변이면 가운데)
  let x = handle.includes('w') ? r.x + r.w - w : handle.includes('e') ? r.x : r.x + (r.w - w) / 2;
  let y = handle.includes('n') ? r.y + r.h - h : handle.includes('s') ? r.y : r.y + (r.h - h) / 2;
  // 사진 밖으로 나가면 비율을 지키며 줄인다
  const maxW = handle.includes('w') ? r.x + r.w : handle.includes('e') ? W - r.x : 2 * Math.min(r.x + r.w / 2, W - r.x - r.w / 2);
  const maxH = handle.includes('n') ? r.y + r.h : handle.includes('s') ? H - r.y : 2 * Math.min(r.y + r.h / 2, H - r.y - r.h / 2);
  const k = Math.min(1, maxW / w, maxH / h);
  if (k < 1) { const ow = w, oh = h; w *= k; h *= k; x += handle.includes('w') ? ow - w : handle.includes('e') ? 0 : (ow - w) / 2; y += handle.includes('n') ? oh - h : handle.includes('s') ? 0 : (oh - h) / 2; }
  return fit({x, y, w, h}, ratio, W, H, m);
}
/** 방향키: 틀 위치 이동(mode 'move') 또는 크기(mode 'size', 오른쪽 아래 모서리 기준). 1%, Shift 5%. */
export function keyRect(r, key, shift, W, H, ratio = null, mode = 'move') {
  const d = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[key];
  if (!d) return r;
  const step = Math.max(1, Math.round(Math.max(W, H) * (shift ? 0.05 : 0.01)));
  return mode === 'size' ? resizeRect(r, 'se', d[0] * step, d[1] * step, W, H, ratio) : moveRect(r, d[0] * step, d[1] * step, W, H);
}
/** 잘린 사진 크기: 긴 변은 OUT_MAX까지(작은 사진은 그대로). */
export function outputSize(r, max = OUT_MAX) {
  const k = Math.min(1, max / Math.max(r.w, r.h, 1));
  return {width: Math.max(1, Math.round(r.w * k)), height: Math.max(1, Math.round(r.h * k))};
}
/** 읽어 온 그림을 화면 칸(maxW×maxH)에 맞추는 배율(키우지 않는다). */
export function fitScale(W, H, maxW, maxH) {
  return W > 0 && H > 0 ? Math.min(1, maxW / W, maxH / H) : 1;
}
export const isRect = r => !!r && [r.x, r.y, r.w, r.h].every(finite) && r.w > 0 && r.h > 0;
export const cropName = (when = new Date()) => {
  const p = n => String(n).padStart(2, '0');
  return `사진 자름 ${when.getFullYear()}${p(when.getMonth() + 1)}${p(when.getDate())}-${p(when.getHours())}${p(when.getMinutes())}${p(when.getSeconds())}.jpg`;
};
