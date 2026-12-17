import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// 홈 숫자 뜻 글자(home-asks.js). 달력·조직 목록 색 범례는 두지 않는다(2026-12-16 사용자 결정) — 다시 만들지 않게 지킨다.
test('홈 숫자 뜻 글자', async () => {
  const src = readFileSync(new URL('../app/home-asks.js', import.meta.url), 'utf8');
  assert.match(src, /export const homeAsksWord = n => `잊지 말기 \$\{Number\.isInteger\(n\) && n > 0 \? n : 0\}건`/);
});
test('달력·조직 목록에 색 범례 그리는 자리·부품이 없다', () => {
  for (const f of ['calendar-persistence.js', 'suborganizations.js', 'index.html', 'ui-standard.css']) {
    const s = readFileSync(new URL('../app/' + f, import.meta.url), 'utf8');
    assert.doesNotMatch(s, /color-legend|calendarLegend|colorLegendHtml|ui-legend|so-legend/, f);
  }
});
