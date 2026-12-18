import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { readFileSync } from 'node:fs';
import { pickBoard } from './helpers/note-board-list.mjs';

// S71-50 NOTE-보드배경색(사용자 2026-11-26 19:51 "보드 배경색상도 지정가능하게 해줘요"): 보드마다 바탕색.
// - PC: 보드 칸 우클릭 메뉴·빈 판 우클릭 메뉴의 [배경색]. 폰: 화면 ⋯ 메뉴의 [배경색](보드 보기일 때). 누르면 같은 메뉴 자리에 색 칸.
// - 고르면 바로 바뀌고(점 무늬는 그대로), 서버 화면 기억 note_board_bg에 저장 → 새로 불러와도(다른 기기 흉내) 그대로. '기본'은 칸을 지운다.
// - 목록 밖 색은 화면이 보내지 않는다. 서버가 거절하면 → 기본 바탕 + 한 줄 알림(NOTE-보드폴더: 보드 표 bg 칸, 목록 밖 색은 표 검사도 거절).
// - HTML 내보내기에 바탕색이 함께 나간다. 이름은 지어낸 것.
test.use({ hasTouch: true });
test.describe.configure({ timeout: 60000 });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const BID = 'bcolor01', BID2 = 'bcolor02';
const SAGE = 'rgb(233, 238, 227)', SKY = 'rgb(230, 237, 243)';

