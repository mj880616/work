// UI-색범례(요청 4514, 2026-12-16 사용자 결정 "CC 의견대로"): 색 점·색 막대가 무엇을 뜻하는지 알려 주는 공용 범례 부품 하나.
// 늘 보이는 큰 칸이 아니라 작은 한 줄 [색 뜻 ›](누르면 펼침, 네이티브 <details> — 키보드 접근 그대로)이다. 펼침 상태는 화면 메모리만(기기 저장 없음).
// 색은 글자로도 같이 적는다(색만으로 뜻을 알리지 않음). 색은 #hex 또는 var(--토큰)만 받는다(color-swatch.mjs와 같은 규칙).
// 색 점을 쓰는 화면은 이 부품으로 범례를 더한다: 조직 목록(최근 기록 점, suborganizations.js)·달력(캘린더 색, calendar-persistence.js).
import {swatchColor} from './color-swatch.mjs';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// 조직 목록 점 = 마지막 기록이 며칠 전인지(suborganizations.js recency와 같은 기준 — 바꿀 때 같이 바꾼다, tests/color-legend.test.mjs).
export const RECENCY_LEGEND = Object.freeze([
  Object.freeze({color: 'var(--ds-recency-fresh)', text: '7일 안 기록'}),
  Object.freeze({color: 'var(--ds-recency-warn)', text: '8~20일 전 기록'}),
  Object.freeze({color: 'var(--ds-recency-stale)', text: '21일 넘음·기록 없음'}),
]);

// 홈 메뉴 숫자 = 처리 전 '잊지 말기' 건수(home-asks.js). 메뉴·읽어 주는 이름에 쓰는 말 하나.
export const homeAsksWord = n => `잊지 말기 ${Number.isInteger(n) && n > 0 ? n : 0}건`;

/**
 * 범례 한 줄. items = [{color, text}] (색이 받아들여지지 않으면 점 없이 글자만). 항목이 없으면 빈 글자.
 * open: 이미 펼쳐 둔 상태를 다시 그릴 때 이어 준다.
 */
export function colorLegendHtml({id, label = '색 뜻', items = [], open = false} = {}) {
  const lis = (items || []).filter(i => i && String(i.text ?? '').trim()).map(i => {
    const color = swatchColor(i.color);
    const dot = color ? `<span class="ui-color-dot" style="--ui-dot:${color}" aria-hidden="true"></span>` : '';
    return `<li class="ui-legend-item">${dot}<span>${esc(i.text)}</span></li>`;
  }).join('');
  if (!lis) return '';
  return `<details class="ui-legend" data-legend="${esc(id)}"${open ? ' open' : ''}><summary class="ui-legend-head">${esc(label)}</summary><ul class="ui-legend-list">${lis}</ul></details>`;
}

// 다시 그리기 전에 펼침 상태를 읽는다(범례가 늘 같은 자리에서 다시 그려져도 사용자가 연 채로 둔다).
export const legendOpenIn = host => !!host?.querySelector?.('details.ui-legend[open]');
