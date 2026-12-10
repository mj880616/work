import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { routeMemos } from './helpers/memo-server.mjs';

// 요청 4101: 폰 저장한 글 글 보기에서 메모 칸을 누르면 키보드가 올라왔다 바로 내려감.
// 원인(사실): 창 높이가 바뀌는 resize(폰 키보드가 올라옴)마다 글 보기 전체를 다시 그렸고, 메모 칸 요소를 새 묶음으로 옮겨 붙이면서 쓰던 칸의 초점이 빠졌다.
// 지킴: 폰 412 터치 — 메모 칸을 누른 뒤 화면 높이를 줄여도(키보드 흉내) 초점이 그대로이고 글자가 들어간다. 짧은 글·긴 글 모두.
// 폭이 바뀌어 글 보기를 다시 그려도(폴드 펼침 등) 쓰던 칸 초점·글은 그대로. 글·이름은 지어낸 것.
test.use({ hasTouch: true, isMobile: true });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const SHORT = 'e2000000-0000-4000-8000-000000004101';
const LONG = 'e2000000-0000-4000-8000-000000004102';
const shortBody = ['Your browser does not support the audio element.', '0:00', '가상 소식 첫 문단.', '가상 소식 둘째 문단.', '가상 소식 셋째 문단.'].join('\n\n');
const longBody = Array.from({ length: 40 }, (_, i) => `가상 긴 글 ${i + 1}번째 문단입니다. 문단을 여러 줄로 길게 채웁니다.`).join('\n\n');
const item = (id, title, body) => ({ id, url: `https://example.com/${id.slice(-4)}`, title, site: 'example.com', saved_at: '2026-12-10T01:00:00Z', read_at: '2026-12-10T02:00:00Z', body_state: 'ok', body_at: '2026-12-10T01:00:10Z', business_area_id: null, updated_at: '2026-12-10T01:00:10Z', news_article_id: null, outside_article_id: null, body });

async function fixture(page, id) {
  await page.setViewportSize({ width: 412, height: 860 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  const items = [item(SHORT, '가상 짧은 소식', shortBody), item(LONG, '가상 긴 글', longBody)];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_reading_items', r => {
    const q = new URL(r.request().url()).searchParams, want = (q.get('id') || '').replace(/^eq\./, '');
    if (r.request().method() !== 'GET' || q.get('select') === 'id') return r.fallback();
    if (q.get('news_article_id') || q.get('outside_article_id')) return r.fulfill({ json: [] });
    const cut = x => { const { body, ...rest } = x; return (q.get('select') || '').includes('body') ? { ...rest, body } : rest; };
    return r.fulfill({ json: (want ? items.filter(x => x.id === want) : items).map(cut) });
  });
  await routeMemos(page, { memos: [] });
  await page.evaluate(id => window.KPTUReading ? window.KPTUReading.open(id) : (window.KPTUReadingOpen = { id }, window.KPTURouter.go('reading')), id);
  await expect(page.locator('#readingView')).toBeVisible();
  const th = page.locator('#readingView [data-rd-memos]');
  await expect(th.locator('[data-cm-count]')).toHaveText('메모 0');
  return { errors, th, ta: th.locator('[data-cm-text]') };
}

for (const [name, id] of [['짧은 글', SHORT], ['긴 글', LONG]]) {
  test(`폰 412 ${name}: 메모 칸을 누르고 화면 높이가 줄어도(키보드) 초점이 그대로이고 글자가 들어간다`, async ({ page }) => {
    const { errors, ta } = await fixture(page, id);
    await ta.scrollIntoViewIfNeeded();
    await ta.tap();
    await expect(ta).toBeFocused();
    const before = await ta.evaluateHandle(x => x);
    // 키보드가 올라온 것처럼 화면 높이를 줄인다(창 resize — 폭은 그대로).
    await page.setViewportSize({ width: 412, height: 480 });
    await page.waitForTimeout(150);
    await expect(ta).toBeFocused();
    expect(await page.evaluate(([a]) => a.isConnected && document.activeElement === a, [before])).toBe(true);
    await page.keyboard.type('가상 메모');
    await expect(ta).toHaveValue('가상 메모');
    // 키보드를 내린 것처럼 다시 높이를 늘려도 쓰던 글·초점은 그대로.
    await page.setViewportSize({ width: 412, height: 860 });
    await page.waitForTimeout(150);
    await expect(ta).toBeFocused();
    await expect(ta).toHaveValue('가상 메모');
    expect(errors).toEqual([]);
  });
}

test('폰 폭이 바뀌어 글 보기를 다시 그려도 쓰던 메모 칸 초점·글·커서는 그대로', async ({ page }) => {
  const { errors, ta } = await fixture(page, SHORT);
  await ta.scrollIntoViewIfNeeded();
  await ta.tap();
  await page.keyboard.type('가상 메모 글');
  await ta.evaluate(x => x.setSelectionRange(2, 2));
  await page.setViewportSize({ width: 400, height: 860 });
  await page.waitForTimeout(150);
  await expect(ta).toBeFocused();
  await expect(ta).toHaveValue('가상 메모 글');
  await page.keyboard.type('X');
  await expect(ta).toHaveValue('가상X 메모 글');
  expect(errors).toEqual([]);
});
