import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { prepareMigration } from '../../scripts/ops/db-migration-plan.mjs';
import { WRITE_TOOLS } from '../../supabase/functions/mcp-read/core.mjs';

// WORKNOTE PR-5(20261214150000_mcp_note_folder_id, 요청 #4393, 설계 docs/design/work-notes-library.md 사실 8·7절 PR-5).
// 정적으로 지키는 것: 바꾸는 함수는 app_mcp_write 하나(INVOKER·실행권 authenticated만), 앞 원문(20261212130000)과 다른 곳은 폴더 찾기 두 곳과
// 노트 읽기 folder_id 한 칸뿐, id 찾기는 열쇠로 정한 작업공간(v_ws) 안에서만, 이름 찾기·AMBIGUOUS·LOCKED는 그대로, 되돌리기는 앞 원문 그대로.
// 실제 동작·거절은 tests/auth-handoff/mcp-claude-write-db.test.mjs WN-5 절(로컬 PostgreSQL).
const version = '20261214150000';
const name = 'mcp_note_folder_id';
const sql = readFileSync(`supabase/migrations/${version}_${name}.sql`, 'utf8');
const code = sql.replace(/--.*$/gm, '');
const rollback = readFileSync(`docs/${version}_${name}.rollback.sql`, 'utf8');
const prev = readFileSync('supabase/migrations/20261212130000_mcp_claude_open_all.sql', 'utf8');
const fnOf = (text) => { const at = text.indexOf('create or replace function public.app_mcp_write(p_tool text, p_args jsonb)'); return text.slice(at, text.indexOf('grant execute on function public.app_mcp_write(text, jsonb) to authenticated;', at)); };
const bodyOf = (fn) => { const a = fn.indexOf('$$') + 2; return fn.slice(a, fn.indexOf('\n$$;', a) + 1); };
const md5 = (s) => createHash('md5').update(s).digest('hex');

test('plan: expanded rules accept the file; one invoker function; grants to authenticated only', () => {
  for (const mode of ['apply', 'dry-run']) {
    const plan = prepareMigration({ mode, version, runId: '1', root: process.cwd() + '/' });
    assert.equal(plan.rules, 'expanded');
    assert.equal(plan.functions.length, 1);
  }
  assert.equal([...code.matchAll(/create or replace function/g)].length, 1);
  for (const g of [...code.matchAll(/^grant [^;]*;/gim)].map((m) => m[0].replace(/\s+/g, ' '))) assert.match(g, / to authenticated;$/, g);
  assert.doesNotMatch(code, /\bto (anon|public|service_role)\b|security definer|create policy|drop policy|disable row level|alter role|rtw_|app_collab_|\bexecute\s+(format|'|v_)/i);
  assert.match(fnOf(sql), /security invoker\nset search_path = ''/);
});

test('diff from the previous text: only the two folder lookups and folder_id in note read', () => {
  const before = fnOf(prev).split('\n').map((l) => l.trim()), after = fnOf(sql).split('\n').map((l) => l.trim());
  const removed = before.filter((l) => !after.includes(l)), added = after.filter((l) => !before.includes(l));
  assert.deepEqual(removed, []); // 앞 원문 줄은 하나도 빠지지 않음(이름 찾기는 그대로 남고 id 찾기가 앞에 붙음)
  const lookups = [...code.matchAll(/f\.workspace_id = v_ws and f\.id = pg_catalog\.lower\(v_folder\)::uuid/g)];
  assert.equal(lookups.length, 2); // 만들기·고치기, 둘 다 열쇠로 정한 작업공간 안
  const count = (text, re) => [...text.matchAll(re)].length;
  for (const re of [/message = 'AMBIGUOUS'/g, /\? v_folder_id::text then\s+raise exception using errcode = 'PT403', message = 'LOCKED'/g, /message = 'NOT_FOUND'/g]) {
    assert.equal(count(fnOf(sql), re), count(fnOf(prev), re), String(re)); // 거절은 앞 원문과 같은 수
    assert.ok(count(fnOf(sql), re) >= 2, String(re));
  }
  assert.ok(added.some((l) => l.includes("'folder_id', case when v_note.metadata ->> 'folder_id' ~")));
  assert.ok(added.every((l) => /folder|v_n|end if|^\s*$|--/.test(l)), added.join('\n'));
});

test('guards: prerequisite hash is the previous text; rollback restores the previous text exactly and deletes only its record', () => {
  const prevHash = md5(bodyOf(fnOf(prev)));
  assert.equal(prevHash, '110d07f9ffa893b211414f8273a203e2');
  assert.ok(sql.includes(`md5(prosrc) = '${prevHash}'`));
  assert.equal(fnOf(rollback), fnOf(prev));
  assert.ok(rollback.includes(`md5(prosrc) = '${md5(bodyOf(fnOf(sql)))}'`));
  assert.match(rollback, new RegExp(`delete from supabase_migrations\\.schema_migrations where version = '${version}' and name = '${name}';\\ncommit;`));
  for (const k of ['precheck', 'postcheck']) assert.match(readFileSync(`docs/${version}_${name}.${k}.sql`, 'utf8'), /-- expect: /);
  assert.ok(readFileSync(`docs/${version}_${name}.postcheck.sql`, 'utf8').includes(md5(bodyOf(fnOf(sql)))));
});

test('connector descriptions say folder takes a name or a folder id', () => {
  for (const n of ['web2_note_create', 'web2_note_edit']) {
    const t = WRITE_TOOLS.find((x) => x.name === n);
    assert.match(t.inputSchema.properties.folder.description, /폴더 id/);
    assert.equal(t.inputSchema.properties.folder.maxLength ?? 50, 50);
    assert.match(t.description, /폴더 id/);
  }
});
