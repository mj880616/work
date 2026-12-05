// SUMMARY-자료요약노트 ①: 자료 요약 = 노트(app_notes kind='note') 한 개 + '원문 자료' 연결 한 줄.
// 새 표·새 칸 없이 노트의 기존 metadata jsonb에 metadata.summary 한 칸만 둔다(docs/design/summary-as-note.md 2절). DB 변경 없음.
//   metadata.summary = { doc?: 자료 id(uuid), by: 'ai'|'user', name?: 원문 이름 사본, sig?: AI가 쓴 본문의 지문(by='ai'일 때만) }
// by·sig는 사용자 화면에 보이지 않는다(백단에서 'AI 다시 만들기'와 직접 쓴 글을 가르는 용도). 이 파일은 순수 함수만 둔다.
export const SUMMARY_FOLDER = '자료 요약';
export const SUMMARY_TITLE_HEAD = '[요약]'; // 노트 제목 앞말(띄어쓰기 없이 원문 이름이 바로 붙는다). 서버 supabase/functions/_shared/brief-room.mjs의 SUMMARY_NOTE_TITLE_HEAD와 글자가 같아야 한다(tests/summary-ai-note.test.mjs가 대조)
export const SUMMARY_NAME_MAX = 120;
export const SUMMARY_BY = Object.freeze(['ai', 'user']);
export const SUMMARY_NO_SOURCE = '원자료를 찾을 수 없어요'; // 원자료 연결은 있는데 그 자료가 지워졌을 때
export const SUMMARY_UNLINKED = '원자료가 연결되어 있지 않아요'; // 요약 노트인데 원자료 연결 값이 없을 때(옛 요약·자료 없이 쓴 요약)
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIG_RE = /^[0-9a-f]{14}$/;
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const oneLine = (v, max) => [...String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim();

// 본문 지문: 줄바꿈 모양·앞뒤 공백만 무시하고 같은 글이면 같은 값(cyrb53, 14자리 16진수). 보안 값이 아니라 '고쳤는지' 알아보는 표시다.
export function noteSig(text) {
  const s = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0').slice(2);
}

// 노트 표에 쓸 metadata.summary. 화면이 준 값은 그대로 믿지 않고 고정 모양으로만 만든다(모르는 칸 버림, by는 두 값 중 하나, doc은 uuid).
// 아무것도 못 만들면 null(= 요약 표시 없음).
export function buildSummaryMeta(input) {
  if (!plain(input)) return null;
  const by = input.by === 'ai' ? 'ai' : 'user';
  const out = {by};
  if (typeof input.doc === 'string' && UUID_RE.test(input.doc)) out.doc = input.doc.toLowerCase();
  const name = oneLine(input.name, SUMMARY_NAME_MAX);
  if (name) out.name = name;
  if (by === 'ai' && typeof input.sig === 'string' && SIG_RE.test(input.sig)) out.sig = input.sig;
  return out;
}

// 노트 한 줄에서 요약 표시 읽기(모양이 틀리면 null = 일반 노트).
export function summaryOf(note) {
  const raw = plain(note?.metadata) ? note.metadata.summary : null;
  return plain(raw) ? buildSummaryMeta(raw) : null;
}
export const isSummaryNote = note => !!summaryOf(note);

// 백단 구분(화면에 안 보임): null = 요약 아님 · 'user' = 직접 쓴 것 · 'ai' = AI가 쓴 뒤 안 고침 · 'ai-edited' = AI가 쓴 뒤 고침.
// 표시가 없는 노트도 같은 폴더에서 직접 쓴 글이라 요약 취급은 하지 않는다(null).
export function summaryState(note) {
  const meta = summaryOf(note);
  if (!meta) return null;
  if (meta.by !== 'ai') return 'user';
  return meta.sig && meta.sig === noteSig(note?.raw_text) ? 'ai' : 'ai-edited';
}
// 다시 만들기(④)가 덮어써도 되는 노트인가: 안 고친 AI 글만. 직접 쓴 글·고친 글은 어떤 경우도 덮지 않는다.
export const canRedoOverwrite = note => summaryState(note) === 'ai';

// 새 요약 노트 제목(노트 제목은 한 줄 200자 이하). 원문 이름이 없으면 머리말만.
export function summaryTitle(name, max = 200) {
  const head = SUMMARY_TITLE_HEAD, n = oneLine(name, max);
  return n ? [...`${head}${n}`].slice(0, max).join('') : head;
}

// '자료 요약' 폴더 찾기: 맨 위(parent_id 없음)에서 이름이 같은 폴더. 둘 이상이면 순서·만든 날이 앞선 것 하나.
export function findSummaryFolder(folders) {
  const list = (Array.isArray(folders) ? folders : []).filter(f => plain(f) && typeof f.id === 'string' && !f.parent_id && String(f.name || '').trim() === SUMMARY_FOLDER);
  list.sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id)));
  return list[0] || null;
}
// 새 '자료 요약' 폴더가 맨 위 폴더들 앞에 서도록 하는 순서 값.
export function summaryFolderOrder(folders) {
  const tops = (Array.isArray(folders) ? folders : []).filter(f => plain(f) && !f.parent_id).map(f => Number(f.sort_order) || 0);
  return tops.length ? Math.min(...tops) - 1 : 0;
}

