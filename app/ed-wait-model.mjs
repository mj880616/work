// 올리는 중인 사진 자리(S87-05)의 글 고치기: 저장된 노트 글(ed1)에서 wait 표가 붙은 사진 자리를 찾아, 다 올라간 사진은 주소(drive:<id>)로 채우고
// 올리지 못해 지우기로 한 사진은 그 한 장만 뺀다. 화면과 무관한 순수 함수(시험이 직접 부른다).
import {cleanDoc} from './ed-schema.mjs';

const isWait = n => n && n.type === 'image' && n.attrs && !n.attrs.src && typeof n.attrs.wait === 'string';

// 글 안의 올리는 중 표 목록(차례대로).
export function waitTokens(value) {
  const out = [];
  const walk = n => { if (!n || typeof n !== 'object') return; if (isWait(n)) out.push(n.attrs.wait); (n.content || []).forEach(walk); };
  walk(value?.doc);
  return out;
}

// fills: Map(표 → 'drive:<id>' | null). null = 그 사진 자리만 지움. 값이 없는 표는 그대로 둔다. 돌려줌 {value, changed}.
export function fillWaitPhotos(value, fills) {
  let changed = 0;
  const walk = n => {
    if (!n || typeof n !== 'object') return n;
    if (isWait(n) && fills.has(n.attrs.wait)) {
      changed++;
      const src = fills.get(n.attrs.wait);
      if (!src) return null;
      const attrs = {...n.attrs, src}; delete attrs.wait;
      return {...n, attrs};
    }
    if (!Array.isArray(n.content)) return n;
    const content = n.content.map(walk).filter(Boolean);
    if (content.length === n.content.length && content.every((c, i) => c === n.content[i])) return n;
    return n.type === 'photo_row' && !content.length ? null : {...n, content};
  };
  if (!value?.doc) return {value, changed: 0};
  const doc = walk(value.doc);
  if (!changed) return {value, changed: 0};
  return {value: cleanDoc({...value, doc}), changed};
}
