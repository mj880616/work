// S87-04 세로 구분선: 저장 형식(vertical_rule)·정리·읽기 모양·글 변환·메뉴 종류·'/' 목록. 가로 구분선(horizontal_rule)은 이미 있던 블록이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cleanDoc} from '../app/ed-schema.mjs';
import {toPlain} from '../app/ed-text.mjs';
import {menuKindOf} from '../app/ed-block-menu-model.mjs';
import {slashMatches, SLASH_GROUP_OF} from '../app/ed-blocks.js';

const para = t => ({type: 'paragraph', attrs: {style: 'body'}, content: [{type: 'text', text: t}]});
const wrap = content => ({v: 'ed1', doc: {type: 'doc', content}});

test('cleanDoc는 세로 구분선을 그대로 두고, 속 내용·속성은 버린다(구분선은 칸이 없다)', () => {
  const out = cleanDoc(wrap([para('가'), {type: 'vertical_rule', attrs: {x: 1}, content: [para('버림')]}, para('나')]));
  assert.deepEqual(out.doc.content.map(n => n.type), ['paragraph', 'vertical_rule', 'paragraph']);
  assert.deepEqual(out.doc.content[1], {type: 'vertical_rule'});
});

test('가로 구분선은 새로 만들지 않고 이미 있던 horizontal_rule 그대로 저장된다', () => {
  const out = cleanDoc(wrap([{type: 'horizontal_rule'}]));
  assert.equal(out.doc.content[0].type, 'horizontal_rule');
});

test('인용·접기·표 칸 안에서도 세로 구분선이 남는다(블록을 담는 곳 모두 같은 규칙)', () => {
  const out = cleanDoc(wrap([{type: 'blockquote', content: [{type: 'vertical_rule'}]}]));
  assert.equal(out.doc.content[0].content[0].type, 'vertical_rule');
});

test('글로 바꿀 때 세로 구분선은 세로 막대 한 글자', () => {
  assert.match(toPlain(wrap([para('가'), {type: 'vertical_rule'}, para('나')])), /가\s*\n+\s*│\s*\n+\s*나/);
});

test('블록 메뉴는 가로·세로 구분선 모두 [복사·삭제]만 있는 같은 종류', () => {
  assert.equal(menuKindOf('horizontal_rule'), 'rule');
  assert.equal(menuKindOf('vertical_rule'), 'rule');
});

test("'/' 목록: [세로 구분선]은 '넣기' 묶음에 있고 한글 자모·낱말로 찾아진다", () => {
  assert.equal(SLASH_GROUP_OF.vrule, 'insert');
  assert.deepEqual(slashMatches('세로').map(x => x[0]), ['vrule']);
  assert.deepEqual(slashMatches('ㅅ').map(x => x[0]).includes('vrule'), true);
  assert.deepEqual(slashMatches('구분').map(x => x[0]), ['rule', 'vrule']);
  assert.deepEqual(slashMatches('vertical').map(x => x[0]), ['vrule']);
});

test('사진 줄 스크롤 막대 숨김은 사진 줄 규칙에만 걸리고 코드 칸·표 등 다른 스크롤 영역은 건드리지 않는다', () => {
  const css = readFileSync(new URL('../app/ed-doc.css', import.meta.url), 'utf8');
  const rules = css.split('}').filter(r => /scrollbar/.test(r));
  const mine = rules.filter(r => /ed-photo-row/.test(r));
  assert.ok(mine.some(r => /scrollbar-width:\s*none/.test(r)));
  assert.ok(mine.some(r => /::-webkit-scrollbar/.test(r) && /display:\s*none/.test(r)));
  for (const r of rules) if (/ed-photo-row/.test(r)) assert.doesNotMatch(r, /ed-code|ed-table|ed-tools|ed-menu/);
});
