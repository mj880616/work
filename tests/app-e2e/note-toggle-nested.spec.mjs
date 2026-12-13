// TGN1(요청 #4017): 접기 블록 안쪽 줄도 블록 — 노션처럼 접기 안팎 같은 규칙. 합성 자료만.
// - 안쪽 줄에도 ⠿ 손잡이(PC: 마우스를 올린 줄 왼쪽 / 폰: 줄 손잡이)·블록 메뉴(바꾸기·복제·삭제)·끌어서 옮기기(접기 밖으로·안으로)·바로 쓰기 기호(`# `).
// - 접기 안 소제목 → [접기 블록]: 그 소제목부터 다음 같은 급(또는 더 높은 급) 소제목 앞까지를 안쪽 접기로 묶는다(맨 바깥도 같은 규칙).
// - 접기 깊이 3단까지: 3단 접기 안쪽 줄의 [접기 블록]은 흐리다, 끌어서 더 깊이 넣으면 넘친 접기는 펼쳐진다(글자 그대로).
// - 저장 → 다시 열기 같음, 읽기(공유 페이지와 같은 그리기)에 안쪽 접기 보임.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const p = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const h = (level, text) => ({type: 'heading', attrs: {level}, content: [{type: 'text', text}]});
const ed1 = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
const fold = (head, ...rest) => ({type: 'toggle', content: [head, ...rest]});
const BASIC = ed1(p('맨 위'), fold(p('접기 줄'), p('안쪽 하나'), p('안쪽 둘')), p('아래'));

