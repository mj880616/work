// 표 들여쓰기(이슈 3718): 저장 정리(cleanDoc)가 표의 indent 1–8을 남기고(없거나 범위 밖이면 버리고), 읽기 화면·공유 페이지 쪽 그림(ed-render.mjs)이
// 같은 단계 이름(ed-indent-N)을 표 바깥 칸에 붙이며, 서버 복사본(supabase/functions/_shared/ed-schema.mjs)이 같은 정리를 한다. 합성 자료만.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {cleanDoc} from '../app/ed-schema.mjs';
import {cleanDoc as serverClean} from '../supabase/functions/_shared/ed-schema.mjs';

const cell = {type: 'table_cell', content: [{type: 'paragraph', content: [{type: 'text', text: 'a'}]}]};
const doc = attrs => ({v: 'ed1', doc: {type: 'doc', content: [{type: 'table', ...(attrs ? {attrs} : {}), content: [{type: 'table_row', content: [cell]}]}]}});
const tableOf = (clean, d) => clean(d).doc.content[0];

for (const [name, clean] of [['앱', cleanDoc], ['서버 복사본', serverClean]]) {
  test(`표 indent: ${name} 정리는 1–8을 남긴다`, () => {
    assert.equal(tableOf(clean, doc({indent: 3})).attrs.indent, 3);
    assert.equal(tableOf(clean, doc({indent: 8})).attrs.indent, 8);
    assert.deepEqual(tableOf(clean, doc({indent: 2, wide: true})).attrs, {wide: true, indent: 2});
  });
  test(`표 indent: ${name} 정리는 0·범위 밖·이상한 값을 버린다 · wide만 있으면 그대로`, () => {
    for (const bad of [0, 9, -1, 'x', null, 2.5]) assert.equal(tableOf(clean, doc({indent: bad})).attrs, undefined, String(bad));
    assert.equal(tableOf(clean, doc()).attrs, undefined);
    assert.deepEqual(tableOf(clean, doc({wide: true})).attrs, {wide: true});
  });
}

test('읽기 그림(ed-render)이 표 바깥 칸에 들여쓰기 단계를 붙이고, CSS가 8단계를 모두 준다', () => {
  const render = fs.readFileSync(new URL('../app/ed-render.mjs', import.meta.url), 'utf8');
  assert.match(render, /withAlign\(wrap, \{indent: \(n\.attrs \|\| \{\}\)\.indent\}\)/);
  const css = fs.readFileSync(new URL('../app/ed-doc.css', import.meta.url), 'utf8');
  for (let i = 1; i <= 8; i++) {
    assert.ok(css.includes(`.ed-doc .ed-table-wrap.ed-indent-${i},.ed-doc .tableWrapper.ed-indent-${i}{margin-left:${2 * i}em}`), `읽기 ${i}단계`);
    assert.ok(css.includes(`.ed-input .ed-table-wrap.ed-indent-${i}{margin-left:calc(${2 * i}em - 10px)}`), `편집 ${i}단계`);
  }
});
