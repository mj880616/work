import {test} from 'node:test';
import assert from 'node:assert/strict';
import {barItems, barOf, targetOf, titleOf, feedPicks, isReadView} from '../app/read-bar-model.mjs';
import {ITEMS} from '../app/menu-model.mjs';

// RTB2(2026-12-10 사용자 결정, 요청 3992): [읽기] 아래 막대 [읽을 거리 · 저장한 글 · 밑줄 · 메모] + 머리 제목 '읽을 거리 ▾' 고르기 [전체 · 추천 · 아스날].
const OPS = ['outside', 'arsenal'];

test('아래 막대는 네 칸 — 운영자 기능이 없는 사람은 읽을 거리 칸이 없다', () => {
  assert.deepEqual(barItems(OPS).map(i => i.label), ['읽을 거리', '저장한 글', '밑줄', '메모']);
  assert.deepEqual(barItems([]).map(i => i.label), ['저장한 글', '밑줄', '메모']);
  assert.deepEqual(barItems(['arsenal']).map(i => i.id), ['feed', 'saved', 'marks', 'memos']);
});

test('제목 고르기는 전체 · 추천 · 아스날(기능 목록으로 빼기)', () => {
  assert.deepEqual(feedPicks(OPS).map(p => p.label), ['전체', '추천', '아스날']);
  assert.deepEqual(feedPicks(['arsenal']).map(p => p.view), ['arsenal']);
  assert.deepEqual(feedPicks([]), []);
});

test('지금 화면 → 눌린 칸(옛 주소 추천·아스날도 읽을 거리 칸)', () => {
  for (const v of ['outside', 'recs', 'arsenal']) assert.equal(barOf(v), 'feed');
  assert.equal(barOf('reading'), 'saved');
  assert.equal(barOf('reading', 'unread'), 'saved');
  assert.equal(barOf('reading', 'marks'), 'marks');
  assert.equal(barOf('reading', 'memos'), 'memos');
  assert.equal(barOf('files'), null);
});

test('칸 → 갈 곳: 읽을 거리는 마지막으로 고른 칸, 밑줄·메모는 저장한 글 화면의 모아 보기', () => {
  assert.deepEqual(targetOf('feed', {features: OPS}), {view: 'outside', tab: null});
  assert.deepEqual(targetOf('feed', {features: OPS, lastFeed: 'arsenal'}), {view: 'arsenal', tab: null});
  assert.deepEqual(targetOf('feed', {features: ['arsenal'], lastFeed: 'recs'}), {view: 'arsenal', tab: null});
  assert.equal(targetOf('feed', {features: []}), null);
  assert.deepEqual(targetOf('saved'), {view: 'reading', tab: null});
  assert.deepEqual(targetOf('marks'), {view: 'reading', tab: 'marks'});
  assert.deepEqual(targetOf('memos'), {view: 'reading', tab: 'memos'});
});

test('머리 제목(RLB1): 네 화면 모두 글자는 \'읽기\', 읽을 거리 칸만 옆 작은 고르기(고른 이름)', () => {
  assert.deepEqual(titleOf('outside'), {text: '읽기', pick: '전체'});
  assert.deepEqual(titleOf('recs'), {text: '읽기', pick: '추천'});
  assert.deepEqual(titleOf('arsenal'), {text: '읽기', pick: '아스날'});
  assert.deepEqual(titleOf('reading'), {text: '읽기', pick: ''});
  assert.deepEqual(titleOf('reading', 'marks'), {text: '읽기', pick: ''});
  assert.deepEqual(titleOf('reading', 'memos'), {text: '읽기', pick: ''});
  assert.equal(titleOf('files'), null);
  assert.ok(isReadView('recs') && !isReadView('files'));
});

test('[노트] 칸 안 읽기 줄은 맨 위 하위 탭 줄 대신 아래 막대를 쓴다(menu-model bottomBar, MENU125: [읽기]는 [노트] 안)', () => {
  assert.equal(ITEMS.find(i => i.id === 'note')?.bottomBar, true);
  assert.equal(ITEMS.some(i => i.id === 'read'), false);
});
