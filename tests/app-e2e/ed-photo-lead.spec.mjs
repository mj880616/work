// 요청 3713 사진 묶음 모양 하나 더: '대표 1장 + 작은 사진 격자(+N)'. 묶음 첫 사진이 왼쪽 큰 칸, 나머지는 오른쪽 작은 칸 2×2,
// 4장 넘는 작은 사진은 접고 마지막 작은 칸에 '+N'. 묶음 메뉴·묶음 안 사진 메뉴(우클릭)에서 켜고 끄고, [대표 사진으로]로 대표를 바꾼다.
// 편집기·읽기 화면(공유 페이지도 같은 ed-render)이 같은 모양. 공용 편집기 시험 문서, 합성 데이터만.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const img = (i, extra = {}) => ({type: 'image', attrs: {src: `share:p${i}`, alt: '', ...extra}});
const para = text => ({type: 'paragraph', attrs: {style: 'body'}, content: [{type: 'text', text}]});
const doc = content => ({v: 'ed1', doc: {type: 'doc', content}});
const pics = (n, extra = () => ({})) => Array.from({length: n}, (_, i) => img(i + 1, extra(i)));
const LEAD = n => doc([para('윗글'), {type: 'photo_row', attrs: {look: 'lead'}, content: pics(n)}, para('아랫글')]);
const ROW = doc([para('윗글'), {type: 'photo_row', content: pics(3)}, para('아랫글')]);
const STACK = doc([para('윗글'), {type: 'photo_row', attrs: {tile: 200}, content: pics(3, i => ({row: i}))}, para('아랫글')]);
const rowValue = page => page.evaluate(() => { const r = window.ed.getValue().doc.content.find(n => n.type === 'photo_row'); return r ? {look: r.attrs?.look ?? null, tile: r.attrs?.tile ?? null, srcs: r.content.map(c => c.attrs.src.slice(-2)), rows: r.content.map(c => c.attrs.row ?? null)} : null; });
async function open(page, d) {
  await page.goto(`${fixture}?photos=1&blocks=off&doc=${encodeURIComponent(JSON.stringify(d))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await expect(page.locator('.ed-input .ed-photo-img').first()).toBeVisible();
}
const photo = (page, n) => page.locator('.ed-input .ed-photo').nth(n);
const cmd = (page, key) => page.locator(`.ed-block-menu [data-ed-block-cmd="${key}"]`);
// 보이는 사진 칸(접힌 것 빼고)의 자리·크기
const boxes = (scope, sel) => scope.locator(sel).evaluateAll(els => els.filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return {x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right)}; }));
const moreText = (scope, sel) => scope.locator(sel).evaluateAll(els => { const v = els.filter(e => e.offsetParent); return v.map(e => getComputedStyle(e, '::after').content).filter(c => c && c !== 'none' && c !== 'normal'); });

// 큰 칸은 왼쪽, 작은 칸들보다 폭·높이가 두 배쯤, 작은 칸은 큰 칸 오른쪽 2×2.
function expectLeadShape(z) {
  const [lead, ...small] = z;
  expect(small.length).toBeGreaterThan(0);
  for (const s of small) {
    expect(s.x).toBeGreaterThan(lead.x + lead.w - 2);
    expect(lead.w).toBeGreaterThan(s.w * 1.8);
  }
  if (small.length >= 2) expect(Math.abs(lead.h - (small.at(-1).y + small.at(-1).h - lead.y))).toBeLessThan(6); // 큰 칸 높이 = 작은 칸 두 줄
}

for (const [label, viewport] of [['PC 1280', {width: 1280, height: 800}], ['폰 412', {width: 412, height: 860}]]) {
  test.describe(label, () => {
    test.use({viewport});

    test('편집기: 대표 1장 + 작은 4칸, 넘는 사진은 마지막 칸에 +N으로 접고 [+N장 펼치기]로 편다', async ({page}) => {
      await open(page, LEAD(7));
      const sel = '.ed-input .ed-lead > .ed-photo';
      let z = await boxes(page, sel);
      expect(z).toHaveLength(5);
      expectLeadShape(z);
      // 화면 밖으로 넘치지 않는다(좌우 밀기 없음)
      const room = await page.locator('.ed-input').evaluate(e => e.getBoundingClientRect().right);
      for (const b of z) expect(b.r).toBeLessThanOrEqual(Math.ceil(room));
      expect(await moreText(page, sel)).toEqual(['"+2"']);
      const more = page.locator('.ed-input .ed-lead-wrap .ed-stack-more');
      await expect(more).toHaveText('+2장 펼치기');
      await more.click();
      z = await boxes(page, sel);
      expect(z).toHaveLength(7);
      expect(await moreText(page, sel)).toEqual([]);
      await expect(more).toHaveText('접기');
      // 작은 사진이 4장 이하면 +N·펼치기가 없다
      await open(page, LEAD(3));
      expect(await boxes(page, sel)).toHaveLength(3);
      expectLeadShape(await boxes(page, sel));
      await expect(page.locator('.ed-input .ed-lead-wrap .ed-stack-more')).toBeHidden();
    });

    test('읽기 화면(공유 페이지도 같은 그림)이 같은 대표 칸·같은 +N을 그린다', async ({page}) => {
      await open(page, LEAD(8));
      await page.evaluate(() => { window.renderOut(); });
      const out = page.locator('#out');
      const sel = '.ed-photo-row.ed-lead > .ed-photo';
      await expect(out.locator('.ed-photo-row.ed-lead')).toHaveCount(1);
      const z = await boxes(out, sel);
      expect(z).toHaveLength(5);
      expectLeadShape(z);
      expect(await moreText(out, sel)).toEqual(['"+3"']);
      // 접힌 사진도 문서에 남는다(크게 보기에서 넘겨 본다)
      await expect(out.locator(sel)).toHaveCount(8);
    });
  });
}

test.describe('PC 1280 메뉴', () => {
  test.use({viewport: {width: 1280, height: 800}});

  test('한 줄 묶음 사진 우클릭 → [대표 1장 + 작은 사진]을 켜면 그 묶음이 대표 모양으로 저장되고, 다시 누르면 한 줄로', async ({page}) => {
    await open(page, ROW);
    await photo(page, 1).click({button: 'right'});
    const lead = cmd(page, 'x:lead');
    await expect(lead).toBeVisible();
    await expect(lead).toHaveAttribute('aria-checked', 'false');
    await lead.click();
    await expect.poll(() => rowValue(page)).toEqual({look: 'lead', tile: null, srcs: ['p1', 'p2', 'p3'], rows: [null, null, null]});
    expectLeadShape(await boxes(page, '.ed-input .ed-lead > .ed-photo'));
    await photo(page, 2).click({button: 'right'});
    await expect(cmd(page, 'x:lead')).toHaveAttribute('aria-checked', 'true');
    await cmd(page, 'x:lead').click();
    await expect.poll(() => rowValue(page)).toEqual({look: null, tile: null, srcs: ['p1', 'p2', 'p3'], rows: [null, null, null]});
    await expect(page.locator('.ed-input .ed-lead')).toHaveCount(0);
  });

  test('위아래 묶음을 대표 모양으로 바꾸면 줄 번호·칸 크기가 지워진다(두 모양은 함께 쓰지 않는다)', async ({page}) => {
    await open(page, STACK);
    await photo(page, 0).click({button: 'right'});
    await cmd(page, 'x:lead').click();
    await expect.poll(() => rowValue(page)).toEqual({look: 'lead', tile: null, srcs: ['p1', 'p2', 'p3'], rows: [null, null, null]});
  });

  test('작은 사진 우클릭 → [대표 사진으로]는 그 사진을 맨 앞(큰 칸)으로 옮기고, 대표 사진에서는 흐리다', async ({page}) => {
    await open(page, LEAD(4));
    await photo(page, 0).click({button: 'right'});
    await expect(cmd(page, 'x:lead-pick')).toBeDisabled();
    await page.keyboard.press('Escape');
    await photo(page, 2).click({button: 'right'});
    await cmd(page, 'x:lead-pick').click();
    await expect.poll(() => rowValue(page)).toEqual({look: 'lead', tile: null, srcs: ['p3', 'p1', 'p2', 'p4'], rows: [null, null, null, null]});
    // 되돌리기 한 번 = 방금 바꾼 대표
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await rowValue(page)).srcs).toEqual(['p1', 'p2', 'p3', 'p4']);
  });

  test('한 줄 사진(묶음 아님)의 메뉴에는 대표 모양 항목이 없다', async ({page}) => {
    await open(page, doc([para('윗글'), img(1), para('아랫글')]));
    await photo(page, 0).click({button: 'right'});
    await expect(page.locator('.ed-block-menu')).toBeVisible();
    await expect(cmd(page, 'x:lead')).toHaveCount(0);
    await expect(cmd(page, 'x:lead-pick')).toHaveCount(0);
  });
});
