// HOME-읽을거리평가(사용자 2026-11-28 07:04): 읽을 거리 줄 👍·👎 평가의 화면 쪽 한 곳. 서버 길은 feed-shared.js(readRatings·writeRating) 하나,
// 값은 이 탭 메모리에만 둔다(기기 저장 없음 — 다시 열면 서버에서 다시 읽는다). 줄 밀기·⋯·우클릭(now-row-acts.js)이 부른다.
import {readRatings, writeRating, articleOf, knownArticleId, workspaceOf} from './feed-shared.js';
import {ratingKey, cleanRating, nextRating} from './read-ratings-model.mjs';
import {quickAct, freshRead} from './quick-act.js'; // UI-바로반영(이슈 3885): 누르면 값부터, 서버는 뒤에서

const FRESH_MS = 30 * 1000;
let scope = '', cache = new Map(), flight = null, at = 0;
const scopeNow = () => workspaceOf();
function check() { const s = scopeNow(); if (s !== scope) { scope = s; cache = new Map(); flight = null; at = 0; } }
// 내 평가를 서버에서 읽어 둔다(FRESH_MS 안에 읽었으면 건너뜀). 못 읽으면 지금 값 그대로(평가 없음으로 보임).
export function loadRatings({force = false} = {}) {
  check();
  if (!scope) return Promise.resolve(false);
  if (flight) return flight;
  if (!force && at && Date.now() - at < FRESH_MS) return Promise.resolve(true);
  const my = scope;
  flight = freshRead(() => readRatings()).then(rows => { // 방금 누른 평가가 들어간 뒤에 읽는다(옛 값이 덮지 않게)
    if (my !== scope) return false;
    cache = new Map(rows.map(r => [ratingKey(r.type, r.id), r.rating])); at = Date.now(); return true;
  }).catch(() => false).finally(() => { if (my === scope) flight = null; });
  return flight;
}
// 옛 기사 id(홈 '읽을 만한 글')도 공용 id로 바꿔 둔 뒤 평가를 읽는다 — 그다음 ratingOf가 바로 답한다.
export const primeRatings = (type, ids, opts) => Promise.all([loadRatings(opts), articleOf(type, ids).catch(() => null)]).then(() => true, () => false);
// 지금 아는 평가(1 | -1 | 0). 기다리지 않는다.
export function ratingOf(item) {
  check();
  if (!item?.type || !item.id) return 0;
  return cleanRating(cache.get(ratingKey(item.type, knownArticleId(item.type, item.id))));
}
// 평가 값이 바뀌면(누름·서버 거절로 되돌림) 알린다 — 평가를 그려 둔 화면(추천)은 다시 그린다. 밀기 칸·메뉴는 열 때 만들므로 듣지 않아도 된다.
export const RATINGS_CHANGED = 'kptu:ratings-changed';
function changed() { try { globalThis.window?.dispatchEvent(new CustomEvent(RATINGS_CHANGED)); } catch { /* 듣는 화면이 일을 막지 않는다 */ } }
// 단추 하나 누름(key 1 | -1): 같은 단추면 취소, 다른 단추면 바꾸기. 돌려줌: 새 값(곧바로).
// UI-바로반영(이슈 3885): 메모리 값을 먼저 바꾸고(다음 칸·메뉴가 바로 새 값) 서버 쓰기는 quick-act.js 줄로 뒤에서 — 같은 글은 차례대로·마지막 뜻만,
//   서버가 거절하면 값을 되돌리고 공용 알림 '저장하지 못했어요 [다시 시도]'.
export function rate(item, pressed) {
  check();
  const my = scope, prev = ratingOf(item), next = nextRating(prev, pressed);
  const put = v => () => { if (my !== scope) return; const k = ratingKey(item.type, knownArticleId(item.type, item.id)); if (v) cache.set(k, v); else cache.delete(k); changed(); };
  quickAct({key: `rate:${item.type}:${item.id}`, apply: put(next), revert: put(prev),
    send: async opt => {
      const id = await writeRating(item, next, opt);
      // 옛 기사 id로 누른 글: 공용 id 칸으로 옮겨 둔다(그사이 다른 뜻을 눌렀으면 그 값 그대로).
      if (my === scope && id !== item.id) { const from = ratingKey(item.type, item.id), to = ratingKey(item.type, id); if (cache.has(from)) { cache.set(to, cache.get(from)); cache.delete(from); } }
    }});
  return next;
}
