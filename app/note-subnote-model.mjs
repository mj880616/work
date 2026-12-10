// NOTE-하위노트(사용자 요청 2026-12-03 "노트 안에 노트 넣기"): 순수 계산. DOM 없음(node --test).
// 구조의 진실은 app_notes.parent_note_id(상위 노트 칸, migration 20261203120000 — 서버가 같은 작업공간·순환·깊이를 검사한다).
// 글 안의 하위 노트 줄은 새 블록이 아니라 '[[' 노트 연결과 같은 보통 링크 하나다(note-link-model.mjs noteLinkHref) — 저장된 옛 본문·공유 페이지·내보내기는 그대로다.
// 폴더는 분류하는 서랍, 하위 노트는 글 안의 구성: 하위 노트는 폴더 목록에는 상위 노트 안에서만 보이고, 찾는 중에는 나온다.
import {noteLinkId, noteLinkHref} from './note-link-model.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SUBNOTE_TITLE = '새 하위 노트';
export const PATH_MAX = 12;
// NT3(사용자 결정 2026-12-09 "3단계까지 바로"): 노트 › 하위 › 하위의 하위 = 세 단계. 서버(migration 20261209170000)가 같은 숫자로 거절한다.
export const SUBNOTE_DEPTH = 3;

// 한 노트의 상위 노트 id(소문자), 없거나 모양이 틀리면 ''.
export const parentIdOf = note => {
  const id = note?.parent_note_id;
  return typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : '';
};
const byId = notes => { const map = new Map(); for (const n of Array.isArray(notes) ? notes : []) if (n?.id) map.set(String(n.id).toLowerCase(), n); return map; };

