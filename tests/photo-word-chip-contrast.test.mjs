// S73-140 검증 판정(크게 보기 정보 칸의 '자동' 찾는 말 칩이 검은 바탕에서 ≈1.4:1): 자동 칩(바탕 없음, 점선)의 글자·'자동'·점선 대비.
// 놓이는 바탕 두 곳 — 정보 수정 창(밝은 창 바탕 --kptu-surface-subtle, 아홉 색 × 밝은·어두운 화면)과 크게 보기 정보 칸(검은 무대 --ds-photo-stage).
// 글자·'자동'은 4.5:1, 점선은 3:1(그림 요소) 이상. 색은 theme-tokens.css 토큰 한 곳, 칩 규칙은 photos.css 한 곳이 그 토큰만 읽는지도 본다.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {THEMES, DEFAULT_THEME} from '../app/view-prefs.js';

const css = readFileSync('app/theme-tokens.css', 'utf8');
const photos = readFileSync('app/photos.css', 'utf8');
const vars = body => Object.fromEntries([...body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const block = (source, selector, optional = false) => {
  const at = source.indexOf(selector + '{');
  if (at === -1) { assert.ok(optional, 'missing block ' + selector); return {}; }
  return vars(source.slice(at + selector.length + 1, source.indexOf('}', at)));
};
const darkStart = css.indexOf('@media (prefers-color-scheme:dark)');
const lightCss = css.slice(0, darkStart), darkCss = css.slice(darkStart);
// 테마와 상관없는 공통 :root 블록들(사진 무대·찾는 말 칩 토큰이 있는 곳).
const common = Object.assign({}, ...[...lightCss.matchAll(/(?:^|\n)\s*:root\{([^}]*)\}/g)].map(m => vars(m[1])));
const light = name => ({...common, ...(name === DEFAULT_THEME ? block(lightCss, ':root,[data-theme="' + name + '"]') : block(lightCss, '[data-theme="' + name + '"]'))});
const dark = name => ({...light(name), ...block(darkCss, '  :root'), ...block(darkCss, ':root[data-theme="' + name + '"]', name === DEFAULT_THEME)});
// var(--x) 를 끝까지 풀어 6자리 색으로.
const resolve = (v, map, depth = 0) => {
  assert.ok(depth < 8, 'too deep ' + v);
  const m = /^var\((--[a-z0-9-]+)(?:,\s*(.+))?\)$/.exec(v.trim());
  if (!m) { const hex = v.trim().toLowerCase(); return hex === '#fff' ? '#ffffff' : hex === '#000' ? '#000000' : hex; }
  return resolve(map[m[1]] ?? m[2], map, depth + 1);
};
const rgb = hex => { assert.match(hex, /^#[0-9a-f]{6}$/i, 'plain hex: ' + hex); return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255); };
const ch = v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = hex => { const [r, g, b] = rgb(hex).map(ch); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const need = (label, fg, bg, min) => assert.ok(ratio(fg, bg) >= min, `${label}: ${fg} on ${bg} = ${ratio(fg, bg).toFixed(2)} (need ${min})`);

test('자동 칩 규칙은 한 곳이고, 바탕마다 정한 토큰만 읽는다(직접 색·불투명도 없음)', () => {
  assert.match(photos, /\.pi-chip\.auto\{background:transparent;border:1px dashed var\(--pi-auto-line\);color:var\(--pi-auto-ink\)\}/);
  assert.match(photos, /\.pi-chip-word em\{[^}]*color:var\(--pi-auto-tag/);
  assert.doesNotMatch(photos.match(/\.pi-chip-word em\{[^}]*\}/)[0], /opacity/);
  assert.match(photos, /\.photo-info-dialog\{--pi-auto-ink:var\(--ds-word-chip-auto-ink\);--pi-auto-tag:var\(--ds-word-chip-auto-tag\);--pi-auto-line:var\(--ds-word-chip-auto-line\)\}/);
  assert.match(photos, /\.diary-viewer-info\{--pi-auto-ink:var\(--ds-photo-ink\);--pi-auto-tag:var\(--ds-photo-muted\);--pi-auto-line:var\(--ds-photo-muted\)\}/);
  // 자동 칩 색을 따로 덮는 규칙이 다른 곳에 없다.
  assert.equal((photos.match(/\.pi-chip\.auto[^{]*\{/g) || []).length, 1);
});

for (const name of THEMES) {
  for (const [mode, pick] of [['밝은 화면', light], ['어두운 화면', dark]]) {
    test(`정보 수정 창 자동 칩 — ${name} ${mode}: 글자·'자동' 4.5:1, 점선 3:1`, () => {
      const m = pick(name), bg = resolve('var(--kptu-surface-subtle)', m);
      need('글자', resolve('var(--ds-word-chip-auto-ink)', m), bg, 4.5);
      need("'자동'", resolve('var(--ds-word-chip-auto-tag)', m), bg, 4.5);
      need('점선', resolve('var(--ds-word-chip-auto-line)', m), bg, 3);
    });
  }
}

test("크게 보기 정보 칸(검은 무대) 자동 칩: 글자·'자동' 4.5:1, 점선 3:1 — 무대 색은 테마·어두운 화면과 상관없이 하나", () => {
  for (const name of THEMES) for (const m of [light(name), dark(name)]) {
    const stage = resolve('var(--ds-photo-stage)', m);
    need('글자', resolve('var(--ds-photo-ink)', m), stage, 4.5);
    need("'자동'", resolve('var(--ds-photo-muted)', m), stage, 4.5);
    need('점선', resolve('var(--ds-photo-muted)', m), stage, 3);
  }
});
