// S87-07 표 칸 미니 막대(폰 시안 C, docs/design/approved/phone-table-menu-C.md): 셀을 꾹 누르면 그 셀 가까이에 어두운 막대
// [행＋][열＋][폭－][폭＋][⋯]가 뜬다. 반복해서 누르는 동작은 눌러도 막대가 열려 있고 표에 바로 반영된다. 한 번에 끝나는 항목은 닫힌다.
// 폰 412는 실제 손가락(Playwright hasTouch + CDP 터치)으로 꾹 누르고 단추를 누른다. PC 1280은 마우스 우클릭.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';
import {openHome} from './helpers/home-entry.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const open = async (page, doc) => {
  await page.goto(`${url}?doc=${encodeURIComponent(JSON.stringify(doc))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  return page.getByRole('textbox', {name: '본문'});
};
const para = text => ({type: 'paragraph', attrs: {style: 'body2'}, ...(text ? {content: [{type: 'text', text}]} : {})});
const ed1 = (...nodes) => ({v: 'ed1', doc: {type: 'doc', content: nodes}});
const table = (rows, cols, cellAttrs = () => ({})) => ({type: 'table', content: Array.from({length: rows}, (_, r) => ({type: 'table_row',
  content: Array.from({length: cols}, (_, c) => ({type: r ? 'table_cell' : 'table_header', attrs: cellAttrs(r, c), content: [para(`${r}${c}`)]}))}))});
const content = async page => (await page.evaluate(() => window.ed.getValue())).doc.content;
const bar = page => page.getByRole('menu', {name: '표 칸 메뉴'});
const item = (page, name) => bar(page).getByRole('menuitem', {name, exact: true});
const widths = async (page, t = 1) => (await content(page))[t].content[0].content.map(c => c.attrs.colwidth?.[0] ?? 0);
const rowCount = async (page, t = 1) => (await content(page))[t].content.length;
const colCount = async (page, t = 1) => (await content(page))[t].content[0].content.length;

// 진짜 손가락 꾹 누르기: 터치를 대고 0.7초 가만히 있다 뗀다(브라우저가 contextmenu를 낸다).
async function hold(page, cell) {
  await cell.scrollIntoViewIfNeeded();
  const r = await cell.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const pt = [{x: r.x + Math.min(12, r.width / 2), y: r.y + Math.min(12, r.height / 2)}];
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: pt});
  await page.waitForTimeout(800);
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await cdp.detach();
  // 안드로이드 크롬은 꾹 누름 끝에 contextmenu를 낸다. 데스크톱 크롬이 흉내 내는 터치는 내지 않으므로 같은 자리에 같은 사건을 보낸다
  // (실제 터치 누름·뗌은 위에서 이미 했다 — 기존 폰 시험과 같은 방식).
  if (!(await bar(page).isVisible())) await cell.dispatchEvent('contextmenu', {clientX: pt[0].x, clientY: pt[0].y, bubbles: true, cancelable: true});
  await expect(bar(page)).toBeVisible();
}
// 막대가 화면 안(양옆 8, 아래는 하단바 자리 72 위)이고, 편집기 위 도구 줄·다른 글자에 덮이지 않았는지.
async function expectClear(page, width, height) {
  const b = await bar(page).boundingBox();
  expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(width);
  expect(b.y).toBeGreaterThanOrEqual(0); expect(b.y + b.height).toBeLessThanOrEqual(height - (width <= 760 ? 60 : 0));
  const top = await page.evaluate(() => { const s = document.querySelector('.ed-stick'); const r = s?.getBoundingClientRect(); return r && r.bottom > 0 ? r.bottom : 0; });
  expect(b.y).toBeGreaterThanOrEqual(top - 1);
  // 막대 한가운데를 누르면 막대 자신이 받는다(다른 것이 덮고 있지 않다).
  expect(await page.evaluate(({x, y}) => !!document.elementFromPoint(x, y)?.closest('.ed-tbar'), {x: b.x + b.width / 2, y: b.y + b.height / 2})).toBe(true);
}

test.describe('폰 412 — 표 칸 미니 막대(진짜 터치)', () => {
  test.use({viewport: {width: 412, height: 915}, hasTouch: true, isMobile: true});

  test('꾹 누르면 막대가 뜨고, 폭－·폭＋·행＋·열＋를 연속 5번 눌러도 열려 있고 표에 바로 반영된다', async ({page}) => {
    const box = await open(page, ed1(para('위 글'), table(3, 3, () => ({colwidth: [60]})), para('아래 글')));
    await hold(page, box.locator('td').nth(1));
    await expect(bar(page)).toBeVisible();
    // 막대: 어두운 바탕·흰 글자, 단추 약 34~44px 높이.
    const look = await bar(page).evaluate(el => { const b = el.querySelector('button:not([hidden])'); return {bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(b).color, h: b.getBoundingClientRect().height}; });
    expect(look.color).toBe('rgb(255, 255, 255)');
    expect(look.h).toBeGreaterThanOrEqual(34); expect(look.h).toBeLessThanOrEqual(44.5);
    for (const name of ['행＋', '열＋', '폭－', '폭＋', '⋯']) await expect(bar(page).getByRole('menuitem', {name: new RegExp(name === '⋯' ? '표 칸 메뉴 더 열기' : '')}).first()).toBeVisible();
    // 폭＋ 5번: 가운데 열만 20px씩 커지고(남는 자리까지), 막대는 계속 열려 있다.
    let last = (await widths(page))[1];
    for (let i = 0; i < 5; i++) {
      await item(page, '열 너비 넓게').tap();
      await expect(bar(page)).toBeVisible();
      const w = (await widths(page))[1];
      expect(w).toBeGreaterThan(last); last = w;
    }
    expect((await widths(page))[0]).toBe(60);
    // 폭－ 5번: 다시 줄어든다.
    for (let i = 0; i < 5; i++) {
      await item(page, '열 너비 좁게').tap();
      await expect(bar(page)).toBeVisible();
      const w = (await widths(page))[1];
      expect(w).toBeLessThan(last); last = w;
    }
    expect(last).toBe(60);
    // 행＋ 5번(아래에 행), 열＋ 5번(오른쪽에 열): 막대가 열린 채 표에 반영.
    for (let i = 1; i <= 5; i++) { await item(page, '아래에 행 넣기').tap(); await expect(bar(page)).toBeVisible(); expect(await rowCount(page)).toBe(3 + i); }
    for (let i = 1; i <= 5; i++) { await item(page, '오른쪽에 열 넣기').tap(); await expect(bar(page)).toBeVisible(); expect(await colCount(page)).toBe(3 + i); }
    await expectClear(page, 412, 915);
    // 되돌리기 한 번은 한 걸음만(칸 하나).
    await page.getByRole('button', {name: '되돌리기', exact: true}).tap();
    expect(await colCount(page)).toBe(7);
  });

  test('[⋯] 목록: 위·왼쪽 넣기는 열린 채, 한 번에 끝나는 항목은 닫힘, 표 삭제는 빨간 글자', async ({page}) => {
    const box = await open(page, ed1(para('위 글'), table(3, 3), para('아래 글')));
    await hold(page, box.locator('td').first());
    await expect(item(page, '위에 행 넣기')).toBeHidden();
    await item(page, '표 칸 메뉴 더 열기').tap();
    await expect(item(page, '위에 행 넣기')).toBeVisible();
    // 반복 항목: 목록·막대 모두 열린 채.
    for (let i = 1; i <= 3; i++) { await item(page, '위에 행 넣기').tap(); await expect(item(page, '위에 행 넣기')).toBeVisible(); expect(await rowCount(page)).toBe(3 + i); }
    await item(page, '왼쪽에 열 넣기').tap();
    await expect(bar(page)).toBeVisible();
    expect(await colCount(page)).toBe(4);
    const names = await bar(page).getByRole('menuitem').evaluateAll(l => l.map(e => e.getAttribute('aria-label') || e.textContent));
    for (const n of ['행 삭제', '열 삭제', '칸 합치기', '칸 나누기', '머리줄', '표 전체 선택', '표 삭제']) expect(names).toContain(n);
    expect(await item(page, '표 삭제').evaluate(e => getComputedStyle(e).color)).not.toBe(await item(page, '행 삭제').evaluate(e => getComputedStyle(e).color));
    // 한 번에 끝나는 항목: 누르면 닫힌다.
    await item(page, '행 삭제').tap();
    await expect(bar(page)).toBeHidden();
    expect(await rowCount(page)).toBe(5);
    await hold(page, box.locator('td').first());
    await item(page, '표 칸 메뉴 더 열기').tap();
    await item(page, '머리줄').tap();
    await expect(bar(page)).toBeHidden();
    await hold(page, box.locator('td, th').first());
    await item(page, '표 칸 메뉴 더 열기').tap();
    await item(page, '표 삭제').tap();
    await expect(bar(page)).toBeHidden();
    await expect(box.locator('table')).toHaveCount(0);
  });

  test('막대·목록 바깥을 누르면 닫히고, 뒤로가기(Esc)로도 닫힌다', async ({page}) => {
    const box = await open(page, ed1(para('위 글'), table(2, 2), para('아래 글')));
    await hold(page, box.locator('td').first());
    await box.getByText('아래 글').tap();
    await expect(bar(page)).toBeHidden();
    await hold(page, box.locator('td').first());
    await item(page, '표 칸 메뉴 더 열기').tap();
    await expect(item(page, '표 삭제')).toBeVisible();
    await box.getByText('위 글').tap();
    await expect(bar(page)).toBeHidden();
    await hold(page, box.locator('td').first());
    await page.keyboard.press('Escape');
    await expect(bar(page)).toBeHidden();
  });

  test('표 맨 위·맨 아래·오른쪽 끝 셀에서도 막대가 화면 안에 있고 아무것도 가리지 않는다', async ({page}) => {
    const filler = Array.from({length: 24}, (_, i) => para(`앞 글 ${i}`));
    const box = await open(page, ed1(table(3, 3), ...filler, table(4, 3), para('끝')));
    // 문서 맨 위 표의 맨 위 줄: 위에 자리가 없으니 아래에 뜬다(셀을 가리지 않는다).
    await page.evaluate(() => window.scrollTo(0, 0));
    const top = box.locator('table').first().locator('th').first();
    await hold(page, top);
    await expectClear(page, 412, 915);
    const bt = await bar(page).boundingBox(), ct = await top.boundingBox();
    expect(bt.y >= ct.y + ct.height - 1 || bt.y + bt.height <= ct.y + 1).toBe(true);
    await page.keyboard.press('Escape');
    // 맨 위 표 오른쪽 끝 칸.
    await hold(page, box.locator('table').first().locator('th').last());
    await expectClear(page, 412, 915);
    await page.keyboard.press('Escape');
    // 맨 아래 표의 마지막 줄·마지막 칸: 화면 맨 아래 가까이까지 밀어 올린다.
    const last = box.locator('table').last().locator('tr').last().locator('td').last();
    await last.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await hold(page, last);
    await expectClear(page, 412, 915);
    // 눌러서 줄·칸을 넣어 셀이 밀려도 막대는 셀을 따라간다(계속 화면 안).
    for (let i = 0; i < 3; i++) { await item(page, '아래에 행 넣기').tap(); await item(page, '왼쪽에 열 넣기').count(); }
    await expect(bar(page)).toBeVisible();
    await expectClear(page, 412, 915);
  });

  test('둘째 줄 [표 수정] 단추도 같은 규칙: 눌러도 줄이 그대로이고 반복해서 누를 수 있다(열 넓게·좁게 포함)', async ({page}) => {
    const box = await open(page, ed1(para('위 글'), table(2, 3, () => ({colwidth: [60]})), para('아래 글')));
    await box.locator('td').first().tap();
    const row = page.getByRole('group', {name: '표 수정'});
    await expect(row).toBeVisible();
    for (let i = 1; i <= 4; i++) { await row.getByRole('button', {name: '위에 행 넣기'}).tap(); await expect(row).toBeVisible(); expect(await rowCount(page)).toBe(2 + i); }
    const w0 = (await widths(page))[0];
    for (let i = 0; i < 3; i++) await row.getByRole('button', {name: '열 너비 넓게'}).tap();
    expect((await widths(page))[0]).toBeGreaterThan(w0);
    await row.getByRole('button', {name: '열 너비 좁게'}).tap();
    await expect(row).toBeVisible();
  });
});

test.describe('PC 1280 — 우클릭 막대(회귀 없음)', () => {
  test.use({viewport: {width: 1280, height: 800}});

  test('우클릭하면 그 칸 위에 막대가 뜨고 반복 항목은 열린 채, ⋯ 항목은 닫힘, Esc로 닫힘', async ({page}) => {
    const box = await open(page, ed1(para('위 글'), table(3, 3), para('아래 글')));
    await box.locator('td').first().click({button: 'right'});
    await expect(bar(page)).toBeVisible();
    await expectClear(page, 1280, 800);
    for (let i = 1; i <= 3; i++) { await item(page, '아래에 행 넣기').click(); await expect(bar(page)).toBeVisible(); expect(await rowCount(page)).toBe(3 + i); }
    await item(page, '표 칸 메뉴 더 열기').click();
    await item(page, '행 삭제').click();
    await expect(bar(page)).toBeHidden();
    expect(await rowCount(page)).toBe(5);
    await box.locator('td').first().click({button: 'right'});
    await page.keyboard.press('Escape');
    await expect(bar(page)).toBeHidden();
  });
});

// S87-07b: [⋯] 목록은 화면 높이 915·700·560(키보드)에서 하단바(72px)·눌린 칸을 가리지 않고, 모자라면 안에서 스크롤한다.
for (const height of [915, 700, 560]) {
  test.describe(`폰 412×${height} — [⋯] 목록 자리`, () => {
    test.use({viewport: {width: 412, height}, hasTouch: true, isMobile: true});
    test('목록 아래 끝이 하단바 위, 막대·목록이 눌린 칸을 덮지 않음, 항목 높이 44(10회)', async ({page}) => {
      for (let i = 0; i < 10; i++) {
        const box = await open(page, ed1(para('위 글'), table(5, 3, () => ({colwidth: [60]})), para('아래 글')));
        // 시험 화면에는 하단바가 없다: 하단바 높이 72px를 공용 값(--kptu-mobile-tab-height, anchored-popup.js bottomInset)으로 흉내 낸다(V89-BM1 — 편집기 메뉴는 이 값을 쓴다).
        await page.evaluate(() => document.documentElement.style.setProperty('--kptu-mobile-tab-height', '72px'));
        const cell = box.locator('td').nth(4);
        await hold(page, cell);
        await item(page, '표 칸 메뉴 더 열기').tap();
        await expect(item(page, '표 삭제')).toBeAttached();
        const g = await page.evaluate(() => {
          const b = document.querySelector('.ed-tbar').getBoundingClientRect();
          const m = document.querySelector('.ed-tbar-more');
          const sel = document.querySelector('td.selectedCell, td:focus-within') || null;
          return {top: b.top, bottom: b.bottom, left: b.left, right: b.right, vh: window.visualViewport.height,
            more: {h: m.clientHeight, sh: m.scrollHeight}, items: [...m.querySelectorAll('button:not([hidden])')].map(x => x.getBoundingClientRect().height), sel: !!sel};
        });
        const c = await cell.boundingBox();
        expect(g.bottom, `반복 ${i}`).toBeLessThanOrEqual(g.vh - 72 + 0.5);
        expect(g.top).toBeGreaterThanOrEqual(0);
        const overlaps = !(g.bottom <= c.y + 0.5 || g.top >= c.y + c.height - 0.5 || g.right <= c.x || g.left >= c.x + c.width);
        expect(overlaps, `반복 ${i}: 목록이 눌린 칸을 덮음`).toBe(false);
        for (const h of g.items) expect(h).toBeGreaterThanOrEqual(43.5);
        if (g.more.sh > g.more.h) expect(await page.evaluate(() => getComputedStyle(document.querySelector('.ed-tbar-more')).overflowY)).toBe('auto');
        // 목록 끝 항목까지 닿는다(스크롤).
        await item(page, '열 너비 고르게').scrollIntoViewIfNeeded();
        const last = await item(page, '열 너비 고르게').boundingBox();
        expect(last.y + last.height).toBeLessThanOrEqual(g.vh - 72 + 0.5);
      }
    });
  });
}

// S87-07b: 폰 뒤로가기는 막대만 닫는다(실제 앱 화면·라우터). 막대가 없을 때는 평소처럼 이전 화면(창 닫기).
test.describe('폰 412 — 뒤로가기(실제 앱 화면)', () => {
  test.use({hasTouch: true, isMobile: true, viewport: {width: 412, height: 844}});
  const tbl = {type: 'table', content: [0, 1].map(r => ({type: 'table_row', content: [0, 1].map(c => ({type: r ? 'table_cell' : 'table_header', attrs: {}, content: [para(`${r}${c}`)]}))}))};
  test('막대·[⋯] 목록이 열려 있으면 뒤로가기는 막대만 닫고, 한 번 더 누르면 창이 닫힘(10회)', async ({page}) => {
    await openHome(page);
    for (let i = 0; i < 10; i++) {
      await page.evaluate(async d => {
        const m = await import('/app/ed-window.js');
        window.__closed = [];
        window.__edw = m.openEdWindow({title: '시험', doc: d, save: {run: async () => ({ok: true})}, onClose: r => { window.__closed.push(r); }});
        await window.__edw.ready;
      }, ed1(tbl));
      const win = page.locator('#edWindow');
      await expect(win).toBeVisible();
      const cell = win.locator('td').first();
      await hold(page, cell);
      if (i % 2) await item(page, '표 칸 메뉴 더 열기').tap();
      await page.evaluate(() => history.back());
      await expect(bar(page)).toBeHidden();
      await expect(win).toBeVisible();
      expect(await page.evaluate(() => window.__closed.length)).toBe(0);
      await page.evaluate(() => history.back());
      await expect(win).toHaveCount(0);
    }
  });
});
