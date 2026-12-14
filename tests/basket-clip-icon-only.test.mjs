import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// FIX112 / RECATT-B 검증 지적: 수정 칸의 [📎 첨부] 단추에 '첨부' 글자가 20px로 보이고 숫자 배지와 겹쳤다.
// 구조: 아이콘만 보이는 모양은 공용 부품 한 곳(basket-upload.js iconOnly 옵션 + basket-picker.css 규칙) — 화면마다 따로 글자를 숨기지 않는다.
const app = f => readFileSync(new URL(`../app/${f}`, import.meta.url), 'utf8');
test('공용 첨부 부품에 iconOnly 옵션과 글자 숨김 규칙이 한 곳에 있다', () => {
  assert.match(app('basket-upload.js'), /iconOnly = false\}\) \{/);
  assert.match(app('basket-upload.js'), /if \(iconOnly\) host\.dataset\.iconOnly = '';/);
  assert.match(app('basket-picker.css'), /\.basket-clip-picker\[data-icon-only\] \.basket-clip \.basket-clip-label \{ display:none; \}/);
});
test('기록 수정 칸(조직·사업 영역 공통 mountLinkSummaryEditor)의 첨부 단추는 아이콘만 쓴다', () => {
  assert.match(app('basket-link-records.js'), /mods\.upload\.mountBasketPicker\([^\n]*iconOnly:true\}\)/);
});
