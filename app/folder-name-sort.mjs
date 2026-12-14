// FOLDSORT112 [이름 순으로 정리]: 폴더 바로 안의 하위 폴더를 사람이 읽는 순서(자연 정렬)로 늘어놓는 계산. DOM 없이 읽히는 순수 모듈.
// '2차' < '10차', 숫자·한글·영문이 섞여도 숫자는 크기대로, 대소문자·악센트는 같게 본다. 같은 이름이면 지금 순서를 그대로 둔다(안정 정렬).
import {SORT_GAP} from './library-tree.js';
const COLLATOR = new Intl.Collator('ko', {numeric: true, sensitivity: 'base'});
export const naturalNameCompare = (a, b) => COLLATOR.compare(String(a ?? '').trim(), String(b ?? '').trim());
// siblings: 지금 순서대로 놓인 형제 [{id, name, sort_order}] → 바뀌어야 할 [{id, sort_order}](이미 이름 순이면 빈 배열).
// 형제 전부에 1024 간격 값을 새로 매기고, 값이 이미 같은 줄은 저장에서 뺀다(순서 값이 한 벌로 맞게 하려고 전부 다시 매긴다).
export function nameSortPlan(siblings) {
  const sorted = siblings.map((f, i) => ({f, i})).sort((a, b) => naturalNameCompare(a.f.name, b.f.name) || a.i - b.i).map(x => x.f);
  if (sorted.every((f, i) => f.id === siblings[i].id)) return [];
  return sorted.map((f, k) => ({id: f.id, sort_order: (k + 1) * SORT_GAP})).filter(p => Number(siblings.find(f => f.id === p.id).sort_order) !== p.sort_order);
}
