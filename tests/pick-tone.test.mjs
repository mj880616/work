// VIEW-탭거르기통일(2026-11-28 사용자 결정): 탭의 고른 칸·거르기 ▾ 상자 바탕색 열다섯 가지 — 이름·색·글자 대비가 화면 표·CSS·DB 검사에서 같다.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PICK_TONES, PICK_TONE_IDS, PICK_TONE_DEFAULT, keepPickTone, toneAttr, inkFor, contrast, INK_DARK, INK_LIGHT} from '../app/pick-tone-model.mjs';

const css = readFileSync('app/theme-tokens.css', 'utf8');
const sql = readFileSync('supabase/migrations/20261128230000_profile_view_prefs_pick_tone.sql', 'utf8');
const dark = css.slice(css.lastIndexOf('@media (prefers-color-scheme:dark){'));
const light = css.slice(css.indexOf('/* VIEW-탭거르기통일'), css.lastIndexOf('@media (prefers-color-scheme:dark){'));
const rule = (text, id) => new RegExp(`:root\\[data-pick-tone="${id}"\\]\\{([^}]*)\\}`).exec(text)?.[1] || '';
const val = (body, name) => new RegExp(`${name}:(#[0-9a-f]{6})`).exec(body)?.[1];

test('열다섯 가지, 기본은 차분한 회색, 모르는 이름은 기본으로', () => {
  assert.equal(PICK_TONES.length, 15);
  assert.equal(PICK_TONE_DEFAULT, 'gray');
  assert.equal(PICK_TONES[0].id, 'gray');
  assert.equal(new Set(PICK_TONE_IDS).size, 15);
  for (const v of [undefined, null, '', 'red', 'Navy']) assert.equal(keepPickTone(v), 'gray');
  assert.equal(toneAttr('gray'), null, '기본은 html 속성 없음');
  assert.equal(toneAttr('navy'), 'navy');
});

test('DB 검사(20261128230000)가 받는 이름이 화면 표와 같다', () => {
  const names = [...sql.match(/view_prefs ->> 'pick_tone' in \(([^)]*)\)/)[1].matchAll(/'([a-z]+)'/g)].map(m => m[1]);
  assert.deepEqual(names, PICK_TONE_IDS);
});

test('밝은 화면: CSS 색 = 표 색, 글자 색은 바탕 밝기로 정한 쪽이고 대비 4.5:1 이상', () => {
  for (const t of PICK_TONES) {
    const body = rule(light, t.id);
    assert.equal(val(body, '--ds-pick-bg'), t.hex, t.id);
    const ink = val(body, '--ds-pick-ink');
    assert.equal(ink, inkFor(t.hex), t.id);
    assert.ok(contrast(t.hex, ink) >= 4.5, `${t.id} ${contrast(t.hex, ink)}`);
    assert.match(body, ink === INK_DARK ? /--ds-pick-chev:var\(--ds-pick-chev-dark\)/ : /--ds-pick-chev:var\(--ds-pick-chev-light\)/, t.id);
  }
  assert.ok(PICK_TONES.some(t => inkFor(t.hex) === INK_LIGHT), '진한 바탕은 밝은 글자');
  assert.match(light, /:root\{\s*--ds-pick-bg:#e6e4df;--ds-pick-ink:#2a2a23;/, '속성 없을 때 기본 회색');
});

test('어두운 화면: 같은 계열 어두운 바탕 + 밝은 글자, 대비 4.5:1 이상, 테마 10개와 상관없이 같은 토큰', () => {
  const ink = /:root\{--ds-pick-bg:(#[0-9a-f]{6});--ds-pick-ink:(#[0-9a-f]{6})/.exec(dark);
  assert.ok(ink && contrast(ink[1], ink[2]) >= 4.5);
  for (const t of PICK_TONES) {
    const body = rule(dark, t.id), bg = val(body, '--ds-pick-bg'), fg = val(body, '--ds-pick-ink');
    assert.ok(bg && fg, t.id);
    assert.ok(contrast(bg, fg) >= 4.5, `${t.id} ${contrast(bg, fg)}`);
  }
  // 테마(data-theme) 규칙은 --ds-pick-*를 건드리지 않는다(바탕색은 사람별 설정 하나만 정함).
  for (const m of css.matchAll(/\[data-theme="[a-z]+"\]\{([^}]*)\}/g)) assert.doesNotMatch(m[1], /--ds-pick-/);
});

test('화면 CSS는 바탕색을 정하지 않는다: --ds-pick-bg·--ds-pick-ink 값은 theme-tokens.css 한 곳', () => {
  for (const f of ['app/ui-standard.css', 'app/outside-statements.css', 'app/profile-settings.css', 'app/basket.css']) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /--ds-pick-(bg|ink):/, f);
  }
});
