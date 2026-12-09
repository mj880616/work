// PCM3(2026-12-09 사용자 결정, 대안 ① "꾹 누르기 = 고르기 그대로 + 고른 뒤 아래 막대에 [메뉴]"):
// 고르기 막대 [메뉴]가 무엇을 여는지 정하는 공용 판정 한 곳(app/select-bar-model.mjs sbMenuPlan).
import test from 'node:test';
import assert from 'node:assert/strict';
import {sbMenuPlan, SB_MENU_LABEL, SB_ICON} from '../app/select-bar-model.mjs';

test('1개를 골랐고 그 줄이 보이면 그 줄의 메뉴(우클릭 메뉴와 같음)', () => {
  assert.equal(sbMenuPlan({count: 1, rows: 1}), 'row');
  assert.equal(sbMenuPlan({count: 1, rows: 2}), 'row'); // 같은 것이 나무·목록 두 곳에 보여도 한 줄
});
test('여러 개는 막대 동작(여러 개에 쓰는 것)만', () => {
  assert.equal(sbMenuPlan({count: 2, rows: 2}), 'bar');
  assert.equal(sbMenuPlan({count: 5, rows: 1}), 'bar');
});
test('고른 줄이 접혀 안 보이면 막대 동작', () => {
  assert.equal(sbMenuPlan({count: 1, rows: 0}), 'bar');
});
test('0개면 열 것이 없다', () => {
  assert.equal(sbMenuPlan({count: 0, rows: 0}), null);
  assert.equal(sbMenuPlan(), null);
});
test('단추 이름·그림', () => {
  assert.equal(SB_MENU_LABEL, '메뉴');
  assert.ok(SB_ICON.menu && SB_ICON.menu !== SB_ICON.more);
});
