import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {colorLegendHtml, RECENCY_LEGEND, homeAsksWord} from '../app/color-legend.mjs';
// UI-색범례(요청 #4514): 공용 범례 부품 — 글자도 같이 적고, 안전한 색만 받고, 조직 목록 점 기준(suborganizations.js)과 말이 같다.
test('범례: 항목마다 점 + 글자, 안전하지 않은 색은 점 없이 글자만, 항목이 없으면 빈 글자', () => {
  const html = colorLegendHtml({id: 'x', items: [{color: '#2f9254', text: '가'}, {color: 'red;background:url(x)', text: '나'}]});
  assert.match(html, /<details class="ui-legend" data-legend="x">/);
  assert.equal((html.match(/ui-color-dot/g) || []).length, 1);
  assert.match(html, /<span>나<\/span>/);
  assert.equal(colorLegendHtml({id: 'x', items: []}), '');
  assert.match(colorLegendHtml({id: 'x', items: [{text: 'a'}], open: true}), / open>/);
  assert.doesNotMatch(colorLegendHtml({id: 'x', items: [{text: '<b>'}]}), /<b>/);
});
test('조직 목록 점 범례는 suborganizations.js의 7일·20일 기준과 같은 말이다', () => {
  const src = readFileSync(new URL('../app/suborganizations.js', import.meta.url), 'utf8');
  assert.match(src, /days<=7\?'fresh':days<=20\?'warn':'stale'/);
  assert.deepEqual(RECENCY_LEGEND.map(i => i.text), ['7일 안 기록', '8~20일 전 기록', '21일 넘음·기록 없음']);
});
test('홈 숫자 뜻 글자', () => {
  assert.equal(homeAsksWord(3), '잊지 말기 3건');
  assert.equal(homeAsksWord(0), '잊지 말기 0건');
});
