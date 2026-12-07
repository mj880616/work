// S86-11 사진 묶음 1단계: 사진 밑 설명(비면 안 보임·누르면 + 설명 추가·한 줄 입력·읽는 쪽에도), 여러 장 한 줄은 좌우로 밀어 보기, 사진 옆에 글(wrap).
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const para = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const img = (id, attrs = {}) => ({type: 'image', attrs: {src: `share:${id}`, alt: '', ...attrs}});
const docOf = (...nodes) => ({v: 'ed1', doc: {type: 'doc', content: nodes}});
const content = page => page.evaluate(() => window.ed.getValue().doc.content);

async function open(page, doc) {
  await page.goto(`${fixture}?photos=1&doc=${encodeURIComponent(JSON.stringify(doc))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await expect(page.locator('.ed-input .ed-photo-img').first()).toBeVisible();
}

for (const [name, viewport] of [['PC 1280', {width: 1280, height: 800}], ['폰 412', {width: 412, height: 800}]]) {
  test.describe(name, () => {
    test.use({viewport});

    test('설명: 비면 아무것도 안 보이고, 사진을 누르면 + 설명 추가 → 한 줄 입력 → 저장되어 읽는 쪽에도 보인다', async ({page}) => {
      await open(page, docOf(para('윗글'), img('p1')));
      const photo = page.locator('.ed-input .ed-photo');
      await expect(photo.locator('.ed-photo-cap')).toHaveCount(0);
      await expect(photo.locator('.ed-photo-cap-add')).toHaveCSS('opacity', '0');
      await photo.click();
      await expect(photo.locator('.ed-photo-cap-add')).toHaveCSS('opacity', '1');
      await photo.locator('.ed-photo-cap-add').click();
      await page.locator('.ed-photo-cap-input').fill('회의 사진');
      await page.keyboard.press('Enter');
      await expect(photo.locator('.ed-photo-cap')).toHaveText('회의 사진');
      expect((await content(page))[1].attrs.alt).toBe('회의 사진');
      expect(await page.evaluate(() => window.renderOut())).toMatch(/ed-photo-cap[^>]*>회의 사진</);
      // Esc는 그대로 둔다
      await photo.click();
      await page.keyboard.press('Escape');
    });

    // 사진 설명 단추(UI-설명추가단추): 평소엔 안 보이고(자리는 그대로) 올리거나·고르거나·포커스가 갈 때만 보이며, 스크롤해도 위 띠(제목칸·서식 줄) 위로 새지 않는다.
    test('설명 추가 단추: 평소 숨김 → 마우스 올림·고름·키보드 포커스에서만 보이고, 숨겨도 자리·키보드 접근은 그대로', async ({page}) => {
      await open(page, docOf(para('윗글'), img('p1'), para('아랫글')));
      const photo = page.locator('.ed-input .ed-photo');
      const add = photo.locator('.ed-photo-cap-add');
      await expect(add).toHaveCSS('opacity', '0');
      await expect(add).toHaveCSS('pointer-events', 'none');
      const below = await page.locator('.ed-input p').last().boundingBox();
      if (viewport.width > 600) {
        await photo.hover();
        await expect(add).toHaveCSS('opacity', '1');
        await page.mouse.move(5, 5);
        await expect(add).toHaveCSS('opacity', '0');
      }
      // 숨김은 자리를 만들지 않는다(아랫글이 밀리지 않음) + 키보드 포커스가 가면 보인다 + 이름이 있다
      await add.focus();
      await expect(add).toHaveCSS('opacity', '1');
      await expect(add).toHaveAccessibleName('+ 설명 추가');
      await page.evaluate(() => document.activeElement.blur());
      await page.mouse.move(5, 5);
      await expect(add).toHaveCSS('opacity', '0');
      const after = await page.locator('.ed-input p').last().boundingBox();
      expect(Math.abs(after.y - below.y)).toBeLessThan(1);
    });

    test('설명 추가 단추: 글을 내려 사진이 위 띠 밑으로 들어가도 단추가 띠(제목칸·서식 줄) 위에 그려지지 않는다', async ({page}) => {
      const longText = Array.from({length: 40}, (_, i) => para('줄 ' + i));
      await open(page, docOf(...longText.slice(0, 8), img('p1'), ...longText.slice(8)));
      const photo = page.locator('.ed-input .ed-photo');
      await photo.scrollIntoViewIfNeeded();
      await photo.click();
      const add = photo.locator('.ed-photo-cap-add');
      await expect(add).toHaveCSS('opacity', '1');
      // 단추가 띠 밑에 가려지는 자리까지 글을 내린다: 단추 가운데 점이 띠 안에 들어올 때까지
      const res = await page.evaluate(() => {
        const band = document.querySelector('.ed-stick'), btn = document.querySelector('.ed-photo-cap-add');
        const scroller = (() => { for (let n = band.parentElement; n; n = n.parentElement) { const s = getComputedStyle(n).overflowY; if (/(auto|scroll)/.test(s) && n.scrollHeight > n.clientHeight + 1) return n; } return document.scrollingElement; })();
        const b = band.getBoundingClientRect();
        const r0 = btn.getBoundingClientRect();
        scroller.scrollTop += r0.top + r0.height / 2 - (b.top + b.height / 2);
        const r = btn.getBoundingClientRect(), bb = band.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const hit = document.elementFromPoint(x, y);
        return {inBand: y >= bb.top && y <= bb.bottom, hitInBand: !!hit && band.contains(hit), hitIsBtn: hit === btn};
      });
      expect(res.inBand).toBe(true);
      expect(res.hitIsBtn).toBe(false);
      expect(res.hitInBand).toBe(true);
    });

    // 같은 종류 전수(글 칸 안에 떠 있는 손잡이): 블록 손잡이(z5)도 글을 내려 띠 밑으로 들어가면 띠 위에 그려지지 않는다(글 칸이 쌓임을 가둠).
    test('블록 손잡이: 글을 내려 띠 밑으로 들어가도 띠 위에 그려지지 않는다', async ({page}) => {
      await page.goto(`${fixture}?photos=1&blocks=on&doc=${encodeURIComponent(JSON.stringify(docOf(...Array.from({length: 40}, (_, i) => para('줄 ' + i)), img('p1'))))}`);
      await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
      const target = page.locator('.ed-input p').nth(12);
      await target.scrollIntoViewIfNeeded();
      await target.hover();
      const grip = page.locator('.ed-grip');
      test.skip(!(await grip.isVisible()), '이 화면 크기에는 손잡이 없음');
      const res = await page.evaluate(() => {
        const band = document.querySelector('.ed-stick'), g = document.querySelector('.ed-grip');
        const scroller = (() => { for (let n = band.parentElement; n; n = n.parentElement) { const st = getComputedStyle(n).overflowY; if (/(auto|scroll)/.test(st) && n.scrollHeight > n.clientHeight + 1) return n; } return document.scrollingElement; })();
        const b = band.getBoundingClientRect(), r0 = g.getBoundingClientRect();
        scroller.scrollTop += r0.top + r0.height / 2 - (b.top + b.height / 2);
        const r = g.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {inBand: r.top + r.height / 2 <= band.getBoundingClientRect().bottom, hitIsGrip: g.contains(hit)};
      });
      expect(res.inBand).toBe(true);
      expect(res.hitIsGrip).toBe(false);
    });

    test('설명 추가 단추: 사진 묶음 안에서는 사진 안쪽 아래에 떠서 묶음 줄에 세로 스크롤을 만들지 않는다', async ({page}) => {
      await open(page, docOf(para('윗글'), {type: 'photo_row', content: [img('p1'), img('p2')]}, para('아랫글')));
      const row = page.locator('.ed-input .ed-photo-row');
      await expect(row.locator('.ed-photo-cap-add').first()).toHaveCSS('opacity', '0');
      const m = await row.evaluate(el => ({sh: el.scrollHeight, ch: el.clientHeight}));
      expect(m.sh).toBeLessThanOrEqual(m.ch + 1);
    });

    test('한 줄에 사진 여러 장: 줄바꿈 없이 한 줄, 폭을 넘으면 좌우로 민다', async ({page}) => {
      await open(page, docOf({type: 'photo_row', content: Array.from({length: 14}, (_, i) => img('p' + i))}));
      const row = page.locator('.ed-input .ed-photo-row');
      expect((await content(page))[0].content).toHaveLength(14);
      const m = await row.evaluate(el => ({sw: el.scrollWidth, cw: el.clientWidth, tops: [...el.children].map(c => Math.round(c.getBoundingClientRect().top)), ox: getComputedStyle(el).overflowX}));
      expect(m.ox).toBe('auto');
      expect(new Set(m.tops).size).toBe(1);
      expect(m.sw).toBeGreaterThan(m.cw);
    });

    test('사진 옆에 글: wrap=left는 사진이 왼쪽에 뜨고 글이 옆으로 흐르며, 읽는 쪽도 같은 모양', async ({page}) => {
      await open(page, docOf(img('p1', {wrap: 'left'}), para('긴 글 '.repeat(80))));
      const m = await page.evaluate(() => { const f = document.querySelector('.ed-input .ed-photo'), p = document.querySelector('.ed-input p'); return {float: getComputedStyle(f).float, fw: f.getBoundingClientRect().width, pw: p.getBoundingClientRect().width, box: document.querySelector('.ed-input').getBoundingClientRect().width}; });
      expect(m.float).toBe('left');
      expect(m.fw / m.box).toBeGreaterThan(0.3);
      expect(m.fw / m.box).toBeLessThan(0.45);
      expect(await page.evaluate(() => window.renderOut())).toMatch(/class="ed-photo[^"]*\bed-wrap-left\b/);
    });
  });
}
