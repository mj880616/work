// EDGRIP2(요청 #4326): 줄 손잡이 사각형을 폰 앱에 알리는 말(app-gesture-model.mjs). 앱 쪽 같은 한도는 GestureRulesTest.kt가 지킨다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {gestureMessage} from '../app/app-gesture-model.mjs';

const view = {width: 412, height: 900};
test('양쪽 손잡이 사각형을 정수 CSS px로', () => {
  assert.equal(gestureMessage([{left: 4.2, top: 100.4, right: 40.1, bottom: 144}, {left: 372, top: 100, right: 408, bottom: 144}], view), 'gesture:4,100,40,144;372,100,408,144');
});
test('없거나 쓸 것이 없으면 clear', () => {
  assert.equal(gestureMessage([], view), 'gesture:clear');
  assert.equal(gestureMessage(null, view), 'gesture:clear');
  assert.equal(gestureMessage([{left: 4, top: 1000, right: 40, bottom: 1044}], view), 'gesture:clear'); // 화면 아래 밖
  assert.equal(gestureMessage([{left: 150, top: 10, right: 186, bottom: 54}], view), 'gesture:clear'); // 가장자리에 안 닿음
  assert.equal(gestureMessage([{left: 0, top: 10, right: 200, bottom: 54}], view), 'gesture:clear'); // 너무 넓음
});
test('화면 안으로 자르고 24개까지', () => {
  assert.equal(gestureMessage([{left: -8, top: -4, right: 28, bottom: 40}], view), 'gesture:0,0,28,40');
  const many = Array.from({length: 40}, (_, i) => ({left: 4, top: i * 10, right: 40, bottom: i * 10 + 8}));
  assert.equal(gestureMessage(many, view).split(';').length, 24);
});
