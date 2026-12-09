// V91-BL1 ①(#3785): 노트에서 정한 사진 크기·정렬·놓는 방법이 밖 블로그 글과 공유 페이지에서도 노트 화면과 같은 크기·자리로 보인다.
// 노트 편집기가 실제로 저장하는 사진 값 모양(app/ed-editor.js 사진 칸: width·align·wrap·wide·posx·posy·whole·row, 묶음 tile)의 가짜 노트를
// 블로그는 게시 사본 만들기(app/blog-app-model.mjs blogBlocks)로 바꿔 그 결과를 읽기 함수 응답으로 내려 준다. 공유 페이지(서버 링크 길
// handler.ts noteBlocks)의 결과는 블로그 사본에서 key 칸만 뺀 것과 같다(tests/blog-app-model.test.mjs가 맞춰 봄. 화면 시험은 .ts를 부르지 않음). 노트 읽기 화면 규칙(ed-doc.css .line-w): PC(600px 이상)는 왼쪽·가운데 = 글 줄 왼쪽 끝,
// 오른쪽 = 글 줄 오른쪽 끝, 글 폭 넘게 = 칸 가운데. 폰은 가운데 = 칸 가운데, 어떤 사진도 화면 폭을 넘지 않는다.
import {test, expect} from '@playwright/test';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname} from 'node:path';
import {blogBlocks} from '../../app/blog-app-model.mjs';

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const READ = SB + '/functions/v1/share-page-read';
const TYPES = {'.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.mjs':'text/javascript', '.svg':'image/svg+xml'};
// 4x3 PNG(브라우저가 읽을 수 있는 올바른 파일).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAEElEQVR4nGM4YaMBRww4OQAZ7g4RX8PtlgAAAABJRU5ErkJggg==', 'base64');
const ID = n => `40000000-0000-4000-8000-00000000000${n}`;
const KEY = 'c'.repeat(64);
// 편집기가 저장하는 모양 그대로(쓰지 않는 칸은 null).
const img = (n, set) => ({type:'image', attrs:{src:`drive:FAKE${n}`, alt:'', align:null, width:null, wrap:null, row:null, wait:null, wide:null, posx:null, posy:null, whole:null, ...set}});
const text = t => ({type:'paragraph', attrs:{style:'body2', align:null, indent:0}, content:[{type:'text', text:t}]});
const note = {id:'n1', title:'가짜 글', raw_text:'', doc:{v:'ed1', doc:{type:'doc', content:[
  text('가나다라마바사 '.repeat(40)),
  img(1, {width:150, align:'left'}),
  img(2, {width:150, align:'center'}),
  img(3, {width:150, align:'right'}),
  img(4, {width:240, align:'center', wide:true}),
  img(5, {wrap:'left', posx:20, zoom:200}), // 칸에 맞춰 자른 사진(#3663): 2배·왼쪽 20%
  text('사진 옆 글 '.repeat(30)),
  {type:'photo_row', attrs:{tile:120, wide:null}, content:[img(6, {row:0}), img(7, {row:0}), img(8, {row:1})]},
]}}};
const ids = [1, 2, 3, 4, 5, 6, 7, 8].map(ID);
const media = Object.fromEntries(ids.map(id => [id, `${SB}/storage/v1/object/sign/share-page-media/p/${id}.png?token=t`]));
const blogPhotos = new Map(ids.map((id, i) => [`drive:FAKE${i + 1}`, {id, key:KEY}]));
const noKey = v => JSON.parse(JSON.stringify(v, (k, x) => (k === 'key' ? undefined : x)));

const board = {key:'a'.repeat(10), name:'게시판'};
function blogAnswer(ask) {
  if (ask.blog === 'home') return {ok:true, blog:{title:'시험 블로그', intro:null}, boards:[{...board, count:1}]};
  if (ask.blog === 'board') return {ok:true, blog:{title:'시험 블로그'}, board, posts:[{key:'b'.repeat(10), title:'가짜 글', date:'2026-12-01'}], more:false};
  return {ok:true, blog:{title:'시험 블로그'}, board, post:{key:'b'.repeat(10), title:'가짜 글', date:'2026-12-01', blocks:blogBlocks(note, blogPhotos)}, media};
}
const shareAnswer = () => ({ok:true, page:{title:'가짜 글', blocks:noKey(blogBlocks(note, blogPhotos))}, media});

