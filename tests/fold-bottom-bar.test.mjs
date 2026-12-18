import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BAR_MAX, phoneSplit, barItemIn, normalizeLayout, withFeatures, defaultLayout} from '../app/menu-model.mjs';
import {WIDE_BAR_QUERY, wideBarAt, SPLIT_MIN_WIDTH} from '../app/screen-width.mjs';
import {selectedMobileTab} from '../app/mobile-tab-selection.mjs';

// FBB1 펼친폴드하단바(요청 #3951): 펼친 폴드(600~760px)의 하단바는 저장된 칸 + 사용자 순서의 그 다음 2칸, 그 2칸은 [메뉴] 창에서 빠진다.
// MENU125(2026-12-17): 메뉴는 6칸(홈·노트·일정·생활·파일·조직·사업) — 옛 [읽기]는 [노트] 안, 옛 [사진]은 [파일] 안.
const USER = {bar: ['home', 'note', 'calendar', 'team', 'files'], rest: ['bottom', 'life']};

test('FBB1: 폭 구간은 펼친 폴드(600~760px) 하나', () => {
  assert.equal(WIDE_BAR_QUERY, '(min-width:600px) and (max-width:760px)');
  assert.equal(SPLIT_MIN_WIDTH, 600);
  for (const [w, wide] of [[412, false], [599, false], [600, true], [700, true], [760, true], [761, false], [884, false], [1280, false]]) assert.equal(wideBarAt(w), wide, String(w));
});

// MENU-폰막대(요청 #4123, 2026-12-11): 옛 FBB1(펼친 폴드만 +2칸)을 대신한다 — 폰 하단바는 어느 폭이든 숨긴 메뉴를 뺀 모든 메뉴, [메뉴] 창 메뉴 줄 없음.
test('MENU-폰막대: 폰 하단바 = 숨긴 메뉴 뺀 모든 메뉴(사용자 순서), 폭과 상관없음, 저장 칸·BAR_MAX 그대로', () => {
  const layout = withFeatures(USER, null);
  for (const wide of [false, true]) {
    const p = phoneSplit(layout, wide);
    assert.deepEqual(p.bar, ['home', 'note', 'calendar', 'team', 'files', 'life'], String(wide)); // 아래 칸의 [생활]까지 하단바 끝
    assert.deepEqual([p.rest, p.tail], [[], []]);
    assert.deepEqual([p.fromRest, p.fromTail], [0, 1]);
  }
  assert.equal(normalizeLayout(USER).bar.length, BAR_MAX);
  assert.deepEqual(phoneSplit(withFeatures(defaultLayout(), null)).bar, ['home', 'note', 'calendar', 'life', 'files', 'team']);
});

test('MENU-폰막대: 아래 붙는 메뉴도 하단바 끝에, 숨긴 메뉴는 올라오지 않음', () => {
  const layout = withFeatures({bar: ['home', 'note'], rest: ['files', 'bottom', 'life', 'hidden', 'team', 'calendar']}, null);
  const p = phoneSplit(layout);
  assert.deepEqual(p.bar, ['home', 'note', 'files', 'life']); // 위 메뉴 [파일], 아래 칸 [생활]
  assert.deepEqual([p.fromRest, p.fromTail], [1, 1]);
  assert.ok(!p.bar.includes('team') && !p.bar.includes('calendar'), '숨긴 메뉴는 올라오지 않는다');
});

test('MENU-폰막대: 하단바 칸의 화면이면 그 칸이 켜진다(선택 표시는 그려진 하단바를 읽음)', () => {
  const bar = phoneSplit(withFeatures(USER, null)).bar;
  assert.equal(barItemIn(bar, 'library'), 'files');
  assert.equal(selectedMobileTab({view: 'library', layout: USER, bar}), 'files');
  assert.equal(selectedMobileTab({view: 'reading', layout: USER, bar}), 'note', 'MENU125: 읽기 화면은 [노트] 칸');
  assert.equal(selectedMobileTab({view: 'photos', layout: USER, bar}), 'files', 'MENU125: 사진 화면은 [파일] 칸');
});

test('MENU-폰막대: 폭 판정 없이 그리기 한 곳, [메뉴] 창에 로그아웃 없음·내 프로필 맨 아래 로그아웃 한 줄', () => {
  const src = readFileSync(new URL('../app/menu-layout.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /matchMedia|WIDE_BAR_QUERY/);
  const top = readFileSync(new URL('../app/topbar-actions.js', import.meta.url), 'utf8');
  assert.match(top, /if\(phone\)\{[^}]*ops\.append\(\.\.\.opsRows\(mobileAccount\)\)\}/);
  assert.doesNotMatch(top, /sheetNav|moveFromSheet|sheetDropAt/, '[메뉴] 창 안 줄 끌기 없음');
  const edit = readFileSync(new URL('../app/menu-edit.js', import.meta.url), 'utf8');
  assert.match(edit, /폰 하단바 · 숨긴 메뉴 빼고 모두 이 순서/);
  const prof = readFileSync(new URL('../app/profile-settings.js', import.meta.url), 'utf8');
  assert.equal(prof.match(/'data-ps-logout'/g)?.length, 1);
  const css = readFileSync(new URL('../app/ui-standard.css', import.meta.url), 'utf8');
  assert.match(css, /FMN1[\s\S]*?@media\(max-width:760px\)\{\n  #appView #mobileMenu \.mobile-menu-panel\{\n    left:auto;/);
});
