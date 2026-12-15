// V91-MU1 ③ 폴더 줄 ⋯ 한 표(2026-12-08 사용자 결정 "모두 ㅇ", 시안 4번, 조사 docs/qa/menu-audit-20261208.md 가-4·라-6·라-7):
// [파일]·자료실·사진(원드라이브·폰·구글 드라이브)·앨범·저장한 글·읽을 거리 [언론]·텔레그램의 폴더 줄 ⋯는
// [열기] · [새 폴더] · [이름 바꾸기] · [폴더로 옮기기…] · [색 선택…] · [이름 순으로 정리](하위 폴더 또는 바로 안 파일·노트가 둘 이상인 자료실 폴더) · (그 화면 곁 항목) — [삭제] 순서·글자 하나. 화면은 할 수 있는 칸만 켠다.
// 폴더 나무 공용 부품(folder-tree-ui.mjs·folder-tree-press.mjs) 옆 항목 표. DOM 없이 읽히는 순수 모듈(시험이 그대로 읽는다).
import {MENU_WORDS} from './menu-words.mjs';

// 그 폴더만 보기(들어가기) 글자 — 자료실·[파일]·사진이 같은 이름(UI-폴더누르기한규칙, folder-tree-press.mjs가 다시 내보냄).
// 결정 글자는 [열기]지만, 노트 폴더 ⋯(열린 노트 PR NM1이 고치는 중)와 한 번에 바꿔 화면끼리 말이 어긋나는 때를 없앤다 — 그때 이 한 줄만 MENU_WORDS.open으로.
export const FOLDER_ENTER_LABEL = '이 폴더로 들어가기';
export const FOLDER_ROW_LABEL = Object.freeze({
  open: FOLDER_ENTER_LABEL, newFolder: MENU_WORDS.newFolder, rename: MENU_WORDS.rename, move: MENU_WORDS.moveToFolder, color: MENU_WORDS.color, nameSort: MENU_WORDS.nameSort, delete: MENU_WORDS.delete,
});
// top: [열기] 바로 다음에 둘 그 화면 항목([선택] 등 — 고르기 규칙 S70-30), side: [색 선택…] 다음·[삭제] 앞의 곁 항목.
export const FOLDER_ROW_ORDER = Object.freeze(['open', 'top', 'newFolder', 'rename', 'move', 'color', 'nameSort', 'side', 'delete']);
// on: {open?, top?: [{key,label}], newFolder?, rename?, move?, color?, side?: [{key,label}], delete?} → [{key, label, sep?, danger?, popup?}]
// 곁 항목 묶음 앞·[삭제] 앞에 가는 선(sep). [색 선택…]은 작은 창을 여는 항목(popup).
export function folderRowItems(on = {}) {
  const out = [];
  for (const k of FOLDER_ROW_ORDER) {
    if (k === 'top' || k === 'side') {
      (on[k] || []).filter(x => x && x.label).forEach((x, i) => out.push({...x, key: x.key || k, [k]: true, ...(k === 'side' && i === 0 && out.length ? {sep: true} : {})}));
      continue;
    }
    if (!on[k]) continue;
    out.push({key: k, label: FOLDER_ROW_LABEL[k], ...(k === 'color' ? {popup: true} : {}), ...(k === 'delete' ? {danger: true, ...(out.length ? {sep: true} : {})} : {})});
  }
  return out;
}
