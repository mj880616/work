// PCM3(2026-12-09 사용자 결정, 대안 ① "꾹 누르기 = 고르기 그대로 + 고른 뒤 아래 막대에 [메뉴] 단추"):
// 업무 자료·파일·노트·저장한 글 줄은 꾹 누르기(저장한 글은 오른쪽 밀기)가 '고르기'다. 고른 뒤 공용 고르기 막대(app/select-bar.js)의 [메뉴]가
//  · 1개면 그 줄의 우클릭 메뉴(⋯ 메뉴와 같은 항목·같은 순서)를,
//  · 여러 개면 막대의 동작(여러 개에 쓰는 것 — 기존 다중 막대 규칙, [전체 선택] 빼고)만 연다.
// 펼친 폴드(마우스 없음)의 줄 ⋯ 없음·[메뉴] = 우클릭 메뉴는 row-dots-input.spec.mjs '폴드 884'. 글·이름은 모두 가짜.
import { test, expect } from '@playwright/test';
import { SCREENS, MENUS as ROW_MENUS } from './helpers/row-menu-screens.mjs';
import { holdTouch, SEL_BAR_MENU } from './helpers/finger.mjs';
import { openHome } from './helpers/home-entry.mjs';
import { clickSheetSub } from './helpers/shell-navigation.mjs';
import { start as startFiles, openFiles, treeGo } from './helpers/files-server.mjs';

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const MENUS = `${ROW_MENUS}, #rdRowMenu`; // 저장한 글 줄 메뉴(reading.js)
const screen = name => SCREENS.find(([n]) => n === name)[1];
const menuItems = page => page.locator(MENUS).filter({ visible: true }).first().evaluate(box =>
  [...box.querySelectorAll('button')].filter(b => b.checkVisibility()).map(b => (b.querySelector('span:not(.lu-menu-key)')?.textContent ?? b.textContent).replace(/\s+/g, ' ').trim()).filter(Boolean));
const menuShown = page => expect.poll(() => page.locator(MENUS).filter({ visible: true }).count(), { message: '메뉴가 열림' }).toBeGreaterThan(0);
// 메뉴 통째(머리 글 + 항목) — 같은 항목이라도 어느 줄 메뉴인지 가린다.
const menuWhole = page => page.locator('#rowMenu').evaluate(b => b.innerText.split('\n').map(x => x.trim()).filter(Boolean));
const noMenu = page => expect(page.locator(MENUS).filter({ visible: true })).toHaveCount(0);
// 막대의 여러 개 동작 이름(보이는 단추 + ⋯로 접힌 단추, [전체 선택]·[메뉴]·✕·⋯ 빼고, 막대 차례).
const barActs = bar => bar.evaluate(b => [...b.querySelectorAll('button.kptu-sb-act')].filter(x => !x.hidden && !x.matches('.kptu-sb-close,.kptu-sb-more,.kptu-sb-menu,[role="checkbox"]'))
  .map(x => (x.querySelector('.kptu-act-tx')?.textContent || x.getAttribute('aria-label') || x.textContent).trim()));
const inView = loc => loc.evaluate(el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth; });

test.describe('업무 자료 · 폴드 884 손가락', () => {
  test.use({ hasTouch: true, isMobile: false, viewport: { width: 884, height: 900 } });
  test('꾹 눌러 하나 고름 → [메뉴] = 그 줄 메뉴, 하나 더 고르면 [메뉴] = 막대의 여러 개 동작만', async ({ page }) => {
    const s = await screen('업무 자료 폴더 · 자료 줄')(page, 884);
    const rows = page.locator(`${s.root} ${s.row}`).filter({ visible: true });
    await expect(rows).toHaveCount(2);
    await holdTouch(rows.first());
    const bar = page.locator('#librarySelectBar');
    const menuBtn = bar.locator('.kptu-sb-menu');
    await expect(menuBtn).toBeVisible();
    await expect(menuBtn).toHaveAttribute('aria-haspopup', 'true');
    await noMenu(page);
    await menuBtn.tap();
    await menuShown(page);
    const one = await menuItems(page);
    expect(one.length).toBeGreaterThan(0);
    expect(await inView(page.locator(MENUS).filter({ visible: true }).first()), '메뉴가 화면 안').toBe(true);
    await page.keyboard.press('Escape');
    await noMenu(page);
    // [전체 선택] → 2개. (꾹 누른 직후 0.6초 동안 따라오는 누름은 자료실이 삼킨다 — 사람처럼 잠깐 뒤에 누른다.)
    await page.waitForTimeout(700);
    await bar.locator('#librarySelectAll').tap();
    await expect(page.locator(`${s.root} .lu-row.lu-picked`)).toHaveCount(2);
    const acts = await barActs(bar);
    expect(acts.length).toBeGreaterThan(0);
    await menuBtn.tap();
    await expect(page.locator('#rowMenu')).toBeVisible();
    // 하위 목록을 여는 항목은 메뉴에서 '…'가 붙는다(공용 줄 메뉴 표기).
    expect((await menuItems(page)).map(x => x.replace(/…$/, '')), '여러 개 = 막대 동작만(같은 이름·같은 차례)').toEqual(acts);
    // 고르면 그 막대 단추를 누른 것과 같다 — [삭제]는 막대 [삭제]처럼 확인을 묻는다(지우지 않고 취소).
    expect(s.errors).toEqual([]);
  });
});

