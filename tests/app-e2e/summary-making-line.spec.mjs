import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

// SUMMARY-요약만드는중줄(사용자 결정 2026-12-04, 시안 2): '요약 만드는 중 n건' 한 줄은 노트 화면의 [자료 요약] 폴더 안 맨 위에서만 보인다.
// 다른 폴더·폴더 목록 첫 화면·자료실 화면에는 없다. 끝나면 저절로 사라진다. 폴더 옆 점 표시는 없다. 가짜 서버·합성 자료만 쓴다(openHome).

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const SUM = 'c2000000-0000-4000-8000-000000000001';
const OTHER = 'c2000000-0000-4000-8000-000000000002';
const JOB = 'd2000000-0000-4000-8000-0000000000b1';
const DOC = 'c2000000-0000-4000-8000-0000000000a1';
const folder = (id, name, sort) => ({ id, parent_id: null, name, sort_order: sort, created_at: '2026-12-03T00:00:00Z', color: null });
const LINE = '#basketView [data-summary-making]';

async function stub(page, { folders, state }) {
  await page.route(SB + '/rest/v1/app_note_folders**', r => r.request().method() === 'GET' ? r.fulfill({ json: folders }) : r.fulfill({ status: 403, json: {} }));
  await page.route(SB + '/rest/v1/app_notes**', r => r.request().method() === 'GET' ? r.fulfill({ json: [] }) : r.fulfill({ status: 403, json: {} }));
  await page.route(SB + '/rest/v1/app_document_briefs**', r => {
    const u = new URL(r.request().url());
    if (u.searchParams.get('status')?.startsWith('in.')) return r.fulfill({ json: state.ended ? [] : [{ id: JOB, document_id: DOC, status: 'running', stage: 'chunk', step_no: 1, step_total: 3, updated_at: new Date().toISOString(), lease_until: new Date(Date.now() + 60000).toISOString() }] });
    return r.fulfill({ json: state.ended ? [{ id: JOB, document_id: DOC, status: 'done', error_code: null }] : [] });
  });
}
async function open(page, width, { folders, query }) {
  const errors = [], state = { ended: false };
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width, height: width > 760 ? 900 : 860 });
  await openHome(page, { menuLayout: null, features: [], query, beforeLoad: () => stub(page, { folders, state }) });
  return { errors, state };
}

for (const width of [412, 1280]) {
  test(`${width}: 만드는 중 줄은 [자료 요약] 폴더 안 맨 위에만 보이고, 끝나면 사라진다`, async ({ page }) => {
    const { errors, state } = await open(page, width, { folders: [folder(SUM, '자료 요약', -1), folder(OTHER, '가상 폴더', 0)], query: '?view=brief' });
    await expect.poll(() => page.evaluate(() => new URLSearchParams(location.search).get('folder')), { timeout: 15000 }).toBe(SUM);
    const line = page.locator(LINE);
    await expect(line).toBeVisible({ timeout: 15000 });
    await expect(line).toHaveText('요약 만드는 중 1건');
    // 맨 위: 폴더 안 노트 줄(#noteRows)보다 위에 있다.
    const [l, rows] = await Promise.all([line.boundingBox(), page.locator('#basketView #noteRows').boundingBox()]);
    if (rows) expect(l.y).toBeLessThanOrEqual(rows.y);
    // 자료실 화면에는 이 줄이 없다.
    await expect(page.locator('#libraryListCard [data-summary-making]')).toHaveCount(0);
    state.ended = true;
    await expect(line).toBeHidden({ timeout: 15000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });

  test(`${width}: [자료 요약] 폴더가 아닌 곳(폴더가 없을 때 노트 목록)에는 만드는 중 줄이 없다`, async ({ page }) => {
    const { errors } = await open(page, width, { folders: [folder(OTHER, '가상 폴더', 0)], query: '?view=brief' });
    await expect(page.locator('#basketView')).toBeVisible({ timeout: 15000 });
    // 작업이 도는 동안(첫 확인이 끝난 뒤에도) 줄은 계속 숨겨져 있다.
    await page.waitForTimeout(1500);
    await expect(page.locator(LINE)).toBeHidden();
    await expect(page.locator('#libraryListCard [data-summary-making]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('1280: 만드는 중 줄은 다른 폴더로 가면 숨고, [자료 요약]으로 돌아오면 다시 보인다', async ({ page }) => {
  const { errors } = await open(page, 1280, { folders: [folder(SUM, '자료 요약', -1), folder(OTHER, '가상 폴더', 0)], query: '?view=brief' });
  const line = page.locator(LINE);
  await expect(line).toBeVisible({ timeout: 15000 });
  await page.locator(`#basketView [data-nx-tree] [data-nx-open="${OTHER}"]`).click();
  await expect(line).toBeHidden();
  await page.locator(`#basketView [data-nx-tree] [data-nx-open="${SUM}"]`).click();
  await expect(line).toBeVisible();
  expect(errors).toEqual([]);
});
