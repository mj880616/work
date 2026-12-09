// BOARD-칸한종류(사용자 2026-11-28 21:21 "글상자는 일원화하기로 했잖아. +상자든 화살표 뻗어서 만드는 거든. 폰트 크기·굵게·삭제 여부 등"):
// 보드 글 칸 기본값·모양 표시·노트 카드 꾸미기 저장 모양이 한 곳(note-board-decor-model.mjs)이고, 만드는 길별 갈래가 없는지.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lookAttrs, cardLook, FONT_DEFAULT } from '../app/note-board-decor-model.mjs';
import { nodeShape, FONT_DEFAULT as MAP_FONT } from '../app/note-board-mindmap-model.mjs';
import { placeShape, placeFields } from '../app/note-board-model.mjs';
import { withBoardPlace } from '../app/note-boards-model.mjs';

const board = readFileSync(new URL('../app/note-board.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../app/basket.css', import.meta.url), 'utf8');

test('기본값 한 곳: 글자 크기 보통(2), 뿌리용 큰 글자 기본값 없음', async () => {
  assert.equal(FONT_DEFAULT, 2); assert.equal(MAP_FONT, FONT_DEFAULT);
  assert.equal((await import('../app/note-board-mindmap-model.mjs')).ROOT_FONT, undefined);
  assert.doesNotMatch(board, /ROOT_FONT/);
  assert.equal(nodeShape({id:'a'}, {}).font, 2);
});

test('상자와 노트 카드가 같은 모양 표시(lookAttrs) — 뿌리 표시(nb-root)·카드 안 ×·⋯ 없음', () => {
  assert.equal(lookAttrs({}), lookAttrs({shape:'round', font:2}));
  assert.equal(lookAttrs({font:3, bold:true, dash:true, color:-1}), ' data-shape="round" data-font="3" data-fill-none data-dash data-bold');
  assert.equal((board.match(/\$\{(?:plain \? '' : )?lookAttrs\((t|p)\)\}/g) || []).length, 2); // 상자 그리기·카드 그리기 둘 다 같은 함수
  assert.doesNotMatch(board, /nb-root/);
  assert.doesNotMatch(board, /class="nb-x"|nb-more" data-note-row-more/);
  assert.doesNotMatch(css, /nb-root|data-kind="sticky"\]/);
  // 글자 크기 단계는 크기만(굵기는 data-bold) — 상자·카드 같은 규칙.
  for (const f of ['1', '3', '4']) assert.match(css, new RegExp(`:is\\(\\.nb-text,\\.nb-card\\)\\[data-font="${f}"\\] \\{ font-size:[0-9]+px; --nb-pad:[^;]+; \\}`));
  assert.match(css, /:is\(\.nb-text,\.nb-card\)\[data-bold\] \{ font-weight:700; \}/);
});

test('노트 카드 꾸미기: 자리 정보에 글 상자와 같은 칸 이름·범위, 기본값이면 칸 없음, 바뀌면 저장', () => {
  assert.deepEqual(cardLook({font:2, shape:'round', color:null, bold:false}), {});
  assert.deepEqual(cardLook({font:9, shape:'ellipse', color:12, stroke:-1, stroke_w:4, ink:3, align:'center', bold:true, dash:true}), {stroke:-1, stroke_w:4, dash:true, bold:true, align:'center', ink:3});
  const p = placeShape({x:-40, y:5, r:0, z:1, font:3, color:2, shape:'pill', junk:'x'});
  assert.deepEqual(p, {x:-40, y:5, r:0, z:1, color:2, font:3, shape:'pill'});
  assert.deepEqual(placeFields({...p, saved:true}), p);
  const meta = {boards:{b1:{x:-40, y:5, r:0, z:1}}};
  assert.equal(withBoardPlace(meta, 'b1', {x:-40, y:5, r:0, z:1}), null); // 그대로면 저장 안 함
  assert.deepEqual(withBoardPlace(meta, 'b1', {x:-40, y:5, r:0, z:1, font:3}).boards.b1, {x:-40, y:5, r:0, z:1, font:3}); // 글자 크기만 바뀌어도 저장
  assert.deepEqual(withBoardPlace({boards:{b1:{x:0, y:0, r:0, z:0, bold:true}}}, 'b1', {x:0, y:0, r:0, z:0}).boards.b1, {x:0, y:0, r:0, z:0}); // 굵게 끄기도 저장
});

test('줄 맞춤 안내선은 연결선 색이 아닌 옅은 짧은 점선', () => {
  const rule = css.match(/\.nb-guide \{[^}]+\}/)[0];
  assert.doesNotMatch(rule, /--nb-link-on/);
  assert.match(rule, /stroke-opacity:\.45/); assert.match(rule, /stroke-dasharray:2 4/);
});
