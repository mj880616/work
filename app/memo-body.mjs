// 요청 #4324 MEMO2: 메모 글 보여 주기 한 곳(DOM 없는 계산). 붙여 넣은 글(예: AI 답변)의 줄바꿈·빈 줄·목록(-, *, 1.)·굵게(**)를 그대로 보인다.
// 안전: 글자는 모두 부르는 쪽 esc로 막은 뒤에만 태그를 붙이고(글 속 HTML은 글자로만 보임), 주소는 urlLinksHtml(http·https만 새 탭 링크)로만 링크한다.
// 쓰는 곳: 원문 아래 메모 칸(memo-thread.js), 글 속 메모 줄 펼침(text-highlights.js), 모아 보기 메모 줄(memo-lines.js). 저장은 글 그대로(memoDraft — 줄바꿈 보존).
import {urlLinksHtml} from './now-model.mjs';

const BOLD = /\*\*(?=\S)([^*\n]+?)\*\*/g;
// 한 줄 안: **굵게**는 <strong>, 나머지 조각은 주소만 링크(cls가 빈 값이면 링크 없이 글자만 — 누르는 줄 안).
const plain = (t, esc, cls) => (cls ? urlLinksHtml(t, esc, cls) : esc(t));
export function inlineHtml(text, esc, cls = 'memo-th-link') {
  const s = String(text ?? '');
  let out = '', at = 0, m;
  BOLD.lastIndex = 0;
  while ((m = BOLD.exec(s))) {
    out += plain(s.slice(at, m.index), esc, cls) + `<strong>${plain(m[1], esc, cls)}</strong>`;
    at = m.index + m[0].length;
  }
  return out + plain(s.slice(at), esc, cls);
}
const BULLET = /^\s{0,3}[-*•]\s+(.*)$/, ORDER = /^\s{0,3}(\d{1,3})[.)]\s+(.*)$/;
// 글 → 덩어리: {t:'p', lines:[...]} | {t:'ul'|'ol', items:[...]} (빈 줄이 덩어리를 가른다).
export function memoBlocks(body) {
  const lines = String(body ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let cur = null;
  const push = (t, v) => { if (cur && cur.t === t) cur[t === 'p' ? 'lines' : 'items'].push(v); else { cur = t === 'p' ? {t, lines: [v]} : {t, items: [v]}; out.push(cur); } };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) { cur = null; continue; }
    const b = BULLET.exec(line), o = b ? null : ORDER.exec(line);
    if (b) push('ul', b[1]); else if (o) push('ol', o[2]); else push('p', line);
  }
  return out;
}
// 글 → 안전한 HTML 조각(p·ul·ol). tail = 마지막 덩어리 맨 끝에 붙일 조각(날짜·⋯ 꼬리).
export function memoBodyHtml(body, esc, {cls = 'memo-th-link', pcls = 'mb', scls = 'memo-th-body', tail = ''} = {}) {
  const blocks = memoBlocks(body);
  if (!blocks.length) return tail ? `<p class="${pcls}">${tail}</p>` : '';
  return blocks.map((b, i) => {
    const t = i === blocks.length - 1 ? tail : '';
    if (b.t === 'p') return `<p class="${pcls}"><span class="${scls}">${b.lines.map(l => inlineHtml(l, esc, cls)).join('<br>')}</span>${t}</p>`;
    return `<${b.t} class="${pcls}">${b.items.map((x, j) => `<li><span class="${scls}">${inlineHtml(x, esc, cls)}</span>${j === b.items.length - 1 ? t : ''}</li>`).join('')}</${b.t}>`;
  }).join('');
}
// 모아 보기 줄처럼 한 칸 안에 줄바꿈만 살려 보일 때(목록 표시는 글자 그대로, 굵게만 적용).
export const memoInlineHtml = (body, esc, cls = '') => String(body ?? '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().split('\n').map(l => inlineHtml(l, esc, cls)).join('<br>');
// 한 줄 미리보기: 첫 줄(목록·굵게 표시는 걷어 글자만). 더 있으면 끝에 …
export function memoPreview(body) {
  const rows = String(body ?? '').replace(/\r\n?/g, '\n').split('\n').map(l => l.trim()).filter(Boolean);
  if (!rows.length) return '';
  const first = rows[0].replace(BULLET, '$1').replace(ORDER, '$2').replace(/\*\*(?=\S)([^*\n]+?)\*\*/g, '$1');
  return rows.length > 1 ? `${first} …` : first;
}
