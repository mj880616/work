import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fmtMetric, metricById} from '../app/repeat-stats-model.mjs';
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
  assert.match(app('repeat-cards.js'), /<i class="hrp-goal" style="bottom:/); // 차트 목표선은 그대로
});
test('숫자 하루 목표 칸(걸음 10000·100000)은 5~7자리가 들어가는 폭', () => {
  assert.match(app('journal.css'), /\.hrp-goal-in\[data-repeat-goal="num"\]\{ width:9em; \}/);
});
test('걸음(보) 평균은 소수 없이 정수로 보인다(다른 단위는 그대로 한 자리)', () => {
  const walk = metricById({shape: 'check', fields: {number_unit: '보'}}, 'num');
  assert.equal(fmtMetric(walk, 9333.3333), '9,333보');
  const cups = metricById({shape: 'check', fields: {number_unit: '잔'}}, 'num');
  assert.equal(fmtMetric(cups, 2.55), '2.6잔');
});