// 이 자료(원문)를 가리키는 요약 노트 중 가장 최근에 고친 것. hidden(note)이 참인 노트(잠긴 폴더 등)는 건너뛴다.
export function summaryNoteForDoc(notes, docId, hidden = () => false) {
  if (typeof docId !== 'string' || !UUID_RE.test(docId)) return null;
  const id = docId.toLowerCase();
  const list = (Array.isArray(notes) ? notes : []).filter(n => summaryOf(n)?.doc === id && !hidden(n));
  list.sort((a, b) => (Date.parse(b.updated_at) || 0) - (Date.parse(a.updated_at) || 0) || String(b.id).localeCompare(String(a.id)));
  return list[0] || null;
}

// 노트 위 '원자료' 한 줄의 재료. null = 줄 없음(요약 노트가 아닌 일반 노트).
// 줄은 저장된 글이 아니라 노트의 원자료 연결 값(metadata.summary.doc)에서 읽을 때마다 그려진다 — 옛 요약도 따로 옮길 것 없이 같은 줄이 보인다.
export function sourceLine(note) {
  const meta = summaryOf(note);
  if (!meta?.doc) return null;
  return {doc: meta.doc, name: meta.name || '', text: meta.name ? `원자료: ${meta.name}` : '원자료'};
}
// 칩 이름: 원자료 이름 사본이 없으면 '원자료'.
export const SOURCE_CHIP_FALLBACK = '원자료';
// 칩 자리의 최종 모양(SUMMARY-원자료칩). gone: 원자료가 지워졌는지(true/false, 아직 모르면 null → 'open'으로 그리되 부르는 쪽이 확인 끝날 때까지 가린다).
// kind: 'open'(파일 아이콘 + 이름 칩) · 'gone'(점선 칩 '원자료를 찾을 수 없어요') · 'none'(연결 없음 안내 글, 칩 없음). 요약 노트가 아니면 null.
// chips: 칩 목록(원자료가 여러 개여도 나란히 그리도록 목록 모양. 지금 노트 연결 값은 자료 하나라 한 개). 'none'은 빈 목록.
export function sourceSlot(note, gone = null) {
  const meta = summaryOf(note);
  if (!meta) return null;
  const line = sourceLine(note);
  if (!line) return {kind: 'none', text: SUMMARY_UNLINKED, doc: '', chips: []};
  const chips = [{doc: line.doc, name: line.name || SOURCE_CHIP_FALLBACK}];
  if (gone === true) return {kind: 'gone', text: SUMMARY_NO_SOURCE, doc: line.doc, chips};
  return {kind: 'open', text: line.text, doc: line.doc, chips};
}

// 밑줄의 [원문에서 보기](종류 brief)가 그 자료를 가리키는 요약 노트를 못 찾았을 때 알림 한 줄(밑줄은 그대로 남는다).
export const SUMMARY_NOTE_GONE = '이 자료의 요약 노트가 없어요 · 밑줄은 그대로 남아 있어요';

// ④ AI 요약 만들기(서버 document-actions brief-start가 노트를 직접 쓴다, docs/design/summary-as-note.md 5-2절).
// 이 자료의 AI 요약 노트(by='ai') 중 가장 최근에 고친 것. 직접 쓴 요약(by='user')·표시 없는 노트는 대상이 아니다. hidden(note)이 참이면 건너뜀.
export function aiSummaryNoteForDoc(notes, docId, hidden = () => false) {
  if (typeof docId !== 'string' || !UUID_RE.test(docId)) return null;
  const id = docId.toLowerCase();
  const list = (Array.isArray(notes) ? notes : []).filter(n => { const m = summaryOf(n); return m?.by === 'ai' && m.doc === id && !hidden(n); });
  list.sort((a, b) => (Date.parse(b.updated_at) || 0) - (Date.parse(a.updated_at) || 0) || String(b.id).localeCompare(String(a.id)));
  return list[0] || null;
}
// 다시 만들기 전에 물어야 하나: 이 자료의 AI 노트가 있고 사용자가 고친 글일 때만. 안 고친 글·노트 없음은 묻지 않는다(서버가 안 고친 글은 새 글로 바꾸고, 없으면 새로 만든다).
export const needsRedoAsk = (notes, docId, hidden) => summaryState(aiSummaryNoteForDoc(notes, docId, hidden)) === 'ai-edited';
// 묻는 창(취소가 기본: 창을 닫거나 [취소] = 아무것도 안 함). 서버에는 'new' | 'overwrite'만 보낸다.
export const REDO_ASK = Object.freeze({
  text: '수정한 요약이 있어요. 어떻게 다시 만들까요?',
  note: '[새 노트로 만들기]는 수정한 글을 그대로 두고 새 요약 노트를 더해요. [덮어쓰기]는 수정한 글이 새 글로 바뀌어요.',
  actions: Object.freeze([
    Object.freeze({value: 'new', label: '새 노트로 만들기', kind: 'primary'}),
    Object.freeze({value: 'overwrite', label: '덮어쓰기', kind: 'secondary'}),
    Object.freeze({value: 'cancel', label: '취소', kind: 'row-act'}),
  ]),
});
export const REDO_CHOICES = Object.freeze(['new', 'overwrite']);
export const redoFromChoice = v => (REDO_CHOICES.includes(v) ? v : null);
export const SUMMARY_STARTED = '요약을 만들고 있어요 · 끝나면 노트 \'자료 요약\' 폴더에 생겨요';
export const summaryDone = name => (String(name || '').trim() ? `요약 노트가 만들어졌어요 — ${String(name).trim()}` : '요약 노트가 만들어졌어요');
