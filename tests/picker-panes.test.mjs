// V91-MD1 ② 매체 고르기 C안(두 칸): 왼쪽 묶음 · 오른쪽 매체 나누기와 이름 앞 첫 글자 네모의 순수 계산.
import test from 'node:test';
import assert from 'node:assert/strict';

const {splitPanes, paneOpen, markOf} = await import('../app/picker-panes.mjs');
const {pickRows} = await import('../app/now-model.mjs');

const oc = [{key: 'kctu', name: '가짜총연맹', group: 'labor'}, {key: 'lp', name: '가짜정당', group: 'party'}];
const nc = [
  {key: 'news-a', name: '가짜노동신문', region: 'domestic'},
  {key: 'news-b', name: '나라일보', region: 'domestic'},
  {key: 'news-en', name: 'Fake Wire', region: 'foreign'},
];
const rows = pickRows({tab: 'all', oc, on: ['kctu', 'lp'], nc, non: nc.map(s => s.key)}).all;

test('나누기: 깊이 0 줄은 왼쪽, 깊이 1 줄은 바로 앞 묶음 아래 오른쪽(묶음 줄 셋 + 묶음마다 개수, 중분류는 자기 묶음 줄 아래)', () => {
  const sp = splitPanes(rows);
  assert.deepEqual(sp.left.map(r => r.id), ['t:all', 't:movement', 'g:labor', 'g:party', 't:media', 'r:domestic', 'r:foreign']);
  assert.deepEqual(sp.left.map(r => r.count), [0, 0, 1, 1, 0, 2, 1]);
  assert.deepEqual(sp.kids.get('r:domestic').map(r => r.id), ['n:news-a', 'n:news-b']);
  assert.equal(sp.kids.has('t:all'), false, '묶음 줄(전체 글 등)은 아래 매체가 없다');
});

test('묶음별로 모은다: 사회운동 전체 아래 사회운동 중분류, 언론 전체 아래 언론 중분류만(중분류는 sub 표시, 동그라미 값 없음)', () => {
  const sp = splitPanes(rows).left;
  const at = id => sp.findIndex(r => r.id === id);
  assert.ok(at('t:movement') < at('g:labor') && at('g:party') < at('t:media') && at('t:media') < at('r:domestic'));
  assert.deepEqual(sp.filter(r => r.sub).map(r => r.id), ['g:labor', 'g:party', 'r:domestic', 'r:foreign']);
  assert.equal(rows.some(r => 'dot' in r), false);
});

test('열린 칸: 사람이 누른 칸 → 고른 매체·묶음이 든 칸 → 첫 묶음 순서', () => {
  const sp = splitPanes(rows);
  assert.equal(paneOpen(sp, {pick: 'n:news-en'}), 'r:foreign', '고른 매체가 든 묶음이 열린다');
  assert.equal(paneOpen(sp, {pick: 'g:party'}), 'g:party', '묶음 전체를 골랐으면 그 묶음');
  assert.equal(paneOpen(sp, {pick: 'n:news-en', want: 'g:labor'}), 'g:labor', '사람이 왼쪽에서 누른 칸이 먼저');
  assert.equal(paneOpen(sp, {pick: 't:all', want: 't:all'}), 'g:labor', '매체가 없는 줄은 열 수 없으니 첫 묶음');
  assert.equal(paneOpen(splitPanes([]), {}), '', '줄이 없으면 열린 칸도 없다');
});

test('언론 묶음 칸에서는 사회운동 묶음이 없어 첫 언론 묶음이 열린다', () => {
  const media = pickRows({tab: 'media', oc, on: ['kctu'], nc, non: nc.map(s => s.key)}).all;
  assert.equal(paneOpen(splitPanes(media), {pick: 'all'}), 'r:domestic');
});

test('첫 글자 네모: 이름의 첫 글자·숫자(영문은 대문자), 기호·공백은 건너뛰고 없으면 가운뎃점', () => {
  assert.equal(markOf('가짜노동신문'), '가');
  assert.equal(markOf('  the Guardian 축구'), 'T');
  assert.equal(markOf('「W 코리아」'), 'W');
  assert.equal(markOf('3·1 신문'), '3');
  assert.equal(markOf('···'), '·');
  assert.equal(markOf(''), '·');
  assert.equal(markOf(undefined), '·');
});
