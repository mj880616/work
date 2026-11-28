import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {targets, jsStrings, htmlStrings} from './ui-words.mjs';
// WORD-수정(사용자 결정 2026-11-29 "보고용으로 수정은 그냥 '수정'으로"): 주간보고 조직 줄·조직 관리 전체 표·사업 관리 상세 창 줄 ⋯의
// [보고용으로 수정]은 [수정]. 뜻은 그대로(보고용 글만 고치는 칸, 원래 기록은 그대로). 주석·옛 업데이트 기록은 세지 않는다.
const OLD = '보고용으로 수정';
const strings = (f, src) => (/\.(html|xml)$/.test(f) ? htmlStrings(src) : jsStrings(src));

test("화면 글자에 '보고용으로 수정' 0곳", () => {
  const found = targets().filter(f => !f.startsWith('app/release-notes/'))
    .flatMap(f => strings(f, readFileSync(f, 'utf8')).filter(({text}) => text.includes(OLD)).map(({line}) => `${f}:${line}`));
  assert.deepEqual(found, [], "줄 ⋯ 메뉴는 '수정'(docs/design/ui-words.md)");
});

test("줄 ⋯ 보고용 글 칸 항목은 '수정', 이름표는 '수정: <줄 글>'", () => {
  for (const [f, key] of [['app/record-window-view.js', 'rwEdit'], ['app/biz-detail-window.js', 'bdEdit']]) {
    const src = readFileSync(f, 'utf8');
    assert.ok(src.includes(`items.push({text: '수정', data: {${key}: l.id}, aria: \`수정: \${l.text}\`});`), `${f} [수정]`);
  }
});
