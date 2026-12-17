// V91-BL1 ②(#3786): 블로그 불러오기 속도. 화면 하나 = 읽기 요청 하나, 블로그 안 링크는 페이지를 새로 열지 않고 그 자리에서 바뀐다
// (첫 화면을 따로 묻지 않음, 주소·뒤로가기는 보통 링크와 같음). 서버 응답이 게시판 목록·글 목록을 함께 주지 않는 옛 판(Edge 배포 전)에서도 그려진다.
// 블로그 주소(/post/<key>)는 이 시험 서버에 없어, 가짜 주소(blog.test)에 저장소 파일을 직접 내려 준다. 가짜 글만 쓴다.
import {test, expect} from '@playwright/test';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname} from 'node:path';

const READ = 'https://xmlkxfjeagycwttklxjw.supabase.co/functions/v1/share-page-read';
const TYPES = {'.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.mjs':'text/javascript', '.svg':'image/svg+xml'};
const A = 'a'.repeat(10), B = 'b'.repeat(10), P1 = '1'.repeat(10), P2 = '2'.repeat(10), P3 = '3'.repeat(10);
const blog = {title:'시험 블로그', indexable:false, intro:'가짜 소개'};
const boards = [{key:A, name:'생각', count:2}, {key:B, name:'기록', count:1}];
const posts = {[A]:[{key:P2, title:'둘째 글', date:'2026-12-02'}, {key:P1, title:'첫 글', date:'2026-12-01'}], [B]:[{key:P3, title:'기록 글', date:'2026-12-03'}]};
const boardOf = {[P1]:A, [P2]:A, [P3]:B};
const name = key => boards.find(b => b.key === key).name;
const doc = text => [{type:'doc', doc:{v:'ed1', doc:{type:'doc', content:[{type:'paragraph', content:[{type:'text', text}]}]}}}];
// 새 판(이 PR의 서버): 화면 하나에 필요한 것을 한 응답에. old=true면 옛 판 모양(게시판 목록·글 목록 없음).
function answer(ask, old) {
  if (ask.blog === 'home') return {ok:true, blog, boards};
  if (ask.blog === 'board') return {ok:true, blog, ...(old ? {} : {boards}), board:{key:ask.board, name:name(ask.board)}, posts:posts[ask.board], more:false};
  const key = boardOf[ask.post], post = posts[key].find(p => p.key === ask.post);
  return {ok:true, blog:old ? {title:blog.title, indexable:false} : blog, ...(old ? {} : {boards, list:{posts:posts[key], more:false}}), board:{key, name:name(key)},
    post:{...post, updated:null, blocks:doc(post.title + ' 본문')}};
}
async function open(page, path, {old = false, width = 1280} = {}) {
  const asks = [];
  await page.setViewportSize({width, height:900});
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === READ) { const ask = route.request().postDataJSON(); asks.push(ask); return route.fulfill({status:200, contentType:'application/json', body:JSON.stringify(answer(ask, old))}); }
    if (!url.startsWith('https://blog.test')) return route.abort();
    const p = new URL(url).pathname;
    const file = /^\/(post|board)\//.test(p) || p === '/' ? 'blog/index.html' : p.replace(/^\/work\//, '');
    if (!existsSync(file) || !statSync(file).isFile()) return route.fulfill({status:404});
    return route.fulfill({status:200, contentType:TYPES[extname(file)] || 'text/plain', body:readFileSync(file)});
  });
  // STAB122: 보조 키로 연 새 탭은 이 page.route 밖이라, 전에는 진짜 망으로 blog.test를 물으러 나가 CI에서 이름 찾기가 늦으면
  // 새 탭이 첫 주소에 닿지 못해 'page' 사건이 30초 안에 안 왔다(merge 줄 실패). 새 탭(같은 브라우저 문맥)은 빈 문서로 바로 답한다.
  // 이 화면의 요청은 위 page.route가 먼저 받는다(page.route가 context.route보다 앞).
  await page.context().route('**/*', route => (route.request().url().startsWith('https://blog.test')
    ? route.fulfill({status:200, contentType:'text/html', body:'<!doctype html><title>새 탭</title>'}) : route.abort()));
  const documents = [];
  page.on('request', r => { if (r.resourceType() === 'document') documents.push(r.url()); });
  await page.goto('https://blog.test' + path);
  return {asks, documents};
}

