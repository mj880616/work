// FIXF-4585: 공용 메뉴 상자(.basket-link-menu) 안 줄 단추는 글자 버튼(row-act)이어도 공용 메뉴 줄 모양을 그대로 받는다.
// ui-standard.css의 button.row-act(높이 auto·안쪽 여백 4px)가 메뉴 줄 모양(높이 44px·여백 12px)을 덮어 줄이 28px로 줄고,
// '창보다 긴 메뉴'로 잘못 판정돼 아래 흐림 가림이 상자를 흐리게 했다(홈 습관 날짜 칸 메뉴). 메뉴마다 row-act를 빼지 않고 공용 규칙 한 곳에서 이긴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const base = readFileSync('app/base-ui.css', 'utf8');
test('.basket-link-menu 줄 규칙이 button.row-act도 잡고(특이도 이김), 넓힌 누르는 범위(::after)는 끈다', () => {
  assert.match(base, /\.basket-link-menu :is\(button,button\.row-act\)\{[^}]*height:var\(--kptu-touch-target,44px\);[^}]*padding:0 12px;/);
  assert.match(base, /\.basket-link-menu button\.row-act::after\{content:none\}/);
});
