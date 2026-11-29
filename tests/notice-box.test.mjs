// S52-09 UI-요청상자통일(요청함 11/07 10:52, 시안 docs/design/mockups/home-asks-box.html): 홈 '나한테 온 요청'·'잊지 말기'와 정리함 '나한테 온 요청'은
// 공용 부품 하나(app/notice-box.mjs)로 그린다 — 같은 상자·머리 줄·줄·버튼, 색만 다르다. 지어낸 글만 쓴다(DOM 없음).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

globalThis.window ??= {KPTURuntime: null, addEventListener() {}, dispatchEvent() {}};
const nb = await import('../app/notice-box.mjs');
const {forgetOpenCount} = await import('../app/inbox-count.js');
const read = rel => readFileSync(new URL('../app/' + rel, import.meta.url), 'utf8');

test('줄: 내용 한 줄 + 아래 작은 줄(왼쪽 글, 오른쪽 [할 일로][일정으로][노트로][이미 함][참고함] ×), 글은 글자로만', () => {
  const html = nb.rowHtml({id: 'r1', body: '<b>가짜</b> 요청', meta: 'A방 · 10/6'});
  assert.match(html, /^<li class="nbx-item" data-nbx-row="r1"><p class="nbx-body">&lt;b&gt;가짜&lt;\/b&gt; 요청<\/p><div class="nbx-row2"><span class="nbx-meta">A방 · 10\/6<\/span>/);
  const acts = [...html.matchAll(/data-nbx-act="([a-z]+)"[^>]*>([^<]*)</g)].map(m => [m[1], m[2]]);
  assert.deepEqual(acts, [['task', '할 일로'], ['event', '일정으로'], ['note', '노트로'], ['done', '이미 함'], ['noted', '참고함'], ['dismissed', '×']]);
  // 버튼은 UI-버튼6가지 부품만: 줄 안 동작은 ③ 글자 버튼, ×는 ⑥ 아이콘.
  assert.equal([...html.matchAll(/class="row-act nbx-act( nbx-fold(-narrow)?)?"/g)].length, 5);
  assert.match(html, /class="icon-btn nbx-x nbx-fold" data-nbx-act="dismissed" aria-label="삭제: &lt;b&gt;가짜&lt;\/b&gt; 요청"/);
  assert.equal([...nb.rowHtml({id: 'r', body: 'x', busy: true}).matchAll(/ disabled/g)].length, 6);
});

test('머리 줄: 제목 · 개수(있을 때) · 흐린 글 · [열기 ›], 없으면 한 줄', () => {
  assert.equal(nb.headHtml({title: '나한테 온 요청', count: 2, faint: '· 텔레그램 ·', countAttr: 'data-asks-count', open: {attr: 'data-goto="basket"', label: '정리함 열기 ›'}}),
    '<div class="nbx-head"><span class="nbx-title">나한테 온 요청</span><span class="nbx-n" data-asks-count>2</span><span class="nbx-faint">· 텔레그램 ·</span><button type="button" class="row-act nbx-open" data-goto="basket">정리함 열기 ›</button></div>');
  assert.equal(nb.headHtml({title: '잊지 말기', count: 0, faint: '· 새 제안 없음 ·'}), '<div class="nbx-head is-one"><span class="nbx-title">잊지 말기</span><span class="nbx-faint">· 새 제안 없음 ·</span></div>');
  assert.match(nb.boxHtml({head: '', rows: [], status: '삭제했어요', undo: true}), /<p class="nbx-status" role="status" aria-live="polite">삭제했어요 <button type="button" class="row-act nbx-undo" data-nbx-undo>되돌리기<\/button><\/p>/);
  assert.equal(nb.NB_UNDO_MS, 5000);
});

