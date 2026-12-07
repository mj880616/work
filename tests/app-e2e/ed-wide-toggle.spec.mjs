// NOTE-글폭 넘게 보기(V88-L2 ②, 이슈 #3698): 사진·사진 묶음·표마다 '글 폭 넘게 보기' — ⋯(블록) 메뉴 항목과 마우스를 올리면 오른쪽 위에 나오는 ↔ 단추가 같은 토글.
// 켠 블록만 글 폭 선을 넘어 본문 칸 끝까지(표는 칸 폭에 맞춤), 켠 상태는 노트 내용(블록 속성 wide)에 저장되어 새로 열어도 읽기 화면에도 같다.
// 폰·폴드 접은 화면(600px 미만)은 글 폭을 안 쓰니 없다. 합성 데이터만.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const para = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const img = (id, attrs = {}) => ({type: 'image', attrs: {src: `share:${id}`, alt: '', ...attrs}});
const LONG = '노동조합 활동은 조합원의 생활을 지키는 일입니다. '.repeat(10);
const cell = (t, w) => ({type: 'table_cell', attrs: w ? {colwidth: [w]} : {}, content: [para(t)]});
const table = {type: 'table', content: [{type: 'table_row', content: [0, 1, 2, 3].map(i => cell(`칸 ${i}`, 120))}]};
const docOf = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
const base = () => docOf(para(LONG), img('a', {width: 600}), {type: 'photo_row', content: [img('b'), img('c')]}, table, para('끝'));
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#bbb"/></svg>';
const content = page => page.evaluate(() => window.ed.getValue().doc.content);

