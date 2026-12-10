import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {removeRows, removePlan, mediaAfterRemove, MEDIA_ALL} from '../app/now-model.mjs';
// V93-MD5 매체 삭제(요청 #3862): 삭제할 매체 고르기 줄·끌 키·지운 뒤 고른 값. 매체·묶음은 가짜.

const oc = [{key: 'fake-u', name: '가짜 단체', group: 'labor'}, {key: 'fake-v', name: '가짜 둘', group: 'labor'}];
const nc = [{key: 'news-fake-a', name: '가짜 가', region: 'domestic'}, {key: 'news-fake-b', name: '가짜 나', region: 'domestic'}, {key: 'news-fake-z', name: '가짜 끔', region: 'tech'}];

test('삭제 고르기 줄: 켠 매체만(사회운동 + 언론), 한 줄 이름은 묶음 › 매체, 묶음 줄 없음, 찾기', () => {
  const r = removeRows({oc, on: ['fake-u'], nc, non: ['news-fake-a', 'news-fake-b']});
  assert.deepEqual(r.all.map(x => x.id), ['s:fake-u', 'n:news-fake-a', 'n:news-fake-b']);
  assert.deepEqual(r.all.map(x => x.name), ['노동 › 가짜 단체', '언론 국내 › 가짜 가', '언론 국내 › 가짜 나']);
  assert.ok(r.all.every(x => x.depth === 0 && x.enabled === true && x.current === false));
  assert.deepEqual(removeRows({oc, on: ['fake-u'], nc, non: ['news-fake-a', 'news-fake-b'], query: '나'}).all.map(x => x.id), ['n:news-fake-b']);
  assert.deepEqual(removeRows({}).all, []);
});

test('끌 키: s:·n:만, 겹침·묶음·글 칸 줄은 뺀다', () => {
  assert.deepEqual(removePlan(['s:fake-u', 'n:news-fake-a', 'g:labor', 'r:domestic', 't:all', 's:fake-u', 's:', null]), {outside: ['fake-u'], news: ['news-fake-a']});
  assert.deepEqual(removePlan(), {outside: [], news: []});
});

test('지운 뒤 고른 값: 지운 매체·매체가 다 빠진 묶음이면 전체, 아니면 그대로', () => {
  const after = {oc, on: ['fake-v'], nc, non: ['news-fake-b']};
  assert.equal(mediaAfterRemove('n:news-fake-a', ['n:news-fake-a'], after), MEDIA_ALL);
  assert.equal(mediaAfterRemove('n:news-fake-b', ['n:news-fake-a'], after), 'n:news-fake-b');
  assert.equal(mediaAfterRemove('r:domestic', ['n:news-fake-a'], after), 'r:domestic');
  assert.equal(mediaAfterRemove('r:domestic', ['n:news-fake-a', 'n:news-fake-b'], {...after, non: []}), MEDIA_ALL);
  assert.equal(mediaAfterRemove('g:labor', ['s:fake-u'], after), 'g:labor');
  assert.equal(mediaAfterRemove('g:labor', ['s:fake-u'], {...after, on: []}), MEDIA_ALL);
  assert.equal(mediaAfterRemove(MEDIA_ALL, ['s:fake-u'], after), MEDIA_ALL);
});

test('삭제는 내 작업공간 줄을 끄기만 한다(지우기 요청 없음, 내 작업공간 줄만)', () => {
  const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const os = read('app/outside-statements.js'), nc2 = read('app/news-clipping.js');
  const body = os.slice(os.indexOf('async function removeMedia'), os.indexOf('function pickFrom'));
  assert.match(body, /setMediaOn\(plan, false\)/);
  assert.match(body, /undo: async \(\) => \(await setMediaOn\(back, true\)\)/);
  assert.match(body, /writeSource\(w, key, on\)/);
  assert.match(body, /KPTUNews\?\.setSources\?\.\(plan\.news, on\)/);
  assert.doesNotMatch(body, /method: 'DELETE'/);
  const set = nc2.slice(nc2.indexOf('async function setSources'), nc2.indexOf('async function addKeyword'));
  assert.match(set, /const w = workspaceOf\(\)/);
  assert.match(set, /writeSource\(w, key, enabled === true\)/);
  assert.doesNotMatch(set, /DELETE/);
});

// V93-MD6 글 읽기 ⋯ [매체 삭제](요청 #3895): 지금 읽는 글의 매체 줄. 매체가 없거나 이미 끈 매체면 null(메뉴 항목 없음).
test('글의 매체: 켠 매체만 s:·n: 한 줄, 매체 없음·끈 매체·모르는 키·뉴스 아닌 키는 null', async () => {
  const {mediaOfItem} = await import('../app/now-model.mjs');
  const cats = {oc, on: ['fake-u'], nc, non: ['news-fake-a']};
  assert.deepEqual(mediaOfItem('outside', 'fake-u', cats), {id: 's:fake-u', name: '가짜 단체'});
  assert.deepEqual(mediaOfItem('news', 'news-fake-a', cats), {id: 'n:news-fake-a', name: '가짜 가'});
  assert.equal(mediaOfItem('outside', 'fake-v', cats), null); // 이미 끈 매체
  assert.equal(mediaOfItem('news', 'news-fake-b', cats), null);
  assert.equal(mediaOfItem('news', null, cats), null); // 손으로 넣은 기사 등 매체 없음
  assert.equal(mediaOfItem('news', '', cats), null);
  assert.equal(mediaOfItem('news', 'fake-u', {...cats, nc: [...nc, {key: 'fake-u', name: 'x'}], non: ['fake-u']}), null);
  assert.equal(mediaOfItem('outside', 'nope', cats), null);
  assert.equal(mediaOfItem('memo', 'fake-u', cats), null);
  assert.equal(mediaOfItem('news', 'news-fake-a'), null);
});
