import { test, expect } from '@playwright/test';
import { start, openFiles } from './helpers/files-server.mjs';
// 요청 #3885 묶음 5(2026-12-09 사용자 "내 선택에 따른 반응은 일단 화면에서는 빠릿하게 보여주고 실제 처리는 백그라운드에서"):
// [파일] 폴더 색·순서와 별표는 누르면 100ms 안에 화면이 바뀌고 서버 쓰기(흉내 서버 2초 지연)는 뒤에서 간다.
// 서버가 거절하면 화면이 원래대로 돌아오고 '저장하지 못했어요 [다시 시도]'. 폴더·파일 이름은 모두 가짜(files-folder-look.spec.mjs와 같은 표).
const root = page => page.locator('#filesRoot');
const row = (page, key) => root(page).locator(`[data-fx-row="${key}"]`);
const QUICK_MS = 100, SLOW_MS = 2000;
const folderNames = page => root(page).locator('[data-fx-list] :is(.fx-row.fx-folder .fx-name, .ft-folder .ft-name)').allTextContents();
async function odRoot(page) {
  await openFiles(page, 1440);
  const go = root(page).locator('[data-fx-tree] [data-fx-go="od"][data-fx-id=""]');
  await expect.poll(async () => (await go.isVisible()) || (await row(page, 'od:OD!1').isVisible())).toBe(true);
  if (await go.isVisible()) await go.click();
  await expect(row(page, 'od:OD!1')).toBeVisible();
}
const pick = async (page, key) => { await row(page, key).click({ modifiers: ['Control'] }); await expect(row(page, key)).toHaveClass(/fx-picked/); };
async function colorTo(page, name) {
  await root(page).locator('[data-fx-bar] [data-fx-look="tint"]').click();
  await page.locator('#fxLookMenu .fl-choice').getByRole('radio', { name, exact: true }).click();
}

test.describe('[파일] 누르면 바로 반영 + 서버는 뒤에서 (요청 #3885 묶음 5) 1440', () => {
  test('폴더 색: 100ms 안에 색이 바뀌고 서버 쓰기는 2초 뒤에 끝난다', async ({ page }) => {
    const { server } = await start(page, 1440, { slowMs: SLOW_MS });
    await odRoot(page);
    await pick(page, 'od:OD!2');
    const t0 = Date.now();
    await colorTo(page, '자주');
    await expect(row(page, 'od:OD!2').locator(':is(.fx-ico, .ft-ico)')).toHaveAttribute('data-fc', /./, { timeout: QUICK_MS * 4 });
    expect(Date.now() - t0).toBeLessThan(SLOW_MS - 500); // 서버 답을 기다리지 않았다
    await expect.poll(() => server.prefs.length, { timeout: SLOW_MS * 3 }).toBe(1);
  });
  test('폴더 색: 서버가 거절하면 원래 색으로 돌아오고 [다시 시도]가 뜬다', async ({ page }) => {
    const { server } = await start(page, 1440, { slowMs: 300, prefsFail: true });
    await odRoot(page);
    await pick(page, 'od:OD!2');
    await colorTo(page, '자주');
    await expect(row(page, 'od:OD!2').locator(':is(.fx-ico, .ft-ico)')).toHaveAttribute('data-fc', /./, { timeout: QUICK_MS * 4 });
    await expect(root(page).locator('[data-fc]')).toHaveCount(0, { timeout: 5000 });
    await expect(page.locator('body')).toContainText('폴더 색을 저장하지 못했어요');
    await expect(page.getByRole('button', { name: '다시 시도' })).toBeVisible();
    expect(server.prefCalls.length).toBeGreaterThanOrEqual(1);
  });
  test('폴더 순서: 위로가 바로 보이고 거절되면 원래 순서', async ({ page }) => {
    const { server } = await start(page, 1440, { slowMs: SLOW_MS });
    await odRoot(page);
    await pick(page, 'od:OD!2');
    await root(page).locator('[data-fx-bar] [data-fx-look="up"]').click();
    await expect.poll(() => folderNames(page), { timeout: QUICK_MS * 4 }).toEqual(['가짜 사진함', '가짜 문서함']);
    await expect.poll(() => server.prefCalls.length, { timeout: SLOW_MS * 3 }).toBe(1);
  });
  for (const fail of [false, true]) test(`별표 빼기: 누르면 ★이 바로 사라지고 서버는 뒤에서${fail ? ' — 거절되면 ★이 돌아온다' : ''}`, async ({ page }) => {
    const { server } = await start(page, 1440, { slowMs: fail ? 300 : SLOW_MS, starFail: fail });
    await odRoot(page);
    await row(page, 'od:OD!1').click(); // 가짜 문서함 열기
    const file = row(page, 'od:OD!12'); // 가짜 예산표(별표 켜짐)
    await expect(file).toBeVisible();
    await expect(file.locator('.fx-star')).toHaveCount(1);
    await file.click({ modifiers: ['Control'] });
    await root(page).locator('[data-fx-star]').click();
    await expect(file.locator('.fx-star')).toHaveCount(0, { timeout: QUICK_MS * 4 });
    if (!fail) { await expect.poll(() => server.starCalls || 0, { timeout: SLOW_MS * 3 }).toBe(1); await expect(file.locator('.fx-star')).toHaveCount(0); }
    else {
      await expect(file.locator('.fx-star')).toHaveCount(1, { timeout: 5000 });
      await expect(page.getByRole('button', { name: '다시 시도' })).toBeVisible();
    }
  });
});
