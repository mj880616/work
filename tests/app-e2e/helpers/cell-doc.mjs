// V91-BR2(이슈 3763): 주간 보고 표 진행 칸을 고치는 글 칸 = 노트와 같은 편집기 작은 모양(app/cell-doc-edit.js).
// 칸 자리 [data-bp-doc] 의 .value = 칸 글(app/cell-format.mjs: 줄·빈 줄·**굵게**). 편집기 글 상자는 그 안 .ed-input.
// 편집기 동작(Enter 줄바꿈·굵게·Esc)이 시험 대상이 아닌 시험은 글자를 .value 로 그대로 넣는다(화면 코드와 같은 길 — 편집기에도 같은 글이 열린다).
// 편집기에서 직접 치고 굵게를 거는 동작은 tests/app-e2e/weekly-cell-format.spec.mjs가 본다.
import {expect} from '@playwright/test';

export const docOf = scope => scope.locator('[data-bp-doc]');
export const docInput = scope => docOf(scope).locator('.ed-input');
// 칸이 열려 편집기가 준비되고 글 상자에 초점이 있다.
export async function expectDocOpen(scope) {
  await expect(docOf(scope)).toHaveAttribute('data-cell-doc-ready', '1');
  await expect(docInput(scope)).toBeFocused();
}
export async function expectDocValue(scope, text) {
  await expect.poll(() => docOf(scope).evaluate(el => el.value)).toBe(text);
}
export async function setDocValue(scope, text) {
  await expect(docOf(scope)).toHaveAttribute('data-cell-doc-ready', '1');
  await docOf(scope).evaluate((el, v) => { el.value = v; }, String(text));
}
// 칸 저장(Ctrl+Enter — Enter 는 줄바꿈).
export const saveDoc = scope => docInput(scope).press('Control+Enter');
