// READ-본문폭(2026-12-07): 밖 블로그 글 화면은 PC에서 왼쪽 정렬·화면 폭 전체를 쓰고, 글 줄만 읽기 폭(--ds-read-line-width 720px)으로 제한한다. 폰은 그대로.
// 블로그 주소(/post/<key>)는 이 시험 서버에 없어, 가짜 주소(blog.test)에 저장소 파일을 직접 내려 준다.
import {test, expect} from '@playwright/test';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname} from 'node:path';

const READ = 'https://xmlkxfjeagycwttklxjw.supabase.co/functions/v1/share-page-read';
const TYPES = {'.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.mjs':'text/javascript', '.svg':'image/svg+xml'};
const blocks = [{type:'summary', text:'요약 '.repeat(40)}, {type:'doc', doc:{type:'doc', content:[{type:'paragraph', content:[{type:'text', text:'가나다라마바사 '.repeat(60)}]}]}}];
const board = {key:'a'.repeat(10), name:'게시판'};
function answer(ask) {
  if (ask.blog === 'home') return {ok:true, blog:{title:'시험 블로그', intro:'소개'}, boards:[{...board, count:1}]};
  if (ask.blog === 'board') return {ok:true, blog:{title:'시험 블로그'}, board, posts:[{key:'b'.repeat(10), title:'글 하나', date:'2026-12-01'}], more:false};
  return {ok:true, blog:{title:'시험 블로그'}, board, post:{key:'b'.repeat(10), title:'시험 글', date:'2026-12-01', blocks}, media:null};
}
async function open(page, width) {
  await page.setViewportSize({width, height:900});
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === READ) return route.fulfill({status:200, contentType:'application/json', body:JSON.stringify(answer(route.request().postDataJSON()))});
    if (!url.startsWith('https://blog.test')) return route.abort();
    const path = new URL(url).pathname;
    const file = /^\/(post|board)\//.test(path) || path === '/' ? 'blog/index.html' : path.replace(/^\/work\//, '');
    if (!existsSync(file) || !statSync(file).isFile()) return route.fulfill({status:404});
    return route.fulfill({status:200, contentType:TYPES[extname(file)] || 'text/plain', body:readFileSync(file)});
  });
  await page.goto('https://blog.test/post/' + 'b'.repeat(10));
  await expect(page.locator('.bl-art .sr-summary')).toBeVisible();
}
const box = (page, sel) => page.locator(sel).first().boundingBox();

for (const width of [1280, 2500]) test(`블로그 글: PC ${width}px — 왼쪽 정렬·화면 폭 사용·글 줄 720px 이하`, async ({page}) => {
  await open(page, width);
  expect((await box(page, '.bl-main')).width).toBeGreaterThan(width - 4);
  expect((await box(page, '.bl-cols')).x).toBeLessThan(40);
  const summary = await box(page, '.bl-art .sr-summary');
  expect(summary.width).toBeLessThanOrEqual(720);
  expect((await box(page, '.bl-art .ed-doc p')).width).toBeLessThanOrEqual(720);
  if (width === 2500) expect((await box(page, '.bl-art')).width).toBeGreaterThan(1500);
});

test('블로그 글: 폰 412px은 화면 폭을 그대로 쓴다', async ({page}) => {
  await open(page, 412);
  const summary = await box(page, '.bl-art .sr-summary');
  expect(summary.x).toBeLessThan(20);
  expect(summary.width).toBeGreaterThan(412 - 40);
});
