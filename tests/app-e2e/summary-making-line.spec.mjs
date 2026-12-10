import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

// V93-FT1(2026-12-09): 옛 주소 ?view=brief는 [파일] 화면이라 [자료 요약] 폴더는 노트 주소(?view=basket&pane=note&folder=)로 연다.
// SUMMARY-요약만드는중줄(사용자 결정 2026-12-04, 시안 2): '요약 만드는 중 n건' 한 줄은 노트 화면의 [자료 요약] 폴더 안 맨 위에서만 보인다.
// 다른 폴더·폴더 목록 첫 화면·자료실 화면에는 없다. 끝나면 저절로 사라진다. 폴더 옆 점 표시는 없다. 가짜 서버·합성 자료만 쓴다(openHome).

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const SUM = 'c2000000-0000-4000-8000-000000000001';
const OTHER = 'c2000000-0000-4000-8000-000000000002';
const JOB = 'd2000000-0000-4000-8000-0000000000b1';
const DOC = 'c2000000-0000-4000-8000-0000000000a1';
const folder = (id, name, sort) => ({ id, parent_id: null, name, sort_order: sort, created_at: '2026-12-03T00:00:00Z', color: null });
const LINE = '#basketView [data-summary-making]';

const noteRow = (id, title, fid) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: '가상 본문', occurred_at: '2026-12-03T00:00:00Z', created_at: '2026-12-03T00:00:00Z', updated_at: '2026-12-03T00:00:00Z', archived_at: null, ai_export_allowed: true, attachments: [], metadata: { folder_id: fid, folder: '자료 요약' } });

async function stub(page, { folders, state }) {
  await page.route(SB + '/rest/v1/app_note_folders**', r => r.request().method() === 'GET' ? r.fulfill({ json: folders }) : r.fulfill({ status: 403, json: {} }));
  await page.route(SB + '/rest/v1/app_notes**', r => r.request().method() === 'GET' ? r.fulfill({ json: state.notes || [] }) : r.fulfill({ status: 403, json: {} }));
  await page.route(SB + '/rest/v1/app_document_briefs**', async r => {
    if (state.briefDelay) await new Promise(ok => setTimeout(ok, state.briefDelay)); // 건수가 노트보다 늦게 오는 최악의 순서(밀림이 드러나는 조건)
    const u = new URL(r.request().url());
    if (u.searchParams.get('status')?.startsWith('in.')) return r.fulfill({ json: state.ended || state.idle ? [] : [{ id: JOB, document_id: DOC, status: 'running', stage: 'chunk', step_no: 1, step_total: 3, updated_at: new Date().toISOString(), lease_until: new Date(Date.now() + 60000).toISOString() }] });
    return r.fulfill({ json: state.ended ? [{ id: JOB, document_id: DOC, status: 'done', error_code: null }] : [] });
  });
}
async function open(page, width, { folders, query, idle = false }) {
  const errors = [], state = { ended: false, notes: [noteRow('c2000000-0000-4000-8000-0000000000e1', '가상 요약 노트', SUM), noteRow('c2000000-0000-4000-8000-0000000000e2', '가상 요약 노트 둘', SUM)], idle, briefDelay: 400 };
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width, height: width > 760 ? 900 : 860 });
  await openHome(page, { menuLayout: null, features: [], query, beforeLoad: () => stub(page, { folders, state }) });
  return { errors, state };
}

