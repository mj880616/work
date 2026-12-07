// READ-추천 ⑤~⑦ 의견 칸(설계 docs/design/reading-recommend.md 11절 공용 의견 칸): 셈만(화면 없음, 단위 시험 대상).
// 저장은 서버 app_ai_feedback 한 표(kind 'note'). 이 파일은 줄 값 정리·글 검사·글자만 가진다.
export const PLACES = Object.freeze(['read', 'weekly', 'brief', 'basket', 'note_related']); // 표 검사와 같은 다섯 곳(①)
export const NOTE_MAX = 300;
export const UNDO_MS = 5000;
export const TEXT = Object.freeze({
  head: '이런 걸 추천해 줘', open: '의견', placeholder: '이런 글을 더 / 덜 보고 싶어요', replyPlaceholder: '덧붙일 말',
  send: '남기기', reply: '덧붙이기', off: '끄기', on: '켜기', del: '삭제', menu: '의견 메뉴', close: '닫기',
  empty: '아직 의견이 없어요 · 아래에 적어 보세요', offTag: '꺼짐', applied: '반영: ',
  failLoad: '의견을 읽지 못했어요', failSave: '저장하지 못했어요 · 잠시 뒤 다시', deleted: '삭제했어요', undone: '되돌렸어요',
  tooLong: `${NOTE_MAX}자까지 적을 수 있어요`, blank: '내용을 적어 주세요',
});
// 의견 글 검사: 앞뒤 공백 정리, 1~300자, 제어 문자 금지(서버 body 검사와 같은 뜻). → {ok, body} | {ok:false, code}
export function noteBody(raw) {
  const s = typeof raw === 'string' ? raw.replace(/\r\n?/g, '\n').trim() : '';
  if (!s) return {ok: false, code: 'blank'};
  if ([...s].length > NOTE_MAX) return {ok: false, code: 'too_long'};
  // 줄바꿈·탭만 허용, 나머지 제어 문자 금지
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s)) return {ok: false, code: 'control'};
  return {ok: true, body: s};
}
// 서버 줄 → 화면 줄(모양이 틀리면 버림). 답글의 부모가 없으면(지움·다른 곳) 버린다.
export function cleanNotes(list) {
  const rows = [];
  for (const r of Array.isArray(list) ? list : []) {
    if (!r || r.kind !== 'note' || typeof r.id !== 'string' || typeof r.body !== 'string') continue;
    rows.push({id: r.id, parent: typeof r.parent_id === 'string' ? r.parent_id : null, body: r.body, active: r.active !== false,
      applied: typeof r.applied === 'string' ? r.applied.trim().slice(0, 120) : '', at: typeof r.created_at === 'string' ? r.created_at : ''});
  }
  return rows;
}
// 누적 목록: 새 의견이 위, 답글은 그 의견 아래 오래된 순(한 단계만). hidden = 지우는 중(되돌리기 5초) 줄 id 모음.
export function noteTree(rows, hidden = new Set()) {
  const live = rows.filter(r => !hidden.has(r.id));
  const tops = live.filter(r => !r.parent).sort((a, b) => b.at.localeCompare(a.at));
  return tops.map(n => ({...n, replies: live.filter(r => r.parent === n.id).sort((a, b) => a.at.localeCompare(b.at))}));
}
// '의견 n'의 n = 켜진 의견 수(답글은 세지 않음)
export const activeCount = (rows, hidden = new Set()) => rows.filter(r => !r.parent && r.active && !hidden.has(r.id)).length;
// 날짜 표기 '12.7.' (KST 기준, 서버 시각 문자열 → 달.일.)
export function shortDate(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t + 9 * 3600e3);
  return `${d.getUTCMonth() + 1}.${d.getUTCDate()}.`;
}