async function fixture(page, width, { bgSeed = {}, deny = false } = {}) {
  await page.setViewportSize({ width, height: 860 });
  await page.emulateMedia({ colorScheme: 'light' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // NOTE-보드폴더: 보드 바탕색은 보드 표 bg 칸(서버 흉내 rows). 마지막에 연 보드만 화면 기억(view_prefs.note_board).
  const server = await installViewPrefsServer(page, { note_view: 'board', note_boards: [{ id: BID, name: '색 보드' }, { id: BID2, name: '둘째 보드' }], note_board: BID });
  server.rows = [{ id: BID, folder_id: null, name: '색 보드', sort_order: 1024, bg: bgSeed[BID] ?? null }, { id: BID2, folder_id: null, name: '둘째 보드', sort_order: 2048, bg: bgSeed[BID2] ?? null }];
  server.boardPatches = [];
  await openHome(page);
  const row = { id: 'n1', workspace_id: 'w', kind: 'note', title: '가 노트', raw_text: '가 노트\n본문', occurred_at: '2026-10-10T01:00:00Z', created_at: '2026-10-10T01:00:00Z', updated_at: '2026-10-10T01:00:00Z', archived_at: null, ai_export_allowed: true, attachments: [], metadata: { boards: { [BID]: { x: 40, y: 40, r: 1, z: 0 }, [BID2]: { x: 40, y: 40, r: 1, z: 0 } } } };
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', r => r.fulfill({ json: r.request().method() === 'GET' ? [structuredClone(row)] : [] }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.fulfill({ json: [] }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_board_folders', r => r.fulfill({ json: [] }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_boards', async r => {
    const req = r.request(), method = req.method(), q = new URL(req.url()).searchParams;
    if (method === 'GET') return r.fulfill({ json: structuredClone(server.rows) });
    if (method === 'PATCH') {
      server.boardPatches.push(req.postDataJSON());
      if (deny) return r.fulfill({ status: 400, json: { code: '23514', message: 'new row violates check constraint' } });
      const hit = server.rows.find(b => 'eq.' + b.id === q.get('id')); Object.assign(hit, req.postDataJSON()); return r.fulfill({ json: [structuredClone(hit)] });
    }
    return r.fulfill({ status: 500, json: {} });
  });
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  await page.route(u => u.origin === SB && (u.pathname === '/rest/v1/app_note_board_texts' || u.pathname === '/rest/v1/app_note_board_links'), r => r.fulfill({ json: [] }));
  await openBoard(page);
  return { errors, server };
}
async function openBoard(page) {
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await page.locator('[data-read-bar-item="board"]:visible').click();
  await expect(page.locator('[data-note-board] [data-nb-card]')).toHaveCount(1);
}
const scroll = page => page.locator('[data-note-board] [data-nb-scroll]');
const bgColor = page => scroll(page).evaluate(el => getComputedStyle(el).backgroundColor);
const dots = page => scroll(page).evaluate(el => getComputedStyle(el).backgroundImage);
// PC: 지금 보드 칸 우클릭 → 메뉴 안 색 칸. 폰: 화면 ⋯ → 메뉴 안 색 칸.
async function pick(page, width, color) {
  const label = color === null ? '기본' : { sage: '쑥', sky: '하늘', rose: '장미' }[color];
  if (width > 760) {
    await page.locator(`[data-nbb-board="${BID}"]`).click({ button: 'right' });
    await page.locator('[data-nbb-menu] [data-nbb-bg-open]').click(); // [배경색] → 같은 자리에 색 칸
    const sw = page.locator(`[data-nbb-menu] .nbb-bg [role="radio"][aria-label="${label}"]`);
    await expect(sw).toBeVisible();
    await sw.click();
    await expect(page.locator('[data-nbb-menu]')).toBeHidden();
  } else {
    // V91-NM1: 노트 화면 머리 ⋯는 없다 — 폰 보드 보기는 판이 화면을 채워 빈 곳이 없으므로 보드 이름 칩 ⋯(같은 [배경색] 한 줄)로.
    await page.locator('[data-nbb-cur-more]').click();
    await page.locator('[data-nbb-menu] [data-nbb-bg-open]').click();
    const sw = page.locator(`[data-nbb-menu] .nbb-bg [role="radio"][aria-label="${label}"]`);
    await expect(sw).toBeVisible();
    await sw.click();
    await expect(page.locator('[data-nbb-menu]')).toBeHidden();
  }
}

for (const width of [1280, 390]) {
  test(`배경색 고르면 바로 바뀌고 다시 불러와도 그대로, '기본'으로 되돌리기 (${width})`, async ({ page }) => {
    const { errors, server } = await fixture(page, width);
    const plain = await bgColor(page), pattern = await dots(page);
    expect(pattern).toContain('radial-gradient');
    await pick(page, width, 'sage');
    await expect(scroll(page)).toHaveAttribute('data-nb-bg', 'sage');
    expect(await bgColor(page)).toBe(SAGE);
    expect(await dots(page)).toBe(pattern); // 점 무늬는 색 위에 그대로
    await expect.poll(() => server.rows[0].bg).toBe('sage');
    // 고른 색에 ✓(aria-checked) — 다시 연 메뉴에서.
    if (width > 760) {
      await page.locator(`[data-nbb-board="${BID}"]`).click({ button: 'right' });
      await page.locator('[data-nbb-menu] [data-nbb-bg-open]').click();
      await expect(page.locator('[data-nbb-menu] .nbb-bg [aria-label="쑥"]')).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('[data-nbb-menu] .nbb-bg [aria-label="기본"]')).toHaveAttribute('aria-checked', 'false');
      await page.screenshot({ path: test.info().outputPath(`board-bg-menu-${width}.png`) });
      await page.keyboard.press('Escape');
    } else {
      await page.locator('[data-nbb-cur-more]').click();
      await page.locator('[data-nbb-menu] [data-nbb-bg-open]').click();
      await expect(page.locator('[data-nbb-menu] .nbb-bg [aria-label="쑥"]')).toHaveAttribute('aria-checked', 'true');
      await page.screenshot({ path: test.info().outputPath(`board-bg-menu-${width}.png`) });
      await page.keyboard.press('Escape');
    }
    // 다른 보드는 기본 그대로.
    await pickBoard(page, '둘째 보드');
    await expect(scroll(page)).not.toHaveAttribute('data-nb-bg', /./);
    expect(await bgColor(page)).toBe(plain);
    await pickBoard(page, '색 보드');
    await expect(scroll(page)).toHaveAttribute('data-nb-bg', 'sage');
    // 새로 불러오기(다른 기기 흉내 — 바탕색은 서버 표 값만으로 그린다).
    // 마지막에 연 보드(화면 기억)는 0.4초 모았다 서버로 간다 — 보내는 중에 새로고침하면 앞 보드(둘째)가 서버에 남아 다른 보드가 열린다.
    // 모인 변경을 앱 공용 flush로 다 보낸 뒤(조건 기다림) 서버 흉내 값이 '색 보드'인 것을 보고 새로고침한다.
    await page.evaluate(() => window.KPTUViewPrefs.flush());
    await expect.poll(() => server.value?.note_board).toBe(BID);
    await page.reload();
    await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 15000 });
    await openBoard(page);
    await expect(scroll(page)).toHaveAttribute('data-nb-bg', 'sage');
    expect(await bgColor(page)).toBe(SAGE);
    await page.screenshot({ path: test.info().outputPath(`board-bg-${width}.png`) });
    // '기본'으로 되돌리기: 칸을 지운다.
    await pick(page, width, null);
    await expect(scroll(page)).not.toHaveAttribute('data-nb-bg', /./);
    expect(await bgColor(page)).toBe(plain);
    await expect.poll(() => server.rows[0].bg).toBe(null);
    expect(errors).toEqual([]);
  });
}

