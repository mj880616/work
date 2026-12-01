// PHOTO-폰사진선명빨리(S73-139): 폰 사진 크게 보기를 '폰 앱이 다시 만든 큰 그림(1600px JPEG 다시 압축)' 대신 원본 파일 그대로 띄우는 규칙과
// 한 번 받은 원본을 이 화면 메모리에 잠깐 두는 작은 보관함. DOM·앱 다리 없이 node 단위 시험으로 고정한다(tests/phone-original.test.mjs).
// - 원본을 바로 띄우는 사진: 동영상이 아니고, 브라우저가 그리는 종류(JPEG·PNG·WebP·GIF·AVIF)이고, 화소 수·바이트가 한도 안.
//   HEIC·HEIF(크롬 계열 WebView가 그리지 못함), 아주 큰 사진(2억 화소 모드 등 — 풀면 수백 MB라 메모리가 모자람)은 지금처럼 큰 그림 길.
// - 보관함은 메모리(blob: 주소)에만 둔다. 기기 저장(localStorage·IndexedDB·Cache Storage)을 쓰지 않는다 — '웹 저장은 서버 저장' 원칙은 사용자 자료 이야기이고,
//   이것은 화면을 닫거나 새로 열면 사라지는 그림 잠깐 보관이다.
export const ORIGINAL_MAX_PX = 24_000_000;     // 2400만 화소(폴드 기본 1200만 화소 4000×3000은 넉넉히 안, 5000만·2억 화소 모드는 밖)
export const ORIGINAL_MAX_BYTES = 25 * 1024 * 1024;
export const ORIGINAL_KEEP_BYTES = 96 * 1024 * 1024; // 보관함 전체 바이트 한도(넘으면 오래 안 본 것부터 놓음)
export const ORIGINAL_KEEP_ITEMS = 12;
export const ORIGINAL_PARALLEL = 2;              // 앱이 동시에 여는 원본 수(보는 장이 먼저, 그다음 넘기는 쪽 앞뒤)
export const ORIGINAL_IDLE = 2;                  // 이 순서(prio) 이상이면 '이제 안 봄' → 받기 취소(photo-strip.js stripPrio와 같은 눈금)
const SHOWN = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
const EXT = {jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp', gif:'image/gif', avif:'image/avif', heic:'image/heic', heif:'image/heif', dng:'image/x-adobe-dng'};

// 사진 종류: 앱이 준 mime(0.5.37+)이 먼저, 없으면 이름 끝.
export function phoneMime(item) {
  const m = String(item?.mime || '').toLowerCase().split(';')[0].trim();
  if (/^[a-z]+\/[a-z0-9.+-]+$/.test(m)) return m;
  return EXT[(/\.([A-Za-z0-9]{1,5})$/.exec(String(item?.name || '')) || [])[1]?.toLowerCase()] || '';
}
// 원본을 바로 띄워도 되는 사진인가(아니면 큰 그림 길). 이유 한 낱말도 준다(시험·PR 표용).
export function originalPlan(item) {
  if (!item || item.video) return {ok:false, why:'video'};
  const mime = phoneMime(item);
  if (!SHOWN.has(mime)) return {ok:false, why:mime === 'image/heic' || mime === 'image/heif' ? 'heic' : 'type'};
  const w = Number(item.width), h = Number(item.height);
  if (w > 0 && h > 0 && w * h > ORIGINAL_MAX_PX) return {ok:false, why:'pixels'};
  const size = Number(item.size_bytes);
  if (Number.isFinite(size) && size > ORIGINAL_MAX_BYTES) return {ok:false, why:'bytes'};
  return {ok:true, why:''};
}
export const canShowOriginal = item => originalPlan(item).ok;
// 보관함 열쇠: 같은 번호라도 크기가 바뀌면(갤러리에서 고침) 다른 그림.
export const originalKey = item => `${item.phoneId}:${Number.isFinite(item.size_bytes) ? item.size_bytes : ''}`;

/**
 * 원본 보관함. fetchBlob(key, signal) → Promise<Blob>. 받은 것은 blob: 주소로 메모리에 두고 같은 열쇠는 다시 받지 않는다.
 * want(key, prio) → {promise(주소), prio(p), drop()}. 여럿이 같은 열쇠를 원하면 한 번만 받는다. 아무도 원하지 않게 되면(drop) 받기를 취소한다.
 * prio가 작을수록 먼저(보는 장 -2, 넘기는 쪽 다음 장 -1, 반대쪽 0, 두 장 건너 0·1).
 */
export function createOriginalCache({fetchBlob, parallel = ORIGINAL_PARALLEL, keepBytes = ORIGINAL_KEEP_BYTES, keepItems = ORIGINAL_KEEP_ITEMS,
  createUrl = b => URL.createObjectURL(b), revokeUrl = u => URL.revokeObjectURL(u)} = {}) {
  const kept = new Map();    // key → {url, blob, bytes} (넣은 순서 = 오래 안 본 순서)
  const flights = new Map(); // key → {handles:Set, state:'queued'|'running', ctrl, resolve, reject, promise, seq}
  let running = 0, seq = 0, total = 0;
  const stats = {fetched:0, hits:0, dropped:0};
  const dropped = () => Object.assign(new Error('dropped'), {dropped:true});
  const prioOf = f => Math.min(...[...f.handles].map(h => h.p));
  function keep(key, blob) {
    const url = createUrl(blob), bytes = Number(blob?.size) || 0;
    kept.set(key, {url, blob, bytes}); total += bytes;
    // 방금 넣은 것은 남긴다(한 장이 한도보다 커도 지금 보는 그림은 띄워야 한다).
    for (const [k, v] of kept) {
      if ((total <= keepBytes && kept.size <= keepItems) || k === key) break;
      kept.delete(k); total -= v.bytes; revokeUrl(v.url);
    }
    return url;
  }
  function pump() {
    while (running < parallel) {
      let next = null;
      for (const [key, f] of flights) if (f.state === 'queued' && (!next || prioOf(f) < prioOf(next[1]) || (prioOf(f) === prioOf(next[1]) && f.seq < next[1].seq))) next = [key, f];
      if (!next) return;
      const [key, f] = next;
      f.state = 'running'; running++;
      f.ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      Promise.resolve().then(() => fetchBlob(key, f.ctrl?.signal)).then(blob => {
        if (flights.get(key) !== f) return;
        flights.delete(key); stats.fetched++;
        f.resolve(keep(key, blob));
      }, error => {
        if (flights.get(key) !== f) return;
        flights.delete(key);
        f.reject(error);
      }).finally(() => { running--; pump(); });
    }
  }
  function cancel(key, f) {
    flights.delete(key); stats.dropped++;
    try { f.ctrl?.abort(); } catch { /* 이미 끝남 */ }
    f.reject(dropped());
  }
  function want(key, prio = -2) {
    const have = kept.get(key);
    if (have) {
      kept.delete(key); kept.set(key, have); stats.hits++;
      return {promise:Promise.resolve(have.url), prio:() => {}, drop:() => {}};
    }
    let f = flights.get(key);
    if (!f) {
      f = {handles:new Set(), state:'queued', ctrl:null, seq:seq++};
      f.promise = new Promise((resolve, reject) => { f.resolve = resolve; f.reject = reject; });
      f.promise.catch(() => {});
      flights.set(key, f);
    }
    const h = {p:prio};
    f.handles.add(h);
    const flight = f;
    pump();
    return {
      promise:flight.promise,
      prio:p => { if (!flight.handles.has(h)) return; h.p = p; if (flights.get(key) === flight && flight.state === 'queued') pump(); },
      drop:() => {
        if (!flight.handles.delete(h) || flight.handles.size || flights.get(key) !== flight) return;
        cancel(key, flight);
        pump();
      },
    };
  }
  return {
    want,
    has:key => kept.has(key),
    blob:key => kept.get(key)?.blob || null,
    forget:key => { const v = kept.get(key); if (v) { kept.delete(key); total -= v.bytes; revokeUrl(v.url); } },
    clear:() => { for (const v of kept.values()) revokeUrl(v.url); kept.clear(); total = 0; for (const [k, f] of [...flights]) cancel(k, f); },
    pending:() => [...flights.entries()].map(([key, f]) => ({key, state:f.state, prio:prioOf(f)})),
    stats:() => ({...stats, kept:kept.size, bytes:total, running}),
  };
}
