import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// FIX112 / HABFIX 검증 지적: 식사 창 '오늘' 합계 줄 칸 4개가 차트 목표선 클래스(.hrp-goal: position:absolute, 점선)를 같이 받아 겹쳤다.
// 구조: 이름이 다른 클래스로 분리(식사 합계 = hrp-meal-goal-k, 차트 목표선 = hrp-goal) + 걸음 목표 칸 폭 + 걸음 수는 소수 없이.
const app = f => readFileSync(new URL(`../app/${f}`, import.meta.url), 'utf8');
test('식사 합계 줄 칸은 차트 목표선 클래스(hrp-goal)를 쓰지 않는다', () => {
  const meal = app('repeat-meal.js');
  assert.doesNotMatch(meal, /class="hrp-goal"/);
  assert.doesNotMatch(meal, /class="hrp-goal-bar"/);
  assert.match(meal, /class="hrp-meal-goal-k" data-goal-k/);
  const css = app('journal.css');
  assert.match(css, /\.hrp-meal-goal-k\{ display:inline-flex/);
  assert.doesNotMatch(css, /\.hrp-panel\) \.hrp-goal\{/); // 합계 칸용 규칙이 차트 선 이름에 남지 않음
  assert.match(app('habit-view.mjs'), /<i class="hv-goal" style="bottom:/); // 차트 목표선은 습관 시트 글(HABITAPPLY) 한 곳
});
test('숫자 하루 목표 칸(걸음 10000·100000)은 5~7자리가 들어가는 폭', () => {
  assert.match(app('journal.css'), /\.hrp-goal-in\[data-repeat-goal="num"\]\{ width:9em; \}/);
});
// HABITAPPLY: 옛 카드 숫자 계산(repeat-stats-model.mjs)은 확정 시안 카드(habit-view.mjs)로 바뀌어 지웠다. 걸음 글자(1만·9,333)는 tests/habit-view-model.test.mjs가 본다.
