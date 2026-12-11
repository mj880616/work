// NRI2 조직 노트 [+ 기록](요청 #4088, docs/design/note-record-input.md 2절): 날짜 줄을 넣을 자리·날짜 순서로 옮길 자리·빈 새 줄 빼기.
import test from 'node:test';
import assert from 'node:assert/strict';
import {seoulToday, newRecordId, addLineIndex, lineGroup, datePlace, dropEmptyNewLines} from '../app/record-line-model.mjs';

const L = (date, empty = false) => ({kind: 'line', date, empty});
const D = () => ({kind: 'detail', date: '', empty: false});
const P = (empty = false) => ({kind: 'other', date: '', empty});

test('오늘 = 서울 날짜(밤 11시 UTC는 서울 다음 날)', () => {
  assert.equal(seoulToday(new Date('2026-12-10T23:30:00Z')), '2026-12-11');
  assert.equal(seoulToday(new Date('2026-12-10T05:00:00Z')), '2026-12-10');
});

test('임시 기록 id는 uuid 모양(소문자) — 편집기 모양 검사를 지나고, 서버는 모르는 id라 새로 붙인다', () => {
  const re = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  assert.match(newRecordId(), re);
  assert.match(newRecordId({getRandomValues: b => b.fill(171)}), re);
  assert.match(newRecordId(null), re);
});

test('[+ 기록] 자리: 첫 날짜 줄 바로 위(맨 위 빈 줄·사람 글 아래), 날짜 줄이 없으면 본문 끝', () => {
  assert.equal(addLineIndex([P(true), L('2026-12-05'), D(), L('2026-12-01')]), 1);
  assert.equal(addLineIndex([P(true), P(), L('2026-12-05')]), 2);
  assert.equal(addLineIndex([P(true)]), 1);
  assert.equal(addLineIndex([]), 0);
});

test('날짜 줄 묶음 = 줄 + 상세 + 다음 날짜 줄 전 사람 글(본문 끝 빈 줄은 빼고)', () => {
  const items = [P(true), L('2026-12-05'), D(), P(), L('2026-12-01'), P(), P(true)];
  assert.deepEqual(lineGroup(items, 1), {from: 1, end: 4});
  assert.deepEqual(lineGroup(items, 4), {from: 4, end: 6});
});

test('과거 날짜를 고르면 날짜 순서 자리로(같은 날짜면 그날 줄들 맨 위), 맨 위 사람 글은 늘 위', () => {
  // [빈 줄, 새 12-03, 12-05(+상세), 12-01, 끝 빈 줄]
  const items = [P(true), L('2026-12-03'), L('2026-12-05'), D(), L('2026-12-01'), P(true)];
  assert.deepEqual(datePlace(items, 1, '2026-12-03'), {from: 1, end: 2, to: 4}); // 12-05 묶음 뒤, 12-01 앞
  assert.equal(datePlace(items, 1, '2026-12-05'), null); // 12-05와 같은 날 → 그날 맨 위 = 지금 자리
  assert.equal(datePlace(items, 1, '2026-12-09'), null); // 가장 새 날짜 → 지금 자리 그대로
  // 가장 옛 날짜 → 마지막 묶음 뒤, 끝 빈 줄 앞
  assert.deepEqual(datePlace(items, 1, '2026-11-20'), {from: 1, end: 2, to: 5});
  // 아래 줄을 새 날짜로 → 맨 위 빈 줄 아래, 첫 날짜 줄 앞
  assert.deepEqual(datePlace(items, 4, '2026-12-08'), {from: 4, end: 5, to: 1});
  // 날짜 줄이 하나뿐이면 옮길 것이 없다
  assert.equal(datePlace([P(true), L('2026-12-01'), P(true)], 1, '2026-11-01'), null);
  // 날짜 줄이 아니면 null
  assert.equal(datePlace(items, 0, '2026-12-01'), null);
});

test('묶음째 옮긴다: 사람 글이 그 기록을 따라간다(서버 거울과 같은 묶음)', () => {
  const items = [L('2026-12-09'), P(), L('2026-12-05'), P(), P(true)];
  assert.deepEqual(datePlace(items, 0, '2026-12-01'), {from: 0, end: 2, to: 4});
});

test('저장 전: 서버가 모르는 빈 새 날짜 줄만 뺀다(있던 기록의 빈 줄·글 있는 새 줄은 그대로)', () => {
  const known = 'dddddddd-0000-4000-8000-000000000001', fresh = 'eeeeeeee-0000-4000-8000-000000000001', fresh2 = 'eeeeeeee-0000-4000-8000-000000000002';
  const value = {v: 'ed1', doc: {type: 'doc', content: [
    {type: 'paragraph', attrs: {style: 'body2'}},
    {type: 'record_line', attrs: {rid: fresh, date: '2026-12-10'}},
    {type: 'record_line', attrs: {rid: fresh2, date: '2026-12-10'}, content: [{type: 'text', text: '새 기록'}]},
    {type: 'record_line', attrs: {rid: known, date: '2026-12-05'}, content: [{type: 'text', text: '  '}]},
  ]}};
  const out = dropEmptyNewLines(value, [known]);
  assert.equal(out.dropped, 1);
  assert.deepEqual(out.value.doc.content.map(n => n.attrs?.rid || n.type), ['paragraph', fresh2, known]);
  assert.equal(dropEmptyNewLines(out.value, new Set([known])).dropped, 0);
  assert.equal(dropEmptyNewLines(null, []).dropped, 0);
});

test('A-2: 조직 노트에 들어온 모양만 같은 날짜 줄은 저장 전에 등록 줄(새 임시 id)로, 다른 블록은 그대로', async () => {
  const {adoptDateLines} = await import('../app/record-line-model.mjs');
  const value = {v: 'ed1', doc: {type: 'doc', content: [
    {type: 'paragraph', attrs: {style: 'body2'}},
    {type: 'date_line', attrs: {date: '2026-12-04'}, content: [{type: 'text', text: '다른 노트에서 옴'}]},
  ]}};
  const out = adoptDateLines(value, () => 'eeeeeeee-0000-4000-8000-000000000009');
  assert.deepEqual(out.doc.content[1], {type: 'record_line', attrs: {rid: 'eeeeeeee-0000-4000-8000-000000000009', date: '2026-12-04'}, content: [{type: 'text', text: '다른 노트에서 옴'}]});
  assert.equal(out.doc.content[0], value.doc.content[0]);
  assert.equal(adoptDateLines(out), out);
});
