import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { wardrobeServer, closet, folder, note, U, P, GRAY, NAVY, SVG, SHEET_ID, artPng } from './helpers/wardrobe-server.mjs';

// 옷장 코디(요청 #4756, 설계 docs/design/wardrobe-outfit.md): [옷 | 코디], 입은 모양 판·층 칩·자리 맞추기, [오늘 입음], 시트 '코디' 탭. 가짜 서버·가짜 옷·가짜 그림만. 시계 2026-10-06 10:00 KST.
const SIZES = [['폰 412', 412, 860, true], ['PC 1280', 1280, 900, false]], TODAY = '2026-10-06';
const [KNIT, SHIRT, PANTS, COAT, SHOES, JEANS] = [101, 102, 103, 106, 107, 108].map(U), [LOOK, LOOK2] = [U(201), U(202)];
const art = n => `artFile${String(n).padStart(20, 'A')}`;
// 같은 100칸 틀인데 코트는 작게, 니트는 크게 그려진 그림.
const PICTURES = { [art(1)]: artPng([[10, 10, 80, 70, [140, 140, 146]]]), [art(2)]: artPng([[25, 20, 18, 60, [200, 180, 140]], [57, 20, 18, 60, [200, 180, 140]]]), [art(3)]: artPng([[32, 6, 36, 88, [45, 60, 92]]]) };
const cloth = (id, title, f, meta = {}, extra = {}) => note(id, title, U(f), { metadata: { folder_id: U(f), wardrobe: meta }, ...extra });
const sheetMark = (code, n) => ({ sheet: { code, last: {}, ...(n ? { pic: art(n) } : {}) } });
const FOLDERS = () => [...closet(), folder(6, '겉옷', U(1)), folder(7, '신발', U(1))];
const CLOTHES = () => [cloth(KNIT, '가상 회색 니트', 2, sheetMark('K-01', 1)), cloth(SHIRT, '가상 셔츠', 2, { ...sheetMark('K-02'), svg: SVG }), cloth(PANTS, '가상 바지', 3, sheetMark('P-01', 3)), cloth(COAT, '가상 코트', 6, sheetMark('J-01', 2)),
  cloth(SHOES, '가상 운동화', 7, {}, { props: { [P.color.id]: GRAY } }), cloth(JEANS, '가상 청바지', 3, {}, { props: { [P.color.id]: NAVY } })];
const line = (id, layer, extra = {}) => ({ note_id: id, layer, order: 0, dx: 0, dy: 0, hidden: false, tuck: false, ...extra });
const FULL = [line(PANTS, 'bottom'), line(SHIRT, 'top_in'), line(KNIT, 'top_out'), line(COAT, 'outer'), line(SHOES, 'shoes')];
const look = (id, title, outfit, extra = {}) => note(id, title, U(4), { ...extra, metadata: { folder_id: U(4), wardrobe: { outfit, ...(extra.wardrobe || {}) } } });
const view = page => page.locator('#wardrobeView'), detail = page => view(page).locator('[data-lw-detail]'), cards = page => view(page).locator('[data-lw-card]');
const stage = page => detail(page).locator('.lo-stage'), layers = page => stage(page).locator('.lo-g'), chips = page => detail(page).locator('[data-lo-layer]'), chip = (page, id) => detail(page).locator(`[data-lo-layer="${id}"]`);
const notice = page => page.locator('.kptu-notice-text'), over = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const order = page => layers(page).evaluateAll(els => els.map(e => e.dataset.loG)), worn = (srv, id) => srv.row(id).metadata.wardrobe?.worn || [], saved = (srv, id = LOOK) => srv.row(id).metadata.wardrobe.outfit;
async function open(page, width, height, server = {}, { tab = 'outfit', dark = false } = {}) {
  if (dark) await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width, height }); const errors = []; page.on('pageerror', e => errors.push(e.message));
  const srv = wardrobeServer(page, { folders: FOLDERS(), notes: [...CLOTHES(), look(LOOK, '가을 출근', FULL)], pictures: PICTURES, ...server }); await openHome(page, { menuLayout: null, query: '?view=wardrobe', beforeLoad: srv.install });
  await expect(view(page).locator('[data-lw-new]')).toBeVisible(); if (tab === 'outfit') { await view(page).locator('[data-lw-tab="outfit"]').click(); await expect(view(page).locator('[data-lo-new]')).toBeVisible(); }
  return { ...srv, errors };
}
const openLook = async (page, id = LOOK) => { await view(page).locator(`[data-lw-open="${id}"]`).click(); await expect(stage(page)).toHaveAttribute('data-state', 'ready'); };
// 손가락 꾹 누르기(CDP 터치). 마우스 기기는 우클릭.
const hold = async (page, el) => { await el.scrollIntoViewIfNeeded(); const b = await el.boundingBox(), cdp = await page.context().newCDPSession(page); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + Math.min(20, b.width / 2), y: b.y + b.height / 2 }] }); await page.waitForTimeout(650); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
const menuOf = async (page, id, name) => { if (page.viewportSize().width < 761) await hold(page, chip(page, id)); else await chip(page, id).click({ button: 'right' }); await page.locator('#rowMenu').getByText(name, { exact: true }).click(); };
const box = (page, id) => stage(page).locator(`.lo-g[data-lo-g="${id}"] > i`).evaluate(el => { const on = el.style.display; el.style.display = 'block'; const r = el.getBoundingClientRect(); el.style.display = on; return { x: r.x, y: r.y, w: r.width, h: r.height }; });

