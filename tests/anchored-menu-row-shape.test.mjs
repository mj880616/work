// FIXF-4585: 공용 메뉴 상자(.basket-link-menu) 안 줄 단추에 `row-act`를 붙이지 않는다.
// ui-standard.css의 button.row-act(높이 auto·안쪽 여백 4px)가 공용 메뉴 줄 모양(높이 44px·여백 12px)을 덮어,
// 줄이 28px로 줄고 '창보다 긴 메뉴'로 잘못 판정돼 아래 흐림 가림이 상자를 흐리게 했다(홈 습관 날짜 칸 메뉴).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

test('basket-link-menu를 쓰는 createAnchoredMenu의 render 줄 단추에 row-act가 없다', () => {
  const bad = [];
  for (const f of readdirSync('app').filter(n => n.endsWith('.js'))) {
    const src = readFileSync(`app/${f}`, 'utf8');
    let i = -1;
    while ((i = src.indexOf('createAnchoredMenu(', i + 1)) >= 0) {
      const chunk = src.slice(i, i + 900);
      if (!/className:\s*'[^']*basket-link-menu/.test(chunk)) continue;
      const m = chunk.match(/render:\s*[^\n]*/);
      if (m && /row-act/.test(m[0])) bad.push(`${f}: ${m[0].slice(0, 90)}`);
    }
  }
  assert.deepEqual(bad, []);
});
