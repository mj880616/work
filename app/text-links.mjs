// 글자 속 http·https 주소를 눌리는 링크로 바꾸는 공용 부품(메모 칸 등 '글자로만 보이던 글'이 한 곳을 쓴다).
// - 링크가 되는 것은 http://·https:// 주소뿐(javascript:·data:·mailto: 등은 그냥 글자). 끝의 문장부호·짝 없는 닫는 괄호는 주소에서 뺀다.
// - 글 전체를 HTML로 믿고 넣지 않는다: 조각마다 esc로 막은 글자 + 검사를 통과한 주소의 <a>만 이어 붙인다. 원문 글은 바뀌지 않는다(수정 칸에는 원문 그대로).
const URL_RE = /https?:\/\/[^\s<>"'`，。、）」』]+/gi;
const TRAIL = new Set(['.', ',', ';', ':', '!', '?', "'", '"', '’', '”', '…', '~']);
const PAIRS = {')': '(', ']': '[', '}': '{'};
const count = (s, ch) => { let n = 0; for (const c of s) if (c === ch) n++; return n; };

// 주소 뒤에 붙은 문장부호를 떼어 [주소, 남은 꼬리]로 나눈다.
function trimTail(raw) {
  let url = raw;
  for (;;) {
    const last = url.slice(-1);
    if (TRAIL.has(last)) url = url.slice(0, -1);
    else if (PAIRS[last] && count(url, last) > count(url, PAIRS[last])) url = url.slice(0, -1);
    else break;
  }
  return [url, raw.slice(url.length)];
}

export const safeHttpUrl = value => {
  try { const u = new URL(String(value)); return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname ? u.href : ''; }
  catch { return ''; }
};

// 글 → 조각 목록. {text}는 글자, {text, url}은 링크. 이어 붙이면 원문과 같다.
export function linkParts(text) {
  const s = String(text ?? ''), out = [];
  let at = 0;
  for (const m of s.matchAll(URL_RE)) {
    const [url, tail] = trimTail(m[0]);
    if (!safeHttpUrl(url)) continue;
    if (m.index > at) out.push({text: s.slice(at, m.index)});
    out.push({text: url, url});
    if (tail) out.push({text: tail});
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({text: s.slice(at)});
  return out;
}

// 글 → 안전한 HTML 조각(esc는 호출하는 쪽 것을 받는다). 링크: 새 탭 + noopener noreferrer.
export const linkifyHtml = (text, esc, cls = 'text-link') => linkParts(text)
  .map(p => (p.url ? `<a class="${esc(cls)}" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.text)}</a>` : esc(p.text))).join('');
