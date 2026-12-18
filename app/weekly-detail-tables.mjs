// WEEKLY-세부내용표(docs/design/approved/weekly-tidy.md ⑦): 주간보고 '2. › 2) 세부 내용' = 손으로 하나씩 넣는 회의 결과 표 — 화면 없는 부분.
// - 자료: 그 주 주간보고 행(app_weekly_exec_requests, 주마다 1행)의 임시저장 칸 draft.hand.tables [{id, title, when, who, body, next, from?}] (순서 = 화면·파일 순서).
//   5. 주요 일정 손 줄(draft.hand.calendar)과 같은 자리·같은 쓰기(weekly-draft-store.js changeWeekDocs)라 DB 모양은 바뀌지 않는다(draft 안쪽 모양은 화면이 검사).
//   from = 불러온·넣은 회의(겹침 참조 'meeting:<id>'). 그 회의는 제안에서 빠진다.
// - 표 칸 = 실제 주간보고 한글 서식의 회의 결과 상자 칸(docs/design/weekly-hwpx-draft.md 92행 사실, 5줄 모양): 회의제목 · 일시/장소 · 참석자 · 내용 · 차기일정.
//   한글 파일에는 그 사람 양식(profile.boxLabels)에 있는 칸 이름을 쓴다(같은 칸의 다른 이름 — 제목·회의 내용·*차기회의 — 만 있으면 그 이름). 다시 읽을 때 상자로 알아보게(template.mjs isBoxTable, 세 줄 이상).
// - 제안: 이번 주 회의·활동(weekly 모델 meetings 줄 — 한 줄 기록·늘 빼는 종류는 이미 빠짐) 가운데 아직 표로 넣지 않고 빼지 않은 것. 답 저장은 지금 길(동작 기록 picks 칸 'details', take·drop·none).
// 브라우저 저장소에 아무것도 두지 않는다. 내용은 업무 글이라 로그에 쓰지 않는다.
import {nextPlanLines} from './business-area-model.mjs';
import {resultLines} from './biz-detail-model.mjs';

export const TABLES_MAX = 30;
export const FIELDS = Object.freeze([
  Object.freeze({key: 'title', label: '회의제목', also: ['제목'], max: 200, multi: false}),
  Object.freeze({key: 'when', label: '일시/장소', also: [], max: 200, multi: false}),
  Object.freeze({key: 'who', label: '참석자', also: [], max: 300, multi: true}),
  Object.freeze({key: 'body', label: '내용', also: ['회의 내용'], max: 6000, multi: true}),
  Object.freeze({key: 'next', label: '차기일정', also: ['*차기회의'], max: 1000, multi: true}),
]);
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const REF = /^meeting:[A-Za-z0-9_-]{1,64}$/;
const one = s => String(s ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
const multi = s => String(s ?? '').replace(/\r\n?|[\u2028\u2029]/g, '\n').split('\n').map(one).join('\n').replace(/\n{3,}/g, '\n\n').trim();
const cutTo = (text, n) => [...text].slice(0, n).join('').trim();
export const cleanField = (f, v) => cutTo(f.multi ? multi(v) : one(v), f.max);

// 표 하나를 모양대로(모르는 칸은 버림). id가 틀리면 null. 빈 표도 남는다([+ 표 추가] 빈 표).
export function cleanTable(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t) || typeof t.id !== 'string' || !ID.test(t.id)) return null;
  const out = {id: t.id};
  for (const f of FIELDS) { const v = cleanField(f, t[f.key]); if (v) out[f.key] = v; }
  if (typeof t.from === 'string' && REF.test(t.from)) out.from = t.from;
  return out;
}
export function readTables(list) {
  const seen = new Set(), out = [];
  for (const t of Array.isArray(list) ? list : []) { const c = cleanTable(t); if (c && !seen.has(c.id) && out.length < TABLES_MAX) { seen.add(c.id); out.push(c); } }
  return out;
}
export const isBlank = t => FIELDS.every(f => !t?.[f.key]);
// 불러오기 전에 물을까: 회의제목·일시/장소 밖 칸(참석자·내용·차기일정)에 글이 있으면.
export const hasWritten = t => ['who', 'body', 'next'].some(k => !!t?.[k]);

// 더하기·바꾸기(순수). 넘치면 null.
export function withTable(list, table) {
  const rows = readTables(list), c = cleanTable(table);
  if (!c) return null;
  const at = rows.findIndex(r => r.id === c.id);
  if (at >= 0) { rows[at] = c; return rows; }
  if (rows.length >= TABLES_MAX) return null;
  return [...rows, c];
}
export const withoutTable = (list, id) => readTables(list).filter(r => r.id !== id);
export function movedTable(list, id, index) {
  const rows = readTables(list), from = rows.findIndex(r => r.id === id);
  if (from < 0) return rows;
  const [row] = rows.splice(from, 1);
  rows.splice(Math.max(0, Math.min(index, rows.length)), 0, row);
  return rows;
}
// 칸 하나 바꾸기(빈 글 = 그 칸 비움).
export const withField = (list, id, key, value) => {
  const rows = readTables(list), t = rows.find(r => r.id === id), f = FIELDS.find(x => x.key === key);
  if (!t || !f) return null;
  return withTable(rows, {...t, [key]: value});
};

