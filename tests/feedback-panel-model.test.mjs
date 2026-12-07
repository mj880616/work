import test from 'node:test';
import assert from 'node:assert/strict';
import { PLACES, NOTE_MAX, noteBody, cleanNotes, noteTree, activeCount, shortDate } from '../app/feedback-panel-model.mjs';
// READ-추천 ⑤~⑦ 공용 의견 칸의 셈(설계 docs/design/reading-recommend.md 11절). 합성 자료만.
const row = (id, o = {}) => ({ id, kind: 'note', body: `가상 ${id}`, parent_id: null, active: true, applied: null, created_at: `2026-10-0${id}T00:00:00Z`, ...o });

test('곳 이름은 서버 표 검사와 같은 다섯 가지', () => {
  assert.deepEqual([...PLACES], ['read', 'weekly', 'brief', 'basket', 'note_related']);
});
test('의견 글: 앞뒤 공백 정리, 1~300자, 제어 문자 금지', () => {
  assert.deepEqual(noteBody('  더 보고 싶어요 \n'), { ok: true, body: '더 보고 싶어요' });
  assert.equal(noteBody('   ').code, 'blank');
  assert.equal(noteBody(null).code, 'blank');
  assert.equal(noteBody('가'.repeat(NOTE_MAX)).ok, true);
  assert.equal(noteBody('가'.repeat(NOTE_MAX + 1)).code, 'too_long');
  assert.equal(noteBody('a\u0000b').code, 'control');
  assert.equal(noteBody('줄1\n줄2').ok, true);
});
test('서버 줄 정리: 모양이 틀린 줄은 버리고 applied는 120자까지', () => {
  const got = cleanNotes([row('1'), { id: 'x', kind: 'rate', body: 'n' }, null, { id: 5, kind: 'note', body: 'n' }, row('2', { applied: '가'.repeat(200) })]);
  assert.deepEqual(got.map(r => r.id), ['1', '2']);
  assert.equal(got[1].applied.length, 120);
  assert.equal(cleanNotes('x').length, 0);
});
test('누적 목록: 새 의견이 위, 답글은 그 아래 오래된 순, 지우는 중인 줄은 뺀다', () => {
  const rows = cleanNotes([row('1'), row('2'), row('3', { parent_id: '1' }), row('4', { parent_id: '1' })]);
  const tree = noteTree(rows);
  assert.deepEqual(tree.map(n => n.id), ['2', '1']);
  assert.deepEqual(tree[1].replies.map(r => r.id), ['3', '4']);
  assert.deepEqual(noteTree(rows, new Set(['2'])).map(n => n.id), ['1']);
  assert.deepEqual(noteTree(rows, new Set(['3']))[1].replies.map(r => r.id), ['4']);
});
test("'의견 n'의 n은 켜진 의견만(답글·꺼 둔 것·지우는 중 제외)", () => {
  const rows = cleanNotes([row('1'), row('2', { active: false }), row('3', { parent_id: '1' }), row('4')]);
  assert.equal(activeCount(rows), 2);
  assert.equal(activeCount(rows, new Set(['4'])), 1);
});
test('날짜는 한국 시각 기준 달.일.', () => {
  assert.equal(shortDate('2026-10-06T16:00:00Z'), '10.7.'); // 07일 01:00 KST
  assert.equal(shortDate('2026-10-06T00:00:00Z'), '10.6.');
  assert.equal(shortDate('나쁜 값'), '');
});
