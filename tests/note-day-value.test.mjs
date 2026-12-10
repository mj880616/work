// NOTE-날짜3가지(요청 #3641): 노트 날짜 저장 값 — 날짜 하나(YYYY-MM-DD) → 서울 그날 정오(어느 시간대에서 읽어도 같은 날),
// 저장은 읽은 판(updated_at) 조건 PATCH로 occurred_at·updated_at만 바꾼다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { noteDayValue, saveNoteDay } from '../app/basket-data.js';

test('노트 날짜 값: 서울 그날 정오, 잘못된 날짜는 null', () => {
  assert.equal(noteDayValue('2026-11-03'), '2026-11-03T03:00:00.000Z');
  assert.equal(noteDayValue('2024-02-29'), '2024-02-29T03:00:00.000Z');
  for (const bad of ['', null, '2026-02-30', '2026-13-01', '2026-1-3', '2026-11-03T00:00', 'x']) assert.equal(noteDayValue(bad), null, String(bad));
});

test('노트 날짜 저장: 판 조건 PATCH, 바꾸는 칸은 occurred_at·updated_at뿐, 판이 바뀌었으면 거절', async () => {
  const calls = [];
  const rt = { context: { read: () => ({ workspace: { id: 'w' } }) }, api: async (url, opt) => { calls.push({ url, opt }); return calls.length === 1 ? [{ id: 'n1', occurred_at: opt.body.occurred_at }] : []; } };
  const now = new Date('2026-12-10T00:00:00Z');
  const saved = await saveNoteDay('n1', { day: '2026-11-03', version: '2026-11-25T05:00:00Z' }, rt, now);
  assert.equal(saved.occurred_at, '2026-11-03T03:00:00.000Z');
  assert.equal(calls[0].opt.method, 'PATCH');
  assert.match(calls[0].url, /id=eq\.n1&workspace_id=eq\.w&kind=eq\.note&updated_at=eq\.2026-11-25T05%3A00%3A00Z/);
  assert.deepEqual(calls[0].opt.body, { occurred_at: '2026-11-03T03:00:00.000Z', updated_at: now.toISOString() });
  await assert.rejects(saveNoteDay('n1', { day: '2026-11-03', version: '2026-11-25T05:00:00Z' }, rt, now), e => e.code === 'note_changed');
  await assert.rejects(saveNoteDay('n1', { day: '2026-02-30', version: '2026-11-25T05:00:00Z' }, rt, now), e => e.code === 'note_day_invalid');
  await assert.rejects(saveNoteDay('n1', { day: '2026-11-03', version: '' }, rt, now), e => e.code === 'note_changed');
  assert.equal(calls.length, 2);
});
