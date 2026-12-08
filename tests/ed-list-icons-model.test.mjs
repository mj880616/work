import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {THEMES, DEFAULT_THEME} from '../app/view-prefs.js';
import {BLOCK_ICONS} from '../app/ed-icons.js';
// V90-IC1(2026-12-08 사용자 결정 "가"): 편집줄 눌림 표시 토큰(--kptu-primary-pressed·-ink)은 모든 색(밝은·어두운 화면)에서 줄 바탕과 구분되고 아이콘이 잘 보인다.
// 값 읽는 방법은 tests/theme-contrast.test.mjs와 같다(색마다 밝은 블록 하나, 어두운 화면은 공통 블록 + 색별 강조 블록).
const css = readFileSync('app/theme-tokens.css', 'utf8');
const base = readFileSync('app/base-ui.css', 'utf8');
const edCss = readFileSync('app/ed-doc.css', 'utf8');
const vars = body => Object.fromEntries([...body.matchAll(/(--[a-z-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const block = (source, selector, {optional = false} = {}) => {
  const at = source.indexOf(selector + '{');
  if (at === -1) { assert.ok(optional, 'missing block ' + selector); return {}; }
  return vars(source.slice(at + selector.length + 1, source.indexOf('}', at)));
};
const darkStart = css.indexOf('@media (prefers-color-scheme:dark)');
const lightCss = css.slice(0, darkStart), darkCss = css.slice(darkStart);
const light = name => ({...block(lightCss, ':root,[data-theme="ink"]'), ...(name === DEFAULT_THEME ? {} : block(lightCss, '[data-theme="' + name + '"]'))});
const dark = name => ({...block(darkCss, '  :root'), ...block(darkCss, ':root[data-theme="' + name + '"]', {optional: name === DEFAULT_THEME})});
const rgb = hex => { assert.match(hex, /^#[0-9a-f]{6}$/i, 'plain 6-digit hex: ' + hex); return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); };
const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// color-mix(in srgb, A p%, B) = p*A + (1-p)*B
const mix = (a, b, p) => a.map((v, i) => v * p + b[i] * (1 - p));

test('눌림 토큰: 기본 값(base-ui.css)은 사용자가 고른 시안 값, 앱 값(theme-tokens.css)은 색 식', () => {
  const b = block(base, ':root');
  assert.equal(b['--kptu-primary-pressed'], '#d9e2ec');
  assert.equal(b['--kptu-primary-pressed-ink'], '#1c3350');
  assert.match(css, /--kptu-primary-pressed:color-mix\(in srgb,var\(--kptu-primary-ink\) 18%,var\(--kptu-surface\)\)/);
  assert.match(css, /--kptu-primary-pressed-ink:color-mix\(in srgb,var\(--kptu-primary\) 70%,var\(--kptu-ink\)\)/);
  // 시안 기본 값 자체의 대비(진한 바탕 ↔ 흰 바탕, 아이콘 ↔ 바탕).
  assert.ok(ratio(rgb('#d9e2ec'), rgb('#ffffff')) >= 1.2);
  assert.ok(ratio(rgb('#1c3350'), rgb('#d9e2ec')) >= 4.5);
});

test('눌림 바탕은 아홉 색 모두 밝은·어두운 화면에서 줄 바탕과 1.2:1 이상, 아이콘은 그 바탕 위에서 4.5:1 이상', () => {
  for (const name of THEMES) {
    for (const [mode, v] of [['밝은', light(name)], ['어두운', mode2(name)]]) {
      const surface = rgb(v['--kptu-surface']), pInk = rgb(v['--kptu-primary-ink']), primary = mix(rgb(v['--kptu-primary']), rgb(v['--kptu-ink']), 0.7);
      const bg = mix(pInk, surface, 0.18);
      assert.ok(ratio(bg, surface) >= 1.2, `${name} ${mode}: 눌림 바탕 ↔ 줄 바탕 ${ratio(bg, surface).toFixed(2)}`);
      assert.ok(ratio(primary, bg) >= 4.5, `${name} ${mode}: 아이콘 ↔ 눌림 바탕 ${ratio(primary, bg).toFixed(2)}`);
    }
  }
  function mode2(name) { return {...light(name), ...dark(name)}; }
});

test('편집줄 눌림 규칙은 ed-doc.css 한 곳이고 토큰만 쓴다(색 값을 직접 쓰지 않는다)', () => {
  const rules = edCss.split('\n').filter(l => l.includes('button[aria-pressed="true"],.ed-bar button[aria-expanded="true"]'));
  assert.equal(rules.length, 1);
  assert.match(rules[0], /background:var\(--kptu-primary-pressed\);color:var\(--kptu-primary-pressed-ink\)/);
});

test('편집줄 글머리·번호·할 일 그림: 가로 줄(text·긴 선) 없이 표시 하나', () => {
  assert.deepEqual(BLOCK_ICONS.bulletMark.map(([t]) => t), ['circle']);
  assert.deepEqual(BLOCK_ICONS.bulletMark[0][1], {cx: '12', cy: '12', r: '3.6', fill: 'currentColor', stroke: 'none'});
  assert.deepEqual(BLOCK_ICONS.orderedMark.map(([t]) => t), ['path']);
  assert.deepEqual(BLOCK_ICONS.checkMark.map(([t]) => t), ['rect']);
  assert.deepEqual(BLOCK_ICONS.checkMark[0][1], {x: '6', y: '6', width: '12', height: '12', rx: '2.8', 'stroke-width': '2.1'});
  // '/' 목록·블록 메뉴의 줄 모양 그림은 그대로(옆에 이름 글자가 있다).
  for (const key of ['bullet', 'ordered', 'check']) assert.ok(BLOCK_ICONS[key].length >= 2, key);
});
