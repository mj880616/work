// BLP1(요청 #3982): 사진이 많은 노트를 블로그·링크로 올리면 앞쪽 사진은 보이고 뒤쪽(주로 한 줄 여러 장) 사진은 빈 사진 칸으로 보이던 문제.
// 원인: 게시 사본을 만들 때 올릴 사진 목록(app/note-publish-model.mjs notePhotoSrcs)이 20장에서 끊겨, 21번째부터는 share: 사본 없이 drive: 자리로
// 남았다(블로그 글 화면은 그 자리를 '사진' 빈 칸으로 그린다). 받는 서버(share-page-read)는 60장까지 서명한다.
// 이 시험은 앱이 실제로 쓰는 사본 계산(notePhotoPlan → blogBlocks)을 그대로 거친 결과를 읽기 함수 응답으로 내려, 한 장·한 줄 3장·표·접기 안 사진과
// 많은 사진(58장)이 블로그 글·공유 페이지에서 빈 칸 없이 모두 보이는지 폰 412·PC 1280에서 본다. 값은 모두 합성.
// BLP2: 한도를 한 값(ed-schema PUBLISH_PHOTO_MAX, 500)으로 올렸다 — 예전 60장 한도를 넘는 121장 글도 모두 보이는지 함께 본다.
import {test, expect} from '@playwright/test';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname} from 'node:path';
import {blogBlocks, notePhotoPlan} from '../../app/blog-app-model.mjs';

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const READ = SB + '/functions/v1/share-page-read';
const TYPES = {'.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.mjs':'text/javascript', '.svg':'image/svg+xml'};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAEElEQVR4nGM4YaMBRww4OQAZ7g4RX8PtlgAAAABJRU5ErkJggg==', 'base64');
const ID = n => `41000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const KEY = 'd'.repeat(64);
const img = n => ({type:'image', attrs:{src:`drive:FAKE${n}`, alt:'', align:null, width:null, wrap:null, row:null, wait:null, wide:null}});
const text = t => ({type:'paragraph', attrs:{style:'body2', align:null, indent:0}, content:[{type:'text', text:t}]});

// 앞쪽 한 장 사진 2개 → 글 → 한 줄 3장 사진 rows줄 → 표 안 사진 → 접기 안 사진(접기는 펼친 채 저장).
function makeNote(rows) {
  let n = 0;
  const content = [text('첫 문단'), img(++n), text('둘째 문단'), img(++n)];
  for (let r = 0; r < rows; r++) content.push({type:'photo_row', attrs:{tile:null, wide:null}, content:[img(++n), img(++n), img(++n)]});
  content.push({type:'table', content:[{type:'table_row', content:[{type:'table_cell', attrs:{colspan:1, rowspan:1}, content:[img(++n)]}]}]});
  content.push({type:'toggle', attrs:{open:true}, content:[text('접은 줄'), img(++n)]});
  const attachments = Array.from({length:n}, (_, i) => ({drive_file_id:`FAKE${i + 1}`, mime_type:'image/jpeg'}));
  return {note:{id:'n1', title:'가짜 글', raw_text:'', attachments, doc:{v:'ed1', doc:{type:'doc', content}}}, count:n};
}
// 블로그 올리기(app/blog-store.js mirror)와 같은 셈: 올릴 사진 목록마다 사본 하나.
function published(note) {
  const {srcs} = notePhotoPlan(note);
  const map = new Map(srcs.map((src, i) => [src, {id:ID(i + 1), key:KEY}]));
  const blocks = blogBlocks(note, map);
  const media = Object.fromEntries(srcs.map((_, i) => [ID(i + 1), `${SB}/storage/v1/object/sign/share-page-media/p/${ID(i + 1)}.png?token=t`]));
  return {blocks, media};
}
const noKey = v => JSON.parse(JSON.stringify(v, (k, x) => (k === 'key' ? undefined : x)));
const board = {key:'a'.repeat(10), name:'게시판'};

async function open(page, width, where, {blocks, media}) {
  await page.setViewportSize({width, height:900});
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === READ) {
      const body = where === 'blog'
        ? {ok:true, blog:{title:'시험 블로그'}, board, post:{key:'b'.repeat(10), title:'가짜 글', date:'2026-12-01', blocks}, media}
        : {ok:true, page:{title:'가짜 글', blocks:noKey(blocks)}, media};
      return route.fulfill({status:200, contentType:'application/json', body:JSON.stringify(body)});
    }
    if (url.startsWith(SB + '/storage/v1/object/sign/')) return route.fulfill({status:200, contentType:'image/png', body:PNG});
    if (!url.startsWith('https://look.test')) return route.abort();
    const path = new URL(url).pathname;
    const file = /^\/post\//.test(path) ? 'blog/index.html' : path === '/share/' ? 'share/index.html' : path.replace(/^\/(work\/)?/, '');
    if (!existsSync(file) || !statSync(file).isFile()) return route.fulfill({status:404});
    return route.fulfill({status:200, contentType:TYPES[extname(file)] || 'text/plain', body:readFileSync(file)});
  });
  await page.goto(where === 'blog' ? 'https://look.test/post/' + 'b'.repeat(10) : 'https://look.test/share/#t=' + 'e'.repeat(64));
  const doc = page.locator('.sr-doc .ed-doc');
  await expect(doc).toBeVisible();
  return doc;
}

const cases = [{name:'한 장·한 줄 3장 8줄·표·접기(28장)', rows:8}, {name:'많은 사진(58장)', rows:18}, {name:'옛 한도 넘는 사진(121장)', rows:39}];
for (const where of ['blog', 'share']) for (const width of [412, 1280]) for (const c of cases) {
  test(`${where === 'blog' ? '블로그 글' : '공유 페이지'} ${width}px: ${c.name} — 빈 사진 칸 없이 모두 보임`, async ({page}) => {
    const {note, count} = makeNote(c.rows);
    expect(notePhotoPlan(note)).toMatchObject({over:0});
    expect(notePhotoPlan(note).srcs).toHaveLength(count);
    const doc = await open(page, width, where, published(note));
    await expect(doc.locator('figure.ed-photo.is-place')).toHaveCount(0);
    await expect(doc.locator('img.ed-photo-img')).toHaveCount(count);
    await expect(doc.locator('.ed-photo-row img.ed-photo-img')).toHaveCount(c.rows * 3);
    // 사진은 늦게 받기(loading=lazy)라 화면 밖 것은 아직 안 받았을 수 있다: 주소가 모두 서명 주소인지 보고, 맨 끝 사진은 끝까지 내려 받아지는지 본다.
    expect(await doc.locator('img.ed-photo-img').evaluateAll(list => list.every(i => i.src.includes('/storage/v1/object/sign/share-page-media/')))).toBe(true);
    const last = doc.locator('img.ed-photo-img').last();
    await last.scrollIntoViewIfNeeded();
    await expect.poll(() => last.evaluate(i => i.complete && i.naturalWidth > 0)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

// 재발 방지 점검표 RC11-06(docs/design/regression-checklist.md, 요청 #4207): 옆으로 미는 사진 줄은 스크롤 막대를 숨기고, 끝까지 밀면
// 마지막 사진이 줄 칸 가장자리에서 잘리지 않는다(마지막 사진 오른쪽 끝 ≤ 줄 칸 오른쪽 끝). 블로그 글·공유 페이지, 폰 412·PC 1280.
for (const where of ['blog', 'share']) for (const width of [412, 1280]) test(`RC11-06 ${where === 'blog' ? '블로그 글' : '공유 페이지'} ${width}px: 한 줄 사진 줄 끝까지 밀면 마지막 사진이 잘리지 않고 스크롤 막대가 없다`, async ({page}) => {
  const {note} = makeNote(2);
  const doc = await open(page, width, where, published(note));
  const row = doc.locator('.ed-photo-row').first();
  await expect(row.locator('img.ed-photo-img')).toHaveCount(3);
  await row.scrollIntoViewIfNeeded();
  const m = await row.evaluate(el => {
    el.scrollLeft = el.scrollWidth;
    const r = el.getBoundingClientRect(), figs = [...el.querySelectorAll('figure.ed-photo')], last = figs.at(-1).getBoundingClientRect(), first = figs[0];
    const cs = getComputedStyle(el), bar = el.offsetHeight - el.clientHeight - parseFloat(cs.borderTopWidth) - parseFloat(cs.borderBottomWidth);
    return {rowRight: r.right, lastRight: last.right, lastLeft: last.left, rowLeft: r.left, bar, scrolls: el.scrollWidth > el.clientWidth, sbw: cs.scrollbarWidth};
  });
  expect(m.lastRight, '마지막 사진 오른쪽 끝 ≤ 줄 칸 오른쪽 끝').toBeLessThanOrEqual(m.rowRight + 1);
  expect(m.bar, '스크롤 막대 높이 0').toBeLessThanOrEqual(0);
});
