// FORGETWORK ①-a(요청 4411): '기다리는 것' 새 표 app_waiting_items migration의 정적 지킴. DB·production 없음.
// 원문 칸 없음 · 소유자만(RLS) · 출처별 운영자 기능 restrictive · anon/PUBLIC 없음 · 지우기 없음 · 칸별 권한 · 쓰기 길목 트리거 · 짝 파일 5개.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';

const V = '20261216200000', N = 'waiting_items';
const sql = readFileSync(`supabase/migrations/${V}_${N}.sql`, 'utf8');
const rollback = readFileSync(`docs/${V}_${N}.rollback.sql`, 'utf8');
const flat = s => s.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();
const body = flat(sql);

test('짝 파일 5개, summary는 일상어 3줄(무엇·잘못되면·되돌리기)', () => {
  for (const x of ['precheck.sql', 'snapshot.sql', 'postcheck.sql', 'rollback.sql', 'summary.md']) assert.ok(existsSync(`docs/${V}_${N}.${x}`), x);
  const lines = readFileSync(`docs/${V}_${N}.summary.md`, 'utf8').trim().split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^무엇이 바뀌나:/); assert.match(lines[1], /^잘못되면:/); assert.match(lines[2], /^되돌리는 법:/);
  for (const x of ['precheck', 'snapshot', 'postcheck']) {
    const statements = flat(readFileSync(`docs/${V}_${N}.${x}.sql`, 'utf8')).split(';').map(t => t.trim()).filter(Boolean);
    assert.equal(statements.length, 1, x + ': 문장 하나');
    assert.match(statements[0], /^(select|with) /, x + ': SELECT만');
  }
});

test('표: 원문 칸 없음, 한 줄 100자·이름 40자, 상태 셋, 같은 약속 한 번', () => {
  assert.doesNotMatch(body, /\b(raw_text|transcript|body text|message text)\b/);
  assert.match(body, /char_length\(what\) between 1 and 100/);
  assert.match(body, /char_length\(who_name\) between 1 and 40/);
  assert.match(body, /status in \('waiting', 'received', 'dropped'\)/);
  assert.match(body, /unique \(workspace_id, source_ref\)/);
});

test('권한: anon·PUBLIC 없음, 지우기 없음, authenticated는 읽기 + 상태 칸 고치기만, service_role은 칸별', () => {
  assert.match(body, /revoke all on table public\.app_waiting_items from public, anon, authenticated, service_role;/);
  const grants = [...body.matchAll(/grant ([^;]+) on table public\.app_waiting_items to ([a-z_, ]+);/g)].map(m => [m[1].trim(), m[2].trim()]);
  assert.deepEqual(grants, [
    ['select', 'authenticated'],
    ['update (status, remind_at, decided_at, updated_at)', 'authenticated'],
    ['insert (workspace_id, origin, who_key, who_name, what, due_day, said_day, feed_item_id, source_ref)', 'service_role'],
    ['select (id, workspace_id, origin, who_key, what, due_day, said_day, source_ref, status, created_at)', 'service_role'],
    ['update (status, auto_closed, decided_at, updated_at)', 'service_role'],
  ]);
  assert.doesNotMatch(body, /\bto (anon|public)\b/);
  assert.doesNotMatch(body, /grant [^;]*\bdelete\b/);
});

test('정책: 소유자 읽기·고치기 + restrictive 출처별 운영자 기능(authenticated만)', () => {
  const policies = [...body.matchAll(/create policy (\w+) on public\.app_waiting_items( as restrictive)? for (\w+) to (\w+)/g)].map(m => [m[1], !!m[2], m[3], m[4]]);
  assert.deepEqual(policies, [['app_waiting_items_owner_select', false, 'select', 'authenticated'], ['app_waiting_items_owner_update', false, 'update', 'authenticated'], ['op_feature_all', true, 'all', 'authenticated']]);
  assert.match(body, /private\.app_workspace_has_feature\(workspace_id, case origin when 'call' then 'calls' else 'telegram' end\)/);
  assert.match(body, /private\.app_is_workspace_owner\(workspace_id\)/);
});

test('쓰기 길목: SECURITY DEFINER·빈 search_path·실행권 전부 회수, 기능 없는 작업공간은 거절', () => {
  assert.match(body, /create function private\.app_waiting_feature_guard\(\) returns trigger language plpgsql security definer set search_path = ''/);
  assert.match(body, /revoke all on function private\.app_waiting_feature_guard\(\) from public, anon, authenticated, service_role;/);
  assert.match(body, /create trigger trg_waiting_feature_guard before insert or update on public\.app_waiting_items for each row/);
  assert.match(body, /operator_feature_required/);
});

test('기록 한 줄·사후 확인·되돌리기(줄이 있으면 멈춤, 표·함수·기록만)', () => {
  assert.match(body, new RegExp(`insert into supabase_migrations\\.schema_migrations \\(version, name, statements\\) values \\('${V}', '${N}'`));
  assert.match(body, /waiting_items_postcheck_failed/);
  const rb = flat(rollback);
  assert.match(rb, /if exists \(select 1 from public\.app_waiting_items\) then raise exception 'waiting_items_rollback_blocked: rows exist'/);
  assert.match(rb, /drop table public\.app_waiting_items;/);
  assert.match(rb, /drop function private\.app_waiting_feature_guard\(\);/);
  assert.doesNotMatch(rb, /\bdelete from public\./);
  assert.match(rb, /commit;\s*$/);
});