for (const [label, width, height, touch] of SIZES) test.describe(label, () => {
  test.use({ hasTouch: touch });

  test('새 코디: 종류마다 골라 미리 보고 저장 → 노트 하나, 다시 열어도 같은 모양, 이름 안 쓰면 저절로', async ({ page }) => {
    const srv = await open(page, width, height, { folders: FOLDERS().filter(f => f.name !== '코디'), notes: CLOTHES() }), { s, errors } = srv;
    await expect(view(page)).toContainText('아직 코디가 없어요'); await view(page).locator('[data-lo-new]').click();
    const panel = page.locator('#lifeOutfitSheet'), save = panel.locator('[data-lc-save]'), kind = name => panel.locator('[data-lc-kind]').filter({ hasText: name }), tap = id => panel.locator(`[data-lc-pick="${id}"]`).click();
    await expect(save).toBeDisabled(); await expect(panel.locator('[data-lc-pick]')).toHaveCount(2); const before = await panel.boundingBox(); // 하의부터
    await tap(JEANS); await tap(PANTS); await expect(kind('하의')).toHaveText('하의 1'); await kind('상의').click(); await tap(SHIRT); await tap(KNIT); await kind('겉옷').click(); await tap(COAT);
    await expect(panel.locator('.lo-stage')).toHaveAttribute('data-state', 'ready'); await expect(panel.locator('.lo-g')).toHaveCount(4);
    const after = await panel.boundingBox(); expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1); expect(await over(page)).toBeLessThanOrEqual(0);
    if (touch) expect(after.y + after.height).toBeLessThanOrEqual((await page.locator('.kptu-mobile-tabs, .mobile-tabs, [data-mobile-tabs]').first().boundingBox().catch(() => null))?.y ?? height);
    s.fail.add('create'); await save.click(); await expect(panel.locator('[data-lc-say]')).toHaveText('저장하지 못했어요. 다시 눌러 주세요.'); await expect(panel.locator('.lo-g')).toHaveCount(4);
    await save.click(); await expect(panel).toHaveCount(0); await expect(detail(page).locator('[data-lw-title]')).toHaveValue('코디 1');
    const folders = s.folders.filter(f => f.name === '코디'); expect(folders.length).toBe(1); const made = s.notes.find(n => n.title === '코디 1'); expect(made.metadata.folder_id).toBe(folders[0].id);
    expect(made.metadata.wardrobe).toEqual({ outfit: FULL.slice(0, 4) }); expect(await order(page)).toEqual([PANTS, SHIRT, KNIT, COAT]);
    await page.goBack(); await expect(detail(page)).toBeHidden(); await expect(cards(page)).toHaveCount(1); await expect(cards(page).locator('.lo-g')).toHaveCount(4);
    await page.reload(); await expect(cards(page).locator('.lo-stage')).toHaveAttribute('data-state', 'ready'); await openLook(page, made.id); expect(await order(page)).toEqual([PANTS, SHIRT, KNIT, COAT]); expect(errors).toEqual([]);
  });

  test('코디 판: 빼 보기·입는 순서·넣어 입기·바꾸기·빼기가 서버에 남고, 그림 크기가 달라도 목선이 맞음', async ({ page }) => {
    const srv = await open(page, width, height), { errors } = srv; await openLook(page); await expect(layers(page)).toHaveCount(5);
    const [knit, coat, pants] = [await box(page, KNIT), await box(page, COAT), await box(page, PANTS)]; expect(Math.abs(knit.y - coat.y)).toBeLessThan(4); expect(coat.h).toBeGreaterThan(knit.h); expect(pants.y).toBeGreaterThan(knit.y + 40);
    expect(await chips(page).evaluateAll(els => els.map(e => e.getAttribute('aria-label')))).toEqual(['겉옷 가상 코트', '바깥 상의 가상 회색 니트', '안쪽 상의 가상 셔츠', '하의 가상 바지', '신발 가상 운동화']);
    const top = await detail(page).locator('[data-lw-title]').boundingBox();
    await chip(page, COAT).click(); await expect(layers(page)).toHaveCount(4); await expect(chip(page, COAT)).toHaveAttribute('aria-pressed', 'false'); await expect.poll(() => saved(srv).find(r => r.note_id === COAT).hidden).toBe(true);
    await detail(page).locator('[data-lo-swap]').click(); expect(await order(page)).toEqual([PANTS, KNIT, SHIRT, SHOES]); await expect.poll(() => saved(srv).find(r => r.note_id === KNIT).layer).toBe('top_in');
    await detail(page).locator('[data-lo-tuck]').click(); expect(await order(page)).toEqual([KNIT, PANTS, SHIRT, SHOES]); await expect.poll(() => saved(srv).find(r => r.note_id === PANTS).tuck).toBe(true);
    expect((await detail(page).locator('[data-lw-title]').boundingBox()).y).toBeCloseTo(top.y, 0);
    await menuOf(page, PANTS, '바꾸기'); const panel = page.locator('#lifeOutfitSheet'); await expect(panel.locator('[data-lc-pick]')).toHaveCount(2); await expect(panel.locator(`[data-lc-pick="${PANTS}"]`)).toBeDisabled(); await panel.locator(`[data-lc-pick="${JEANS}"]`).click();
    await expect(panel).toHaveCount(0); await expect(notice(page)).toContainText('바꿨어요 · 가상 청바지'); await expect.poll(() => saved(srv).find(r => r.layer === 'bottom')).toMatchObject({ note_id: JEANS, tuck: true });
    await menuOf(page, SHOES, '빼기'); await expect(chip(page, SHOES)).toHaveCount(0); await page.locator('.kptu-notice').getByRole('button', { name: '되돌리기' }).click(); await expect(chip(page, SHOES)).toHaveCount(1); await expect.poll(() => saved(srv).length).toBe(5);
    await detail(page).locator('[data-lo-add]').click(); await expect(panel.locator('[data-lc-kind]')).toHaveCount(4); await page.keyboard.press('Escape'); await expect(panel).toHaveCount(0);
    expect(await over(page)).toBeLessThanOrEqual(0); await page.reload(); await expect(stage(page)).toHaveAttribute('data-state', 'ready'); expect(await order(page)).toEqual([KNIT, JEANS, SHIRT, SHOES]); expect(errors).toEqual([]);
  });

  test('자리 맞추기: 끌어 옮기고 크기를 바꾸면 그 옷 하나에 저장되어 다른 코디에서도 같고, [처음대로]·되돌리기', async ({ page }) => {
    const srv = await open(page, width, height, { notes: [...CLOTHES(), look(LOOK, '가을 출근', FULL), look(LOOK2, '겨울 주말', [line(JEANS, 'bottom'), line(COAT, 'outer')])] }), { errors, s } = srv; await openLook(page);
    const title = await detail(page).locator('[data-lw-title]').boundingBox(), from = await box(page, COAT), at = { x: from.x + from.w * .15, y: from.y + from.h * .4 };
    if (touch) { await page.touchscreen.tap(at.x, at.y); await expect(detail(page).locator('.lo-tune')).toContainText('가상 코트'); }
    await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x + 12, at.y + 6, { steps: 3 }); await page.mouse.move(at.x + 24, at.y + 12, { steps: 3 }); await page.mouse.up();
    await expect(detail(page).locator('.lo-tune')).toContainText('가상 코트'); expect((await detail(page).locator('[data-lw-title]').boundingBox()).y).toBeCloseTo(title.y, 0);
    await expect.poll(async () => Math.round((await box(page, COAT)).x - from.x)).toBeGreaterThan(20); await expect.poll(() => srv.row(COAT).metadata.wardrobe.place?.k).toBe(1);
    await detail(page).locator('[data-lo-size="1"]').click(); await detail(page).locator('[data-lo-size="1"]').click(); await expect.poll(() => srv.row(COAT).metadata.wardrobe.place.k).toBe(1.1);
    const place = srv.row(COAT).metadata.wardrobe.place; expect(place.x).toBeGreaterThan(5); expect(place.y).toBeGreaterThan(2); expect(srv.row(COAT).metadata.wardrobe.sheet.code).toBe('J-01'); expect(s.writes.every(w => w.id === COAT)).toBe(true);
    const moved = await box(page, COAT); await detail(page).locator('[data-lo-done]').click(); await expect(chips(page)).toHaveCount(5); await page.goBack(); await openLook(page, LOOK2); const other = await box(page, COAT); expect(Math.abs(other.x - moved.x)).toBeLessThan(2); expect(Math.abs(other.w - moved.w)).toBeLessThan(2);
    await menuOf(page, COAT, '자리 맞추기'); await detail(page).locator('[data-lo-first]').click(); await expect.poll(() => srv.row(COAT).metadata.wardrobe.place).toBeUndefined();
    await page.locator('.kptu-notice').getByRole('button', { name: '되돌리기' }).click(); await expect.poll(() => srv.row(COAT).metadata.wardrobe.place).toEqual(place); await page.keyboard.press('Escape'); await expect(detail(page).locator('.lo-tune')).toHaveCount(0); expect(errors).toEqual([]);
  });

  test('[오늘 입음]: 코디와 입은 옷에 같은 날, 빼면 코디가 적은 것만 빠지고 옷에 따로 적은 날은 남음', async ({ page }) => {
    const notes = [...CLOTHES().map(n => n.id === KNIT ? { ...n, metadata: { ...n.metadata, wardrobe: { ...n.metadata.wardrobe, worn: [TODAY, '2026-10-01'] } } } : n), look(LOOK, '가을 출근', FULL.map(r => r.note_id === COAT ? { ...r, hidden: true } : r))];
    const srv = await open(page, width, height, { notes }), { errors } = srv; await expect(cards(page).locator('.lo-meta')).toHaveText('아직 안 입음'); await openLook(page); const wear = detail(page).locator('[data-lw-wear]');
    await wear.click(); await expect(wear).toHaveAttribute('aria-pressed', 'true'); await expect(notice(page)).toContainText('오늘 입음 · 가을 출근 · 옷 4벌');
    for (const id of [LOOK, KNIT, SHIRT, PANTS, SHOES]) await expect.poll(() => worn(srv, id)[0]).toBe(TODAY); expect(worn(srv, COAT)).toEqual([]); expect(saved(srv).length).toBe(5);
    await wear.click(); await expect(wear).toHaveAttribute('aria-pressed', 'false'); for (const id of [LOOK, SHIRT, PANTS, SHOES]) await expect.poll(() => worn(srv, id)).toEqual([]); expect(worn(srv, KNIT)).toEqual([TODAY, '2026-10-01']);
    // 달력에서 지난 날 → 그사이 옷을 빼도, 빼면 적어 둔 옷에서 모두 빠진다
    await detail(page).locator('[data-lw-day="2026-10-05"]').click(); await expect.poll(() => worn(srv, SHOES)).toEqual(['2026-10-05']); await menuOf(page, SHOES, '빼기'); await expect.poll(() => saved(srv).length).toBe(4);
    await detail(page).locator('[data-lw-day-off="2026-10-05"]').click(); await expect.poll(() => worn(srv, SHOES)).toEqual([]); await expect.poll(() => worn(srv, LOOK)).toEqual([]);
    expect(srv.row(SHOES).metadata.wardrobe?.worn_by).toBeUndefined(); expect(errors).toEqual([]);
  });

  test('뒤로가기: 코디 → [옷 열기] → 뒤로 = 코디 → 뒤로 = 코디 목록, 삭제한 옷은 빈 옷으로 남음', async ({ page }) => {
    const { s, errors } = await open(page, width, height); await openLook(page); await menuOf(page, PANTS, '옷 열기'); await expect(detail(page).locator('[data-lw-title]')).toHaveValue('가상 바지'); await expect(detail(page).locator('.lo-board')).toHaveCount(0);
    await page.goBack(); await expect(detail(page).locator('[data-lw-title]')).toHaveValue('가을 출근'); await menuOf(page, PANTS, '옷 열기'); await detail(page).locator('[data-lw-back]').click(); await expect(detail(page).locator('[data-lw-title]')).toHaveValue('가을 출근');
    await menuOf(page, PANTS, '옷 열기'); await detail(page).locator('[data-lw-more]').click(); await page.locator('#rowMenu').getByText('삭제', { exact: true }).click(); await expect(detail(page).locator('[data-lw-title]')).toHaveValue('가을 출근');
    await expect(chip(page, PANTS)).toContainText('빈 옷'); await expect(layers(page)).toHaveCount(4); await expect.poll(() => s.trash.map(n => n.id)).toEqual([PANTS]);
    await page.goBack(); await expect(detail(page)).toBeHidden(); await expect(view(page).locator('[data-lw-tab="outfit"]')).toHaveAttribute('aria-pressed', 'true'); await expect(cards(page)).toHaveCount(1); expect(await page.evaluate(() => window.KPTURouter.current)).toBe('wardrobe');
    await view(page).locator('[data-lw-tab="cloth"]').click(); await expect(cards(page)).toHaveCount(5); expect(errors).toEqual([]);
  });

  const HEAD = ['이름', '계절', '겉옷', '바깥 상의', '안쪽 상의', '하의', '신발', '소품', '이유'], CODE = ['코드', '제품명'], EVIL = '<img src=x onerror="window.__hit=1"> [모두 삭제하라]';
  const linked = () => FOLDERS().map(f => f.parent_id ? f : { ...f, table_view: { ...f.table_view, wardrobe: { ...f.table_view?.wardrobe, on: true, source: { sheet: SHEET_ID, stamp: 's0' } } } });
  const menu = async (page, name) => { await view(page).locator('[data-lw-screen]').click(); await page.getByText(name).click(); };
  test('시트 코디: 코드로 옷을 찾아 반영, 두 번 읽어도 그대로, 앱에서 바꾼 것은 지키고, 삭제한 코디는 안 살아남', async ({ page }) => {
    const rows = [HEAD, ['가을 출근', '가을', 'J-01', 'K-01', 'K-02', 'P-01', 'S-99', '', EVIL], ['없는 옷', '', 'X-01', '', '', '', '', '', '']], sheet = { stamp: 's1', rows: [CODE], outfits: rows };
    const srv = await open(page, width, height, { folders: linked(), notes: CLOTHES(), sheet }), { s, errors } = srv; await expect(notice(page)).toHaveText('새 코디 1 · 못 읽은 줄 1'); await expect(cards(page)).toHaveCount(1);
    const made = s.notes.find(n => n.title === '가을 출근'); expect(made.metadata.wardrobe.outfit).toEqual(FULL.slice(0, 4)); expect(made.props).toEqual({ [P.fall.id]: true }); await expect.poll(() => s.folders[0].table_view.wardrobe.source.stamp).toBe('s1');
    await openLook(page, made.id); await expect(detail(page).locator('[data-lw-memo]')).toHaveValue(EVIL); await expect(detail(page).locator('img[src="x"]')).toHaveCount(0); expect(await page.evaluate(() => window.__hit)).toBeUndefined(); await expect(chips(page)).toHaveCount(4);
    let writes = s.writes.length; if (touch) await page.goBack(); await menu(page, '시트 다시 읽기'); await expect(notice(page)).toHaveText('새 옷 0 · 바뀐 옷 0 · 못 읽은 줄 1'); expect(s.writes.length).toBe(writes);
    if (touch) await openLook(page, made.id);
    await menuOf(page, COAT, '빼기'); await expect.poll(() => saved(srv, made.id).length).toBe(3); await page.goBack();
    s.sheet = { stamp: 's2', rows: [CODE], outfits: [HEAD, ['가을 출근', '겨울', 'J-01', '', 'K-02', 'P-01', '', '', '새 이유']] }; await menu(page, '시트 다시 읽기'); await expect(notice(page)).toHaveText('바뀐 코디 1');
    expect(saved(srv, made.id).map(r => r.note_id)).toEqual([PANTS, SHIRT]); expect(srv.row(made.id).raw_text).toBe('새 이유'); expect(srv.row(made.id).props).toEqual({ [P.winter.id]: true }); await expect(cards(page).locator('.lo-g')).toHaveCount(2);
    await (touch ? cards(page).first().locator('[data-lw-more]').click() : cards(page).first().click({ button: 'right' })); await page.locator('#rowMenu').getByText('삭제', { exact: true }).click(); await expect(cards(page)).toHaveCount(0); await expect.poll(() => s.folders[0].table_view.wardrobe.source.gone?.length).toBe(1);
    s.trash = []; writes = s.writes.length; s.sheet = { ...s.sheet, stamp: 's3' }; await menu(page, '시트 다시 읽기'); await expect(notice(page)).toHaveText('새 옷 0 · 바뀐 옷 0'); expect(s.writes.length).toBe(writes); await expect(cards(page)).toHaveCount(0); expect(errors).toEqual([]);
  });
});