test('빈 판 우클릭 메뉴에서도 배경색, HTML 내보내기에 바탕색이 함께 나간다 (1280)', async ({ page }) => {
  const { errors, server } = await fixture(page, 1280);
  await page.locator('[data-note-board]').click({ button: 'right', position: { x: 600, y: 520 } });
  await page.locator('#noteDocMenu [data-nbb-bg-open]').click();
  const sw = page.locator('#noteDocMenu .nbb-bg [aria-label="하늘"]');
  await expect(sw).toBeVisible();
  await sw.click();
  await expect(scroll(page)).toHaveAttribute('data-nb-bg', 'sky');
  await expect.poll(() => server.rows[0].bg).toBe('sky');
  await page.locator(`[data-nbb-board="${BID}"]`).click({ button: 'right' });
  const dl = page.waitForEvent('download');
  await page.locator('[data-nbb-menu] [data-nbb-export="html"]').click();
  const html = readFileSync(await (await dl).path(), 'utf8');
  expect(html).toContain(`<style>html,body{margin:0;background:${SKY}}`);
  expect(html).toMatch(new RegExp(`data-nb-export="" style="[^"]*background:${SKY.replace(/[()]/g, '\\$&')}`));
  const view = await page.context().newPage();
  await view.setContent(html);
  expect(await view.locator('[data-nb-export]').evaluate(el => getComputedStyle(el).backgroundColor)).toBe(SKY);
  await view.close();
  expect(errors).toEqual([]);
});

test('목록 밖 색은 보내지 않고, 서버가 아직 모르면(적용 전) 기본 바탕 + 알림 (1280)', async ({ page }) => {
  const { errors, server } = await fixture(page, 1280, { deny: true });
  // 화면 단추를 목록 밖 값으로 바꿔 눌러도 보내지 않는다.
  await page.locator(`[data-nbb-board="${BID}"]`).click({ button: 'right' });
  await page.locator('[data-nbb-menu] [data-nbb-bg-open]').click();
  const sw = page.locator('[data-nbb-menu] .nbb-bg [aria-label="장미"]');
  await sw.evaluate(el => { el.dataset.nbbBg = 'red'; });
  const before = server.boardPatches.length;
  await sw.click();
  await expect(page.getByText('목록에 없는 색이에요.').first()).toBeVisible();
  await expect(scroll(page)).not.toHaveAttribute('data-nb-bg', /./);
  expect(server.boardPatches.length).toBe(before);
  // 적용 전 서버: 거절 → 되돌려 기본 바탕, 한 줄 알림. 보드 목록은 그대로.
  await pick(page, 1280, 'rose');
  await expect(page.getByText('저장하지 못했어요. 잠시 뒤 다시 해 주세요.').first()).toBeVisible();
  await expect(scroll(page)).not.toHaveAttribute('data-nb-bg', /./);
  expect(server.rows[0].bg).toBe(null);
  await expect(page.locator('[data-nbb-board]')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('서버에 남은 목록 밖 색·지운 보드 색은 무시한다 (390)', async ({ page }) => {
  const { errors } = await fixture(page, 390, { bgSeed: { [BID]: 'neon' } });
  await expect(scroll(page)).not.toHaveAttribute('data-nb-bg', /./);
  expect(errors).toEqual([]);
});
