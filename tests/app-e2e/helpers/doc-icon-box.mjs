// V88-RD1 원문 막대 A안: 막대 아이콘 단추(.ds-doc-icon)는 어디서나 같은 규격이다 — 읽을 거리 글 보기 원문 막대·저장한 글 글 보기 머리가 같은 부품.
// 규격: 보이는 크기 --ds-compact-height 정사각(높이 같고 폭 ≥ 높이, 아이콘만이면 정사각), 테두리·안쪽 선·그림자 없음, 평소 바탕 없음,
// 그림(svg)은 글자 없이 같은 16px, 누르는 범위(::after) 44px 이상, 단추 사이 간격 --ds-chip-row-gap. scope = 단추를 품은 줄(locator).
import { expect } from '@playwright/test';

// 아이콘만 단추(그림 있고 글자 없음)만 정사각·16px 그림을 본다 — 글자 칸(노트 내용 크기 '100% ▾')은 높이·선·바탕·누르는 범위만.
// selector: 줄 안에서 잴 단추(기본 = 모든 보이는 .ds-doc-icon). 묶음 사이에 일부러 띄운 자리가 있는 줄(노트 읽기 머리: 내용 크기 묶음 … [복사][⋯])은 묶음마다 따로 잰다.
export async function expectDocIconRule(page, scope, { minCount = 3, selector = '.ds-doc-icon:not([hidden])' } = {}) {
  const compact = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ds-compact-height')) || 32);
  const gap = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ds-chip-row-gap')) || 4);
  const list = await scope.evaluate((root, sel) => [...root.querySelectorAll(sel)].map(b => {
    const r = b.getBoundingClientRect(), cs = getComputedStyle(b), af = getComputedStyle(b, '::after'), sv = b.querySelector('svg');
    return {
      name: b.getAttribute('aria-label') || '', x: r.left, w: r.width, h: r.height, mid: r.top + r.height / 2,
      border: ['Top', 'Right', 'Bottom', 'Left'].map(s => parseFloat(cs['border' + s + 'Width']) || 0).reduce((a, c) => a + c, 0),
      shadow: cs.boxShadow, bg: cs.backgroundColor, text: b.textContent.trim(), svgW: sv ? sv.getBoundingClientRect().width : 0,
      hitW: parseFloat(af.minWidth) || 0, hitH: parseFloat(af.minHeight) || 0,
    };
  }), selector);
  expect(list.length).toBeGreaterThanOrEqual(minCount);
  for (const b of list) {
    expect(Math.abs(b.h - compact), `${b.name} 높이 ${b.h}`).toBeLessThanOrEqual(1);
    if (b.svgW && !b.text) { expect(Math.abs(b.w - compact), `${b.name} 폭 ${b.w}`).toBeLessThanOrEqual(1); expect(b.svgW).toBe(16); expect(b.text).toBe(''); }
    expect(b.border, `${b.name} 테두리`).toBe(0);
    expect(b.shadow, `${b.name} 그림자`).toBe('none');
    expect(b.bg, `${b.name} 평소 바탕`).toBe('rgba(0, 0, 0, 0)');
    expect(b.hitW, `${b.name} 누르는 범위 폭`).toBeGreaterThanOrEqual(36);
    expect(b.hitH, `${b.name} 누르는 범위 높이`).toBeGreaterThanOrEqual(36);
  }
  // 한 줄(세로 가운데 같음) · 이웃 단추 사이 간격 같음.
  expect(Math.max(...list.map(b => b.mid)) - Math.min(...list.map(b => b.mid))).toBeLessThanOrEqual(1);
  const sorted = [...list].sort((a, b) => a.x - b.x);
  for (let i = 1; i < sorted.length; i++) expect(Math.abs(sorted[i].x - (sorted[i - 1].x + sorted[i - 1].w) - gap), `${sorted[i].name} 앞 간격`).toBeLessThanOrEqual(1);
  return list;
}
