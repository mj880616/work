import test from 'node:test';
import assert from 'node:assert/strict';
import { REC_SIZES, DEFAULT_REC_SIZE, recSizeOf, cleanRecs, recRows, dayChoices, dayLabel, recsState, recKey } from '../app/recs-model.mjs';
// READ-추천 ③ 화면의 셈(설계 docs/design/reading-recommend.md 3절). 합성 자료만.
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const art = n => ({ id: id(n), title: `가상 기사 ${n}`, lang: 'ko', publisher: '가상신문', source_key: 'news-hani', published_at: '2026-10-06T00:10:00Z', created_at: '2026-10-06T00:20:00Z', state: 'ready' });
const rec = (n, why = '이유') => ({ type: 'news', id: id(n), score: 10 - n, why });
const map = ns => new Map(ns.map(n => [recKey('news', id(n)), art(n)]));

test('하루 개수는 10·12·15·20만, 아니면 기본 15', () => {
  assert.deepEqual([...REC_SIZES], [10, 12, 15, 20]);
  for (const n of REC_SIZES) assert.equal(recSizeOf(n), n);
  for (const bad of [0, 11, 21, '15', null, undefined, NaN]) assert.equal(recSizeOf(bad), DEFAULT_REC_SIZE);
});

test('묶음 정리: 모양이 틀린 항목·같은 글 두 번은 버리고 이유는 한 줄 80자까지', () => {
  const out = cleanRecs([rec(1), rec(1), { type: 'other', id: id(2) }, { type: 'news', id: 'x' }, null, { ...rec(3), why: ' 가'.repeat(100) }]);
  assert.deepEqual(out.map(r => r.id), [id(1), id(3)]);
  assert.ok(out[1].why.length <= 80);
  assert.deepEqual(cleanRecs('nope'), []);
});

test('줄 만들기: 하루 개수만큼만, 글을 못 찾은 항목은 빼고, 별로예요는 맨 아래로(지우지 않음)', () => {
  const recs = [1, 2, 3, 4, 5].map(n => rec(n));
  const got = recRows(recs, map([1, 2, 3, 5]), { size: 10, ratingOf: it => (it.id === id(1) ? -1 : 0) });
  assert.deepEqual(got.map(r => r.id), [id(2), id(3), id(5), id(1)]);
  assert.equal(got.at(-1).rating, -1);
  assert.equal(got[0].title, '가상 기사 2'); assert.equal(got[0].src, '가상신문'); assert.equal(got[0].why, '이유'); assert.equal(got[0].time, '10/06');
  assert.equal(recRows(recs, map([1, 2, 3, 4, 5]), { size: 10 }).length, 5);
  const many = Array.from({ length: 20 }, (_, i) => rec(i + 1));
  assert.equal(recRows(many, map(many.map((_, i) => i + 1)), { size: 12 }).length, 12);
  assert.equal(recRows(many, map(many.map((_, i) => i + 1)), { size: 99 }).length, 15, '모르는 개수는 기본 15');
});

test('날짜 고르기: 오늘은 늘 맨 위, 만든 날만, 지난 날·미래 날짜·모양 틀린 값은 거름, 30일까지', () => {
  const today = '2026-10-06';
  assert.deepEqual(dayChoices([], today), [today]);
  assert.deepEqual(dayChoices(['2026-10-05', '2026-10-06', '2026-10-07', 'x', null], today), ['2026-10-06', '2026-10-05']);
  const days = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 9, 6) - i * 864e5).toISOString().slice(0, 10));
  assert.equal(dayChoices(days, today).length, 30);
  assert.equal(dayLabel(today, today), '오늘');
  assert.equal(dayLabel('2026-10-05', today), '10.5.(월)');
  assert.equal(dayLabel('bad', today), '');
});

test('서버 답 → 화면 상태: 비었으면 empty, skipped 이름 그대로', () => {
  assert.deepEqual(recsState({ recs: [rec(1)], size: 12 }), { recs: [{ ...rec(1) }], size: 12, empty: false, skipped: '' });
  const none = recsState({ recs: [], size: 7, skipped: 'no_material' });
  assert.equal(none.empty, true); assert.equal(none.size, DEFAULT_REC_SIZE); assert.equal(none.skipped, 'no_material');
  assert.equal(recsState(null).empty, true);
});

test('④ AI 갱신 알림 글·다시 묻는 간격', async () => {
  const { learnedText, LEARN_GAP_MS } = await import('../app/recs-model.mjs');
  assert.equal(learnedText(2), '관심 키워드 후보 2개가 생겼어요');
  assert.equal(LEARN_GAP_MS, 60000);
});
