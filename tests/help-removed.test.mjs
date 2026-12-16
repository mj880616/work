// HELP-쓰는법삭제(2026-12-08 사용자 요청 "아예 모든 메뉴의 쓰는 법을 없애고 프로필쪽 메뉴에서도 쓰는법 아예 본문을 삭제"):
// 쓰는 법 화면·본문·메뉴 줄·주소 경로가 앱 어디에도 다시 생기지 않게 지킨다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {targets, jsStrings, htmlStrings} from './ui-words.mjs';

const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const read = f => readFileSync(`${root}/${f}`, 'utf8');
const appFiles = () => targets(root).filter(f => /^app\//.test(f) && !/^app\/release-notes\//.test(f));

test('쓰는 법 화면·글·그림·모양 파일이 없다', () => {
  for (const f of ['app/help.js', 'app/help-link.js', 'app/help-content.mjs', 'app/help.css', 'app/help-shots']) assert.equal(existsSync(`${root}/${f}`), false, f);
});

test('앱 화면 글자(주석 제외) 어디에도 [쓰는 법]·도움말 메뉴 줄이 없다', () => {
  const found = [];
  for (const f of appFiles()) {
    const src = read(f);
    const list = f.endsWith('.html') ? htmlStrings(src) : jsStrings(src);
    for (const s of list) if (/쓰는\s?법|도움말/.test(s.text)) found.push(`${f}:${s.line}`);
  }
  assert.deepEqual(found, []);
});

test('쓰는 법으로 가는 길(import·버튼 표시·열기 표시)이 코드에 없다', () => {
  const found = [];
  for (const f of appFiles().filter(f => /\.(js|mjs)$/.test(f) && !f.startsWith('app/hwp-lab/') && !f.startsWith('app/pdf-lib/'))) {
    const src = read(f);
    if (/help-link|help-content|\.\/help\.js|openHelp|data-help-open|data-help-menu|data-nx-help|helpView/.test(src)) found.push(f);
  }
  assert.deepEqual(found, []);
});

test('옛 쓰는 법 주소(?view=help)는 홈을 연다 — 라우터·화면 불러오기 표가 같은 값', () => {
  assert.match(read('app/app-router.js'), /const VIEW_ALIAS=\{[^}]*\bhelp:'home'/);
  assert.match(read('app/view-loader.js'), /const VIEW_ALIAS=\{[^}]*\bhelp:'home'/);
  assert.doesNotMatch(read('app/view-loader.js'), /async function help\(|help:\/\*static-chain\*\//);
  assert.doesNotMatch(read('app/brand/faces.mjs'), /'help'/);
});

test('앱 내려받기 안내는 글 한 곳(guide-content.mjs)에서 읽고 [쓰는 법 보기] 버튼이 없다', async () => {
  const guide = await import('../app/guide-content.mjs');
  assert.deepEqual(Object.keys(guide.APP_GUIDE), ['android', 'windows', 'iphone', 'mac']);
  assert.equal(guide.deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)'), 'iphone');
  assert.match(read('app/app-download-guide.js'), /from '\.\/guide-content\.mjs'/);
  assert.doesNotMatch(read('app/app-download-guide.js'), /쓰는 법 보기|data-help-open/);
});

// HELP-처음안내삭제(2026-12-11 사용자 요청 "이런 안내 흔적 다 없애기로 하지 않았나"): 빈 화면 처음 시작 안내(무엇을 하는 곳 + 1~3 단계 + 예시)를
// 없앴다. 빈 화면에는 만드는 단추 하나만 남는다. 처음 시작 안내 부품·글·모양이 앱 어디에도 다시 생기지 않게 지킨다.
test('처음 시작 안내 부품·모양 파일과 글(FIRST_USE)이 없다', async () => {
  for (const f of ['app/first-use.js', 'app/first-use.css']) assert.equal(existsSync(`${root}/${f}`), false, f);
  const guide = await import('../app/guide-content.mjs');
  assert.equal('FIRST_USE' in guide, false);
});

test('처음 시작 안내로 가는 길(import·표시·모양 클래스)이 앱 코드에 없다', () => {
  const found = [];
  for (const f of appFiles().filter(f => /\.(js|mjs|css|html)$/.test(f) && !f.startsWith('app/hwp-lab/') && !f.startsWith('app/pdf-lib/'))) {
    const src = read(f);
    if (/first-use|firstUse|FIRST_USE|data-first-use|data-fu-action|\bfu-(card|title|sub|steps?|n|t|ex|acts|foot)\b/.test(src)) found.push(f);
  }
  assert.deepEqual(found, []);
});

test("앱 화면 글자 어디에도 '○○하는 곳이에요'·'처음 시작 안내' 같은 빈 화면 설명이 없다", () => {
  const found = [];
  for (const f of appFiles()) {
    const src = read(f);
    const list = f.endsWith('.html') ? htmlStrings(src) : jsStrings(src);
    for (const s of list) if (/(하는|두는|남기는|모으는) 곳이에요|처음 시작 안내/.test(s.text)) found.push(`${f}:${s.line}`);
  }
  assert.deepEqual(found, []);
});

test('조직·사업 관리 빈 화면은 설명 없이 만드는 단추 하나(작은 단추, 지금 글자 그대로)', () => {
  const so = read('app/suborganizations.js'), team = read('app/team.js');
  // 요청 4513번(2026-12-16): 단추 앞 '○○ 없음' 짧은 글 한 줄은 공용 emptyActionHtml(작은 단추 하나)로 — 단계 안내는 여전히 없다.
  assert.match(so, /emptyActionHtml\(word\('담당조직 없음'\),\{label:word\('새 담당조직'\),action:'data-empty-create-action="team"',attrs:'data-empty-create="team"'\}\)/);
  assert.match(team, /emptyActionHtml\(word\('사업 없음'\),\{label:word\('\+ 사업 만들기'\),action:'data-empty-create-action="meetings"',attrs:'data-empty-create="meetings"'\}\)/);
  assert.match(so, /closest\('\[data-empty-create-action="team"\]'\)\)\{openEdit\(null/);
  assert.match(team, /closest\?\.\('\[data-empty-create-action="meetings"\]'\)/);
});