for (const width of [412, 1280]) {
  test(`${width}: 만드는 중 줄은 [자료 요약] 폴더 안 맨 위에만 보이고, 끝나면 사라진다`, async ({ page }) => {
    const { errors, state } = await open(page, width, { folders: [folder(SUM, '자료 요약', -1), folder(OTHER, '가상 폴더', 0)], query: `?view=basket&pane=note&folder=${SUM}` });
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
    const { errors } = await open(page, width, { folders: [folder(OTHER, '가상 폴더', 0)], query: '?view=basket&pane=note' });
    await expect(page.locator('#basketView')).toBeVisible({ timeout: 15000 });
    // 작업이 도는 동안(첫 확인이 끝난 뒤에도) 줄은 계속 숨겨져 있다.
    await page.waitForTimeout(1500);
    await expect(page.locator(LINE)).toBeHidden();
    await expect(page.locator('#libraryListCard [data-summary-making]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('1280: 만드는 중 줄은 다른 폴더로 가면 숨고, [자료 요약]으로 돌아오면 다시 보인다', async ({ page }) => {
  const { errors } = await open(page, 1280, { folders: [folder(SUM, '자료 요약', -1), folder(OTHER, '가상 폴더', 0)], query: `?view=basket&pane=note&folder=${SUM}` });
  const line = page.locator(LINE);
  await expect(line).toBeVisible({ timeout: 15000 });
  await page.locator(`#basketView [data-nx-tree] [data-nx-open="${OTHER}"]`).click();
  await expect(line).toBeHidden();
  await page.locator(`#basketView [data-nx-tree] [data-nx-open="${SUM}"]`).click();
  await expect(line).toBeVisible();
  expect(errors).toEqual([]);
});

// SM1 밀림 0(프레임 기록): 폴더를 여는 첫 그림부터 끝까지 매 프레임 첫 줄 위치를 기록해, 줄이 늦게 나타나 아래를 미는 일이 없음을 지킨다.
// probe = 첫 줄을 가리키는 선택자. 첫 줄이 처음 그려진 프레임부터 위치가 한 번도 바뀌지 않아야 한다(작업 도는 중 ↔ 없음 모두).
async function recordFrames(page, probe) {
  await page.addInitScript(sel => {
    window.__frames = [];
    const tick = () => {
      const el = document.querySelector(sel), mk = document.querySelector('#basketView [data-summary-making]');
      const vis = e => !!e && !e.hidden && e.getClientRects().length > 0;
      window.__frames.push({ y: vis(el) ? Math.round(el.getBoundingClientRect().top) : null, line: vis(mk) });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, probe);
}
const shifts = frames => {
  const shown = frames.filter(f => f.y !== null);
  return { first: shown[0], ys: [...new Set(shown.map(f => f.y))], count: shown.length };
};

for (const width of [412, 1280]) {
  test(`${width}: 만드는 중 작업이 있을 때 [자료 요약] 폴더를 열면 첫 그림부터 줄이 있고 아래가 밀리지 않는다`, async ({ page }) => {
    await recordFrames(page, '#basketView #noteRows > *');
    const { errors } = await open(page, width, { folders: [folder(SUM, '자료 요약', -1), folder(OTHER, '가상 폴더', 0)], query: `?view=basket&pane=note&folder=${SUM}` });
    await expect(page.locator(LINE)).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1200);
    const r = shifts(await page.evaluate(() => window.__frames));
    expect(r.count).toBeGreaterThan(3);
    expect(r.first.line).toBe(true);   // 노트 줄이 처음 보인 그 프레임에 줄도 이미 있다
    expect(r.ys).toHaveLength(1);       // 이후 첫 노트 줄 위치는 한 번도 바뀌지 않는다
    expect(errors).toEqual([]);
  });

  test(`${width}: 만드는 중 작업이 없으면 [자료 요약] 폴더에 줄 자리 자체가 없고 아래가 밀리지 않는다`, async ({ page }) => {
    await recordFrames(page, '#basketView #noteRows > *');
    const { errors } = await open(page, width, { folders: [folder(SUM, '자료 요약', -1), folder(OTHER, '가상 폴더', 0)], query: `?view=basket&pane=note&folder=${SUM}`, idle: true });
    await page.waitForTimeout(1500);
    const r = shifts(await page.evaluate(() => window.__frames));
    expect(r.count).toBeGreaterThan(3);
    expect(r.ys).toHaveLength(1);
    expect((await page.evaluate(() => window.__frames)).some(f => f.line)).toBe(false);
    expect(errors).toEqual([]);
  });

  test(`${width}: 폴더 목록 첫 화면에는 줄이 없고 만드는 중 작업이 있어도 폴더 줄이 밀리지 않는다`, async ({ page }) => {
    await recordFrames(page, width > 760 ? '#basketView [data-nx-tree] [data-nx-open]' : '#basketView #noteRows > *');
    const { errors } = await open(page, width, { folders: [folder(SUM, '자료 요약', -1), folder(OTHER, '가상 폴더', 0)], query: '?view=basket&pane=note' });
    await expect(page.locator('#basketView')).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1500);
    const frames = await page.evaluate(() => window.__frames);
    expect(frames.some(f => f.line)).toBe(false);
    expect(shifts(frames).ys).toHaveLength(1);
    expect(errors).toEqual([]);
  });
}
