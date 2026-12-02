// S73-137 UI-PC줄⋯없앰(기준표 C11): 줄 ⋯를 그릴지는 입력 방식 한 곳(app/input-kind.mjs)이 정한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mouseOnlyFrom, MOUSE_QUERY, ANY_TOUCH_QUERY, rowDotsShown} from '../app/input-kind.mjs';

test('마우스만 있는 PC만 줄 ⋯를 그리지 않는다', () => {
  assert.equal(mouseOnlyFrom({mouse: true, anyTouch: false}), true); // PC 마우스
  assert.equal(mouseOnlyFrom({mouse: false, anyTouch: true}), false); // 폰·펼친 폴드(손가락)
  assert.equal(mouseOnlyFrom({mouse: true, anyTouch: true}), false); // 터치 노트북: 손가락 메뉴 길이 ⋯뿐
  assert.equal(mouseOnlyFrom({mouse: false, anyTouch: false}), false); // 알 수 없음(TV 리모컨 등): 그대로 그린다
});
test('판정 글자는 폭이 아니라 입력 방식', () => {
  assert.doesNotMatch(MOUSE_QUERY + ANY_TOUCH_QUERY, /width/);
});
test('화면 없는 곳(node)에서는 ⋯를 그린다', () => {
  assert.equal(rowDotsShown(), true);
});
