import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

// 재발 방지 점검표 RC8-03(docs/design/regression-checklist.md, 요청 #4207, R2): 지운 직후 알림의 [되돌리기]는 알림 글이 길어도
// 두 줄로 꺾이지 않는다 — 단추 높이 = 글자 한 줄, 단추가 알림 상자 안. 실제 앱 CSS·실제 알림 부품(small-notice.js), 폰 412·폴드 접힘 344·PC 1280.
// 알림 글은 가짜(짧은 글·한 줄을 넘는 긴 글·띄어쓰기 없는 긴 글).
const TEXTS = ['삭제했어요', '휴지통으로 보냈어요 · 가상 노트 제목이 아주 길어서 한 줄에 다 들어가지 않는 경우 3개', '가상긴이름가상긴이름가상긴이름가상긴이름가상긴이름가상긴이름.pdf 삭제했어요'];

for (const width of [412, 344, 1280]) test(`RC8-03 ${width}px: 긴 알림에서도 [되돌리기]가 한 줄·알림 안`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  for (const text of TEXTS) {
    const m = await page.evaluate(async t => {
      const n = await import('/app/small-notice.js');
      n.hideSmallNotices();
      n.notify(t, { undo: async () => {}, ms: 60000 });
      const box = document.getElementById('kptuNotice');
      const btn = [...box.querySelectorAll('button')].find(b => b.textContent.trim() === '되돌리기');
      if (!btn) return { btn: false };
      const r = btn.getBoundingClientRect(), b = box.getBoundingClientRect(), lh = parseFloat(getComputedStyle(btn).lineHeight) || parseFloat(getComputedStyle(btn).fontSize) * 1.5;
      const range = document.createRange(); range.selectNodeContents(btn);
      const lines = new Set([...range.getClientRects()].filter(x => x.width > 0).map(x => Math.round(x.top))).size;
      n.hideSmallNotices();
      return { btn: true, lines, inside: r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5, h: r.height, lh };
    }, text);
    expect(m.btn, `'${text}': [되돌리기] 있음`).toBe(true);
    expect(m.lines, `'${text}': [되돌리기] 글자 줄 수`).toBe(1);
    expect(m.inside, `'${text}': [되돌리기]가 알림 상자 안`).toBe(true);
  }
  expect(errors).toEqual([]);
});