test('같은 부품 하나: 정리함 한 목록의 줄은 notice-box.mjs로 그리고, 따로 줄·버튼을 만들지 않는다', () => {
  // S52-20 ②: 옛 홈 두 상자(asks-box.js·home-family.js)는 삭제했다.
  for (const f of ['home-family.js', 'asks-box.js']) assert.throws(() => read(f), /ENOENT/, f);
  // S52-20: 정리함 안은 상자 없이 한 목록(forget-list.js)이고, 그 줄도 같은 부품(rowHtml) — 따로 줄·버튼 HTML 없음.
  assert.doesNotMatch(read('inbox-todos.js'), /mountAsksBox|asksHost/);
  const fl = read('forget-list.js');
  assert.match(fl, /from '\.\/notice-box\.mjs'/); assert.match(fl, /rowHtml\(\{id: `c:/); assert.match(fl, /rowHtml\(\{id: `f:/); assert.match(fl, /rowHtml\(\{id: `u:/);
  assert.doesNotMatch(fl, /<li class=|class="[^"]*nbx-(act|x|head|item)/, 'forget-list.js: 줄·버튼 HTML은 공용 부품만');
  assert.match(read('basket.js'), /<section class="nbx forget-list" data-nbx-tone="list" data-forget-section[^>]*><ul class="nbx-list" data-basket-rows id="basketRows"><\/ul>/);
  // QUICK-입력정리(2026-11-28): 홈의 잊지 말기 칩은 입력 막대째 지웠다 — home-summary.js는 숫자만 센다(그리는 것 없음).
  const hs = read('home-summary.js');
  assert.doesNotMatch(hs, /forgetChipHtml|innerHTML|headHtml|markBox|mountAsksBox|<li |class="[^"]*nbx-(act|x|head|item)/);
  // 모양은 ui-standard.css 한 곳(화면 id 없음), 색만 tone으로. 옛 화면별 규칙·날짜 밑 요약 줄 규칙은 없다.
  const ui = read('ui-standard.css');
  const block = ui.slice(ui.indexOf('/* ===== UI-요청상자통일'), ui.indexOf('/* ===== UI-버튼6가지'));
  assert.match(block, /\.nbx\{ --nbx-ink:var\(--kptu-info\); --nbx-bg:var\(--kptu-info-soft\);/);
  assert.match(block, /\.nbx\[data-nbx-tone="forget"\]\{ --nbx-ink:var\(--kptu-warning\); --nbx-bg:var\(--kptu-warning-soft\); \}/);
  assert.doesNotMatch(block.slice(block.indexOf('*/')), /#\w|button\.[a-z-]+\{[^}]*(height|border|background)/, '화면 id·버튼 모양 선언 없음');
  for (const css of ['journal.css', 'basket.css']) assert.doesNotMatch(read(css), /\.home-family-|\.home-summary|\.nbx-/, css);
});

// S52-20 HOME-잊지말기한목록 ② → S53-13 HOME-잊지말기칩 → QUICK-입력정리(2026-11-28 사용자 결정 '홈 막대 통째로 없앰'): 홈에는 잊지 말기 띠 줄도
// 칩도 없다(입력 막대째 지움). 처리 안 한 수는 메뉴 '홈' 표시(home-asks.js)만 쓰고, 잊지 말기는 메뉴의 [잊지 말기]로 연다.
test('홈: 잊지 말기 띠 줄·칩 없음(입력 막대째 지움). 숫자 = 미분류 업데이트 + 처리 전 후보 + 가족 제안 → 메뉴 홈 표시', () => {
  const j = read('journal.js'), quick = read('home-quick.js'), hs = read('home-summary.js');
  assert.doesNotMatch(j, /class="home-summary"|data-home-family|home-family\.js|data-home-summary|class="home-forget"|home-quick-placeholder/, '자리 자체가 없다(숨김 아님)');
  assert.doesNotMatch(quick, /home-quick-head|home-forget-slot|data-home-summary|잊지 말기 전체 보기|home-basket-link/);
  assert.doesNotMatch(hs, /forgetChipHtml|home-forget-chip|data-home-forget-open/);
  assert.match(hs, /setHomeAsks\(count\)/);
  const open = n => Array.from({length: n}, (_, i) => ({id: `c${i}`, status: 'open', summary: `가짜 ${i}`}));
  assert.equal(forgetOpenCount({updates: 2, candidates: open(3), family: [{}]}), 6);
  assert.equal(forgetOpenCount({updates: 0, candidates: []}), 0);
  assert.equal(forgetOpenCount({updates: null, candidates: open(1)}), null);
  assert.equal(forgetOpenCount({updates: 1, candidates: open(1), family: null}), 2, '가족 기능 없음·못 읽음은 0');
  assert.match(nb.headHtml({title: 'x', badge: 120}), /<span class="nbx-badge" data-nbx-badge>99\+<\/span>/);
  // LEDGER-화면에서빼기(2026-11-25): '내일 약속 n ›'(원장으로) 없음.
  assert.doesNotMatch(hs, /data-goto="ledger"|home-forget-promises|tomorrowCommitmentsPath/);
  // 칩 색 규칙(forget 톤)도 부르는 곳이 없어 지웠다.
  assert.doesNotMatch(read('ui-standard.css'), /data-chip-tone="forget"/);
  // 빨간 바탕 흰 글자(토큰만).
  assert.match(read('ui-standard.css'), /\.nbx-badge\{[^}]*background:var\(--kptu-danger\); color:var\(--kptu-on-primary\);/);
  assert.match(read('my-features.js'), /\/rest\/v1\/rpc\/app_my_features/);
  assert.match(read('family-notes-data.js'), /hasFeature\(rt, 'family'\)/);
});

test('요청·챙길 것 줄 글(한 목록): 방 이름·원래 기록 · 날짜(+ 기한), 할 일·일정 창에는 제목과 출처 메모', async () => {
  const {candidateMeta, candidateDraft} = await import('../app/forget-list.js');
  const c = {summary: '가짜 회의 자료 요청', source_kind: 'telegram', source_day: '2026-10-06', due: null, status: 'open', tg: {room_label: '가상 지부방'}};
  assert.equal(candidateMeta(c), '가상 지부방 · 10/6');
  assert.equal(candidateMeta({...c, tg: null}), '10/6');
  assert.equal(candidateMeta({...c, source_kind: 'basket', tg: null}), '잊지 말기에서 · 10/6');
  assert.deepEqual(candidateDraft(c), {title: '가짜 회의 자료 요청', memo: '텔레그램 · 가상 지부방 · 10/6'});
  assert.equal([...candidateDraft({summary: '가'.repeat(150)}).title].length, 100);
});

// S52-20 HOME-잊지말기한목록(시안 docs/design/mockups/forget-one-list.html): 출처가 달라도 같은 줄. 다른 점은 출처 꼬리표뿐.
// FORGET-참고함(2026-11-29 사용자 결정 "참고함은 무시와 구분하기 위한 개념 … 조직 사업 삭제 잘 안 씀"): [이미 함] 옆 [참고함], [조직][사업] 없음.
test('한 목록 줄: 출처 꼬리표 · 버튼 [할 일로][일정으로][노트로][이미 함][참고함] × · [조직][사업] 없음 · 처리한 줄의 상태 글 · 누르면 기록을 여는 내용', () => {
  const html = nb.rowHtml({id: 'u:1', body: '<i>가짜</i> 업데이트', meta: '11/7 09:00', src: '업데이트',
    open: {attrs: 'data-basket-row="1"', label: '<i>가짜</i> 업데이트'}, attrs: 'data-basket-row-item="1"', tail: '<button type="button" class="icon-btn">⋯</button>', below: '<div class="nbx-below"></div>'});
  assert.match(html, /^<li class="nbx-item" data-nbx-row="u:1" data-basket-row-item="1"><p class="nbx-body"><button type="button" class="row-act nbx-body-btn" data-basket-row="1">&lt;i&gt;가짜&lt;\/i&gt; 업데이트<\/button><\/p>/);
  // FORGET-원문열기·뒤로가기: 원문이 있는 줄은 출처 꼬리표 줄 끝에 작은 ›, 그 줄을 눌러도 내용 버튼과 같이 열린다(탭 순서·읽기에서는 뺌).
  assert.match(html, /<button type="button" class="row-act nbx-meta nbx-meta-open" data-nbx-open tabindex="-1" aria-hidden="true"><span class="nbx-src">업데이트<\/span>11\/7 09:00<span class="nbx-open-mark">›<\/span><\/button>/);
  assert.match(nb.rowHtml({id: 'f:1', body: '가족', meta: '11/7', src: '가족'}), /<span class="nbx-meta"><span class="nbx-src">가족<\/span>11\/7<\/span>/, '원문 없는 줄은 › 없음');
  const acts = [...html.matchAll(/data-nbx-act="([a-z]+)"[^>]*>([^<]*)</g)].map(m => [m[1], m[2]]);
  assert.deepEqual(acts, [['task', '할 일로'], ['event', '일정으로'], ['note', '노트로'], ['done', '이미 함'], ['noted', '참고함'], ['dismissed', '×']]);
  assert.equal(nb.NB_REPORT_ACTS, undefined, '옛 [조직][사업] 버튼 목록은 없다');
  assert.doesNotMatch(html, /data-nbx-act="(org|area)"/);
  // 어느 줄이든(가족 줄 포함) 같은 버튼.
  assert.deepEqual([...nb.rowHtml({id: 'f:1', body: 'x'}).matchAll(/data-nbx-act="([a-z]+)"/g)].map(m => m[1]), ['task', 'event', 'note', 'done', 'noted', 'dismissed']);
  assert.equal([...html.matchAll(/class="row-act nbx-act( nbx-fold(-narrow)?)?"/g)].length, 5);
  assert.doesNotMatch(html, /nbx-lead|nbx-hint|nbx-why/);
  assert.match(html, /×<\/button><button type="button" class="icon-btn">⋯<\/button><\/span><\/div><div class="nbx-below"><\/div><\/li>$/);
  // AI가 고른 맞는 버튼 하나만 굵게(누르는 건 사람), 내용 아래 이유 한 줄(글자로만).
  const hinted = nb.rowHtml({id: 'n:1', body: '가짜 소식', hint: 'event', why: '일정 · <가상> 회의'});
  assert.match(hinted, /<button type="button" class="row-act nbx-act nbx-hint nbx-fold" data-nbx-act="event" data-nbx-hint>일정으로<\/button>/);
  assert.equal([...hinted.matchAll(/data-nbx-hint/g)].length, 1);
  assert.match(hinted, /<\/p><p class="nbx-why">일정 · &lt;가상&gt; 회의<\/p><div class="nbx-row2">/);
  // 처리한 줄: 버튼 없이 상태 글.
  const done = nb.rowHtml({id: 'c:2', body: '가짜 요청', src: '텔레그램', done: '할 일로 보냄 · 11.7'});
  assert.doesNotMatch(done, /data-nbx-act/);
  assert.match(done, /<span class="nbx-done">할 일로 보냄 · 11\.7<\/span><\/div><\/li>$/);
  assert.ok(nb.NB_TONES.includes('list'));
});

// UI-잊지말기줄단추(요청함 11/10 11:23, 명진 '추천대로' — 11/7 줄 단추 결정을 바꿈): 폰·폴드는 [할 일로][이미 함][참고함] ⋯ 만, 나머지는 ⋯ 안 같은 이름.
// PC는 마우스 올린 줄·초점 줄에만 버튼 전부(할 일 줄 task-inline과 같은 방식). 줄마다 ⋯ 하나.
test('줄 단추 줄이기: 접히는 버튼 표시·줄마다 ⋯ 하나·메뉴 이름은 줄 버튼과 같다·폰/PC 규칙은 ui-standard.css 한 곳', () => {
  const html = nb.rowHtml({id: 'c:1', body: '가짜 요청', more: 'data-forget-more="c:1"'});
  const shown = [...html.matchAll(/<button type="button" class="([^"]*)"[^>]*data-nbx-act="([a-z]+)"/g)].filter(m => !/nbx-fold(?!-)/.test(m[1])).map(m => m[2]);
  assert.deepEqual(shown, ['task', 'done', 'noted'], '폰에 남는 줄 버튼은 [할 일로][이미 함][참고함]');
  assert.match(html, /×<\/button><button type="button" class="icon-btn nbx-more" data-forget-more="c:1" aria-label="메뉴: 가짜 요청" aria-haspopup="true" aria-expanded="false"><span class="more-dots" aria-hidden="true">⋯<\/span><\/button><\/span>/);
  // 줄이 제 ⋯(tail, 업데이트 줄)를 가지면 ⋯는 하나만. 처리한 줄·상대 약속 줄에는 ⋯ 메뉴를 새로 만들지 않는다.
  assert.equal([...nb.rowHtml({id: 'u:1', body: 'x', more: 'data-x', tail: '<button type="button" class="icon-btn nbx-more">⋯</button>'}).matchAll(/nbx-more/g)].length, 1);
  assert.doesNotMatch(nb.rowHtml({id: 'c:2', body: 'x', more: 'data-x', done: '이미 함'}), /nbx-more/);
  assert.doesNotMatch(nb.rowHtml({id: 'p:0', body: 'x', more: 'data-x', acts: [['ledger', '원장으로']]}), /nbx-more|nbx-fold/);
  // ⋯ 메뉴에 둘 접힌 동작: 줄 버튼과 같은 이름 + [참고함](줄 버튼과 같은 이름) + ×자리 [무시]. [조직][사업] 없음.
  const label = Object.fromEntries(nb.NB_ACTS);
  assert.deepEqual(nb.foldActs(), [['noted', '참고함'], ['event', label.event], ['note', label.note], ['dismissed', '무시']], '[참고함]은 메뉴 맨 위');
  assert.deepEqual(nb.foldActs({report: true}).map(([a]) => a), ['noted', 'event', 'note', 'dismissed'], '옛 report 값을 줘도 조직·사업은 없다');
  // 아주 좁은 화면(380px 이하)에서는 [참고함]도 줄에서 접힌다(⋯ 메뉴 맨 위 같은 이름).
  assert.match(html, /class="row-act nbx-act nbx-fold-narrow" data-nbx-act="noted"/);
  assert.match(read('ui-standard.css'), /@media \(max-width:380px\)\{ \.nbx-acts > \.nbx-fold-narrow\{ display:none; \} \}/);
  assert.match(read('ui-standard.css'), /\.nbx-row2\{ display:flex; flex-wrap:nowrap;/);
  const fl = read('forget-list.js');
  assert.match(fl, /foldActs\(\{notes: true\}\)/);
  // FORGET-업무노트: 노트 갈래 버튼을 주면 [노트로] 자리에 그 버튼들(접지 않음 — 폰에서도 줄에), ⋯ 메뉴의 [노트로]는 [다른 노트에].
  const split = nb.rowHtml({id: 'c:3', body: 'x', more: 'data-x', notes: [nb.NB_NOTE_ACTS.work, nb.NB_NOTE_ACTS.family]});
  assert.deepEqual([...split.matchAll(/<button type="button" class="([^"]*)"[^>]*data-nbx-act="([a-z-]+)"/g)].filter(m => !/nbx-fold(?!-)/.test(m[1])).map(m => m[2]), ['task', 'note-work', 'note-family', 'done', 'noted']);
  assert.doesNotMatch(split, /data-nbx-act="note"/);
  assert.deepEqual(nb.foldActs({notes: true}).find(([a]) => a === 'note'), ['note', '다른 노트에']); assert.match(fl, /data-nbx-menu-act="\$\{act\}"/);
  assert.match(fl, /rowAct\(key, button\.dataset\.nbxMenuAct, active\.trigger\)/, '메뉴 항목은 줄 버튼과 같은 길');
  // 업데이트 줄 ⋯(basket.js): 이름은 [할 일로]·[노트로], 처리 버튼이 있는 줄은 [일정으로][참고함]도. [조직][사업] 없음(FORGET-참고함).
  const bk = read('basket.js');
  assert.match(bk, /\['task','할 일로'\],\.\.\.\(acts\?\[\['event','일정으로'\]\]:\[\]\),\['to-note','노트로'\],\.\.\.\(acts\?\[\['noted','참고함'\]\]:\[\]\)/);
  assert.doesNotMatch(bk, /\['org',word\('조직'\)\]|\['area','사업'\]|act === 'org' \|\| act === 'area'/);
  assert.doesNotMatch(bk, /'할 일 만들기'\]|'노트로 옮기기'\]/, '줄 ⋯ 메뉴에 옛 이름 없음');
  const ui = read('ui-standard.css');
  assert.match(ui, /@media \(max-width:760px\),\(hover:none\)\{ \.nbx-acts > \.nbx-fold\{ display:none; \} \}/);
  assert.match(ui, /@media \(min-width:761px\) and \(hover:hover\)\{\n  \.nbx-item \.nbx-acts\{ opacity:0; \}\n  \.nbx-item:hover \.nbx-acts,\.nbx-item:focus-within \.nbx-acts,\.nbx-item \.nbx-acts:has\(\[aria-expanded="true"\]\)\{ opacity:1; \}/);
});
