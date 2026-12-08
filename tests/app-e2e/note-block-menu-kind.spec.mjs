// NOTE-블록메뉴종류별(2026-12-06, standard-interactions P7): 폰 사진 꾹 누르기 = 끌기도 되고 메뉴도 된다(꾹 눌러 뗌 = 메뉴, 꾹 눌러 움직임 = 끌기,
// 짧게 누름 = 사진 고르기). 실기기가 내는 순서(pointerdown → contextmenu·selectstart·dragstart → 손가락 조금 흔들림 → pointercancel 또는 pointerup)를
// 흉내 낸다. 블록 메뉴는 종류마다 쓸 수 있는 항목만(사진: 자르기·정렬·크기·따로 놓기·복제·삭제, 바꾸기 없음 / 글: 바꾸기 있음 / 표·코드 따로). 합성 데이터만.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const p = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
// 폭을 키워 둔다: 고른 사진 위에는 작은 손잡이 단추가 겹치므로, 한가운데가 사진 자리여야 꾹 누르기 시험이 된다.
const img = (extra = {}) => ({type: 'image', attrs: {src: 'share:p1', width: 240, ...extra}});
const ed1 = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
const table = {type: 'table', content: [0, 1].map(r => ({type: 'table_row', content: [0, 1].map(c => ({type: r ? 'table_cell' : 'table_header', content: [p(`${r}${c}`)]}))}))};
const types = page => page.evaluate(() => window.ed.getValue().doc.content.map(n => n.type));
async function open(page, doc, query = 'blocks=on&photos=1') {
  await page.goto(`${url}?${query}&doc=${encodeURIComponent(JSON.stringify(doc))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  if (JSON.stringify(doc).includes('"image"')) await expect(page.locator('.ed-input .ed-photo-img').first()).toBeVisible();
}
const items = menu => menu.getByRole('menuitem').allTextContents();

// 손가락 하나의 순서. steps: 'down' → 'wait' → 'native'(브라우저의 contextmenu·selectstart·dragstart) → 'wobble'(4px) → 'drag'(위로) → 'up' | 'cancel'
async function finger(page, sel, steps, {holdMs = 450, upTo = -170} = {}) {
  return page.evaluate(async ([sel, steps, holdMs, upTo]) => {
    const fig = document.querySelector(sel), r = fig.getBoundingClientRect(), x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2), out = {};
    const pe = (type, cx, cy) => (document.elementFromPoint(cx, cy) || fig).dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: cx, clientY: cy, button: 0, buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1}));
    const wait = ms => new Promise(res => setTimeout(res, ms));
    let cy = y;
    for (const st of steps) {
      if (st === 'down') pe('pointerdown', x, y);
      else if (st === 'wait') await wait(holdMs);
      else if (st === 'native') for (const t of ['contextmenu', 'selectstart', 'dragstart']) { const e = new Event(t, {bubbles: true, cancelable: true}); fig.dispatchEvent(e); out[t] = e.defaultPrevented; }
      else if (st === 'wobble') pe('pointermove', x + 3, y + 2);
      else if (st === 'drag') for (let i = 1; i <= 6; i++) { cy = y + (upTo * i) / 6; pe('pointermove', x, cy); await wait(16); }
      else if (st === 'up') pe('pointerup', x, cy);
      else if (st === 'cancel') pe('pointercancel', x, cy);
    }
    await wait(80);
    return out;
  }, [sel, steps, holdMs, upTo]);
}

for (const s of [{name: '폰 412', w: 412, h: 800}]) {
  test.describe(s.name, () => {
    test.use({viewport: {width: s.w, height: s.h}, hasTouch: true, isMobile: true});

    test('사진 꾹 눌러 끌기: 브라우저가 먼저 내는 contextmenu·selectstart·dragstart를 막고, 손가락이 조금 흔들려도 끌기가 된다(메뉴 아님)', async ({page}) => {
      await open(page, ed1(p('첫째'), img(), p('셋째')));
      const menu = page.getByRole('menu', {name: '블록 메뉴'});
      const out = await finger(page, '.ed-input .ed-photo', ['down', 'wait', 'native', 'wobble']);
      expect(out).toEqual({contextmenu: true, selectstart: true, dragstart: true});
      await expect(page.locator('.ed-block-lift')).toBeVisible();
      await expect(menu).toBeHidden(); // 꾹 누르는 동안은 메뉴가 아니라 끌기 준비
      await finger(page, '.ed-input .ed-photo', ['drag']);
      await expect(page.locator('.ed-drag-ghost')).toBeVisible();
      await expect(menu).toBeHidden();
      await finger(page, '.ed-input .ed-photo', ['up']);
      await expect.poll(() => types(page)).toEqual(['image', 'paragraph', 'paragraph']);
      await expect(menu).toBeHidden();
      // 되돌리기 → 원래 자리 → 저장값에도 그대로.
      await page.locator('.ed-tools').getByRole('button', {name: '되돌리기', exact: true}).tap();
      await expect.poll(() => types(page)).toEqual(['paragraph', 'image', 'paragraph']);
    });

    test('사진 꾹 눌러 뗌 = 사진 메뉴(바꾸기 없음) · 브라우저가 pointercancel로 가로채도 같다 · 짧게 누름 = 고르기만', async ({page}) => {
      await open(page, ed1(p('첫째'), img(), p('셋째')));
      const menu = page.getByRole('menu', {name: '블록 메뉴'}), fig = '.ed-input .ed-photo';
      await finger(page, fig, ['down', 'wait', 'native', 'up']);
      await expect(menu).toBeVisible();
      await expect(menu).toHaveAttribute('data-ed-kind', 'photo');
      const names = await items(menu);
      expect(names).toEqual(expect.arrayContaining(['왼쪽 정렬', '가운데 정렬', '오른쪽 정렬', '복제', '삭제']));
      for (const bad of ['제목 1', '글머리 목록', '본문', '코드', '인용']) expect(names).not.toContain(bad);
      await expect(menu.getByText('바꾸기')).toHaveCount(0);
      const m = await menu.boundingBox();
      expect(m.y + m.height).toBeLessThanOrEqual(800 - 60); // 하단바에 안 가림
      await expect(menu.locator('[data-ed-block-cmd]').first()).toBeVisible();
      expect(m.height).toBeLessThan(360); // 항목이 줄어 짧다(폰 한 줄 44px: 글 블록 메뉴는 600px 가까이)
      // 바깥을 눌러 닫고, 이번엔 브라우저가 pointercancel을 낸 경우.
      await page.touchscreen.tap(200, 700); await expect(menu).toBeHidden();
      await finger(page, fig, ['down', 'wait', 'native', 'cancel']);
      await expect(menu).toBeVisible();
      await expect(menu).toHaveAttribute('data-ed-kind', 'photo');
      await page.touchscreen.tap(200, 700); await expect(menu).toBeHidden();
      // 짧게 누름: 사진이 골라질 뿐 메뉴·끌기 없음.
      await page.locator(fig).tap();
      await expect(page.locator('.ed-input .ed-photo.ProseMirror-selectednode')).toHaveCount(1);
      await expect(menu).toBeHidden();
      await expect(page.locator('.ed-block-lift')).toBeHidden();
    });

    test('사진 메뉴 정렬·크기: 오른쪽 정렬이 사진에 적용되고, 도구 줄 ⠿도 같은 사진 메뉴를 연다', async ({page}) => {
      await open(page, ed1(p('첫째'), img({width: 200}), p('셋째')));
      const menu = page.getByRole('menu', {name: '블록 메뉴'});
      await page.locator('.ed-input .ed-photo').tap();
      await page.locator('.ed-bar .ed-tools > [data-ed-cmd="blocks"]').tap();
      await expect(menu).toHaveAttribute('data-ed-kind', 'photo');
      await expect(menu.getByRole('menuitem', {name: '원래 크기'})).toBeVisible();
      await menu.getByRole('menuitem', {name: '오른쪽 정렬'}).tap();
      await expect.poll(() => page.evaluate(() => window.ed.getValue().doc.content[1].attrs?.align)).toBe('right');
      await page.locator('.ed-bar .ed-tools > [data-ed-cmd="blocks"]').tap();
      await menu.getByRole('menuitem', {name: '원래 크기'}).tap();
      await expect.poll(() => page.evaluate(() => window.ed.getValue().doc.content[1].attrs?.width ?? null)).toBe(null);
    });

    test('글 블록 메뉴에는 바꾸기가 있고, 표·코드·구분선 메뉴는 그 블록에 쓸 수 있는 항목만 · 표 [아래에 행]이 적용된다', async ({page}) => {
      await open(page, ed1(p('글'), table, {type: 'code_block', content: [{type: 'text', text: 'a'}]}, {type: 'horizontal_rule'}), 'blocks=on');
      const menu = page.getByRole('menu', {name: '블록 메뉴'}), btn = page.locator('.ed-bar .ed-tools > [data-ed-cmd="blocks"]');
      await page.locator('.ed-input p').first().tap();
      await btn.tap();
      await expect(menu).toHaveAttribute('data-ed-kind', 'text');
      expect(await items(menu)).toEqual(['복제', '삭제', '본문', '제목 1', '제목 2', '제목 3', '글머리 목록', '번호 목록', '할 일 체크', '인용', '접기 블록', '코드']);
      await btn.tap();
      await page.locator('.ed-input td').first().tap();
      await btn.tap();
      await expect(menu).toHaveAttribute('data-ed-kind', 'table');
      expect(await items(menu)).toEqual(['위에 행', '아래에 행', '왼쪽에 열', '오른쪽에 열', '행 삭제', '열 삭제', '머리줄', '들여쓰기', '내어쓰기', '복제', '삭제']);
      await menu.getByRole('menuitem', {name: '아래에 행'}).tap();
      await expect(page.locator('.ed-input tr')).toHaveCount(3);
      await page.locator('.ed-input pre').first().tap();
      await btn.tap();
      await expect(menu).toHaveAttribute('data-ed-kind', 'code');
      expect(await items(menu)).toEqual(['복제', '삭제', '본문']);
    });

    test('꾹 누르기가 메뉴로 가로채이던 다른 블록(표 테두리·코드·구분선): 꾹 눌러 끌면 끌기, 떼면 그 종류의 메뉴', async ({page}) => {
      await open(page, ed1(p('앞'), {type: 'horizontal_rule'}, p('뒤')), 'blocks=on');
      const menu = page.getByRole('menu', {name: '블록 메뉴'});
      await finger(page, '.ed-input hr', ['down', 'wait', 'native', 'up']);
      await expect(menu).toHaveAttribute('data-ed-kind', 'rule');
      expect(await items(menu)).toEqual(['복제', '삭제']);
      await page.touchscreen.tap(200, 700); await expect(menu).toBeHidden();
      await finger(page, '.ed-input hr', ['down', 'wait', 'native', 'wobble', 'drag', 'up'], {upTo: -80});
      await expect.poll(() => types(page)).toEqual(['horizontal_rule', 'paragraph', 'paragraph']);
    });
  });
}

test.describe('PC 1280 · 폴드 884(손잡이 길)', () => {
  for (const s of [{name: 'PC 1280', w: 1280, touch: false}, {name: '폴드 884', w: 884, touch: true}]) {
    test.describe(s.name, () => {
      test.use({viewport: {width: s.w, height: 800}, hasTouch: s.touch});
      test(`손잡이 한 번 누름 = 그 블록 종류의 메뉴(사진은 바꾸기 없음, 글은 있음) · ${s.name}`, async ({page}) => {
        await open(page, ed1(p('첫째'), img(), p('셋째')));
        const menu = page.getByRole('menu', {name: '블록 메뉴'}), grip = page.locator('.ed-grip');
        await page.locator('.ed-input .ed-photo').click();
        await page.locator('.ed-input .ed-photo').hover();
        await grip.click();
        await expect(menu).toHaveAttribute('data-ed-kind', 'photo');
        expect(await items(menu)).not.toContain('제목 1');
        expect(await items(menu)).toEqual(expect.arrayContaining(['왼쪽 정렬', '복제', '삭제']));
        await page.keyboard.press('Escape');
        await page.locator('.ed-input p').first().click();
        await page.locator('.ed-input p').first().hover();
        await grip.click();
        await expect(menu).toHaveAttribute('data-ed-kind', 'text');
        expect(await items(menu)).toContain('제목 1');
      });
    });
  }
});