// 읽어 둔 노트 안에 상위 노트가 있는 노트 = 하위 노트. 상위가 휴지통·지워짐·못 읽음이면 읽은 목록에 없으므로 최상위로 보인다(데이터는 그대로).
// 서버가 막는 순환은 여기서도 안전하게: 올라가다 되돌아오면 최상위로 본다.
export function isSubnote(note, notes, map = byId(notes)) {
  const first = parentIdOf(note);
  if (!first || !map.has(first)) return false;
  const self = String(note.id).toLowerCase();
  const seen = new Set([self]);
  for (let cur = first, i = 0; cur; i++) {
    if (seen.has(cur) || i > PATH_MAX * 4) return false;
    seen.add(cur);
    const up = parentIdOf(map.get(cur));
    if (!up || !map.has(up)) return true;
    cur = up;
  }
  return false;
}
// 폴더 목록에 보일 노트: 하위 노트를 뺀다(찾는 중에는 모두 — 그때는 이 함수를 쓰지 않는다).
export function listedNotes(notes) {
  const list = Array.isArray(notes) ? notes : [], map = byId(list);
  return list.some(n => parentIdOf(n)) ? list.filter(n => !isSubnote(n, list, map)) : list;
}
// 한 노트의 하위 노트: 만든 순서(오래된 것이 위), 같으면 id.
export function childrenOf(notes, id) {
  const key = String(id || '').toLowerCase();
  if (!key) return [];
  return (Array.isArray(notes) ? notes : []).filter(n => n?.id && parentIdOf(n) === key && String(n.id).toLowerCase() !== key)
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id)));
}
// 위쪽 경로: 맨 위 노트부터 바로 위 노트까지 [{id, title}]. 못 읽는 상위(휴지통·잠김·지워짐)에서 멈춘다. 순환·너무 깊으면 거기서 멈춘다.
export function pathOf(notes, id, {titleOf = n => n?.title || ''} = {}) {
  const map = byId(notes), out = [], seen = new Set([String(id || '').toLowerCase()]);
  let cur = parentIdOf(map.get(String(id || '').toLowerCase()));
  while (cur && map.has(cur) && !seen.has(cur) && out.length < PATH_MAX) {
    seen.add(cur);
    const n = map.get(cur);
    out.unshift({id: n.id, title: String(titleOf(n) || '제목 없음')});
    cur = parentIdOf(n);
  }
  return out;
}
// 한 노트의 단계(맨 위 노트 = 1). 위쪽 경로를 못 읽는 상위(휴지통·잠김)에서 멈추면 서버 판정보다 얕게 나올 수 있다(서버가 최종 판단).
export function depthOf(notes, id) {
  return pathOf(notes, id).length + 1;
}
// 이 노트 아래에 하위 노트를 더 만들 수 있나: 세 단계째 노트에는 [하위 노트]가 없다.
export function canAddSubnote(notes, id) {
  return depthOf(notes, id) < SUBNOTE_DEPTH;
}
// 한 노트와 그 아래 모든 하위 노트 id(자기 포함, 순환이 와도 멈춘다). 휴지통에 보낼 때 목록에서 함께 빼는 데 쓴다(서버가 함께 휴지통에 넣는다).
export function subtreeIds(notes, id) {
  const list = Array.isArray(notes) ? notes : [], out = [String(id || '').toLowerCase()], seen = new Set(out);
  for (let i = 0; i < out.length && out.length < 10000; i++) {
    for (const n of list) {
      const key = String(n?.id || '').toLowerCase();
      if (key && !seen.has(key) && parentIdOf(n) === out[i]) { seen.add(key); out.push(key); }
    }
  }
  return out[0] ? out : [];
}
// 새 하위 노트를 만들 재료: 제목·본문은 기본 이름(본문은 칸 규칙상 한 글자 이상), 폴더는 상위 노트와 같게.
export function newSubnote(parent) {
  const meta = parent?.metadata && typeof parent.metadata === 'object' ? parent.metadata : {};
  const folder = typeof meta.folder_id === 'string' && UUID.test(meta.folder_id) && typeof meta.folder === 'string' && meta.folder.trim()
    ? {id: meta.folder_id, name: meta.folder.trim()} : null;
  return {parent_note_id: String(parent?.id || ''), title: SUBNOTE_TITLE, raw_text: SUBNOTE_TITLE, ...(folder ? {folder} : {})};
}
// 글(저장 모양 doc) 안 하위 노트 줄(그 노트로 가는 링크)의 글자를 지금 제목으로 맞춘다. 바뀐 게 없으면 같은 doc 그대로, 바뀌면 복사본과 바뀐 줄 수.
// 대상은 childIds에 든 노트로 가는 링크뿐(보통 링크·다른 노트 링크는 건드리지 않는다). 링크 글자가 한 덩어리일 때만 바꾼다.
export function syncSubnoteTitles(doc, childIds, titleOf) {
  const want = new Set([...(childIds || [])].map(x => String(x).toLowerCase()));
  if (!doc || typeof doc !== 'object' || !want.size) return {doc, changed: 0};
  let changed = 0;
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 40 || !Array.isArray(node.content)) return node;
    let touched = false;
    const content = node.content.map(c => {
      if (c?.type === 'text' && Array.isArray(c.marks)) {
        const link = c.marks.find(m => m?.type === 'link' && typeof m.attrs?.href === 'string');
        const id = link ? noteLinkId(link.attrs.href) : '';
        if (id && want.has(id)) {
          const title = String(titleOf(id) || '').replace(/\s+/g, ' ').trim();
          if (title && c.text !== title) { touched = true; changed++; return {...c, text: title}; }
        }
        return c;
      }
      const next = walk(c, depth + 1);
      if (next !== c) touched = true;
      return next;
    });
    return touched ? {...node, content} : node;
  };
  const root = doc.doc && typeof doc.doc === 'object' ? walk(doc.doc, 0) : walk(doc, 0);
  if (!changed) return {doc, changed: 0};
  return {doc: doc.doc && typeof doc.doc === 'object' ? {...doc, doc: root} : root, changed};
}
// 새 하위 노트로 가는 본문 한 줄(저장 모양의 문단). 주소를 못 만들면 null.
export function subnoteLine(id, title, base) {
  const href = noteLinkHref(id, base);
  if (!href) return null;
  return {type: 'paragraph', attrs: {style: 'body'}, content: [{type: 'text', text: String(title || SUBNOTE_TITLE), marks: [{type: 'link', attrs: {href}}]}]};
}
// 서버가 하위 노트를 거절하며 보내는 오류 이름(migration 20261203120000)을 일상어 안내로 바꾼다. 한글이 없는 글(영어 코드·원문)은 화면에 그대로 내지 않는다.
const SUBNOTE_ERRORS = [
  ['NOTE_PARENT_DEPTH', '하위 노트는 세 단계까지만 만들 수 있어요.'],
  ['NOTE_PARENT_CYCLE', '상위 노트를 자기 하위 노트 아래로 옮길 수 없어요.'],
  ['NOTE_PARENT_INVALID', '상위 노트를 찾지 못했어요. 휴지통에 있거나 삭제됐을 수 있어요.'],
  ['NOTE_PARENT_KIND', '노트에만 하위 노트를 만들 수 있어요.'],
];
export const SUBNOTE_FAIL = '하위 노트를 만들지 못했어요. 잠시 뒤 다시 해 주세요.';
export function subnoteErrorText(error, fallback = SUBNOTE_FAIL) {
  const raw = `${error?.serverCode || ''} ${error?.code || ''} ${error?.message || ''}`.toUpperCase();
  const hit = SUBNOTE_ERRORS.find(([code]) => raw.includes(code));
  if (hit) return hit[1];
  const message = String(error?.message || '').trim();
  return /[가-힣]/.test(message) ? message : fallback;
}

