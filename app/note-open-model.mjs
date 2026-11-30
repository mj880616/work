// NOTE-펼침기억(2026-11-30 사용자 "새로고침 시 폴더 펼침 여부를 기억하고 그대로였으면 함"): 노트 [폴더] 보기의 펼친 폴더를 서버 보기 설정
// view_prefs.note_open = {tree?: [폴더 id], pane?: [폴더 id]}에 둔다(모든 기기 같음, 기기 저장 없음).
//   tree = 왼쪽 나무(폰 나무도 같은 펼침), pane = PC·폴드 오른쪽 칸 안 하위 폴더 펼침. 칸마다 NOTE_OPEN_MAX개까지(나중에 펼친 것을 남김).
// 폴더 id는 소문자 uuid(DB 검사 20261130110000과 같은 모양). 읽을 때 지금 없는 폴더(지운 폴더)는 버린다.
export const NOTE_OPEN_MAX = 12;
export const NOTE_OPEN_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KINDS = ['tree', 'pane'];
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const idsOk = v => Array.isArray(v) && v.length > 0 && v.length <= NOTE_OPEN_MAX && v.every(id => typeof id === 'string' && NOTE_OPEN_ID_RE.test(id));

// 서버 값의 모양 검사(view-prefs.js validValue와 DB 검사가 같은 규칙 — 겹침 검사는 DB 검사가 못 하므로 두지 않는다. 보내는 값은 늘 묶음(Set)에서 나와 겹치지 않는다).
export function noteOpenOk(value) {
  if (!plain(value)) return false;
  const keys = Object.keys(value);
  return keys.length > 0 && keys.every(k => KINDS.includes(k) && idsOk(value[k]));
}

// 서버 값 → 펼칠 폴더 두 묶음. isFolder(id)가 거짓인 id(지운 폴더)는 버린다. 모양이 틀린 값은 빈 묶음.
export function readNoteOpen(value, isFolder = () => true) {
  const out = {tree: new Set(), pane: new Set()};
  if (!plain(value)) return out;
  for (const k of KINDS) for (const id of Array.isArray(value[k]) ? value[k] : []) if (typeof id === 'string' && NOTE_OPEN_ID_RE.test(id) && isFolder(id)) out[k].add(id);
  return out;
}

// 화면의 펼침 두 묶음 → 서버에 둘 값(없으면 null). 폴더가 아닌 줄(폴더 없음·최근 등)과 지금 없는 폴더는 넣지 않는다.
// 넘치면 나중에 펼친 것(묶음 뒤쪽)을 남긴다.
export function noteOpenValue(tree, pane, isFolder = () => true) {
  const pick = set => [...(set || [])].filter(id => typeof id === 'string' && NOTE_OPEN_ID_RE.test(id) && isFolder(id)).slice(-NOTE_OPEN_MAX);
  const value = {}, t = pick(tree), p = pick(pane);
  if (t.length) value.tree = t;
  if (p.length) value.pane = p;
  return Object.keys(value).length ? value : null;
}
