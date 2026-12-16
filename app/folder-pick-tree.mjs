// NFD1(요청 4248): 펼침 목록(메뉴) 안에서 폴더 하나를 고르는 나무 한 곳 — 노트 [목록]·[달력]의 [폴더 ▾](폰 머리 줄 단추 포함)가 쓴다.
// 동작은 docs/design/standard-interactions.md 13절 T10을 따른다: 꺾쇠(›/⌄) = 펼치기·접기만(목록은 열린 채), 이름 = 그 폴더로 고르기(부른 쪽이 거르고 목록을 닫음).
// 처음 열 때는 지금 고른 폴더까지의 위 폴더만 펼치고 나머지는 접는다(pickTreeOpen). 펼침 상태는 그 목록이 열려 있는 동안만 부른 쪽이 갖는다
// (기기 저장·서버 저장 없음 — 다시 열면 늘 같은 처음 모양).
// 줄 모양은 공용 나무 줄(folder-tree-ui.mjs ftFolderRowHtml, toggle 꺾쇠), 줄 차례·펼친 줄만 고르기는 '옮길 곳' 창과 같은 순수 함수(folder-dest-sheet.mjs)를 쓴다.
// 키보드: role="tree" 안 공용 줄이라 folder-tree-press.mjs ftBindTreeArrows가 → 펼치기 · ← 접기 · ↑↓ 줄 옮기기를 맡는다. Enter = 이름 단추 누르기(고르기).
// 순수 함수만(화면·저장소·네트워크에 닿지 않음, node --test로 시험).
import {folderSheetRows, folderChain} from './folder-dest-sheet.mjs';
import {ftFolderRowHtml} from './folder-tree-ui.mjs';

// 처음 펼칠 폴더 id Set: 고른 폴더의 위 폴더들만(고른 폴더 자신은 접힌 채, 아무것도 안 골랐거나 없는 폴더면 빈 Set).
export function pickTreeOpen(folders, current) {
  if (!current) return new Set();
  return new Set(folderChain(folders, current).slice(0, -1).map(f => f.id));
}

// 펼침 목록 안 나무 HTML. folders: 납작한 폴더 목록(id·name·parent_id·sort_order·color — 형제 차례는 sort_order, 같으면 받은 차례).
//  open: 펼친 폴더 id Set, current: 고른 폴더 id(null = '전체'), allName: 맨 위 '거르기 끔' 줄 이름(없으면 그 줄 없음),
//  pickAttr: 이름 단추 data 이름(값 = 폴더 id, '전체'는 빈 값), twistAttr: 꺾쇠 단추 data 이름, label: 나무 읽기 이름,
//  lead(on): 이름 앞에 붙일 HTML(부른 화면의 ✓ 칸 — 고른 줄만 on).
export function pickTreeHtml({folders = [], open = new Set(), current = null, allName = '전체', pickAttr = 'data-ft-pick', twistAttr = 'data-ft-pick-twist', label = '폴더', lead = () => ''}) {
  const cur = current || null;
  const all = allName ? ftFolderRowHtml({name: allName, depth: 0, hasContent: false, current: !cur, toggle: {attrs: {}},
    icon: '<span class="ft-ico" aria-hidden="true"></span>', lead: lead(!cur), tree: true, className: 'ft-pick-all',
    rowAttrs: {'aria-selected': String(!cur)}, mainAttrs: {[pickAttr]: ''}}) : '';
  const rows = folderSheetRows({folders, open, showRoot: false}).map(r => ftFolderRowHtml({name: r.name, depth: r.depth, open: r.open, hasContent: r.hasKids,
    color: r.color, current: r.id === cur, lead: lead(r.id === cur), tree: true, rowAttrs: {'aria-selected': String(r.id === cur)},
    mainAttrs: {[pickAttr]: r.id}, toggle: {attrs: {[twistAttr]: r.id}, label: `${r.name} ${r.open && r.hasKids ? '접기' : '펼치기'}`}})).join('');
  return `<div class="ft-pick-tree" role="tree" aria-label="${String(label).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)}">${all}${rows}</div>`;
}

// 꺾쇠 하나 누르기: 펼쳤으면 접고, 접혔으면 펼친 새 Set(앞 Set은 그대로).
export function pickTreeTwist(open, id) {
  const next = new Set(open);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}