// 글 줄 폭 부품(손잡이)이 붙으며 서버 기본 값(40자)을 넣으므로, 붙은 뒤에 시험 값을 넣는다.
async function setEm(page, em) {
  await expect(page.locator('[data-line-grip]')).toHaveCount(1);
  await page.evaluate(em => document.documentElement.style.setProperty('--line-em', String(em)), em);
}
async function open(page, doc = base(), em = 20) {
  await page.route('https://img.test/**', r => r.fulfill({contentType: 'image/svg+xml', body: SVG}));
  await page.goto(`${fixture}?photos=1&linew=1&blocks=on&doc=${encodeURIComponent(JSON.stringify(doc))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await setEm(page, em);
  await expect(page.locator('.ed-input .ed-photo-img').first()).toBeVisible();
}
// 글 줄 오른쪽 끝, 사진·묶음·표의 오른쪽 끝.
const edges = page => page.evaluate(() => {
  const doc = document.querySelector('.ed-input'), kids = [...doc.children], right = el => Math.round(el.getBoundingClientRect().right);
  return {line: right(kids[0]), photo: right(kids[1]), row: right(kids[2]), table: right(kids[3].querySelector('table')), col: right(doc)};
});
const menu = page => page.getByRole('menu', {name: '블록 메뉴'});
async function openMenuOn(page, sel) {
  // 사진 왼쪽 위 모서리를 누른다(글 폭 손잡이가 사진 한가운데에 겹칠 수 있다).
  await page.locator(sel).first().click({position: {x: 8, y: 8}});
  await page.locator(sel).first().hover({position: {x: 8, y: 8}});
  await page.locator('.ed-grip').click();
}

test.describe('PC 1280', () => {
  test.use({viewport: {width: 1280, height: 900}});

  test('기본: 사진·묶음은 글 폭 안, 표는 지금처럼 · 메뉴 항목으로 켜면 그 블록만 칸 끝까지, 끄면 글 폭으로', async ({page}) => {
    await open(page);
    const e0 = await edges(page);
    expect(e0.photo).toBeLessThanOrEqual(e0.line + 1);
    expect(e0.row).toBeLessThanOrEqual(e0.line + 1);
    await openMenuOn(page, '.ed-input .ed-photo-row .ed-photo');
    const item = menu(page).getByRole('menuitemcheckbox', {name: '글 폭 넘게 보기'});
    await expect(item).toHaveAttribute('aria-checked', 'false');
    await item.click();
    await expect.poll(async () => (await content(page))[2].attrs?.wide).toBe(true);
    const e1 = await edges(page);
    expect(e1.row).toBeGreaterThan(e1.line + 100);      // 켠 묶음만 글 폭을 넘어 칸 끝까지
    expect(e1.photo).toBeLessThanOrEqual(e1.line + 1);  // 다른 사진은 그대로
    // 다시 누르면 글 폭으로.
    await openMenuOn(page, '.ed-input .ed-photo-row .ed-photo');
    await expect(menu(page).getByRole('menuitemcheckbox', {name: '글 폭 넘게 보기'})).toHaveAttribute('aria-checked', 'true');
    await menu(page).getByRole('menuitemcheckbox', {name: '글 폭 넘게 보기'}).click();
    await expect.poll(async () => (await content(page))[2].attrs?.wide ?? null).toBe(null);
    expect((await edges(page)).row).toBeLessThanOrEqual(e0.line + 1);
  });

  test('↔ 단추: 사진에 마우스를 올리면 오른쪽 위에 나오고, 누르면 그 사진만 켜지고 저장된다(단추 이름·누름 상태 알림)', async ({page}) => {
    await open(page);
    const btn = page.getByRole('button', {name: '글 폭 넘게 보기'});
    await expect(btn).toBeHidden();
    const photo = page.locator('.ed-input > .ed-photo').first();
    await photo.hover();
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    const pr = await photo.boundingBox(), bb = await btn.boundingBox();
    expect(bb.x + bb.width).toBeLessThanOrEqual(pr.x + pr.width + 1);   // 사진 오른쪽 위 안쪽
    expect(bb.y).toBeLessThan(pr.y + 20);
    await btn.click();
    await expect.poll(async () => (await content(page))[1].attrs?.wide).toBe(true);
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    // 켜진 사진은 폭 600을 그대로 보여 준다(글 폭 20자보다 넓음).
    await expect.poll(async () => { const e = await edges(page); return e.photo - e.line; }).toBeGreaterThan(100);
    // 사진 밖(글)으로 옮기면 사라진다.
    await page.locator('.ed-input > p').first().hover();
    await expect(btn).toBeHidden();
  });

  test('표: 켜면 본문 칸 폭에 맞춰지고, 끄면 저장한 폭 그대로 · 읽기 화면·새로 열어도 같다', async ({page}) => {
    await open(page);
    const e0 = await edges(page);
    const tableEl = page.locator('.ed-input table').first();
    const w0 = (await tableEl.boundingBox()).width;
    expect(w0).toBeLessThan(e0.col - 100);              // 지금: 저장한 폭(4×120)
    await tableEl.hover();
    await page.getByRole('button', {name: '글 폭 넘게 보기'}).click();
    await expect.poll(async () => (await tableEl.boundingBox()).width).toBeGreaterThan(w0 + 200);
    const value = await page.evaluate(() => window.ed.getValue());
    expect(value.doc.content[3].attrs.wide).toBe(true);
    // 저장된 내용을 새로 열면 그대로 켜져 있다.
    await page.goto(`${fixture}?photos=1&linew=1&blocks=on&doc=${encodeURIComponent(JSON.stringify(value))}`);
    await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
    await setEm(page, 20);
    await expect.poll(async () => (await page.locator('.ed-input table').first().boundingBox()).width).toBeGreaterThan(w0 + 200);
    // 읽기 화면(renderDoc)도 같은 클래스.
    const html = await page.evaluate(() => window.renderOut());
    expect(html).toMatch(/class="ed-table-wrap ed-wide"/);
    expect(html).toMatch(/class="ed-photo-row"/);
  });

  test('읽기 화면: 켠 사진·묶음만 글 폭을 넘는다(저장 값 wide)', async ({page}) => {
    const doc = docOf(para(LONG), img('a', {width: 600, wide: true}), img('b', {width: 600}));
    await open(page, doc);
    await page.evaluate(async value => {
      const {renderDoc} = await import('/app/ed-render.mjs');
      const media = {a: 'https://img.test/a.svg', b: 'https://img.test/b.svg'};
      const host = document.createElement('div'); host.className = 'line-w'; host.id = 'read';
      const d = renderDoc(value, media); host.append(d);
      document.querySelector('#host').style.display = 'none'; document.body.append(host);
    }, doc);
    await expect(page.locator('#read .ed-photo-img').first()).toBeVisible();
    const r = await page.evaluate(() => { const k = [...document.querySelector('#read .ed-doc').children]; const right = el => Math.round(el.getBoundingClientRect().right); return {line: right(k[0]), a: right(k[1]), b: right(k[2])}; });
    expect(r.a).toBeGreaterThan(r.line + 100);
    expect(r.b).toBeLessThanOrEqual(r.line + 1);
  });

  test('저장 값: 사진 옆 글(wrap)·묶음 안 사진에는 wide를 두지 않고, 모르는 값은 버린다', async ({page}) => {
    await open(page, docOf(para('가'), img('a', {wrap: 'left', wide: true}), {type: 'photo_row', content: [img('b', {wide: true}), img('c')], attrs: {wide: true}}, para('나')));
    const c = await content(page);
    expect(c[1].attrs.wide ?? null).toBe(null);
    expect(c[2].attrs.wide).toBe(true);
    expect(c[2].content.every(k => !k.attrs.wide)).toBe(true);
  });
});

test.describe('폰 412 · 폴드 접은 화면 560', () => {
  for (const w of [412, 560]) test(`글 폭을 안 쓰는 ${w}px에는 메뉴 항목도 ↔ 단추도 없다`, async ({page}) => {
    await page.setViewportSize({width: w, height: 800});
    await open(page);
    await page.locator('.ed-input > .ed-photo').first().click();
    await page.locator('.ed-input > .ed-photo').first().hover();
    await expect(page.getByRole('button', {name: '글 폭 넘게 보기'})).toBeHidden();
    await page.locator('.ed-grip').click({trial: true}).catch(() => {});
    expect(await page.evaluate(() => !!document.querySelector('.ed-block-menu [role=menuitemcheckbox]'))).toBe(false);
  });
});
