import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {existsSync} from 'node:fs';
// S71-61 HWP-노트안으로(2026-11-26 사용자 결정 "노트 안에서만 열게 하자"): HWP 편집은 메뉴가 아니라 노트 안 화면.
// 노트 화면 ⋯ [HWP 편집], 위치 줄 '노트 › HWP 편집'. 노트 ⋯ [이 노트를 HWP로]와 [노조 서식으로 만들기](AI 한글 서식 변환)는
// 2026-12-12 사용자 결정(요청 #4189)으로 지웠다.
const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('노트 ⋯: 화면 빈 곳 메뉴에 [HWP 편집]은 남고, 노트 한 개 ⋯의 [이 노트를 HWP로]·HWP [노조 서식으로 만들기]는 없다', () => {
  const notes = read('app/basket-notes.js');
  assert.match(notes, /\['data-nx-hwp', 'HWP 편집'\],/, '빈 곳 메뉴(V91-NM1: 머리 ⋯ 없음)에 HWP 편집 한 줄');
  assert.doesNotMatch(notes, /data-nx-help/, '노트 메뉴에 쓰는 법 줄 없음');
  assert.match(notes, /from\.from === 'head' && b\.hasAttribute\('data-nx-hwp'\)\) \{ openHwpView\(\); return; \}/);
  assert.match(notes, /KPTURouter\?\.go\?\.\('hwp', \{source:'delegated'\}\)/, '새 화면 없이 기존 ?view=hwp');
  // 2026-12-12 사용자 결정(요청 #4189): 서식 변환 단추와 그리로 넘기던 노트 메뉴 줄은 지웠다(숨김이 아니라 코드·경로째).
  assert.doesNotMatch(notes, /data-note-to-hwp|이 노트를 HWP로'|requestHwpConvert|noteConvertText/);
  const lab = read('app/hwp-lab.js'), html = read('app/index.html'), drive = read('app/hwp-drive.js');
  assert.doesNotMatch(lab, /hwpLabConvert|hwp_convert|startConvert|runConvert|takeHwpConvertRequest|hwpConvBar|hwp-convert/);
  assert.doesNotMatch(html, /hwpLabConvert|서식으로 만들기/);
  assert.doesNotMatch(drive, /requestHwpConvert|takeHwpConvertRequest|pickConvertTemplate|saveConvertedCopy/);
  for (const gone of ['app/hwp-convert.js', 'app/hwp-convert-model.mjs', 'app/hwp-lab/studio-convert.js', 'scripts/hwp-lab/expose-engine.mjs'])
    assert.equal(existsSync(new URL(`../${gone}`, import.meta.url)), false, gone);
  assert.doesNotMatch(read('app/hwp-lab/rhwp-0.8.7/studio/index.html'), /studio-convert/);
});

test('메뉴에서 빠짐: 처음 화면(index.html) 왼쪽 메뉴·[메뉴] 창에 HWP 편집 줄이 없고, 위치 줄은 노트 › HWP 편집', () => {
  const html = read('app/index.html');
  assert.doesNotMatch(html, /class="nav-btn" data-view="hwp"/);
  assert.doesNotMatch(html, /<button type="button" data-view="hwp">/);
  assert.match(html, /<section id="hwpView"/, '화면은 그대로');
  const top = read('app/topbar-actions.js');
  assert.match(top, /projects:'reports',hwp:'note'[,}]/);
  assert.match(top, /note:\{name:'노트',view:'note'\}/);
  assert.match(top, /if\(go==='note'\)\{void openBasketKind\('note'\);return\}/);
  assert.doesNotMatch(top, /const ALL_KEYS=\[[^\]]*'hwp'/);
  assert.match(read('app/app-router.js'), /const inNote=noteMode\|\|target==='hwp';/);
});
