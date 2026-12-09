// TGH1(요청 #3973): 노트 접기 블록 ▸ 줄을 제목 크기(제목 1~3)로. 합성 자료만.
// - 편집기: 커서가 접기 줄에 있을 때 [본문 ▾] → 제목 2 = 그 줄이 제목 2(다른 곳 제목과 같은 크기), 저장 뒤 다시 열어도 유지, 접기/펼치기 그대로,
//   [꺾쇠]는 제목 줄 높이 가운데. 블록 ⠿ 메뉴 [바꾸기] 본문·제목 1~3도 같은 일(접기는 그대로).
// - 읽기(노트 보기·블로그와 같은 그리기)·게시 받는 화면·HTML 내보내기에서도 같은 크기·같은 단계(h3 = 제목 2).
// - 옛 노트(▸ 줄이 본문)는 전처럼 본문 크기.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const p = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const h = (level, text) => ({type: 'heading', attrs: {level}, content: [{type: 'text', text}]});
const ed1 = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
const OLD = ed1(p('맨 위'), {type: 'toggle', content: [p('쟁점 줄'), p('안쪽 내용')]}, h(2, '보통 제목'));
const HEADED = ed1(p('맨 위'), {type: 'toggle', content: [h(2, '쟁점 줄'), p('안쪽 내용')]});

