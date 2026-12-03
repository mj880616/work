// LOCK-가족기억줄: 통화·텔레그램에서 온 노트 줄을 잠금이 알아보는 규칙(app/lock-origin.mjs). 글은 모두 지어낸 것.
// 고치기 전에는 이 모듈이 없어 실패 → 고친 뒤 통과. 줄을 쓰는 길(noteLine·listLine)이 만든 글을 읽는 쪽이 그대로 알아본다(쓰기·읽기 한 쌍).
import test from 'node:test';
import assert from 'node:assert/strict';
import {lineOrigin, lockedOrigins, splitLocked} from '../app/lock-origin.mjs';
import {noteLine} from '../app/family-notes-model.mjs';
import {listLine} from '../app/family-note-send.mjs';

const fam = (origin, extra = {}) => ({id: 'x', kind: 'plan', body: '지어낸 약속', saidWhen: '', firmness: 'firm', origin, day: '2026-12-01', status: 'new', at: '', ...extra});

test('가족 줄 노트로: 통화·텔레그램 꼬리를 알아본다(말한 때가 붙어도)', () => {
  assert.equal(lineOrigin(noteLine(fam('telegram'))), 'telegram');
  assert.equal(lineOrigin(noteLine(fam('call'), true)), 'call');
  assert.equal(lineOrigin(noteLine(fam('telegram', {saidWhen: '토요일'}))), 'telegram');
});

test('잊지 말기 줄 노트로: 텔레그램 방 꼬리·소식 꼬리를 알아본다', () => {
  assert.equal(lineOrigin(listLine('지어낸 요청', '텔레그램 · 가상 방 · 12/3')), 'telegram');
  assert.equal(lineOrigin(listLine('지어낸 소식', '소식 · 텔레그램 · 12/2')), 'telegram');
  assert.equal(lineOrigin(listLine('지어낸 소식', '소식 · 통화 · 12/2')), 'call');
});

test('통화·텔레그램이 아닌 줄·꼬리 없는 줄은 알 수 없음(빈 글)', () => {
  assert.equal(lineOrigin(listLine('지어낸 일', '잊지 말기 12/1')), '');
  assert.equal(lineOrigin(listLine('지어낸 일', '업데이트에서 · 12/1')), '');
  assert.equal(lineOrigin('☐ 텔레그램 이야기 하기'), '');
  assert.equal(lineOrigin(''), '');
  assert.equal(lineOrigin(null), '');
});

test('300자를 넘는 긴 줄도 끝 꼬리는 남아 잠금이 알아본다(전에는 꼬리가 잘렸다)', () => {
  const a = noteLine(fam('telegram', {body: '가'.repeat(400)}));
  const b = listLine('나'.repeat(400), '소식 · 통화 · 12/2');
  assert.equal([...a].length, 300); assert.equal([...b].length, 300);
  assert.equal(lineOrigin(a), 'telegram');
  assert.equal(lineOrigin(b), 'call');
});

test('잠긴 출처의 줄만 빼고 수를 센다(풀면 모두 보임)', () => {
  const lines = ['☐ 가 (통화 11/5)', '☐ 나 (텔레그램 12/1)', '☐ 다', '☐ 라 (소식 · 텔레그램 · 12/2)'].map(text => ({text}));
  assert.deepEqual(splitLocked(lines, {telegram: true, call: false}).shown.map(l => l.text), ['☐ 가 (통화 11/5)', '☐ 다']);
  assert.equal(splitLocked(lines, {telegram: true, call: false}).hidden, 2);
  assert.equal(splitLocked(lines, {telegram: true, call: true}).hidden, 3);
  assert.deepEqual(splitLocked(lines, {telegram: false, call: false}), {shown: lines, hidden: 0});
});

test('잠금 판정: 설정을 읽기 전·기능이 잠기지 않았으면 가리지 않고, 잠겼으면 출처별로 가린다', () => {
  const win = (hides, settings) => ({KPTUFeatureLock: {hides: f => hides.includes(f), settings: () => settings}});
  assert.deepEqual(lockedOrigins(win(['telegram', 'calls'], null)), {telegram: false, call: false});
  assert.deepEqual(lockedOrigins(win(['calls'], {})), {telegram: false, call: true});
  assert.deepEqual(lockedOrigins(win(['telegram', 'calls'], {})), {telegram: true, call: true});
  assert.deepEqual(lockedOrigins({}), {telegram: false, call: false});
});
