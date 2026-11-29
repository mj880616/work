// FORGET-소식합치기: 잊지 말기 '소식' 줄의 순수 규칙과 구조(저장은 서버 표 app_journal_memorable뿐, 기기 저장 없음, 업무일지 묶음 없음).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';

globalThis.window ??= {KPTURuntime: null, addEventListener() {}};
const m = await import('../app/forget-news-data.js');
const read = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

test('rows: malformed rows are dropped; a kept line shows the kept text; every status is kept for its view', () => {
  const rows = m.newsRows([
    {id:'1', day:'2026-10-06', source:'call', feed_item_id:'f1', org_name:' 가상지부 ', line:'일정 확정함.', status:'suggested', final_line:null, picked_at:'2026-10-06T01:00:00Z'},
    {id:'2', day:'2026-10-06', source:'telegram', feed_item_id:'f2', org_name:null, line:'원래 글', status:'kept', final_line:'고친 글', decided_at:'2026-10-06T02:00:00Z'},
    {id:'3', day:'2026-10-05', source:'call', feed_item_id:'f3', line:'뺀 줄', status:'dropped'},
    {id:'4', day:'2026-10-06', line:'', status:'suggested'}, {id:'5', day:'x', line:'a', status:'suggested'}, {id:'6', day:'2026-10-06', line:'a', status:'odd'}, null,
  ]);
  assert.deepEqual(rows.map(r => [r.id, r.org, r.line, r.status, r.source]), [['1', '가상지부', '일정 확정함.', 'suggested', 'call'], ['2', '', '고친 글', 'kept', 'telegram'], ['3', '', '뺀 줄', 'dropped', 'call']]);
  // 종류·이유를 못 읽으면(표 적용 전) 처리 전 줄 모두.
  assert.deepEqual(m.openNews(rows, false).map(r => r.id), ['1']);
  // FORGET-소식바로잡기 ⑤: 종류·이유를 읽으면 새 기준(종류 있는) 줄만 처리 전·빨간 숫자에.
  assert.deepEqual(m.openNews(rows).map(r => r.id), []);
  assert.equal(m.picksKnown([{id: '1'}]), false);
  const picked = m.newsRows([{id:'7', day:'2026-10-06', source:'call', line:'가상 줄', status:'suggested', app_journal_memorable_picks: {kind: 'org', reason: '조직보고 · 가상지부'}},
    {id:'8', day:'2026-10-06', source:'call', line:'옛 기준 줄', status:'suggested', app_journal_memorable_picks: null},
    {id:'9', day:'2026-10-06', source:'call', line:'다섯 밖', status:'suggested', app_journal_memorable_picks: [{kind: 'weekly', reason: 'x'}]}]);
  assert.equal(m.picksKnown([{id:'8', app_journal_memorable_picks: null}]), true);
  assert.deepEqual(picked.map(r => [r.id, r.kind, r.reason]), [['7', 'org', '조직보고 · 가상지부'], ['8', '', ''], ['9', '', '']]);
  assert.deepEqual(m.openNews(picked, true).map(r => r.id), ['7']);
  assert.deepEqual(m.newsRows(null), []);
  assert.equal(m.newsText(rows[0]), '가상지부 · 일정 확정함.');
  assert.equal(m.newsText(rows[1]), '고친 글');
  assert.deepEqual({...m.NEWS_SOURCE_TAG}, {telegram:'소식 · 텔레그램', call:'소식 · 통화'});
});
// FORGET-참고함: 소식 줄 [조직] 넣기를 없애며 그 줄에서만 쓰던 조직 이름 맞추기(matchOrg)도 지웠다. 소식 상태에 noted(참고함)가 있다.
test('참고함: 소식 상태 noted를 읽고 쓰고, 조직 이름 맞추기는 없다', async () => {
  assert.equal(m.matchOrg, undefined);
  assert.deepEqual([...m.NEWS_STATUSES], ['suggested', 'kept', 'noted', 'dropped']);
  const row = {id: 'n1', day: '2026-11-29', source: 'call', line: '가짜 소식', status: 'noted'};
  assert.equal(m.newsRows([row])[0]?.status, 'noted');
  const calls = [];
  const rt = {context: {read: () => ({workspace: {id: 'w1'}})}, api: async (path, opts) => { calls.push({path, opts}); return [{id: 'n1', status: opts.body.status}]; }};
  assert.equal(await m.decideNews(rt, 'n1', 'noted'), true);
  assert.equal(calls[0].opts.body.status, 'noted'); assert.equal(calls[0].opts.body.final_line, null); assert.ok(calls[0].opts.body.decided_at);
  assert.equal(await m.decideNews(rt, 'n1', 'other'), false);
});
test('구조: 서버 표만 쓰고(쓰는 칸은 표가 허락한 것만), 기존 기록 길을 다시 쓰고, 업무일지 묶음은 없다', () => {
  const src = read('app/forget-news-data.js'), list = read('app/forget-list.js');
  for (const word of ['local', 'session'].map(k => k + 'Storage').concat(['indexed' + 'DB'])) { assert.ok(!src.includes(word), word); assert.ok(!list.includes(word), word); }
  assert.match(src, /kind: 'journal_memorable'/);
  assert.match(src, /body = \{status, final_line: status === 'kept' \? finalLine : null, drop_reason: null, decided_at:/);
  // FORGET-참고함: 잊지 말기 줄의 [조직]·[사업]은 없앴다 — 담당조직·사업 기록 길을 부르지 않는다(그 길은 다른 화면이 그대로 쓴다).
  assert.doesNotMatch(list, /saveOrganizationUpdate|saveBusinessRecord|openOrgPicker|openAreaOrgPicker|quick-save\.js|business-now-data\.js|org-row-delete\.js/);
  assert.doesNotMatch(list, /saveProjectProgress/);
  assert.ok(!existsSync(new URL('../app/journal-memorable.js', import.meta.url)));
  assert.doesNotMatch(read('app/journal.js'), /memorable/i);
  // 홈 칩·메뉴 '홈' 표시가 처리 전 소식을 센다.
  // HOME-점잊지말기만: 셈은 공용 forgetOpenCount 한 곳(목록과 같은 openNews 기준).
  assert.match(read('app/home-summary.js'), /readNewsForCount\(rt\)/);
  assert.match(list, /news: nOn \? news : null, newsPicks: nPicks/);
  assert.match(read('app/inbox-count.js'), /openNews\(news, newsPicks\)\.length/);
  assert.match(src, /return r\.ok \? \{rows: r\.rows, picks: !!r\.picks\} : null;/);
  assert.match(src, /const PICK = 'app_journal_memorable_picks';/); assert.match(src, /\$\{base\},\$\{PICK\}\(kind,reason,picked_at\)/);
});

// S70-29: 옛 기준 소식 한 번 다시 판정(FORGET-소식바로잡기 ④)은 일회용이라 지웠다 — 화면 쪽 셈·부르기도 없다.
test('옛 소식 정리: 지움 — oldNews·suspectNews·recheckNews가 없고 journal_memorable_recheck를 부르지 않는다', () => {
  for (const name of ['oldNews', 'suspectNews', 'recheckNews', 'NEWS_DIRECTION_SINCE', 'RECHECK_TIMEOUT_MS']) assert.equal(m[name], undefined, name);
  for (const f of ['app/forget-news-data.js', 'app/forget-list.js']) {
    const src = readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /journal_memorable_recheck|data-forget-fix|새 기준으로 정리/, f);
  }
});