async function open(page, doc, extra = '') {
  await page.goto(`${url}?blocks=on&shortcuts=1${extra}&doc=${encodeURIComponent(JSON.stringify(doc))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
}
// 저장 모양을 글자 나무로: 접기는 [머리, ...안쪽], 다른 줄은 글자.
const shape = page => page.evaluate(() => {
  const t = n => n.type === 'toggle' ? n.content.map(t) : (n.content || []).map(c => c.text || '').join('');
  return window.ed.getValue().doc.content.map(t).filter(x => x !== '');
});
const lineOf = (page, text) => page.locator('.ed-input').locator('p, h2, h3, h4').filter({hasText: new RegExp(`^${text}$`)}).first();
const center = loc => loc.evaluate(el => { const r = el.getBoundingClientRect(); return {x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), left: r.left, top: r.top, bottom: r.bottom}; });
// 폰: 손가락으로 (x, y)를 ms만큼 누른 뒤 toY로 끌어 놓는다(손잡이 꾹 → 끌기).
async function finger(page, {x, y}, {ms = 80, toY = null} = {}) {
  await page.evaluate(async ([x, y, ms, toY]) => {
    const target = document.elementFromPoint(x, y);
    const ev = (type, cx, cy) => target.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: cx, clientY: cy, button: 0, buttons: type === 'pointerup' ? 0 : 1}));
    ev('pointerdown', x, y);
    await new Promise(res => setTimeout(res, ms));
    let cy = y;
    if (toY != null) for (let i = 1; i <= 8; i++) { cy = y + (toY - y) * i / 8; ev('pointermove', x, cy); await new Promise(res => setTimeout(res, 16)); }
    ev('pointerup', x, cy);
  }, [x, y, ms, toY]);
}

for (const [label, viewport, touch] of [['PC 1280', {width: 1280, height: 800}, false], ['폰 412', {width: 412, height: 915}, true]]) {
  test.describe(label, () => {
    test.use({viewport, hasTouch: touch, isMobile: touch});
    // 그 줄의 손잡이(PC: 마우스를 올린 뒤 하나뿐인 손잡이 / 폰: 그 줄 높이의 줄 손잡이).
    const gripFor = async (page, text) => {
      const line = lineOf(page, text);
      if (!touch) { await line.hover(); return page.locator('.ed-grip'); }
      const y = (await center(line)).y, grips = page.locator('.ed-line-grip[data-ed-side="left"]');
      const n = await grips.count();
      for (let i = 0; i < n; i++) { const c = await center(grips.nth(i)); if (Math.abs(c.y - y) < 6) return grips.nth(i); }
      throw new Error('줄 손잡이 없음: ' + text);
    };
    const menuOf = async (page, text) => {
      const g = await gripFor(page, text);
      if (touch) await finger(page, await center(g)); else await g.click();
      const menu = page.getByRole('menu', {name: '블록 메뉴'});
      await expect(menu).toBeVisible();
      return menu;
    };
    const dragTo = async (page, text, toY) => {
      const g = await gripFor(page, text), c = await center(g);
      if (touch) { await finger(page, c, {ms: 500, toY}); return; }
      await page.mouse.move(c.x, c.y); await page.mouse.down();
      await page.mouse.move(c.x, c.y - 8, {steps: 3});
      await page.mouse.move(c.x, toY, {steps: 8}); await page.mouse.up();
    };

    test('접기 안쪽 줄: 손잡이 보임 · 메뉴 바꾸기(제목 1) · 복제 · 삭제', async ({page}) => {
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      await open(page, BASIC);
      const g = await gripFor(page, '안쪽 하나');
      await expect(g).toBeVisible();
      await expect(g).toHaveAttribute('data-ed-block', '1.1');
      // 손잡이는 그 안쪽 줄 왼쪽(글자와 겹치지 않음), 그 줄 높이.
      const gb = await g.boundingBox(), lb = await lineOf(page, '안쪽 하나').boundingBox();
      expect(gb.x + gb.width).toBeLessThanOrEqual(lb.x + 1);
      expect(Math.abs(gb.y + gb.height / 2 - (lb.y + Math.min(lb.height, 30) / 2))).toBeLessThan(8);
      let menu = await menuOf(page, '안쪽 하나');
      await expect(menu).toHaveAttribute('data-ed-for', '1.1');
      await menu.locator('[data-ed-block-cmd="turn:h1"]').click();
      await expect(page.locator('.ed-input .ed-toggle-body > h2.ed-h1')).toHaveText('안쪽 하나');
      expect(await shape(page)).toEqual(['맨 위', ['접기 줄', '안쪽 하나', '안쪽 둘'], '아래']);
      expect(await page.evaluate(() => window.ed.getValue().doc.content[1].content[1])).toMatchObject({type: 'heading', attrs: {level: 1}});
      menu = await menuOf(page, '안쪽 둘');
      await menu.locator('[data-ed-block-cmd="copy"]').click();
      expect(await shape(page)).toEqual(['맨 위', ['접기 줄', '안쪽 하나', '안쪽 둘', '안쪽 둘'], '아래']);
      menu = await menuOf(page, '안쪽 둘');
      await menu.locator('[data-ed-block-cmd="del"]').click();
      expect(await shape(page)).toEqual(['맨 위', ['접기 줄', '안쪽 하나', '안쪽 둘'], '아래']);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    });

    test('끌어서 옮기기: 접기 안 → 밖으로, 밖 → 접기 안으로 · 저장 뒤 다시 열어도 같음 · 읽기에도 보임', async ({page}) => {
      await open(page, BASIC);
      // '안쪽 둘'을 '아래' 밑으로(접기 밖).
      await dragTo(page, '안쪽 둘', (await center(lineOf(page, '아래'))).bottom + 6);
      await expect.poll(() => shape(page)).toEqual(['맨 위', ['접기 줄', '안쪽 하나'], '아래', '안쪽 둘']);
      // '맨 위'를 '안쪽 하나' 아래 반쪽(접기 안 끝)으로.
      const inner = await center(lineOf(page, '안쪽 하나'));
      await dragTo(page, '맨 위', inner.bottom - 2);
      await expect.poll(() => shape(page)).toEqual([['접기 줄', '안쪽 하나', '맨 위'], '아래', '안쪽 둘']);
      // 저장 → 다시 열기 같음.
      const saved = await page.evaluate(() => window.ed.getValue());
      await open(page, saved);
      expect(await shape(page)).toEqual([['접기 줄', '안쪽 하나', '맨 위'], '아래', '안쪽 둘']);
      await page.evaluate(() => window.renderOut());
      await expect(page.locator('#out details.ed-toggle .ed-toggle-body p')).toHaveText(['안쪽 하나', '맨 위']);
    });

    test('바로 쓰기 기호: 접기 안 빈 줄에 `# ` = 제목 1, `- ` = 글머리 목록', async ({page}) => {
      await open(page, BASIC);
      await lineOf(page, '안쪽 둘').click();
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await page.keyboard.type('# 소제목');
      await expect(page.locator('.ed-input .ed-toggle-body > h2.ed-h1')).toHaveText('소제목');
      await page.keyboard.press('Enter');
      await page.keyboard.type('- 점 하나');
      await expect(page.locator('.ed-input .ed-toggle-body ul li')).toHaveText('점 하나');
      const t = await page.evaluate(() => window.ed.getValue().doc.content[1]);
      expect(t.content.map(n => n.type)).toEqual(['paragraph', 'paragraph', 'paragraph', 'heading', 'bullet_list']);
    });

    test('접기 안 소제목 → 접기 블록: 다음 같은 급 소제목 앞까지 안쪽 접기로 묶음', async ({page}) => {
      await open(page, ed1(fold(p('바깥 접기'), p('들머리'), h(2, '가'), p('가 내용'), h(3, '가-1'), p('가-1 내용'), h(2, '나'), p('나 내용'))));
      const menu = await menuOf(page, '가');
      await menu.locator('[data-ed-block-cmd="turn:toggle"]').click();
      await expect.poll(() => shape(page)).toEqual([['바깥 접기', '들머리', ['가', '가 내용', '가-1', '가-1 내용'], '나', '나 내용']]);
      const inner = await page.evaluate(() => window.ed.getValue().doc.content[0].content[2]);
      expect(inner.content[0]).toMatchObject({type: 'heading', attrs: {level: 2}}); // 머리 = 그 소제목
      await expect(page.locator('.ed-input .ed-toggle .ed-toggle')).toHaveCount(1);
    });

    test('맨 바깥 소제목 → 접기 블록도 같은 규칙(다음 같은 급 앞까지)', async ({page}) => {
      await open(page, ed1(h(2, '가'), p('가 내용'), h(3, '작은 제목'), p('작은 내용'), h(2, '나'), p('나 내용')));
      const menu = await menuOf(page, '가');
      await menu.locator('[data-ed-block-cmd="turn:toggle"]').click();
      await expect.poll(() => shape(page)).toEqual([['가', '가 내용', '작은 제목', '작은 내용'], '나', '나 내용']);
    });

    test('3단 상한: 3단 접기 안쪽 줄은 [접기 블록] 흐림 · 2단 안쪽 줄은 됨', async ({page}) => {
      await open(page, ed1(fold(p('1단'), p('1단 줄'), fold(p('2단'), p('2단 줄'), fold(p('3단'), p('3단 줄'))))));
      let menu = await menuOf(page, '3단 줄');
      await expect(menu).toHaveAttribute('data-ed-for', '0.2.2.1');
      await expect(menu.locator('[data-ed-block-cmd="turn:toggle"]')).toBeDisabled();
      menu = await menuOf(page, '2단 줄');
      await expect(menu).toHaveAttribute('data-ed-for', '0.2.1');
      await expect(menu.locator('[data-ed-block-cmd="turn:toggle"]')).toBeEnabled();
    });
  });
}

test.describe('PC 1280 3단 넘치기', () => {
  test.use({viewport: {width: 1280, height: 800}});

  test('접기를 3단 접기 안으로 끌면 넘친 안쪽 접기는 펼쳐진다(글자 그대로)', async ({page}) => {
    await open(page, ed1(fold(p('1단'), fold(p('2단'), fold(p('3단'), p('3단 줄')))), fold(p('옮길 접기'), p('옮길 안쪽'))));
    const g = page.locator('.ed-grip');
    await lineOf(page, '옮길 접기').hover();
    await expect(g).toHaveAttribute('data-ed-block', '1');
    const c = await center(g), to = (await center(lineOf(page, '3단 줄'))).bottom - 2;
    await page.mouse.move(c.x, c.y); await page.mouse.down();
    await page.mouse.move(c.x, c.y - 8, {steps: 3}); await page.mouse.move(c.x, to, {steps: 8}); await page.mouse.up();
    await expect.poll(() => shape(page)).toEqual([['1단', ['2단', ['3단', '3단 줄', '옮길 접기', '옮길 안쪽']]]]);
  });
});
