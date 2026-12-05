// 시험 도우미: 한글 파일 머리(header.xml)가 빈 서식과 같은지 본다 — 단, 글자 색 때문에 더한 글자 모양(색만 다른 복제본)은 뺀다.
// 새 테두리·문단 모양·표 모양·글꼴을 만들지 않았는지가 이 검사의 목적이다(글자 색은 colors.mjs 쪽 시험이 지킨다).
import {walk, kids} from '../../app/weekly-hwpx/xml.mjs';
import {readXml} from '../../app/weekly-hwpx/hwpx.mjs';
import {toXml} from '../../app/weekly-hwpx/xml.mjs';

export function headerWithoutAddedChars(pkg, base) {
  const have = new Set([...walk(readXml(base, 'Contents/header.xml').root)].filter(n => n.name === 'hh:charPr').map(n => n.attrs.id));
  const header = readXml(pkg, 'Contents/header.xml');
  const list = [...walk(header.root)].find(n => n.name === 'hh:charProperties');
  list.children = list.children.filter(c => c.name !== 'hh:charPr' || have.has(c.attrs.id));
  if (list.attrs.itemCnt !== undefined) list.attrs.itemCnt = String(kids(list, 'hh:charPr').length);
  return toXml(header.root, header.prolog || undefined);
}
export const headerOf = pkg => { const h = readXml(pkg, 'Contents/header.xml'); return toXml(h.root, h.prolog || undefined); };
export const sameHeaderExceptColors = (pkg, base) => headerWithoutAddedChars(pkg, base) === headerOf(base);
