import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { noteViewBtn } from './helpers/note-view.mjs';
// NTP-달력2(요청 #3640 ⑤, 설계 docs/design/note-properties.md 4절 나, 표준 동작 D1~D4): PC·펼친 폴드 [달력] 칸 안에 노트 제목 3줄까지('+n'),
// 제목을 다른 날 칸으로 끌어 놓으면 그 노트의 노트 날짜가 바뀐다(읽은 판 조건 저장). Esc = 취소(저장 없음), 날짜 줄이 있는 기록 노트는 끌 수 없다.
// 폰(손가락)은 칸에 수만 있다. 서버는 page.route로 흉내 낸다. 이름·날짜는 모두 지어낸 것(오늘 = openHome 고정 시각 2026-10-06).
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const TODAY = '2026-10-06', TARGET = '2026-10-09';
const at = key => `${key}T03:00:00Z`;
async function fixture(page, width) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [], patches = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  const row = (id, title, day, extra = {}) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: title + ' 본문', occurred_at: at(day), created_at: at(day), updated_at: at('2026-09-15'), archived_at: null, ai_export_allowed: true, attachments: [], metadata: {}, doc: null, tags: [], props: null, ...extra });
  const rows = [row('n1', '가 노트', TODAY), row('n2', '나 노트', TODAY), row('n3', '다 노트', TODAY), row('n4', '라 노트', TODAY), row('n5', '기록 노트', TARGET, { record_kind: 'org' })];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams, id = (q.get('id') || '').replace(/^eq\./, '');
    if (req.method() === 'PATCH') {
      const body = req.postDataJSON(), hit = rows.find(n => n.id === id);
      patches.push({ id, version: (q.get('updated_at') || '').replace(/^eq\./, ''), body });
      if (!hit || 'eq.' + hit.updated_at !== q.get('updated_at')) return r.fulfill({ json: [] });
      Object.assign(hit, structuredClone(body)); return r.fulfill({ json: [structuredClone(hit)] });
    }
    if (req.method() !== 'GET') return r.fulfill({ status: 500, json: {} });
    return r.fulfill({ json: rows.filter(n => !id || n.id === id).map(x => structuredClone(x)) });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.request().method() === 'GET' ? r.fulfill({ json: [] }) : r.fulfill({ status: 500, json: {} }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => r.fulfill({ json: [] }));
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
  await page.waitForFunction(() => window.KPTURouter?.go); await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  const tab = noteViewBtn(page, 'calendar');
  await (width >= 761 ? tab.click() : tab.tap());
  await expect(page.locator('#noteRows [data-nt-cal]')).toBeVisible();
  return { rows, patches, errors };
}
const cellOf = (page, day) => page.locator(`#noteRows [data-nt-cal-cell="${day}"]`);
async function drag(page, from, to, { esc = false } = {}) {
  const a = await from.boundingBox(), b = await to.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 12, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  return { ok: async () => { if (esc) await page.keyboard.press('Escape'); await page.mouse.up(); } };
}

test.describe('PC 1280 마우스', () => {
  test.use({ hasTouch: false });
  test('칸 안 제목 3줄 + 더 있으면 +1, 제목을 다른 날 칸에 끌어 놓으면 노트 날짜가 바뀐다(D1 조각·D2 강조)', async ({ page }) => {
    const f = await fixture(page, 1280);
    const today = cellOf(page, TODAY);
    await expect(today.locator('.nt-cal-chip')).toHaveCount(3);
    await expect(today.locator('.nt-cal-more')).toHaveText('+1');
    await expect(today.locator('.nt-cal-count')).toHaveCount(0);
    const chip = today.locator('.nt-cal-chip').first(), id = await chip.getAttribute('data-nt-cal-note');
    const d = await drag(page, chip, cellOf(page, TARGET));
    await expect(page.locator('.td-ghost')).toHaveCount(1);
    await expect(cellOf(page, TARGET)).toHaveClass(/nt-cal-drop/);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.td-ghost')).opacity)).not.toBe('1');
    await d.ok();
    await expect.poll(() => f.patches.length).toBe(1);
    expect(f.patches[0].id).toBe(id);
    expect(f.patches[0].version).toBe(at('2026-09-15'));
    expect(f.patches[0].body.occurred_at).toMatch(/^2026-10-09T/);
    await expect(cellOf(page, TARGET).locator(`[data-nt-cal-note="${id}"]`)).toHaveCount(1);
    await expect(page.locator('.td-ghost')).toHaveCount(0);
    expect(f.errors).toEqual([]);
  });
  test('끄는 중 Esc = 취소(저장 없음, 제자리)(D4) · 같은 날에 놓아도 저장 없음', async ({ page }) => {
    const f = await fixture(page, 1280);
    const today = cellOf(page, TODAY), chip = today.locator('.nt-cal-chip').first(), id = await chip.getAttribute('data-nt-cal-note');
    const d = await drag(page, chip, cellOf(page, TARGET), { esc: true }); await d.ok();
    await expect(page.locator('.td-ghost')).toHaveCount(0);
    await expect(today.locator(`[data-nt-cal-note="${id}"]`)).toHaveCount(1);
    const same = await drag(page, today.locator('.nt-cal-chip').first(), today); await same.ok();
    await page.waitForTimeout(300);
    expect(f.patches).toEqual([]);
  });
  test('기록 노트(날짜를 기록이 정함)는 끌 손잡이가 없고 끌어도 날짜가 안 바뀐다', async ({ page }) => {
    const f = await fixture(page, 1280);
    const chip = cellOf(page, TARGET).locator('[data-nt-cal-note="n5"]');
    await expect(chip).toHaveCount(1);
    await expect(chip).not.toHaveAttribute('data-nt-cal-drag', '');
    const d = await drag(page, chip, cellOf(page, '2026-10-12')); await d.ok();
    await page.waitForTimeout(300);
    expect(f.patches).toEqual([]);
  });
});
test.describe('폰 412 손가락', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('폰은 칸에 수만(제목 줄·끌기 없음)', async ({ page }) => {
    await fixture(page, 412);
    await expect(cellOf(page, TODAY).locator('.nt-cal-count')).toHaveText('4');
    await expect(page.locator('#noteRows .nt-cal-chip')).toHaveCount(0);
  });
});
