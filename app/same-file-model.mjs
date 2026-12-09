// UX-이미있는파일알림(요청함 11/12 09:39): 같은 이름·같은 크기 파일이 내 작업공간 어디에 이미 있는지 보는 순수 규칙(DOM·네트워크 없음, 단위 시험 대상).
// 찾는 일(서버 읽기)과 묻는 창은 same-file.js가 한다. 여기서는 열쇠·서버 읽기 주소 조각·위치 한 줄·답에 따른 나누기만 정한다.
import {word} from './brand/brand.mjs';
export const SAME_MAX = 20;
const DAY = /^(\d{4})-(\d{2})-(\d{2})/;

// 같은 파일인지 보는 열쇠: 이름(한글 자모 조합 차이는 같게 NFC) + 바이트 크기. 크기가 0이거나 모르면 열쇠 없음(찾지 않음).
export function sameKey(name, size) {
  const n = String(name ?? '').normalize('NFC');
  const s = Number(size);
  return n && Number.isSafeInteger(s) && s > 0 ? `${n}\u0000${s}` : '';
}

// 찾을 파일들(열쇠가 있는 것만, 같은 열쇠는 한 번, 20개까지).
export function sameTargets(files) {
  const out = [], seen = new Set();
  for (const f of files || []) {
    const name = String(f?.name ?? '').normalize('NFC'), size = Number(f?.size);
    const key = sameKey(name, size);
    if (!key || seen.has(key)) continue;
    seen.add(key); out.push({name, size, key});
    if (out.length >= SAME_MAX) break;
  }
  return out;
}

// PostgREST in.(…) 값 목록: 모든 값을 큰따옴표로 감싸고 안쪽 \ 와 " 는 \ 로 막는다(쉼표·괄호·점이 든 이름도 한 값으로).
export function inList(values) {
  return `(${[...new Set(values.map(v => String(v)))].map(v => `"${v.replace(/[\\"]/g, c => '\\' + c)}"`).join(',')})`;
}

// 노트 첨부(app_notes.attachments jsonb 배열) 안에 같은 이름·크기 한 칸이 있는지 보는 cs 값.
export function noteContains(t) { return JSON.stringify([{file_name: t.name, size_bytes: t.size}]); }
export function noteHas(n, t) { return Array.isArray(n?.attachments) && n.attachments.some(a => sameKey(a?.file_name, a?.size_bytes) === t.key); }

export function shortDay(value) {
  const m = DAY.exec(String(value || ''));
  return m ? `${Number(m[2])}/${Number(m[3])}` : '';
}

