// S73-147 READ-추천 ① 공용 의견 칸(app_ai_feedback, migration 20261201170000_read_recs) 보안 경계 — DB 없이 글자로 본다.
// 실제 거절 동작(남의 작업공간 넣기·고치기·지우기·보기 거절, applied 고치기 거절, 다른 곳 의견에 답글 거절, service_role 거절)은
// tests/auth-handoff/read-recs-db.test.mjs가 새 PostgreSQL에서 확인한다. 여기서는 그 경계를 만드는 문장이 빠지거나 넓어지지 않았는지 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const sql = read('supabase/migrations/20261201170000_read_recs.sql').replace(/--.*$/gm, '');
const statements = sql.split(';').map(s => s.trim()).filter(Boolean);
const aboutFeedback = statements.filter(s => /public\.app_ai_feedback\b/.test(s));

test('owner-only: RLS on and exactly one policy, for authenticated, both sides through the workspace owner check', () => {
  assert.ok(aboutFeedback.some(s => s === 'alter table public.app_ai_feedback enable row level security'));
  const policies = aboutFeedback.filter(s => /^create policy/.test(s));
  assert.equal(policies.length, 1);
  assert.match(policies[0], /for all to authenticated\s+using \(private\.app_is_workspace_owner\(workspace_id\)\)\s+with check \(private\.app_is_workspace_owner\(workspace_id\)\)$/);
  assert.doesNotMatch(policies[0], /\btrue\b|\bor\b|auth\.uid|anon|public\b(?!\.)/i);
});

test('no anon, PUBLIC or service_role privilege; nothing beyond the listed columns for authenticated', () => {
  assert.ok(aboutFeedback.includes('revoke all on table public.app_ai_feedback from public, anon, authenticated, service_role'));
  const grants = aboutFeedback.filter(s => /^grant/.test(s));
  assert.deepEqual(grants, [
    'grant select, delete on table public.app_ai_feedback to authenticated',
    'grant insert (workspace_id, place, kind, parent_id, body, target_key, rating) on table public.app_ai_feedback to authenticated',
    'grant update (body, active, updated_at) on table public.app_ai_feedback to authenticated',
  ]);
  assert.doesNotMatch(grants.join('\n'), /applied|service_role|anon|public,|with grant option/i);
});

test('applied (the server-written learning line) cannot be inserted or updated by the screen', () => {
  const grants = aboutFeedback.filter(s => /^grant (insert|update)/.test(s)).join('\n');
  assert.doesNotMatch(grants, /\bapplied\b/);
  assert.doesNotMatch(grants, /update \([^)]*\b(rating|place|kind|workspace_id|parent_id|target_key|created_at)\b/);
  assert.match(sql, /has_column_privilege\('authenticated', f, 'applied', 'update'\)/, 'postcheck inside the migration also stops on it');
});

test('place check: the five places only (read, weekly, brief, basket, note_related) on both tables', () => {
  const five = "check (place in ('read', 'weekly', 'brief', 'basket', 'note_related'))";
  assert.equal(sql.split(five).length - 1, 2);
});

test('replies cannot reach another workspace or another place: composite foreign key, not a bare parent id', () => {
  assert.match(sql, /constraint app_ai_feedback_scope_unique unique \(id, workspace_id, place\)/);
  assert.match(sql, /foreign key \(parent_id, workspace_id, place\)\s+references public\.app_ai_feedback \(id, workspace_id, place\)/);
  assert.doesNotMatch(sql, /parent_id uuid references/);
});

test('no sharing path: no function, trigger, view or COLLAB reference; shared-group functions do not read the table', () => {
  assert.doesNotMatch(sql, /create (or replace )?(function|view|trigger)|security definer|app_collab/i);
  const collab = read('docs/design/collab-sharing.md');
  assert.doesNotMatch(collab, /app_ai_feedback/);
});
