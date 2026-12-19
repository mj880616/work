// 투명 배경 옷 그림의 작은 사본(표 app_photo_thumbs, migration 20261219120000, 사용자 요청 2026-12-19 "작은 썸네일을 만들어 그걸 받게").
// 까닭: 구글은 배경이 투명한 그림을 줄여 주지 않아 목록이 한 장 약 900KB 원본을 받았다.
// - 식물 목록의 대표 사진도 같은 표를 쓴다(2026-12-19 사용자 결정, diary-data.js keep).
// - 같은 순간에 찾는 그림은 한 번에 묶어 읽는다(서버 함수·드라이브를 거치지 않음, 주인만 RLS).
// - 사본이 없으면 부르는 쪽이 원본을 받아 makeThumb으로 줄이고, 화면에 쓴 뒤 뒤에서 saveThumb으로 넣는다. 다음부터는 어느 기기든 작은 사본을 받는다.
// - 원본이 바뀌면(드라이브 고친 시각이 사본보다 새것) dropOldThumbs가 그 줄을 지워 새로 만들게 한다.
// 표가 없거나 읽지 못하면 사본 없이 원본 길로 간다(그림은 늘 보인다). 기기 저장 없음.
export const THUMB_EDGE = 640;
const TABLE = '/rest/v1/app_photo_thumbs', BATCH = 40, MAX_TEXT = 120000;
const wsOf = rt => rt.context.read()?.workspace?.id || '';
const inList = ids => `in.(${ids.map(encodeURIComponent).join(',')})`;

let gather = null; // {rt, ws, asks: Map(파일 id → [resolve])}
async function flush({rt, ws, asks}) {
  const ids = [...asks.keys()];
  for (let i = 0; i < ids.length; i += BATCH) {
    const part = ids.slice(i, i + BATCH); let rows = [];
    try { rows = await rt.api(`${TABLE}?workspace_id=eq.${ws}&file_id=${inList(part)}&select=file_id,image`, {singleFlight: false}); } catch { /* 사본 없이 원본 길로 */ }
    const got = new Map((Array.isArray(rows) ? rows : []).map(r => [r.file_id, r.image]));
    for (const id of part) { const blob = toBlob(got.get(id)); for (const done of asks.get(id)) done(blob); }
  }
}
export function findThumb(fileId, rt = window.KPTURuntime) {
  const ws = wsOf(rt); if (!ws) return Promise.resolve(null);
  return new Promise(done => {
    if (!gather || gather.rt !== rt || gather.ws !== ws) { const mine = gather = {rt, ws, asks: new Map()}; queueMicrotask(() => { if (gather === mine) gather = null; void flush(mine); }); }
    const list = gather.asks.get(fileId) || []; list.push(done); gather.asks.set(fileId, list);
  });
}
function toBlob(text) {
  if (typeof text !== 'string' || !text) return null;
  try { return new Blob([Uint8Array.from(atob(text), c => c.charCodeAt(0))], {type: 'image/webp'}); } catch { return null; }
}
async function toText(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer()); let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}
// 줄인 WebP(투명 유지). 이 기기가 WebP를 못 만들면 null(받은 그림을 그대로 쓴다).
export async function makeThumb(blob) {
  try {
    const bitmap = await createImageBitmap(blob), scale = Math.min(1, THUMB_EDGE / Math.max(bitmap.width, bitmap.height)), canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close?.();
    const out = await new Promise(done => canvas.toBlob(done, 'image/webp', 0.85));
    return out?.type === 'image/webp' ? out : null;
  } catch { return null; }
}
export async function saveThumb(fileId, blob, rt = window.KPTURuntime, ws = wsOf(rt)) {
  const image = await toText(blob); if (!ws || ws !== wsOf(rt) || image.length > MAX_TEXT) return false;
  await rt.api(`${TABLE}?on_conflict=workspace_id,file_id`, {method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: {workspace_id: ws, file_id: fileId, image}, singleFlight: false});
  return true;
}
// pics = 시트를 읽을 때 함께 온 그림 [{id, time}]. 사본보다 나중에 고친 원본의 사본만 지운다.
export async function dropOldThumbs(pics, rt = window.KPTURuntime) {
  const ws = wsOf(rt), times = new Map((pics || []).filter(p => p?.id && Number.isFinite(Date.parse(p.time))).map(p => [p.id, Date.parse(p.time)]));
  if (!ws || !times.size) return 0;
  const rows = await rt.api(`${TABLE}?workspace_id=eq.${ws}&select=file_id,created_at&limit=2000`, {singleFlight: false});
  const old = (Array.isArray(rows) ? rows : []).filter(r => times.get(r.file_id) > Date.parse(r.created_at)).map(r => r.file_id);
  for (let i = 0; i < old.length; i += BATCH) await rt.api(`${TABLE}?workspace_id=eq.${ws}&file_id=${inList(old.slice(i, i + BATCH))}`, {method: 'DELETE', prefer: 'return=minimal', singleFlight: false});
  return old.length;
}
