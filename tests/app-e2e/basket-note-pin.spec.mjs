import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { closeNote } from './helpers/note-close.mjs';

// UI-노트고정: [고정] in a note's ⋯ puts it on top of the note list (most recently pinned first); [고정 풀기] returns it to
// last-change order. Stored in the existing metadata jsonb (metadata.pinned_at) by an owner-RLS PATCH of metadata only;
// the note's "고친 날" (updated_at) and its text are not changed. Phone 390 and PC 1280, touch and keyboard.
test.use({ hasTouch: true });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
async function fixture(page, width, {slow = 0} = {}) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [], writes = [], gate = { fail: false };
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await openHome(page);
  const row = (id, title, updated_at, metadata = {}) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: title + ' 본문', occurred_at: updated_at, created_at: updated_at, updated_at, archived_at: null, ai_export_allowed: true, attachments: [], metadata });
  const rows = [row('n-new', '최근 노트', '2026-10-16T01:00:00Z'), row('n-mid', '중간 노트', '2026-10-10T01:00:00Z', { tasks: [] }), row('n-old', '오래된 노트', '2026-10-01T01:00:00Z')];
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams;
    const pick = x => (!q.get('kind') || 'eq.' + x.kind === q.get('kind')) && (!q.get('id') || 'eq.' + x.id === q.get('id'))
      && (!q.get('updated_at') || 'eq.' + x.updated_at === q.get('updated_at'))
      && (!q.has('metadata->>pinned_at') || (q.get('metadata->>pinned_at') === 'is.null' ? x.metadata.pinned_at == null : 'eq.' + x.metadata.pinned_at === q.get('metadata->>pinned_at')));
    if (req.method() === 'GET') { if (q.get('metadata')) return r.fulfill({ json: [] }); return r.fulfill({ json: rows.filter(pick).slice(Number(q.get('offset') || 0)) }); }
    if (req.method() === 'PATCH') { if (slow) await new Promise(res => setTimeout(res, slow)); if (gate.fail) return r.fulfill({ status: 403, json: { message: 'denied' } }); const body = req.postDataJSON(); writes.push({ query: Object.fromEntries(q), body }); const hit = rows.filter(pick); hit.forEach(x => Object.assign(x, body)); return r.fulfill({ json: hit }); }
    return r.fulfill({ status: 500, json: {} });
  });
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page,'note');
  await expect(page.locator('[data-note-row]')).toHaveCount(3);
  return { rows, writes, errors, gate };
}
const order = page => page.locator('[data-note-row] .basket-title-text').allTextContents();
const press = async (page, l, width) => { await expect(l).toBeVisible(); if (width < 761) await l.tap(); else await l.click(); };

for (const width of [390, 1280]) test(`pin a note to the top of the list and unpin it ${width}`, async ({ page }, info) => {
  const f = await fixture(page, width);
  expect(await order(page)).toEqual(['최근 노트', '중간 노트', '오래된 노트']);
  // Pin the oldest note from its ⋯ menu.
  await press(page, page.locator('[data-note-row="n-old"]'), width);
  await press(page, page.locator('[data-note-more]'), width);
  const pin = page.locator('#noteDocMenu [data-note-pin]');
  await expect(pin).toHaveText('고정');
  await press(page, pin, width);
  await expect(page.locator('#toast')).toHaveText('노트를 맨 위에 고정했어요.');
  await expect.poll(() => f.writes.length).toBe(1); // UI-바로반영(이슈 3885): 화면이 먼저, 서버 쓰기는 뒤에서
  expect(Object.keys(f.writes[0].body)).toEqual(['metadata']);
  expect(f.writes[0].query).toMatchObject({ id: 'eq.n-old', kind: 'eq.note', updated_at: 'eq.2026-10-01T01:00:00Z', 'metadata->>pinned_at': 'is.null' });
  expect(Date.parse(f.writes[0].body.metadata.pinned_at)).toBeGreaterThan(0);
  expect(f.rows.find(r => r.id === 'n-old').updated_at).toBe('2026-10-01T01:00:00Z');
  await closeNote(page);
  expect(await order(page)).toEqual(['오래된 노트', '최근 노트', '중간 노트']);
  await expect(page.locator('[data-note-row="n-old"] [data-note-pinned]')).toBeVisible();
  await expect(page.locator('[data-note-row="n-old"]')).toContainText('10.01'); // NOTE-탐색기 ②: one-line date (MM.DD)
  await page.screenshot({ path: info.outputPath(`note-pin-${width}.png`) });
  // Pin a second note by keyboard: the most recently pinned goes on top; other metadata keys stay.
  await page.locator('[data-note-row="n-mid"]').focus(); await page.keyboard.press('Enter');
  await page.locator('[data-note-more]').focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#noteDocMenu [data-note-pin]')).toBeVisible();
  await page.locator('#noteDocMenu [data-note-pin]').focus(); await page.keyboard.press('Enter');
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes[1].body.metadata).toMatchObject({ tasks: [] });
  // STAB-노트핀시험: 이 안내는 첫 고정 때 뜬 것과 글이 같아 저장 끝 신호가 못 된다(서버 답 전에도 이미 같은 글).
  // 저장하는 동안 앱은 열린 노트의 단추를 잠그고 Esc 닫기를 받지 않으므로, 잠금이 풀린 것(⋯ 다시 눌림)을 끝 신호로 본다.
  await expect(page.locator('[data-note-detail] [data-note-more]')).toBeEnabled();
  await expect(page.locator('#toast')).toHaveText('노트를 맨 위에 고정했어요.');
  await closeNote(page);
  await expect(page.locator('[data-note-detail]')).toBeHidden();
  expect(await order(page)).toEqual(['중간 노트', '오래된 노트', '최근 노트']);
  // Unpin: back to last-change order, the pin key removed.
  await press(page, page.locator('[data-note-row="n-old"]'), width);
  await press(page, page.locator('[data-note-more]'), width);
  await expect(page.locator('#noteDocMenu [data-note-pin]')).toHaveText('고정 풀기');
  await press(page, page.locator('#noteDocMenu [data-note-pin]'), width);
  await expect(page.locator('#toast')).toHaveText('고정을 풀었어요.');
  await expect.poll(() => f.writes.length).toBe(3);
  expect(f.writes[2].body.metadata).toEqual({});
  await closeNote(page);
  expect(await order(page)).toEqual(['중간 노트', '최근 노트', '오래된 노트']);
  await expect(page.locator('[data-note-row="n-old"] [data-note-pinned]')).toHaveCount(0);
  expect(f.errors).toEqual([]);
});