test('글 열기: 읽기 요청 1번으로 머리·게시판·글 목록·본문을 한 번에 그린다', async ({page}) => {
  const {asks} = await open(page, '/post/' + P1);
  await expect(page.locator('.bl-art .sr-title')).toHaveText('첫 글');
  await expect(page.locator('.bl-head')).toContainText('가짜 소개');
  await expect(page.locator('.bl-side li')).toHaveCount(2);
  await expect(page.locator('.bl-board li')).toHaveCount(2);
  await expect(page.locator('.bl-board a[aria-current="page"]')).toHaveText(/첫 글/);
  expect(asks).toEqual([{blog:'post', post:P1}]);
  await expect(page).toHaveTitle('첫 글 · 시험 블로그');
});

test('게시판·글 이동: 페이지를 새로 열지 않고 요청 1번씩, 첫 화면을 다시 묻지 않음 · 뒤로가기는 이전 화면(다시 묻지 않음)', async ({page}) => {
  const {asks, documents} = await open(page, '/post/' + P1);
  await expect(page.locator('.bl-art .sr-title')).toHaveText('첫 글');
  await page.locator('.bl-side a', {hasText:'기록'}).click();
  await expect(page).toHaveURL('https://blog.test/board/' + B);
  await expect(page.locator('.bl-board li')).toHaveCount(1);
  await expect(page.locator('.bl-side a[aria-current="page"]')).toHaveText(/기록/);
  await page.locator('.bl-board a', {hasText:'기록 글'}).click();
  await expect(page).toHaveURL('https://blog.test/post/' + P3);
  await expect(page.locator('.bl-art .sr-title')).toHaveText('기록 글');
  await expect(page).toHaveTitle('기록 글 · 시험 블로그');
  expect(asks).toEqual([{blog:'post', post:P1}, {blog:'board', board:B}, {blog:'post', post:P3}]);
  expect(documents.length).toBe(1);
  await page.goBack();
  await expect(page).toHaveURL('https://blog.test/board/' + B);
  await expect(page.locator('.bl-cols')).toHaveAttribute('data-step', 'board');
  await page.goBack();
  await expect(page).toHaveURL('https://blog.test/post/' + P1);
  await expect(page.locator('.bl-art .sr-title')).toHaveText('첫 글');
  await page.goForward();
  await expect(page).toHaveURL('https://blog.test/board/' + B);
  expect(asks.length).toBe(3);
  expect(documents.length).toBe(1);
  // 첫 화면(제목 링크)도 그 자리에서.
  await page.locator('.bl-head a').click();
  await expect(page).toHaveURL('https://blog.test/');
  await expect(page.locator('.bl-cols')).toHaveAttribute('data-step', 'home');
  expect(asks.at(-1)).toEqual({blog:'home'});
  expect(documents.length).toBe(1);
});

test('새 탭으로 열기(보조 키)는 보통 링크 그대로: 이 화면은 바뀌지 않음', async ({page, context}) => {
  const {asks} = await open(page, '/board/' + A);
  await expect(page.locator('.bl-board li')).toHaveCount(2);
  const [tab] = await Promise.all([context.waitForEvent('page'), page.locator('.bl-board a', {hasText:'첫 글'}).click({modifiers:['ControlOrMeta']})]);
  await tab.close();
  await expect(page).toHaveURL('https://blog.test/board/' + A);
  expect(asks).toEqual([{blog:'board', board:A}]);
});

test('폰 412: 게시판 → 글 → ‹ 게시판 이 그 자리에서 한 단계씩', async ({page}) => {
  const {asks, documents} = await open(page, '/', {width:412});
  await page.locator('.bl-side a', {hasText:'생각'}).click();
  await expect(page.locator('.bl-cols')).toHaveAttribute('data-step', 'board');
  await page.locator('.bl-board a', {hasText:'둘째 글'}).click();
  await expect(page.locator('.bl-art .sr-title')).toHaveText('둘째 글');
  await expect(page.locator('.bl-board')).toBeHidden();
  await page.locator('.bl-art .bl-back').click();
  await expect(page).toHaveURL('https://blog.test/board/' + A);
  await expect(page.locator('.bl-board')).toBeVisible();
  expect(asks.map(a => a.blog)).toEqual(['home', 'board', 'post', 'board']);
  expect(documents.length).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('옛 판 서버(게시판·글 목록을 함께 주지 않음)여도 같은 화면: 모자란 것만 함께 묻는다', async ({page}) => {
  const {asks} = await open(page, '/post/' + P1, {old:true});
  await expect(page.locator('.bl-art .sr-title')).toHaveText('첫 글');
  await expect(page.locator('.bl-side li')).toHaveCount(2);
  await expect(page.locator('.bl-board li')).toHaveCount(2);
  await expect(page.locator('.bl-head')).toContainText('가짜 소개');
  expect(asks[0]).toEqual({blog:'post', post:P1});
  expect(asks.slice(1).sort((x, y) => x.blog.localeCompare(y.blog))).toEqual([{blog:'board', board:A}, {blog:'home'}]);
});
