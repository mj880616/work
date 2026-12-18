// ORGNOW ④(요청 #4511): '지금' 문단 화면의 구조 지킴 시험(소스 읽기). 한 칸 한 renderer · 공유받은 조직엔 안 그림 · 기기 저장 없음 · px 직접값 없음.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';

const read = f => readFileSync(f, 'utf8');
const appFiles = readdirSync('app').filter(f => /\.(js|mjs)$/.test(f));

test('#wdNow를 그리는 곳은 org-now-ui.js 하나이고, 불러 쓰는 곳은 조직 상세 하나뿐이다(공유받은 조직 화면은 쓰지 않음)', () => {
  const users = appFiles.filter(f => /org-now-ui(\.js)?['"]/.test(read('app/' + f)));
  assert.deepEqual(users, ['workplace-detail.js']);
  const painters = appFiles.filter(f => /getElementById\(['"]wdNow['"]\)|querySelector\(['"]#wdNow['"]\)/.test(read('app/' + f)));
  assert.deepEqual(painters, ['workplace-detail.js'], '자리를 넘겨 주기만 하고(host) 안을 그리는 곳은 org-now-ui.js 하나');
  const ui = read('app/org-now-ui.js');
  assert.doesNotMatch(ui, new RegExp(['local', 'session'].map(w => w + 'Storage').concat('indexed' + 'DB').join('|')), '문단은 서버 행에만 저장한다(기기 저장 없음)');
  assert.doesNotMatch(ui, /MutationObserver|display\s*:\s*none/, '덮어쓰기·가림 땜질 없음');
});

test('조직 상세 조직은 내 작업공간 것만 읽는다: 조직 읽기가 workspace_id를 건다', () => {
  const wd = read('app/workplace-detail.js');
  assert.match(wd, /app_suborganizations\?id=eq\.\$\{id\}&workspace_id=eq\.\$\{wdWorkspace\}/);
  assert.match(wd, /readNowRow\(wdRt,id\)/);
});

test('지금 문단 CSS는 기준값(--ds-*)만 쓰고 px 직접값·카드 테두리가 없다', () => {
  const css = read('app/workplace-detail.css');
  const block = css.slice(css.indexOf('/* ORGNOW ④'));
  assert.ok(block.length > 200);
  assert.doesNotMatch(block, /\d(?:\.\d+)?px/, 'px 직접값 금지');
  assert.doesNotMatch(block, /box-shadow|border:\s*1px|border:\s*var\(--kptu-border\)/, '테두리 상자·그림자 없음');
});

test("서버 AI는 화면이 조직 id만 보내는 길이다: 화면 코드는 재료 글을 보내지 않는다", () => {
  const ui = read('app/org-now-ui.js');
  assert.match(ui, /callAiAssist\(\{kind: 'org_now', organization_id: orgId\}/);
  assert.doesNotMatch(ui, /raw_text\s*:/, '본문을 보내는 줄 없음');
});

// ORGNOW-수정(요청 #4608): 직접 쓰기 길의 구조 지킴.
test('✎와 내 글 쓰기는 고칠 수 있는 내 조직에서만, 쓰기는 내 글 칸 3개만·작업공간 조건을 건다', () => {
  const ui = read('app/org-now-ui.js');
  assert.match(ui, /const mayEdit = \(\) => !!ui\.canEdit && !ui\.noMine;/);
  assert.match(ui, /const pen = mayEdit\(\) \?/, '✎는 mayEdit일 때만 그린다');
  for (const fn of ['writeMine', 'keepMine']) assert.match(ui, new RegExp(`async function ${fn}\\([^)]*\\) \\{\\n  if \\(!ui \\|\\| !mayEdit\\(\\)`), fn + '는 mayEdit로 먼저 막는다');
  assert.match(ui, /const whereRow = \(\) => `\$\{BRIEFS\}\?organization_id=eq\.\$\{enc\(ui\.orgId\)\}&workspace_id=eq\.\$\{enc\(ui\.workspaceId\)\}`/);
  // 화면이 쓰는 칸은 내 글 칸 3개(+ 새 행의 조직·작업공간·날)뿐 — AI 칸(now_text…)을 화면이 쓰지 않는다.
  const writes = ui.slice(ui.indexOf('// ───────────── 내 글 쓰기'));
  assert.doesNotMatch(writes, /[{,]\s*now_(text|parts|evidence|key|at|day|count)\s*:/, 'AI 칸을 쓰지 않는다');
});
