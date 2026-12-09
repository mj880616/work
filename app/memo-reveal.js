// S69-95: 모아 보기에서 연 메모의 '그 메모 자리로' 요청 한 곳(화면 메모리만, 기기 저장 없음). 가져오는 것이 없는 작은 모듈이라
// 메모 칸(memo-thread.js)·글 칸 칠하기(text-highlights.js)·원문 열기(memo-open.js)가 서로 부르지 않고 이것만 함께 쓴다(불러오기 고리 없음 — Pages 빌드 해시).
// HLJ1(요청 3958번, 2026-12-09 사용자 "메모 줄을 누르면 본문 속 그 형광펜·메모 자리로 바로"): 요청은 두 갈래다.
//  - 글 일부에 단 메모(quote 있음 — 형광펜·고른 글 메모) = 본문(body): 그 원문 글 칸을 그리는 공용 칠하기(text-highlights.js paintMarks)가
//    본문을 다 그리고 메모 줄을 붙인 뒤 takeBodyMemo로 꺼내 그 자리로 간다(글 칸 주인이 늦게 오는 본문을 그린 뒤 — 기다리거나 다시 시도하지 않는다).
//    본문에서 그 글을 못 찾으면(원문이 바뀜) memoToThread로 아래 메모 칸 갈래로 넘긴다.
//  - 글 전체 메모(quote 없음) = 메모 칸(thread): 원문 메모 칸(memo-thread.js)이 붙을 때 takeMemoReveal로 꺼내 그 줄로 내려간다(옛 길).
//    본문이 늦게 오는 글은 본문 갈래로 먼저 받아 본문을 그린 뒤 메모 칸으로 넘긴다(아래 AFTER_BODY).
const memoKey = (type, id) => `${type}:${id}`;
let pending = null; // {key: 'type:id', memo: id, body: boolean}
const listeners = new Set();
// 메모 칸 갈래로 넘어왔을 때 이미 붙어 있는 메모 칸이 다시 보게 알린다(칸은 붙을 때만 꺼내므로).
export const onMemoReveal = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => { for (const fn of [...listeners]) { try { fn(); } catch { /* 한 칸 오류가 다른 칸에 번지지 않게 */ } } };
// 글 전체 메모라도 본문이 늦게 오는 글(읽을 거리·저장한 글)은 본문을 그린 뒤 메모 칸으로 넘긴다 — 본문보다 먼저 내려가면 늦게 온 본문이 메모 칸을 밀어내
// 처음 누를 때 글 맨 위가 보였다(HLJ1 원인). 노트·텔레그램 원문은 본문을 바로 그리므로 메모 칸이 곧장 꺼낸다.
const AFTER_BODY = new Set(['news', 'outside', 'reading']);
export function requestMemoReveal(type, id, memo, quote = '') {
  pending = memo ? {key: memoKey(type, id), memo, body: !!String(quote || '').trim() || AFTER_BODY.has(type)} : null;
  emit();
}
// 원문 메모 칸이 붙을 때: 그 원문에 남긴 글 전체 메모 요청이면 메모 id를 꺼낸다(한 번).
export function takeMemoReveal(type, id) {
  if (!pending || pending.body || pending.key !== memoKey(type, id)) return null;
  const v = pending.memo; pending = null; return v;
}
// 원문 글 칸을 칠할 때: 그 원문에 남긴 본문 메모 요청이면 메모 id를 꺼낸다(한 번).
export function takeBodyMemo(type, id) {
  if (!pending || !pending.body || pending.key !== memoKey(type, id)) return null;
  const v = pending.memo; pending = null; return v;
}
// 본문 메모 요청을 다시 남긴다(옮기기 전에 글 칸이 다시 그려졌을 때 — 새 칸이 꺼낸다). 그 사이 새 요청이 왔으면 두지 않는다.
export function keepBodyMemo(type, id, memo) { if (!pending && memo) pending = {key: memoKey(type, id), memo, body: true}; }
// 본문에서 그 글을 못 찾았다: 아래 메모 칸 갈래로(그 메모 줄로 내려감).
export function memoToThread(type, id, memo) { if (!pending && memo) { pending = {key: memoKey(type, id), memo, body: false}; emit(); } }
// 원문 화면이 메모 칸을 펼쳐야 하는지(기록 ⋯ [메모]처럼 메모 칸이 늘 보이지 않는 곳): 그 종류의 요청이면 대상 id(꺼내지 않음).
export const pendingMemoTarget = type => (pending && pending.key.startsWith(`${type}:`) ? pending.key.slice(type.length + 1) : null);