// ---- 회의 → 표 칸 ----
const seoulParts = at => { const t = Date.parse(String(at ?? '')); if (!Number.isFinite(t)) return null; const d = new Date(t + 9 * 3600000); return {m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: '일월화수목금토'[d.getUTCDay()], hh: d.getUTCHours(), mm: d.getUTCMinutes()}; };
// 일시/장소 칸: '11.25.(화) 14:00 / 장소'(시각 00:00이면 날짜만, 장소 없으면 '/ ' 없이).
export function whenText(at, place = '') {
  const p = seoulParts(at), where = one(place);
  const day = p ? `${p.m}.${p.d}.(${p.w})${p.hh || p.mm ? ` ${String(p.hh).padStart(2, '0')}:${String(p.mm).padStart(2, '0')}` : ''}` : '';
  return [day, where].filter(Boolean).join(' / ');
}
// 결과 본문 = 전사 글, 없으면 예전 회의결과(회의 화면과 같은 차례 — meeting-columns.js resultText, biz-detail-model.mjs resultText).
export const resultOf = m => (String(m?.transcript_text ?? '').trim() ? String(m.transcript_text) : String(m?.decisions ?? '').trim() ? String(m.decisions) : '');
export const hasResult = m => !!resultOf(m).trim();
// [넣기]: 제목·일시·장소만. [불러오기]: 회의 결과에서 모든 칸. nameOf(meeting) = 회의 이름(journal-data.js meetingName).
export function tableOf(m, {full = false, nameOf = x => String(x?.series_name || x?.title || '')} = {}) {
  const out = {title: one(nameOf(m)), when: whenText(m?.meeting_at, m?.location), ...(m?.id ? {from: `meeting:${String(m.id).toLowerCase()}`} : {})};
  if (!full) return out;
  return {...out, who: one(m?.attendees), body: resultLines(m).join('\n'), next: nextPlanLines(m?.next_plan).map(t => `- ${t}`).join('\n')};
}

// ---- 제안 ----
// items: weekly 모델 meetings.items(손 줄·참조 없는 줄 뺌). tables: 지금 표. 표로 넣은 회의(from)는 빠진다.
export function suggestions(items, tables) {
  const used = new Set(readTables(tables).map(t => t.from).filter(Boolean));
  return (Array.isArray(items) ? items : []).filter(i => i && !i.hand && typeof i.ref === 'string' && REF.test(i.ref) && !used.has(i.ref));
}
// 요청 4726 '늘 빼는 회의 n': 늘 빼기 목록(rule)에 걸리거나 이번 주에 [빼기]한(dropped) 회의 가운데 아직 표로 넣지 않은 것. all = weekly 모델 meetings.all.
const usedRefs = tables => new Set(readTables(tables).map(t => t.from).filter(Boolean));
const listed = all => (Array.isArray(all) ? all : []).filter(i => i && typeof i.ref === 'string' && REF.test(i.ref));
export const skippedMeetings = (all, tables) => { const used = usedRefs(tables); return listed(all).filter(i => !used.has(i.ref) && !i.oneline && (i.rule || i.dropped)); };
// [+ 표 추가] › 사업 보고에서 선택: 그 주 사업 보고 모두. used = 이미 표로 넣은 것.
export const pickable = (all, tables) => { const used = usedRefs(tables); return listed(all).map(i => ({...i, used:used.has(i.ref)})); };
// 제안 줄 날짜 '11.18.'(그 주 안이라 요일·연도 없이 짧게).
export const dotDay = day => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(day ?? '')); return m ? `${Number(m[1])}.${Number(m[2])}.` : ''; };
export const meetingIdOf = ref => (REF.test(String(ref ?? '')) ? String(ref).slice(8) : '');

// ---- 한글 파일·[확정] 사진 ----
// 양식 칸 이름: 그 칸 이름이 양식(boxLabels)에 있으면 그것, 없으면 같은 칸의 다른 이름 가운데 양식에 있는 것, 그것도 없으면 기본 이름.
export function fileLabels(boxLabels) {
  const have = new Set(Array.isArray(boxLabels) ? boxLabels.map(one) : []);
  return Object.fromEntries(FIELDS.map(f => [f.key, have.has(f.label) || !have.size ? f.label : f.also.find(a => have.has(a)) ?? f.label]));
}
const lines = v => String(v ?? '').split('\n');
// 표마다 '(n) 회의제목' 소제목 + 회의 결과 상자(다섯 칸, 빈 칸도 칸은 둔다 — 다시 읽을 때 상자로 알아보게). 빈 표는 넣지 않는다.
export function fileDetails(tables, boxLabels) {
  const label = fileLabels(boxLabels);
  return readTables(tables).filter(t => !isBlank(t)).map((t, i) => ({heading: `(${i + 1}) ${t.title ?? ''}`.trim(),
    box: FIELDS.map(f => ({label: label[f.key], lines: t[f.key] ? lines(t[f.key]) : []}))}));
}
export const SECTION = 'biz_detail';
// [확정] 사진 한 칸(section 'biz_detail' — 전에 사업 묶음 사진이 쓰던 칸 이름 그대로): 표 하나 = 한 행, 칸마다 한 줄 묶음.
export function snapshotRows(tables) {
  return readTables(tables).filter(t => !isBlank(t)).map(t => ({section: SECTION, ref_kind: 'table', ref_key: t.id, label: t.title ?? '',
    lines: FIELDS.filter(f => t[f.key]).map(f => ({ref_kind: 'field', ref_key: f.key, text: t[f.key]}))}));
}
// 복사 글(초안 복사): '(1) 제목' 다음 칸마다 '칸 이름: 글'.
export const copyLines = tables => readTables(tables).filter(t => !isBlank(t)).flatMap((t, i) => [`(${i + 1}) ${t.title ?? ''}`.trim(),
  ...FIELDS.filter(f => f.key !== 'title' && t[f.key]).flatMap(f => lines(t[f.key]).map((l, n) => (n ? `  ${l}` : `  ${f.label}: ${l}`)))]);