test.describe('업무 자료 · PC 1280 마우스', () => {
  test.use({ hasTouch: false, isMobile: false, viewport: { width: 1280, height: 900 } });
  test('Ctrl+클릭으로 고른 뒤 [메뉴] = 그 줄 우클릭 메뉴', async ({ page }) => {
    const s = await screen('업무 자료 폴더 · 자료 줄')(page, 1280);
    const row = page.locator(`${s.root} ${s.row}`).filter({ visible: true }).first();
    await row.click({ modifiers: ['ControlOrMeta'], position: { x: 12, y: 8 } });
    const menuBtn = page.locator(SEL_BAR_MENU).filter({ visible: true });
    await expect(menuBtn).toHaveCount(1);
    await menuBtn.click();
    await menuShown(page);
    const byBar = await menuItems(page);
    await page.keyboard.press('Escape');
    await noMenu(page);
    await row.click({ button: 'right', position: { x: 12, y: 8 } });
    await menuShown(page);
    expect(byBar, '[메뉴] = 우클릭 메뉴').toEqual(await menuItems(page));
    expect(s.errors).toEqual([]);
  });
});

// PCM4(검증 VF44 남은 문제 ①): 같은 폴더가 왼쪽 나무와 오른쪽 목록에 함께 보일 때 [메뉴]는 늘 고르기 막대가 속한 목록 줄의 메뉴다
// (전에는 '마지막으로 누른 쪽'이라 나무 줄을 우클릭해 본 뒤면 나무 줄 메뉴가 떴다). 목록 줄 우클릭 메뉴에도 막대와 같은 [아래로]가 있다.
test.describe('파일 · PC 1280 마우스', () => {
  test.use({ hasTouch: false, isMobile: false, viewport: { width: 1280, height: 900 } });
  test('나무·목록에 같은 폴더 — [메뉴] = 목록 줄 우클릭 메뉴([아래로] 있음), 나무 줄을 눌러 본 뒤에도 같다', async ({ page }) => {
    const { errors, server } = await startFiles(page, 1280);
    server.items.push({ source: 'od', item_id: 'OD!15', parent_id: 'OD!1', name: '가짜 2027', is_folder: true, mime: null, size_bytes: null, modified_at: '2026-10-01T01:00:00Z', hash: null, trashed: false, starred: false, library_doc_id: null });
    await openFiles(page, 1280);
    await treeGo(page, 'od', 'OD!1');
    const list = page.locator('#filesRoot [data-fx-pane-i="0"] [data-fx-list] [data-fx-row="od:OD!10"]');
    const tree = page.locator('#filesRoot [data-fx-tree] [data-fx-go="od"][data-fx-id="OD!10"]');
    await expect(list).toBeVisible();
    await expect(tree).toBeVisible();
    await list.click({ button: 'right' });
    await menuShown(page);
    const byRight = await menuItems(page), rightWhole = await menuWhole(page);
    expect(byRight, '목록 줄 우클릭 메뉴에도 막대와 같은 [아래로]').toContain('아래로');
    await page.locator('#rowMenu').getByRole('button', { name: '선택', exact: true }).click();
    const bar = page.locator('#filesRoot [data-fx-bar]');
    await expect(bar.getByRole('button', { name: /아래로/ })).toHaveCount(1);
    // 나무의 같은 폴더 줄을 우클릭해 메뉴만 보고 닫는다(고른 것은 그대로).
    await tree.click({ button: 'right' });
    await menuShown(page);
    await page.keyboard.press('Escape');
    await noMenu(page);
    const menuBtn = bar.locator('.kptu-sb-menu');
    await menuBtn.click();
    await menuShown(page);
    // 항목 이름만으로는 나무 줄 메뉴와 같을 수 있어, 머리 글(목록 줄 메뉴는 이름 머리가 있다)까지 통째로 비교한다.
    expect(await menuWhole(page), '[메뉴] = 목록 줄 우클릭 메뉴(나무 줄 메뉴가 아님)').toEqual(rightWhole);
    // [아래로]는 막대 [아래로]와 같은 일 — 순서를 서버에 한 번 저장한다.
    await page.locator('#rowMenu').getByRole('button', { name: '아래로' }).click();
    await expect.poll(() => server.prefCalls.length).toBe(1);
    expect(errors).toEqual([]);
  });
});

