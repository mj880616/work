// NOTE-블록메뉴종류별(2026-12-06): 블록 메뉴에 어떤 항목이 나오는지를 블록 종류마다 한 곳에서 정한다(종류 → 항목 표 하나).
// 화면(ed-blocks.js)은 이 표만 보고 메뉴를 그린다. 표에 없는 종류가 생기면 기본(복제·삭제)만 나온다.
// 항목 key: 'copy'·'del' = 공용, 'turn:<종류>' = 바꾸기(글 블록만), 'x:<이름>' = 편집기가 더하는 항목(사진·표 — 편집기가 그 블록에 적용할 수 있을 때만 준다).
export const COMMON_LABELS = {copy: '복제', del: '삭제'};

// 노드 이름 → 메뉴 종류. photoChosen: 사진 한 장이 골라져 있음(묶음 안 사진 포함).
export function menuKindOf(typeName, {photoChosen = false} = {}) {
  switch (typeName) {
    case 'paragraph': case 'heading': case 'bullet_list': case 'ordered_list': case 'blockquote': return 'text';
    case 'toggle': return 'toggle';
    case 'code_block': return 'code';
    case 'image': return 'photo';
    case 'photo_row': return photoChosen ? 'photo' : 'photoRow';
    case 'table': return 'table';
    case 'horizontal_rule': case 'vertical_rule': return 'rule';
    case 'file': return 'file';
    default: return 'other';
  }
}

const TEXT_TURNS = ['p', 'h1', 'h2', 'h3', 'bullet', 'ordered', 'check', 'quote', 'toggle', 'code'].map(k => 'turn:' + k);
// 종류 → 항목(차례대로). '바꾸기' 글자 줄은 turn 항목이 하나라도 있을 때만 붙는다.
export const MENU_BY_KIND = {
  text: ['copy', 'del', ...TEXT_TURNS],
  toggle: ['copy', 'del', 'turn:p'],
  code: ['copy', 'del', 'turn:p'],
  photo: ['x:crop', 'x:pos', 'x:whole', 'x:align-left', 'x:align-center', 'x:align-right', 'x:size-reset', 'x:apart', 'x:join', 'x:wide', 'copy', 'del'],
  photoRow: ['x:wide', 'copy', 'del'],
  table: ['x:rowBefore', 'x:rowAfter', 'x:colBefore', 'x:colAfter', 'x:rowDel', 'x:colDel', 'x:head', 'x:indent', 'x:outdent', 'x:wide', 'copy', 'del'],
  rule: ['copy', 'del'],
  file: ['copy', 'del'],
  other: ['copy', 'del'],
};
export const menuKeysFor = kind => (MENU_BY_KIND[kind] || MENU_BY_KIND.other).slice();
