// 요청 4512번(2026-12-16 사용자 '어디서든 검색 범위를 예측할 수 있게'): 메뉴 화면인데 자기 걸러 내기가 없으면 screen-find.js가
// '<화면 이름>에서 찾기'(화면 안 글자 찾기)를 준다. 자기 걸러 내기를 가진 화면은 OWN_FIND_VIEWS에 이름으로 둬서, 그 화면 모듈이 늦게 등록해도
// 글자 찾기 칸을 먼저 그렸다 바꾸지 않는다. 이 시험은 registerScreenFind를 부르는 화면이 모두 그 목록에 있는지 본다(새 화면을 더하면 목록에도).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const APP = fileURLToPath(new URL('../app/', import.meta.url));
const src = readFileSync(join(APP, 'screen-find.js'), 'utf8');
const own = JSON.parse(src.match(/export const OWN_FIND_VIEWS = Object\.freeze\((\[[^\]]*\])\)/)[1].replace(/'/g, '"'));
// 찾기 이름 → 라우터 화면(같으면 그대로). 노트·잊지 말기는 같은 basket 화면.
const VIEW_OF = {notes: 'basket', forget: 'basket'};

test('자기 걸러 내기를 등록한 화면은 모두 OWN_FIND_VIEWS에 있다', () => {
  const keys = new Set();
  for (const f of readdirSync(APP)) {
    if (!/\.(m?js)$/.test(f) || f === 'screen-find.js') continue;
    for (const m of readFileSync(join(APP, f), 'utf8').matchAll(/registerScreenFind\('([a-z-]+)'/g)) keys.add(m[1]);
  }
  assert.ok(keys.size >= 10);
  const missing = [...keys].map(k => VIEW_OF[k] || k).filter(v => !own.includes(v));
  assert.deepEqual(missing, []);
});

test('화면 안 글자 찾기: 메뉴 화면만, 글은 바꾸지 않고 칠하기·옮기기만, 저장 없음', () => {
  assert.match(src, /function pageScope\(\) \{\n  const view = window\.KPTURouter\?\.current;\n  if \(OWN_FIND_VIEWS\.includes\(view\)\) return null;/);
  assert.match(src, /if \(!view \|\| view === 'home' \|\| view === 'search'\) return '';\n  const label = viewLabel\(view\);/, '메뉴에 이름이 없는 화면(내 프로필 등)은 칸 없음');
  assert.match(src, /label: `\$\{name\}에서 찾기`, meaning: false/, 'AI 풀이는 부르지 않음');
  const block = src.slice(src.indexOf('// ---------- 화면 안 글자 찾기'), src.indexOf('function hostFor('));
  assert.doesNotMatch(block, /innerHTML|textContent\s*=|\.hidden\s*=|\.remove\(/, '화면 글·줄을 바꾸거나 숨기지 않는다');
  const deviceStore = new RegExp([['local', 'Storage'], ['session', 'Storage'], ['indexed', 'DB']].map(p => p.join('')).join('|'));
  assert.doesNotMatch(block, deviceStore);
});

test('범위 글자: 화면 찾기 칸에 글자가 있을 때만 칸 오른쪽 끝 작은 회색, 전체 검색 칸은 없음', () => {
  const gs = readFileSync(join(APP, 'global-search.js'), 'utf8'), css = readFileSync(join(APP, 'global-search.css'), 'utf8');
  assert.match(gs, /const where = scope \? scopeWhere\(scope\.label\) : '';/);
  assert.match(gs, /function scopeWhere\(label\) \{[^\n]*replace\(\/ 찾기\$\/, ''\)/);
  assert.match(css, /\.gs-scope-tag\{display:none;position:absolute;[^}]*pointer-events:none\}/);
  assert.match(css, /@media \(min-width:761px\)\{\n  \.gs-field\.gs-has-text \.gs-scope-tag:not\(:empty\)\{display:block\}/, '폰 틀 머리 줄 칸(폭이 글자를 따라감)은 범위 글자 없음 — 치기 전후 칸 크기 그대로(Q3)');
});