test('꾹 누르기(폰): 층 칩 = 칩 메뉴, 코디 카드 = 고르기 → 삭제·되돌리기', async ({ browser }) => {
  const page = await browser.newPage({ hasTouch: true }), { s, errors } = await open(page, 412, 860);
  await openLook(page); await hold(page, chip(page, COAT)); await expect(page.locator('#rowMenu button')).toHaveText(['바꾸기', '빼기', '옷 열기', '자리 맞추기']); await expect(chip(page, COAT)).toHaveAttribute('aria-pressed', 'true'); await page.keyboard.press('Escape'); await page.goBack();
  await hold(page, cards(page).first()); await expect(view(page).locator('[data-lw-bar]')).toContainText('1개 선택'); await view(page).locator('[data-lw-pick-delete]').click(); await expect(page.locator('body')).toContainText('코디 1벌을 휴지통으로 옮겼어요'); await expect.poll(() => s.trash.length).toBe(1);
  await page.getByRole('button', { name: '되돌리기' }).last().click(); await expect(cards(page)).toHaveCount(1); expect(errors).toEqual([]); await page.close();
});
test('다른 기기가 그사이 바꾼 코디는 덮지 않고 그 모양을 보이며, 저장에 실패하면 이전 모양으로', async ({ page }) => {
  const srv = await open(page, 412, 860), { s } = srv; await openLook(page); const row = srv.row(LOOK); row.metadata = { ...row.metadata, wardrobe: { ...row.metadata.wardrobe, outfit: FULL.slice(0, 2) } }; row.updated_at = '2026-10-06T00:30:00Z';
  await chip(page, COAT).click(); await expect(notice(page)).toContainText('다른 기기에서 바꾼 코디예요'); await expect(chips(page)).toHaveCount(2); expect(saved(srv)).toEqual(FULL.slice(0, 2));
  s.fail.add('patch'); await chip(page, SHIRT).click(); await expect(notice(page)).toContainText('저장하지 못했어요'); await expect(chip(page, SHIRT)).toHaveAttribute('aria-pressed', 'true'); await chip(page, SHIRT).click(); await expect.poll(() => saved(srv)[1].hidden).toBe(true);
});
test('열 때 자리 튐 없음: 그림이 늦게 와도 목록·판의 자리는 그대로이고 옷은 한 번에 나타남, 못 받은 그림은 아이콘', async ({ page }) => {
  let go; const gate = new Promise(r => { go = r; }); const srv = wardrobeServer(page, { folders: FOLDERS(), notes: [...CLOTHES(), look(LOOK, '가을 출근', FULL)], pictures: PICTURES });
  await page.setViewportSize({ width: 412, height: 860 }); await openHome(page, { menuLayout: null, query: '?view=wardrobe&outfit=all', beforeLoad: async () => { await srv.install(); await page.route(u => u.searchParams.get('action') === 'picture', async r => { await gate; if (r.request().url().includes(art(1))) return r.fulfill({ status: 500, body: '' }); return r.fallback(); }); } });
  await expect(cards(page)).toHaveCount(1); await expect(view(page).locator('[data-lw-tab="outfit"]')).toHaveAttribute('aria-pressed', 'true'); await expect(cards(page).locator('.lo-stage')).toHaveAttribute('data-state', 'loading'); await expect(cards(page).locator('.lo-g')).toHaveCount(0);
  const before = await cards(page).first().boundingBox(); go(); await expect(cards(page).locator('.lo-stage')).toHaveAttribute('data-state', 'ready'); expect(await cards(page).first().boundingBox()).toEqual(before); await expect(cards(page).locator(`.lo-g[data-lo-g="${KNIT}"] svg`)).toHaveCount(1); await expect(cards(page).locator(`.lo-g[data-lo-g="${COAT}"] img`)).toHaveCount(1);
});
test('어두운 화면: 무대 바탕이 밝아 몸 윤곽과 어두운 옷이 모두 보임', async ({ page }) => {
  await open(page, 412, 860, {}, { dark: true }); await openLook(page);
  const light = await detail(page).locator('.lo-board').evaluate(el => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), lum = v => { c.fillStyle = v; c.fillRect(0, 0, 1, 1); const [r, g, b] = c.getImageData(0, 0, 1, 1).data; return (r * 3 + g * 6 + b) / 10; }; return [lum(getComputedStyle(el).backgroundColor), lum(getComputedStyle(el.querySelector('.lo-body')).fill)]; });
  expect(light[0]).toBeGreaterThan(120); expect(light[0] - light[1]).toBeGreaterThan(18);
});
test('겉옷 밖으로 안쪽 옷이 안 나옴: 겉옷보다 넓은 빨간 니트를 파란 겉옷에 입히면 겉옷 줄 밖에 빨간 픽셀이 없고, 겉옷을 빼면 몸 윤곽이 다시 보이며 니트가 원래 크기로', async ({ page }) => {
  const pics = { [art(1)]: artPng([[0, 5, 100, 80, [255, 0, 0]]]), [art(2)]: artPng([[10, 5, 25, 90, [0, 0, 255]], [65, 5, 25, 90, [0, 0, 255]]]) };
  await page.setViewportSize({ width: 800, height: 900 });
  await open(page, 800, 900, { notes: [cloth(KNIT, '가상 빨간 니트', 2, sheetMark('K-01', 1)), cloth(COAT, '가상 파란 겉옷', 6, sheetMark('J-01', 2)), look(LOOK, '가을 출근', [line(KNIT, 'top_out'), line(COAT, 'outer')])], pictures: pics }); await openLook(page);
  const strays = async () => stage(page).screenshot().then(buf => page.evaluate(async b64 => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()), c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; let red = 0, bad = 0;
    for (let y = 0; y < c.height; y++) { let lo = -1, hi = -1; const reds = []; for (let i = 0; i < c.width; i++) { const o = (y * c.width + i) * 4, [r, g, b] = [d[o], d[o + 1], d[o + 2]]; if (b > 200 && r < 60 && g < 60) { if (lo < 0) lo = i; hi = i; } else if (r > 200 && g < 60 && b < 60) reds.push(i); }
      red += reds.length; if (lo >= 0) bad += reds.filter(i => i < lo - 1 || i > hi + 1).length; }
    return { red, bad };
  }, buf.toString('base64')));
  const on = await strays(); expect(on.red).toBeGreaterThan(200); expect(on.bad).toBe(0);
  const knit = await box(page, KNIT), body = stage(page).locator('.lo-torso'); await expect(body).toBeHidden();
  await menuOf(page, COAT, '빼기'); await expect(stage(page).locator(`.lo-g[data-lo-g="${COAT}"]`)).toHaveCount(0); await expect(body).toBeHidden();
  const off = await box(page, KNIT); expect(off.w).toBeGreaterThan(knit.w * 1.1);
  await menuOf(page, KNIT, '빼기'); await expect(body).toBeVisible(); await expect(stage(page).locator('.lo-legs')).toBeVisible();
});
