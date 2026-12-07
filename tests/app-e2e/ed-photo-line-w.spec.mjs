// NOTE-글폭 사진(V88-L2, 사용자 결정 "사진도 맞춰", 이슈 #3698): 단독 사진·사진 한 줄 묶음·그림 묶음이 글 폭 선(--line-w)을 넘지 않는다.
// 폭을 줄이면 같이 줄고(묶음은 칸 비율 유지), 사용자가 직접 정한 더 작은 크기는 그대로. 표·코드는 지금처럼 넘을 수 있다(바뀌지 않음).
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

test.use({viewport: {width: 1280, height: 900}});
const fixture = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const para = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const img = (id, attrs = {}) => ({type: 'image', attrs: {src: `share:${id}`, alt: '', ...attrs}});
const LONG = '노동조합 활동은 조합원의 생활을 지키는 일입니다. '.repeat(10);
const wideTable = {type: 'table', content: [{type: 'table_row', content: Array.from({length: 8}, (_, i) => ({type: 'table_header', attrs: {colwidth: [160]}, content: [para(`머리 ${i + 1}`)]}))}]};
const value = {v: 'ed1', doc: {type: 'doc', content: [
  para(LONG),
  img('big', {width: 900}),
  img('small', {width: 120}),
  img('right', {width: 120, align: 'right'}),
  {type: 'photo_row', content: [img('a'), img('b'), img('c')]},
  {type: 'photo_row', content: [img('d', {width: 400}), img('e', {width: 400})]},
  {type: 'photo_row', content: [img('f', {row: 0}), img('g', {row: 0}), img('h', {row: 0}), img('i', {row: 1})], attrs: {tile: 400}},
  wideTable,
]}};
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#bbb"/></svg>';

async function open(page, mode, em) {
  await page.route('https://img.test/**', r => r.fulfill({contentType: 'image/svg+xml', body: SVG}));
  await page.goto(`${fixture}?photos=1&doc=${encodeURIComponent(JSON.stringify(value))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
  await page.evaluate(({mode, em, value}) => {
    document.documentElement.style.setProperty('--line-em', String(em));
    if (mode === 'edit') { document.querySelector('.ed-box').classList.add('line-w'); return; }
    // 읽기 화면: 같은 글을 읽기 부품(renderDoc)으로 그려 .line-w 안에 둔다.
    return import('/app/ed-render.mjs').then(({renderDoc}) => {
      const media = {}; for (const id of 'big small right a b c d e f g h i'.split(' ')) media[id] = 'https://img.test/' + id + '.svg';
      const host = document.createElement('div'); host.className = 'line-w'; host.id = 'read';
      const doc = renderDoc(value, media); doc.classList.add('ed-doc'); host.append(doc);
      document.querySelector('#host').style.display = 'none'; document.body.append(host);
    });
  }, {mode, em, value});
}
const root = mode => mode === 'edit' ? '.ed-input' : '#read .ed-doc';
// 글 줄(첫 문단)의 오른쪽 끝과 각 블록의 오른쪽 끝(px).
async function edges(page, mode) {
  return page.evaluate(sel => {
    const doc = document.querySelector(sel), line = doc.querySelector(':scope > p, :scope > .ed-p').getBoundingClientRect().right;
    const right = el => Math.round(el.getBoundingClientRect().right * 10) / 10;
    const q = s => [...doc.querySelectorAll(s)];
    return {
      line,
      photos: q(':scope > .ed-photo').map(el => ({right: right(el), w: el.getBoundingClientRect().width})),
      rows: q(':scope > .ed-photo-row:not(.ed-stack)').map(el => ({right: right(el), kids: [...el.children].map(k => k.getBoundingClientRect().width)})),
      stacks: q(':scope > .ed-stack-wrap').map(el => ({right: right(el.querySelector('.ed-stack-frame')), scroll: el.querySelector('.ed-stack').scrollWidth - el.querySelector('.ed-stack').clientWidth})),
      table: right(doc.querySelector(':scope table')),
    };
  }, root(mode));
}

for (const mode of ['edit', 'read']) {
  test(`글 폭을 좁히면 사진·사진 묶음·그림 묶음이 글 폭 선을 넘지 않는다, 표는 그대로 넘는다 (${mode})`, async ({page}) => {
    await open(page, mode, 20);
    await expect(page.locator(`${root(mode)} .ed-photo-img`).first()).toBeVisible();
    const e = await edges(page, mode);
    for (const p of e.photos) expect(p.right).toBeLessThanOrEqual(e.line + 1);
    for (const r of e.rows) expect(r.right).toBeLessThanOrEqual(e.line + 1);
    for (const s of e.stacks) expect(s.right).toBeLessThanOrEqual(e.line + 1);
    // 사용자가 정한 더 작은 크기(120)는 그대로.
    expect(Math.round(e.photos[1].w)).toBe(120);
    // 오른쪽 맞춤 사진은 글 줄 오른쪽 끝에 닿는다(창 오른쪽 끝이 아님).
    expect(Math.abs(e.photos[2].right - e.line)).toBeLessThan(2);
    // 큰 사진(900)은 글 폭까지로 줄어듦.
    expect(Math.round(e.photos[0].right)).toBeLessThanOrEqual(Math.round(e.line) + 1);
    // 표는 기본이 지금처럼 글 폭을 넘을 수 있다(바뀌지 않음).
    expect(e.table).toBeGreaterThan(e.line + 50);
  });

  test(`사진 두 장 묶음은 폭을 줄이면 칸 비율을 유지하며 같이 준다 (${mode})`, async ({page}) => {
    await open(page, mode, 20);
    await expect(page.locator(`${root(mode)} .ed-photo-img`).first()).toBeVisible();
    const e = await edges(page, mode);
    const [a, b] = e.rows[1].kids;
    expect(a + b).toBeLessThanOrEqual(e.line + 1);
    expect(Math.abs(a - b)).toBeLessThan(2);
    // 넓히면(60자) 저장한 크기(400+400)까지 다시 펴짐.
    await page.evaluate(() => document.documentElement.style.setProperty('--line-em', '80'));
    const wide = await edges(page, mode);
    expect(Math.round(wide.rows[1].kids[0])).toBe(400);
  });
}