async function open(page, width, where) {
  await page.setViewportSize({width, height:900});
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === READ) return route.fulfill({status:200, contentType:'application/json', body:JSON.stringify(where === 'blog' ? blogAnswer(route.request().postDataJSON()) : shareAnswer())});
    if (url.startsWith(SB + '/storage/v1/object/sign/')) return route.fulfill({status:200, contentType:'image/png', body:PNG});
    if (!url.startsWith('https://look.test')) return route.abort();
    const path = new URL(url).pathname;
    const file = /^\/post\//.test(path) ? 'blog/index.html' : path === '/share/' ? 'share/index.html' : path.replace(/^\/(work\/)?/, '');
    if (!existsSync(file) || !statSync(file).isFile()) return route.fulfill({status:404});
    return route.fulfill({status:200, contentType:TYPES[extname(file)] || 'text/plain', body:readFileSync(file)});
  });
  await page.goto(where === 'blog' ? 'https://look.test/post/' + 'b'.repeat(10) : 'https://look.test/share/#t=' + 'e'.repeat(64));
  const doc = page.locator('.sr-doc .ed-doc');
  await expect(doc.locator('img.ed-photo-img')).toHaveCount(8);
  await expect.poll(() => doc.locator('img.ed-photo-img').evaluateAll(list => list.every(i => i.complete && i.naturalWidth > 0))).toBe(true);
  return doc;
}
async function boxes(doc) {
  return doc.evaluate(d => {
    const r = n => { const b = n.getBoundingClientRect(); return {x:b.x, w:b.width, right:b.right, mid:b.x + b.width / 2}; };
    const figs = [...d.children].filter(n => n.matches('figure.ed-photo'));
    const stack = d.querySelector('.ed-stack');
    return {doc:r(d), line:r(d.querySelector('p')), left:r(figs[0]), center:r(figs[1]), right:r(figs[2]), wide:r(figs[3]), wrap:r(figs[4]),
      wrapFloat:getComputedStyle(figs[4]).float, wrapPos:getComputedStyle(figs[4]).getPropertyValue('--ed-pos-x').trim(),
      wrapZoom:figs[4].classList.contains('ed-zoom') ? getComputedStyle(figs[4].querySelector('img')).transform : '', wrapClip:getComputedStyle(figs[4].querySelector('img')).clipPath,
      tiles:stack ? [...stack.querySelectorAll('figure')].map(f => Math.round(f.getBoundingClientRect().width)) : [],
      over:document.documentElement.scrollWidth - innerWidth};
  });
}
const near = (a, b) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1.5);

for (const where of ['blog', 'share']) {
  test(`${where === 'blog' ? '블로그 글' : '공유 페이지'}: PC 1280 — 사진이 노트와 같은 크기·자리(글 줄 기준)`, async ({page}) => {
    const b = await boxes(await open(page, 1280, where));
    for (const k of ['left', 'center', 'right']) near(b[k].w, 150);
    near(b.left.x, b.line.x);
    near(b.center.x, b.line.x); // 노트 PC: 가운데 사진도 글 줄 왼쪽 끝(ed-doc.css .line-w)
    near(b.right.right, b.line.right);
    near(b.wide.w, 240);
    near(b.wide.mid, b.doc.mid); // 글 폭 넘게: 칸 가운데
    expect(b.wrapFloat).toBe('left');
    near(b.wrap.x, b.line.x);
    expect(b.wrapPos).toBe('20%');
    expect(b.wrapZoom).toMatch(/^matrix\(2, 0, 0, 2,/); // 노트에서 칸에 맞춰 자른 모양 그대로(원본 사진을 2배로 키워 칸 모양대로 잘라 보임)
    expect(b.wrapClip).toMatch(/^inset\(/);
    expect(b.tiles).toEqual([120, 120, 120]);
    expect(b.over).toBeLessThanOrEqual(0);
  });
  test(`${where === 'blog' ? '블로그 글' : '공유 페이지'}: 폰 412 — 같은 크기, 가운데는 칸 가운데, 화면 폭을 넘지 않음`, async ({page}) => {
    const b = await boxes(await open(page, 412, where));
    for (const k of ['left', 'center', 'right']) near(b[k].w, 150);
    near(b.left.x, b.doc.x);
    near(b.center.mid, b.doc.mid);
    near(b.right.right, b.doc.right);
    expect(b.wide.w).toBeLessThanOrEqual(b.doc.w + 0.5);
    expect(b.wrapFloat).toBe('left');
    expect(b.over).toBeLessThanOrEqual(0);
  });
}