async function open(page, query, doc) {
  await page.goto(`${url}?${query}&doc=${encodeURIComponent(JSON.stringify(doc))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
}
const px = l => l.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
const mid = l => l.evaluate(el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; });
// 제목 줄 한 줄의 가운데(줄 높이 = 글자 크기 × line-height).
const lineMid = l => l.evaluate(el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.top + parseFloat(cs.paddingTop) + parseFloat(cs.lineHeight) / 2; });

for (const [label, viewport, touch] of [['PC 1280', {width: 1280, height: 800}, false], ['폰 412', {width: 412, height: 915}, true]]) {
  test.describe(label, () => {
    test.use({viewport, hasTouch: touch, isMobile: touch});
    const press = l => (touch ? l.tap() : l.click());

    test('[본문 ▾] → 제목 2: 접기 줄이 제목 2 크기 · 저장 뒤 다시 열어도 유지 · 접기/펼치기 그대로 · 읽기 화면도 같은 크기', async ({page}) => {
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      await open(page, 'blocks=off', OLD);
      const box = page.locator('.ed-input'), style = page.locator('.ed-style');
      const plainSize = await px(box.locator('p').first());
      await press(box.locator('.ed-toggle-body > p').first());
      await expect(style).toHaveText('본문 2 ▾');
      await press(style);
      await press(page.locator('.ed-menu').getByRole('button', {name: '제목 2'}));
      const head = box.locator('.ed-toggle-body > h3.ed-h2');
      await expect(head).toHaveText('쟁점 줄');
      await expect(style).toHaveText('제목 2 ▾');
      // 다른 곳의 제목 2와 같은 크기(본문보다 크다).
      const size = await px(head);
      expect(size).toBeGreaterThan(plainSize);
      expect(size).toBe(await px(box.locator(':scope > h3.ed-h2')));
      // 저장 모양: 접기 첫 줄 = 제목 2(다른 곳 제목과 같은 노드).
      const saved = await page.evaluate(() => window.ed.getValue());
      const t = saved.doc.content.find(n => n.type === 'toggle');
      expect(t.content[0]).toMatchObject({type: 'heading', attrs: {level: 2}});
      expect(t.content[1].content[0].text).toBe('안쪽 내용');
      // [꺾쇠]는 제목 줄 높이 가운데.
      const btn = box.locator('.ed-toggle-btn');
      expect(Math.abs(await mid(btn) - await lineMid(head))).toBeLessThanOrEqual(2);
      // 접기·펼치기 그대로.
      await press(btn);
      await expect(box.locator('.ed-toggle')).toHaveClass(/is-closed/);
      await expect(head).toBeVisible();
      await expect(box.locator('.ed-toggle-body > p')).toBeHidden();
      await press(btn);
      await expect(box.locator('.ed-toggle-body > p')).toHaveText('안쪽 내용');
      // 다시 열기: 저장한 글로 새로 연 편집기에서도 제목 2.
      await open(page, 'blocks=off', saved);
      await expect(page.locator('.ed-input .ed-toggle-body > h3.ed-h2')).toHaveText('쟁점 줄');
      expect(await px(page.locator('.ed-input .ed-toggle-body > h3.ed-h2'))).toBe(size);
      // 읽기 화면(노트 보기·블로그·게시와 같은 그리기): <summary> 안 같은 제목 2, 같은 크기, 꺾쇠는 줄 가운데, 누르면 열고 닫음.
      await page.evaluate(() => window.renderOut());
      const out = page.locator('#out'), sum = out.locator('details.ed-toggle > summary');
      await expect(sum.locator('h3.ed-h2')).toHaveText('쟁점 줄');
      expect(await px(sum.locator('h3.ed-h2'))).toBe(size);
      expect(Math.abs(await mid(sum.locator('.kptu-chev')) - await lineMid(sum.locator('h3.ed-h2')))).toBeLessThanOrEqual(2);
      await expect(out.locator('.ed-toggle-body p')).toHaveText('안쪽 내용');
      await press(sum);
      await expect(out.locator('.ed-toggle-body p')).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    });

    test('옛 노트(▸ 줄이 본문)는 그대로 본문 크기 · 블록 메뉴 [바꾸기] 제목 1 → 본문으로 되돌리기', async ({page}) => {
      await open(page, 'blocks=on', OLD);
      const box = page.locator('.ed-input');
      // 옛 모양 그대로: 편집기·읽기 모두 본문 크기.
      const bodySize = await px(box.locator('p').first());
      expect(await px(box.locator('.ed-toggle-body > p').first())).toBe(bodySize);
      await page.evaluate(() => window.renderOut());
      const sum = page.locator('#out details.ed-toggle > summary');
      await expect(sum).toHaveText('쟁점 줄');
      await expect(sum.locator('.ed-h')).toHaveCount(0);
      expect(await px(sum)).toBe(bodySize);
      if (touch) return; // 폰 블록 메뉴(꾹 누르기)는 note-block-hold·note-block-menu-kind 시험이 본다 — 메뉴 항목은 같은 표.
      // 블록 메뉴(PC 손잡이): 접기 블록 = 복제·삭제 · 바꾸기(본문 ✓·제목 1~3) · 다른 블록으로(본문).
      await box.locator('.ed-toggle-body > p').first().click();
      await box.locator('.ed-toggle-body > p').first().hover();
      await expect(page.locator('.ed-grip')).toHaveAttribute('data-ed-block', '1');
      await page.locator('.ed-grip').click();
      const menu = page.getByRole('menu', {name: '블록 메뉴'});
      await expect(menu.getByRole('menuitem')).toHaveText(['복제', '삭제', '본문', '제목 1', '제목 2', '제목 3', '본문']);
      await expect(menu.locator('.ed-block-sep')).toHaveText(['바꾸기', '다른 블록으로']);
      await expect(menu.locator('[data-ed-block-cmd="head:p"]')).toHaveAttribute('aria-pressed', 'true');
      await menu.locator('[data-ed-block-cmd="head:h1"]').click();
      await expect(box.locator('.ed-toggle-body > h2.ed-h1')).toHaveText('쟁점 줄');
      await expect(box.locator('.ed-toggle')).toHaveCount(1); // 접기는 그대로
      expect((await page.evaluate(() => window.ed.getValue().doc.content[1].content[0]))).toMatchObject({type: 'heading', attrs: {level: 1}});
      await box.locator('.ed-toggle-body > h2.ed-h1').hover();
      await page.locator('.ed-grip').click();
      await expect(menu.locator('[data-ed-block-cmd="head:h1"]')).toHaveAttribute('aria-pressed', 'true');
      await menu.locator('[data-ed-block-cmd="head:p"]').click();
      await expect(box.locator('.ed-toggle-body > p').first()).toHaveText('쟁점 줄');
      await expect(box.locator('.ed-toggle-body > .ed-h')).toHaveCount(0);
    });
  });
}

test.describe('읽기 밖', () => {
  test.use({viewport: {width: 412, height: 915}, hasTouch: true, isMobile: true});

  test('게시 받는 화면: 제목 접기 줄이 같은 제목 크기(h3 = 제목 2) · 닫힌 채 · 누르면 열림 · 옛 접기는 본문', async ({page}) => {
    const READ = SB + '/functions/v1/share-page-read', errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const doc = ed1(h(2, '보통 제목'), {type: 'toggle', attrs: {open: false}, content: [h(2, '쟁점 줄'), p('세부 내용')]},
      {type: 'toggle', content: [p('옛 접기'), p('옛 안쪽')]});
    await page.route(SB + '/**', route => route.request().url() === READ
      ? route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({ok: true, page: {title: '접기 노트', blocks: [{type: 'doc', doc}]}})})
      : route.abort());
    await page.goto(appOrigin + '/share/#t=' + 'e'.repeat(64));
    const box = page.locator('.sr-doc .ed-doc');
    const folds = box.locator('details.ed-toggle');
    await expect(folds).toHaveCount(2);
    const head = folds.first().locator('summary h3.ed-h2');
    await expect(head).toHaveText('쟁점 줄');
    expect(await px(head)).toBe(await px(box.locator(':scope > h3.ed-h2')));
    await expect(folds.first()).not.toHaveAttribute('open', '');
    await folds.first().locator('summary').tap();
    await expect(folds.first().locator('.ed-toggle-body p')).toHaveText('세부 내용');
    await expect(folds.nth(1).locator('summary .ed-h')).toHaveCount(0);
    expect(await px(folds.nth(1).locator('summary'))).toBeLessThan(await px(head));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  test('HTML 내보내기: 제목 접기 줄이 같은 제목 크기로 파일에 담긴다', async ({page, browser}) => {
    await open(page, 'blocks=off', HEADED);
    await page.evaluate(() => window.renderOut());
    const size = await px(page.locator('#out summary h3.ed-h2'));
    const html = await page.evaluate(async () => {
      const ex = await import('/app/note-board-export.js');
      const out = document.querySelector('#out');
      return ex.boardHtml(ex.elementSnapshot(out), '접기');
    });
    const other = await browser.newPage();
    await other.setContent(html);
    const head = other.locator('summary h3').filter({hasText: '쟁점 줄'});
    await expect(head).toHaveCount(1);
    expect(await px(head)).toBe(size);
    await other.close();
  });
});
