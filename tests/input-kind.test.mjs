// S73-137 UI-PC줄⋯없앰(기준표 C11) + PCM2(2026-12-09 사용자 결정 "2번 대신 꾹누르면 우클릭으로 작동") + PCM3(대안 ① 막대 [메뉴]):
// 줄 ⋯를 그릴지는 공용 판정 한 곳(app/input-kind.mjs)이 정한다 — 넓은 화면(761px~)이면 없음, 좁은 화면은 입력 방식.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mouseOnlyFrom, rowDotsFrom, MOUSE_QUERY, ANY_TOUCH_QUERY, ANY_FINE_QUERY, WIDE_QUERY, rowDotsShown} from '../app/input-kind.mjs';

test('마우스만 있는 기기 판정(좁은 창 우클릭)', () => {
  assert.equal(mouseOnlyFrom({mouse: true, anyTouch: false}), true); // PC 마우스
  assert.equal(mouseOnlyFrom({mouse: false, anyTouch: true}), false); // 폰·펼친 폴드(손가락)
  assert.equal(mouseOnlyFrom({mouse: true, anyTouch: true}), false); // 터치 노트북
  assert.equal(mouseOnlyFrom({mouse: false, anyTouch: false}), false); // 알 수 없음
});
test('넓은 화면: 마우스가 하나라도 있으면 줄 ⋯ 없음(터치 노트북 포함)', () => {
  assert.equal(rowDotsFrom({wide: true, mouse: true, anyTouch: false, anyFine: true}), false); // 마우스 PC
  assert.equal(rowDotsFrom({wide: true, mouse: true, anyTouch: true, anyFine: true}), false); // 터치 노트북(#3507 원인) — 고치기 전 ⋯ 있음
});
test('넓은 화면 손가락만(펼친 폴드): 손가락 메뉴 길이 있는 줄(touchPath)은 ⋯ 없음 — PCM3: 꾹 누르기 = 고르기인 줄은 고른 뒤 막대 [메뉴]', () => {
  assert.equal(rowDotsFrom({wide: true, mouse: false, anyTouch: true, anyFine: false, touchPath: true}), false); // 고치기 전(PCM2 예외) ⋯ 있음
  assert.equal(rowDotsFrom({wide: true, mouse: false, anyTouch: false, anyFine: false, touchPath: true}), false);
});
test('넓은 화면 손가락만: 손가락 메뉴 길이 없는 줄(꾹 누르기 = 끌기·고를 수 없음)은 ⋯ 그대로 — PCM4', () => {
  assert.equal(rowDotsFrom({wide: true, mouse: false, anyTouch: true, anyFine: false}), true); // PCM3은 이 줄까지 ⋯를 없애 메뉴 길이 사라졌다
  assert.equal(rowDotsFrom({wide: true, mouse: true, anyTouch: true, anyFine: true}), false); // 마우스가 있으면 우클릭 길 — 그대로 없음
});
test('좁은 화면은 그대로: 폰 ⋯ 있음, 좁은 마우스 창 ⋯ 없음', () => {
  assert.equal(rowDotsFrom({wide: false, mouse: false, anyTouch: true, anyFine: false}), true); // 폰(412)
  assert.equal(rowDotsFrom({wide: false, mouse: true, anyTouch: false, anyFine: true}), false); // 좁은 PC 창
  assert.equal(rowDotsFrom({wide: false, mouse: true, anyTouch: true, anyFine: true}), true); // 좁은 터치 노트북 창
});
test('폭 경계는 PC/폰 경계 761px 한 값', () => {
  assert.equal(WIDE_QUERY, '(min-width:761px)');
  assert.doesNotMatch(MOUSE_QUERY + ANY_TOUCH_QUERY + ANY_FINE_QUERY, /width/);
});
test('화면 없는 곳(node)에서는 ⋯를 그린다', () => {
  assert.equal(rowDotsShown(), true);
});
