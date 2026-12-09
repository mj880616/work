import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {WIDE_BAR_EXTRA, BAR_MAX, phoneSplit, barItemIn, normalizeLayout, withFeatures, defaultLayout} from '../app/menu-model.mjs';
import {WIDE_BAR_QUERY, wideBarAt, SPLIT_MIN_WIDTH} from '../app/screen-width.mjs';
import {selectedMobileTab} from '../app/mobile-tab-selection.mjs';

// FBB1 펼친폴드하단바(요청 #3951): 펼친 폴드(600~760px)의 하단바는 저장된 칸 + 사용자 순서의 그 다음 2칸, 그 2칸은 [메뉴] 창에서 빠진다.
const USER = {bar: ['home', 'note', 'calendar', 'team', 'photos'], rest: ['read', 'files', 'bottom']};

test('FBB1: 폭 구간은 펼친 폴드(600~760px) 하나', () => {
  assert.equal(WIDE_BAR_QUERY, '(min-width:600px) and (max-width:760px)');
  assert.equal(SPLIT_MIN_WIDTH, 600);
  for (const [w, wide] of [[412, false], [599, false], [600, true], [700, true], [760, true], [761, false], [884, false], [1280, false]]) assert.equal(wideBarAt(w), wide, String(w));
});

test('FBB1: 펼친 폴드 하단바 = 저장된 칸 + 그 다음 2칸, [메뉴] 창에서 그 2칸 빠짐(저장 칸·BAR_MAX 그대로)', () => {
  assert.equal(WIDE_BAR_EXTRA, 2);
  const layout = withFeatures(USER, null);
  const narrow = phoneSplit(layout, false), wide = phoneSplit(layout, true);
  assert.deepEqual(narrow.bar, ['home', 'note', 'calendar', 'team', 'photos']);
  assert.deepEqual(narrow.rest, ['read', 'files']);
  assert.deepEqual(wide.bar, ['home', 'note', 'calendar', 'team', 'photos', 'read', 'files']);
  assert.deepEqual(wide.rest, []);
  assert.deepEqual([wide.fromRest, wide.fromTail], [2, 0]);
  // 저장값은 그대로(5칸까지).
  assert.equal(normalizeLayout(USER).bar.length, BAR_MAX);
  // 기본 구성: 파일·사진 다음 읽기·조직·사업.
  assert.deepEqual(phoneSplit(withFeatures(defaultLayout(), null), true).bar, ['home', 'note', 'calendar', 'files', 'photos', 'read', 'team']);
});

test('FBB1: 위 메뉴가 2개보다 적으면 아래 붙는 메뉴 맨 앞에서, 숨긴 메뉴는 올라오지 않음', () => {
  const layout = withFeatures({bar: ['home', 'note'], rest: ['read', 'bottom', 'files', 'team', 'hidden', 'photos', 'calendar']}, null);
  const wide = phoneSplit(layout, true);
  assert.deepEqual(wide.bar, ['home', 'note', 'read', 'files']);
  assert.deepEqual(wide.rest, []);
  assert.deepEqual(wide.tail, ['team']);
  assert.deepEqual([wide.fromRest, wide.fromTail], [1, 1]);
  assert.ok(!wide.bar.includes('photos') && !wide.bar.includes('calendar'));
});

test('FBB1: 더 들어온 칸의 화면이면 그 칸이 켜진다(선택 표시는 그려진 하단바를 읽음)', () => {
  const bar = phoneSplit(withFeatures(USER, null), true).bar;
  assert.equal(barItemIn(bar, 'library'), 'files');
  assert.equal(selectedMobileTab({view: 'library', layout: USER, bar}), 'files');
  assert.equal(selectedMobileTab({view: 'reading', layout: USER, bar}), 'read');
  // 접은 폰(그려진 하단바 = 저장된 칸)은 그대로 아무 칸도 안 켜짐.
  assert.equal(selectedMobileTab({view: 'library', layout: USER}), null);
});

test('FBB1: 폭 판정·접기 펼치기 처리는 menu-layout.js 한 곳, [메뉴] 창 끌기는 자리 맞춤 길', () => {
  const src = readFileSync(new URL('../app/menu-layout.js', import.meta.url), 'utf8');
  assert.equal(src.match(/matchMedia/g)?.length, 1);
  assert.match(src, /wideBar\?\.addEventListener\?\.\('change'/);
  const top = readFileSync(new URL('../app/topbar-actions.js', import.meta.url), 'utf8');
  assert.match(top, /KPTUMenuLayout\?\.moveFromSheet\(id,list,index\)/);
  const edit = readFileSync(new URL('../app/menu-edit.js', import.meta.url), 'utf8');
  assert.match(edit, /여기까지 폰 하단바 · 펼친 폴드 \+\$\{WIDE_BAR_EXTRA\}/);
});
