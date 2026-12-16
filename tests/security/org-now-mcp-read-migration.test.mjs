import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { prepareMigration } from '../../scripts/ops/db-migration-plan.mjs';

// ORGNOW ⑤(20261216090000_org_now_mcp_read, 요청 #4511 ⑤, 설계 docs/design/org-now-summary.md 2-6절).
// 정적으로 지키는 것: 바꾸는 함수는 app_mcp_org_status 하나(INVOKER·실행권 authenticated만), 앞 원문(20261120090000)과 다른 곳은
// 고르기 변수·summary 세 칸·'지금' 문단 붙이기(내 작업공간 v_ws 행만)뿐, 되돌리기는 앞 원문 그대로.
// 실제 동작·남의 작업공간 거절은 tests/auth-handoff/org-now-mcp-read-db.test.mjs(로컬 PostgreSQL).
const version = '20261216090000';
const name = 'org_now_mcp_read';
const sql = readFileSync(`supabase/migrations/${version}_${name}.sql`, 'utf8');
const code = sql.replace(/--.*$/gm, '');
const rollback = readFileSync(`docs/${version}_${name}.rollback.sql`, 'utf8');
const prev = readFileSync('supabase/migrations/20261120090000_mcp_claude_read.sql', 'utf8');
const fnOf = (text) => { const at = text.search(/create (or replace )?function public\.app_mcp_org_status\(p_organization text default null\)/); return text.slice(at, text.indexOf('grant execute on function public.app_mcp_org_status(text) to authenticated;', at)).replace(/^create (or replace )?function/, 'create function'); };
const bodyOf = (fn) => { const a = fn.indexOf('$$') + 2; return fn.slice(a, fn.indexOf('\n$$;', a) + 1); };
const md5 = (s) => createHash('md5').update(s).digest('hex');

test('plan: expanded rules accept the file; one invoker function; grants to authenticated only', () => {
  for (const mode of ['apply', 'dry-run']) {
    const plan = prepareMigration({ mode, version, runId: '1', root: process.cwd() + '/' });
    assert.equal(plan.rules, 'expanded');
    assert.equal(plan.flow, 'full');
    assert.equal(plan.functions.length, 1);
    assert.deepEqual(plan.review.definer, []);
  }
  assert.equal([...code.matchAll(/create or replace function/g)].length, 1);
  for (const g of [...code.matchAll(/^grant [^;]*;/gim)].map((m) => m[0].replace(/\s+/g, ' '))) assert.match(g, / to authenticated;$/, g);
  assert.doesNotMatch(code, /\bto (anon|public|service_role)\b|security definer|create policy|drop policy|alter table|disable row level|alter role|rtw_|app_collab_|\bexecute\s+(format|'|v_)/i);
  assert.match(fnOf(sql), /security invoker\nset search_path = ''/);
});

test('diff from the previous text: only the summary choice and the own-workspace now paragraph join', () => {
  const before = fnOf(prev).split('\n').map((l) => l.trim()), after = fnOf(sql).split('\n').map((l) => l.trim());
  const removed = before.filter((l) => !after.includes(l)), added = after.filter((l) => !before.includes(l));
  assert.deepEqual(removed, ["'summary', private.app_mcp_clip(o.recent_month_summary, 300),"]);
  assert.deepEqual(added, [
    "v_fresh timestamptz := pg_catalog.now() - interval '30 days';",
    "'summary', case s.src when 'now' then private.app_mcp_clip(b.now_text, 600) when 'old' then private.app_mcp_clip(o.recent_month_summary, 300) end,",
    "'summary_from', s.src,",
    "'summary_at', case when s.src = 'now' then (b.now_at at time zone 'Asia/Seoul')::date end,",
    'left join public.app_org_key_people_briefs b on b.organization_id = o.id and b.workspace_id = v_ws',
    'cross join lateral (select case',
    "when private.app_mcp_clip(b.now_text, 600) is not null and b.now_at >= v_fresh then 'now'",
    "when private.app_mcp_clip(o.recent_month_summary, 300) is not null then 'old'",
    "when private.app_mcp_clip(b.now_text, 600) is not null then 'now'",
    'end as src) s',
  ]);
  // 문지기는 그대로 맨 앞, 조직은 여전히 열쇠로 정한 작업공간(v_ws)만.
  assert.match(fnOf(sql), /begin\n  v_ws := private\.app_mcp_gate\('web2_org_status'\);/);
  assert.match(fnOf(sql), /where o\.id = any \(v_ids\) and o\.workspace_id = v_ws;/);
});

test('guards: prerequisite hash is the previous text; rollback restores the previous text exactly and deletes only its record', () => {
  const prevHash = md5(bodyOf(fnOf(prev)));
  assert.equal(prevHash, 'dee11895cbcc2bc12a0e01aace732059');
  assert.ok(sql.includes(`md5(prosrc) = '${prevHash}'`));
  assert.equal(fnOf(rollback), fnOf(prev));
  const newHash = md5(bodyOf(fnOf(sql)));
  assert.ok(rollback.includes(`md5(prosrc) = '${newHash}'`));
  assert.ok(sql.includes(`md5(prosrc) = '${newHash}'`)); // 사후 확인
  assert.match(rollback, new RegExp(`delete from supabase_migrations\\.schema_migrations where version = '${version}' and name = '${name}';\\ncommit;`));
  for (const k of ['precheck', 'postcheck']) assert.match(readFileSync(`docs/${version}_${name}.${k}.sql`, 'utf8'), /-- expect: /);
  assert.ok(readFileSync(`docs/${version}_${name}.precheck.sql`, 'utf8').includes(prevHash));
  assert.ok(readFileSync(`docs/${version}_${name}.postcheck.sql`, 'utf8').includes(newHash));
  const summary = readFileSync(`docs/${version}_${name}.summary.md`, 'utf8').trim().split('\n');
  assert.equal(summary.length, 3);
  ['무엇이 바뀌나:', '잘못되면:', '되돌리는 법:'].forEach((p, i) => assert.ok(summary[i].startsWith(p)));
});

test('same fresh-days rule as the Drive copy', async () => {
  const core = await import('../../supabase/functions/drive-summary/core.mjs');
  assert.ok(sql.includes(`interval '${core.ORG_NOW_FRESH_DAYS} days'`));
});
