// NTP-달력(요청 3640번 ④): 노트 달력의 기준 날짜 — 노트 날짜(기본) 또는 폴더 날짜 속성 값. 합성 데이터만.
import test from 'node:test';
import assert from 'node:assert/strict';
import {notesByDay, propDayKey, noteDayKey, noteCalendarHtml} from '../app/note-calendar.mjs';

const n = (id, at, props = null) => ({id, occurred_at: at, created_at: at, props});
const notes = [n('a', '2026-10-05T01:00:00Z', {p_day00001: '2026-10-20'}), n('b', '2026-10-05T02:00:00Z'), n('c', '2026-10-07T01:00:00Z', {p_day00001: 'nope'})];
test('기본은 노트 날짜, 속성 기준이면 그 값(꼴이 틀리거나 없으면 놓지 않음)', () => {
  assert.deepEqual([...notesByDay(notes).keys()].sort(), ['2026-10-05', '2026-10-07']);
  const byProp = notesByDay(notes, propDayKey('p_day00001'));
  assert.deepEqual([...byProp.keys()], ['2026-10-20']);
  assert.deepEqual(byProp.get('2026-10-20').map(x => x.id), ['a']);
  assert.equal(noteDayKey(notes[1]), '2026-10-05');
  assert.equal(propDayKey('p_day00001')(notes[2]), '');
});
test('달력 글: 제목 줄 오른쪽 도구·달력 아래 글을 부르는 쪽이 넣는다', () => {
  const html = noteCalendarHtml({month: {year: 2026, month: 9}, selectedDay: '', todayKey: '2026-10-06', byDay: new Map(), rowsHtml: () => '', tools: '<b data-x>도구</b>', after: '<p data-y>없음 1</p>'});
  assert.match(html, /<span class="nt-cal-tools"><b data-x>도구<\/b><\/span><\/div>/);
  assert.match(html, /<\/table><p data-y>없음 1<\/p>/);
  assert.doesNotMatch(noteCalendarHtml({month: {year: 2026, month: 9}, selectedDay: '', todayKey: '2026-10-06', byDay: new Map(), rowsHtml: () => ''}), /nt-cal-tools/);
});
