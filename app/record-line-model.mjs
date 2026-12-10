// NRI2 조직 노트 [+ 기록](요청 4088, docs/design/note-record-input.md 2절): 날짜 줄(record_line)을 새로 넣고 날짜 순서 자리로 옮기는 계산 한 곳.
// 편집기(ed-editor.js)는 맨 위 단 블록을 아래 모양의 짧은 표로 바꿔 이 함수들에 넘기고, 돌려받은 차례대로 블록을 옮긴다.
//   item = {kind:'line'|'detail'|'other', date:'YYYY-MM-DD'|'' , empty:boolean}
// 서버 거울(app_record_note_org_apply)과 같은 묶음 규칙: 날짜 줄 하나 = [그 줄 + 바로 아래 상세 + 다음 날짜 줄 전까지의 사람 글].
// 맨 위 사람 글(첫 날짜 줄 위)은 어느 기록에도 속하지 않아 늘 맨 위에 남는다. 날짜는 최신이 위, 같은 날짜면 그날 줄들 맨 위.

// 서울 날짜(YYYY-MM-DD) — 새 날짜 줄의 기본 날짜(오늘).
export function seoulToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(now);
  const get = t => parts.find(p => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

// 새 날짜 줄의 임시 기록 id. 서버는 모르는 id를 믿지 않고 새 id를 붙인다(app_record_note_save — 보낸 id를 믿지 않음).
// 편집기 모양 검사(isRecordNode)가 uuid 모양을 요구하므로 모양만 맞춘다.
export function newRecordId(rand = globalThis.crypto) {
  if (rand && typeof rand.randomUUID === 'function') return rand.randomUUID().toLowerCase();
  const b = new Uint8Array(16);
  if (rand && typeof rand.getRandomValues === 'function') rand.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// 끝의 빈 사람 줄(편집기가 늘 두는 글 끝 빈 줄)을 뺀 길이.
function filledLength(items, from = 0) {
  let t = items.length;
  while (t > from && items[t - 1].kind === 'other' && items[t - 1].empty) t--;
  return t;
}

// [+ 기록]이 새 줄을 넣을 자리: 첫 날짜 줄 바로 위. 날짜 줄이 없으면 본문 끝(맨 위 사람 글·빈 줄 아래).
export function addLineIndex(items) {
  const first = items.findIndex(it => it.kind === 'line');
  return first >= 0 ? first : items.length;
}

// from 번째 날짜 줄의 묶음 [from, end) — 상세와 다음 날짜 줄 전까지의 사람 글(본문 끝 빈 줄은 빼고).
export function lineGroup(items, from) {
  let end = from + 1;
  while (end < items.length && items[end].kind !== 'line') end++;
  if (end === items.length) end = Math.max(from + 1, filledLength(items, from + 1));
  return {from, end};
}

// from 번째 날짜 줄(날짜 date)이 갈 자리. 돌려주는 to는 원래 표의 자리(그 앞에 넣는다), 옮길 것이 없으면 null.
export function datePlace(items, from, date) {
  if (!items[from] || items[from].kind !== 'line') return null;
  const {end} = lineGroup(items, from);
  const day = typeof date === 'string' ? date : (items[from].date || '');
  let to = -1;
  for (let i = 0; i < items.length; i++) {
    if (i >= from && i < end) continue;
    if (items[i].kind === 'line' && (items[i].date || '') <= day) { to = i; break; }
  }
  if (to < 0) {
    // 더 옛 날짜가 없다: 날짜 줄들 맨 아래(마지막 묶음의 사람 글 뒤, 본문 끝 빈 줄 앞).
    const hasOther = items.some((it, i) => it.kind === 'line' && (i < from || i >= end));
    if (!hasOther) return null;
    const rest = items.filter((_, i) => i < from || i >= end);
    const tail = filledLength(rest);
    to = tail <= from ? tail : tail + (end - from);
  }
  if (to >= from && to <= end) return null;
  return {from, end, to};
}

// 저장 전: 서버가 아직 모르는 날짜 줄(새로 넣은 줄) 중 글이 빈 것을 뺀다 — 빈 기록을 만들지 않는다(설계 2-1).
// 이미 있는 기록의 빈 줄은 그대로 둔다(서버가 RECORD_LINE_EMPTY로 알려 준다 — 글을 쓰거나 칩을 지우게).
export function dropEmptyNewLines(value, knownRids) {
  const known = knownRids instanceof Set ? knownRids : new Set(knownRids || []);
  const list = value && value.v === 'ed1' && Array.isArray(value.doc?.content) ? value.doc.content : null;
  if (!list) return {value, dropped: 0};
  const blank = n => !(n.content || []).some(c => c && c.type === 'text' && String(c.text || '').trim());
  let dropped = 0;
  const out = list.filter((n, i) => {
    if (!n || n.type !== 'record_line' || known.has(n.attrs?.rid) || !blank(n)) return true;
    if (list[i + 1] && list[i + 1].type === 'record_detail' && list[i + 1].attrs?.rid === n.attrs?.rid) return true;
    dropped++;
    return false;
  });
  return dropped ? {value: {...value, doc: {...value.doc, content: out.length ? out : [{type: 'paragraph', attrs: {style: 'body2'}}]}}, dropped} : {value, dropped: 0};
}

// NRI2 A-2: 조직 노트 본문 맨 위 단의 모양만 같은 날짜 줄(date_line)을 등록 줄(record_line, 새 임시 id)로 — 저장 직전 한 곳.
// 편집기가 붙여 넣을 때 이미 바꾸지만, 다른 길(옛 화면·연결 쓰기)로 들어온 줄도 조직 노트에서 저장되면 등록 줄이 된다.
export function adoptDateLines(value, makeId = newRecordId) {
  const list = value && value.v === 'ed1' && Array.isArray(value.doc?.content) ? value.doc.content : null;
  if (!list || !list.some(n => n && n.type === 'date_line')) return value;
  const content = list.map(n => (n && n.type === 'date_line' ? {...n, type: 'record_line', attrs: {rid: makeId(), date: n.attrs?.date}} : n));
  return {...value, doc: {...value.doc, content}};
}