test.describe('노트 · 폰 412 손가락', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 412, height: 900 } });
  test('폴더 줄을 꾹 눌러 고른 뒤 [메뉴] = 그 줄 ⋯ 메뉴', async ({ page }) => {
    const s = await screen('노트')(page, 412);
    const row = page.locator('#basketView .ft-row[data-nx-folder]').filter({ visible: true }).first();
    await expect(row).toBeVisible();
    await row.locator('[data-nx-folder-more]').tap();
    await menuShown(page);
    const byDots = await menuItems(page);
    await page.keyboard.press('Escape');
    await noMenu(page);
    await holdTouch(row);
    const menuBtn = page.locator('#basketView [data-nx-select-bar] .kptu-sb-menu');
    await expect(menuBtn).toBeVisible();
    await menuBtn.tap();
    await menuShown(page);
    expect(await menuItems(page), '[메뉴] = ⋯ 메뉴').toEqual(byDots);
    expect(s.errors).toEqual([]);
  });
});

// ---------- 저장한 글(오른쪽 밀기 = 고르기) ----------
const RA = 'a6810000-0000-4000-8000-000000000001', RB = 'a6810000-0000-4000-8000-000000000002';
async function openReading(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  const row = (id, title) => ({ id, url: `https://example.com/${id.slice(-1)}`, title, site: 'example.com', saved_at: `2026-11-2${id.slice(-1)}T01:00:00Z`, read_at: null, body_state: 'ok', body_at: '2026-11-21T01:00:00Z' });
  const rows = [row(RA, '가짜 기사 하나'), row(RB, '가짜 칼럼 둘')];
  await page.route(SB + '/**', route => {
    const u = new URL(route.request().url());
    if (u.pathname !== '/rest/v1/app_reading_items') return route.fallback();
    if (route.request().method() !== 'GET') return route.fulfill({ status: 500, json: {} });
    const id = (u.searchParams.get('id') || '').replace(/^eq\./, '');
    return route.fulfill({ json: id ? rows.filter(x => x.id === id) : rows });
  });
  await page.locator('#mobileMenuTab').click();
  await clickSheetSub(page, 'reading');
  const list = page.locator('#readingView [data-rd-list]');
  await list.locator('.rd-switch [data-filter-value="all"]').click();
  await expect(list.locator('.rd-row[data-rd-open]')).toHaveCount(2);
  return { errors, list };
}
// 손가락 오른쪽 밀기 → [선택] 칸 누르기 = 그 줄 고름(row-swipe-more.spec.mjs와 같은 손동작).
async function swipePick(page, row) {
  await expect(async () => {
    await row.evaluate(el => {
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const fire = (type, cx) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: cx, clientY: y }));
      fire('pointerdown', x); for (let i = 1; i <= 10; i++) fire('pointermove', x + 32 * i); fire('pointerup', x + 320);
    });
    await page.locator('[data-row-swipe-key="select"]').first().click({ timeout: 2000 });
    await expect(page.locator('#readingView .row-swipe-pickbar')).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
}

test.describe('저장한 글 · 폰 412 손가락', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 412, height: 900 } });
  test('밀어 고른 뒤 [메뉴] = 그 줄 ⋯ 메뉴, 두 개면 막대 동작([삭제])만', async ({ page }) => {
    const { errors, list } = await openReading(page);
    const ra = list.locator(`.rd-row[data-rd-open="${RA}"]`), rb = list.locator(`.rd-row[data-rd-open="${RB}"]`);
    await ra.locator('[data-rd-more]').click();
    await menuShown(page);
    const byDots = await menuItems(page);
    await page.keyboard.press('Escape');
    await noMenu(page);
    await swipePick(page, ra);
    const bar = page.locator('#readingView .row-swipe-pickbar');
    const menuBtn = bar.locator('.kptu-sb-menu');
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();
    await menuShown(page);
    expect(await menuItems(page), '[메뉴] = ⋯ 메뉴').toEqual(byDots);
    await page.mouse.click(5, 450); // 바깥 누름 = 메뉴만 닫기(C8)
    await noMenu(page);
    await expect(bar).toBeVisible();
    await rb.click();
    await expect(bar.locator('.row-swipe-pick-count')).toContainText('2');
    await menuBtn.click();
    await expect(page.locator('#rowMenu')).toBeVisible();
    expect(await menuItems(page)).toEqual(await barActs(bar));
    expect(await menuItems(page)).toEqual(['삭제']);
    expect(errors).toEqual([]);
  });
});