// 위치 한 줄: '자료실 › 예시 폴더 › 예시 보도자료.hwp · 11/11'.
export function placeLine({area = '', where = '', name = '', at = ''} = {}) {
  const head = [area, where, name].map(v => String(v || '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' › ');
  const day = shortDay(at);
  return day ? `${head} · ${day}` : head;
}

const NOTE_AREA = {basket: '잊지 말기', note: '노트'};
// 서버에서 읽은 줄 → 찾은 곳 하나 {key, line, kind, ref}. names: {folders: Map(document_id → 폴더 이름), meetings: Map, orgs: Map}.
export function docHit(d, names = {}) {
  const name = d.file_name || d.title || '';
  let area = '업무 자료', where = names.folders?.get(d.id) || '';
  if (d.meeting_id) { area = word('사업 보고'); where = names.meetings?.get(d.meeting_id) || ''; }
  else if (d.organization_id && !where) { area = word('담당조직'); where = names.orgs?.get(d.organization_id) || ''; }
  return {key: sameKey(d.file_name, d.file_size), kind: 'document', ref: d, line: placeLine({area, where, name, at: d.created_at})};
}
export function noteHits(n, t) {
  const area = NOTE_AREA[n.kind] || '기록';
  const title = String(n.title || '').trim();
  return {key: t.key, kind: 'note', ref: n, line: placeLine({area, where: title, name: t.name, at: n.occurred_at || n.created_at})};
}
export function taskHit(r) {
  return {key: sameKey(r.file_name, r.size_bytes), kind: 'task', ref: r, line: placeLine({area: '할 일 첨부', name: r.file_name, at: r.created_at})};
}

// 파일마다 찾은 곳들(같은 열쇠). hits: [{key,…}] → Map(file → hits[]). 찾은 곳이 없는 파일은 넣지 않는다.
export function matchFiles(files, hits) {
  const byKey = new Map();
  for (const h of hits || []) { if (!h?.key) continue; if (!byKey.has(h.key)) byKey.set(h.key, []); const list = byKey.get(h.key); if (!list.some(x => x.line === h.line)) list.push(h); }
  const out = new Map();
  for (const f of files || []) { const list = byKey.get(sameKey(f?.name, f?.size)); if (list?.length) out.set(f, list); }
  return out;
}

// 창에 보일 줄(파일마다 한 줄 — 첫 곳 + '외 N곳').
export function askLines(found) {
  return [...found.values()].map(list => list.length > 1 ? `${list[0].line} 외 ${list.length - 1}곳` : list[0].line);
}

// DUP1(요청 #3969): 찾은 곳을 그 자리(노트 첨부)에 그대로 붙일 수 있는가 — Drive 파일 id가 있는 자료실·사업 보고·조직 기록 자료, 또는 노트·잊지 말기 첨부.
// 할 일 첨부는 붙이지 않는다(노트를 지울 때 '다른 곳이 쓰는 파일인가' 서버 확인이 자료·노트만 보므로 — basket-files note-delete).
const DRIVE_ID = /^[A-Za-z0-9_-]{1,255}$/;
export function canAttachHit(h) {
  if (h?.kind === 'document') return DRIVE_ID.test(String(h.ref?.file_id || '')) && !!h.ref?.id;
  return h?.kind === 'note' && !!h.ref?.id;
}

// 답에 따라 나눈다. answer: 'skip'(올리지 않기) · 'use'(있는 자료 붙이기) · 그 밖('upload' 그래도 업로드, 또는 고르지 않고 닫음).
// 고르지 않고 닫으면(Esc·바깥 누르기·뒤로가기) 고른 파일을 말없이 빼지 않고 그대로 올린다 — 알림은 알리기만, 빼는 것은 직접 고를 때만.
// usable(hit): 'use'일 때 붙일 수 있는 곳. 파일마다 붙일 수 있는 첫 곳을 쓰고, 붙일 곳이 없는 파일은 그대로 올린다.
// 돌려줌: {files: 올릴 파일(같은 것이 없던 것 + 그래도 업로드), used: [{file, hit}], skipped: [File]}. 차례는 처음 고른 차례 그대로.
export function splitByAnswer(files, found, answer, usable = () => true) {
  const out = {files: [], used: [], skipped: []};
  for (const f of files || []) {
    const list = found.get(f);
    const hit = answer === 'use' && list ? list.find(h => usable(h)) : null;
    if (!list) out.files.push(f);
    else if (answer === 'skip') out.skipped.push(f);
    else if (hit) out.used.push({file: f, hit});
    else out.files.push(f);
  }
  return out;
}

// DUP1: 붙일 노트 첨부 한 칸을 서버에서 다시 읽은 원래 줄로 만든다(화면이 가진 찾기 결과를 그대로 믿지 않음).
// doc: app_documents 줄 {file_id,file_name,file_size,mime_type} · note: app_notes 줄의 attachments에서 같은 이름·크기 칸. 못 만들면 null.
const MIME = /^[^/\s]{1,127}\/[^/\s]{1,127}$/;
export function attachEntry(kind, row, key = '') {
  let e = null;
  if (kind === 'document') e = {drive_file_id: row?.file_id, file_name: row?.file_name || row?.title, mime_type: row?.mime_type, size_bytes: Number(row?.file_size)};
  else if (kind === 'note') {
    const a = (Array.isArray(row?.attachments) ? row.attachments : []).find(x => sameKey(x?.file_name, x?.size_bytes) === key);
    if (a) e = {drive_file_id: a.drive_file_id, file_name: a.file_name, mime_type: a.mime_type, size_bytes: Number(a.size_bytes)};
  }
  if (!e || !DRIVE_ID.test(String(e.drive_file_id || ''))) return null;
  const name = String(e.file_name || '');
  if (!name || [...name].length > 255) return null;
  if (!Number.isSafeInteger(e.size_bytes) || e.size_bytes < 1 || e.size_bytes > 104857600) return null;
  return {drive_file_id: e.drive_file_id, file_name: name, mime_type: MIME.test(String(e.mime_type || '')) ? e.mime_type : 'application/octet-stream', size_bytes: e.size_bytes};
}