// NTR1 노트 나무(요청 #3984, docs/design/note-tree-records.md 1단계): 끌어서 노트 안·밖으로 옮기기의 순수 판정.
// 한 노트 아래로 몇 단계가 매달려 있나(자기 포함, 하위가 없으면 1). 순환이 와도 멈춘다.
export function heightOf(notes, id) {
  const list = Array.isArray(notes) ? notes : [];
  const walk = (key, seen) => {
    let best = 0;
    for (const n of list) {
      const k = String(n?.id || '').toLowerCase();
      if (k && !seen.has(k) && parentIdOf(n) === key) best = Math.max(best, walk(k, new Set([...seen, k])));
    }
    return best + 1;
  };
  const key = String(id || '').toLowerCase();
  return key ? walk(key, new Set([key])) : 0;
}
// 고른 노트들(ids)을 target 노트 아래로 넣을 수 있나. 자기·자기 아래로는 안 되고(서버 NOTE_PARENT_CYCLE),
// target 단계 + 옮길 노트 높이가 세 단계를 넘으면 안 된다(서버 NOTE_PARENT_DEPTH). 이미 그 아래인 노트만 고르면 바뀔 것이 없어 안 된다.
export function canNestUnder(notes, ids, target) {
  const list = Array.isArray(notes) ? notes : [], map = byId(list), to = String(target || '').toLowerCase();
  const keys = [...new Set((Array.isArray(ids) ? ids : []).map(x => String(x || '').toLowerCase()).filter(Boolean))];
  if (!to || !map.has(to) || !keys.length || keys.some(k => !map.has(k))) return false;
  if (keys.some(k => subtreeIds(list, k).includes(to))) return false;
  if (keys.every(k => parentIdOf(map.get(k)) === to)) return false;
  const base = depthOf(list, to);
  return keys.every(k => base + heightOf(list, k) <= SUBNOTE_DEPTH);
}
// 나무 줄 재료: 노트 → 펼칠 하위 노트(읽어 둔 노트 안에서). 폴더 목록 계산(note-tree.mjs treeRows·paneRows)이 받는 subs 묶음을 만든다.
export function subsFor(notes, isOpen = () => false, sort = list => list) {
  const list = Array.isArray(notes) ? notes : [];
  const kids = new Map();
  for (const n of list) { const p = parentIdOf(n); if (p) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(n); } }
  return {
    kidsOf: id => { const got = kids.get(String(id || '').toLowerCase()); return got ? sort(childrenOf(got.concat(), id)) : []; },
    isOpen,
  };
}