test('a note changed elsewhere is not overwritten by pinning', async ({ page }) => {
  const f = await fixture(page, 390);
  await page.locator('[data-note-row="n-new"]').tap();
  // Another device edits the note after this screen read it, before the pin's own read: the guarded PATCH must match the fresh row.
  f.rows.find(r => r.id === 'n-new').updated_at = '2026-10-17T01:00:00Z';
  await page.locator('[data-note-more]').tap(); await page.locator('#noteDocMenu [data-note-pin]').tap();
  await expect(page.locator('#toast')).toHaveText('노트를 맨 위에 고정했어요.');
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].query.updated_at).toBe('eq.2026-10-17T01:00:00Z');
  expect(f.errors).toEqual([]);
});

// UI-바로반영(요청 이슈 3885): 고정은 서버(2초 늦음)를 기다리지 않고 바로 맨 위로, 서버가 거절하면 제자리로 + '고정하지 못했어요 [다시 시도]'.
for (const width of [412, 1280]) test(`바로 반영 ${width}: 고정은 곧바로 맨 위, 서버 거절이면 제자리·다시 시도`, async ({ page }) => {
  test.setTimeout(90000);
  const f = await fixture(page, width, { slow: 2000 });
  await press(page, page.locator('[data-note-row="n-old"]'), width);
  await press(page, page.locator('[data-note-more]'), width);
  await press(page, page.locator('#noteDocMenu [data-note-pin]'), width);
  await expect(page.locator('#toast')).toHaveText('노트를 맨 위에 고정했어요.', { timeout: 1000 });
  await closeNote(page);
  expect(await order(page)).toEqual(['오래된 노트', '최근 노트', '중간 노트']); // 서버(2초) 전에 이미 맨 위
  expect(f.writes).toEqual([]);
  await expect.poll(() => f.writes.length, { timeout: 8000 }).toBe(1);
  // 서버가 거절: 제자리로, 공용 알림 [다시 시도].
  f.gate.fail = true;
  await press(page, page.locator('[data-note-row="n-mid"]'), width);
  await press(page, page.locator('[data-note-more]'), width);
  await press(page, page.locator('#noteDocMenu [data-note-pin]'), width);
  await closeNote(page);
  expect(await order(page)).toEqual(['중간 노트', '오래된 노트', '최근 노트']);
  await expect(page.locator('#kptuNotice:not([hidden]) .kptu-notice-text')).toHaveText('고정하지 못했어요', { timeout: 8000 });
  await expect.poll(() => order(page)).toEqual(['오래된 노트', '최근 노트', '중간 노트']);
  f.gate.fail = false;
  await page.locator('#kptuNotice .kptu-notice-action', { hasText: '다시 시도' }).click();
  await expect.poll(() => order(page), { timeout: 1000 }).toEqual(['중간 노트', '오래된 노트', '최근 노트']);
  await expect.poll(() => f.writes.length, { timeout: 8000 }).toBe(2);
  expect(f.errors.filter(e => !/Failed to load resource/.test(e))).toEqual([]); // 거절(403) 응답 줄은 브라우저가 남긴다
});
