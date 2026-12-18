// RLS 확인을 질의마다 한 번만(20261219060000_rls_owner_once)의 정적 지킴. DB·production 없음.
// 정책 16개는 이름·표·명령·역할·종류 그대로 식만 교체 · 새 함수 둘은 기존 확인 함수와 같은 조건 · 되돌리기는 원래 식 · 짝 파일 5개.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, existsSync} from 'node:fs';
import {prepareMigration} from '../../scripts/ops/db-migration-plan.mjs';

const V = '20261219060000', N = 'rls_owner_once';
const sql = readFileSync(`supabase/migrations/${V}_${N}.sql`, 'utf8');
const doc = x => readFileSync(`docs/${V}_${N}.${x}`, 'utf8');
const flat = s => s.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ');
const md5 = s => createHash('md5').update(s).digest('hex');
const OLD = 'private.app_is_workspace_owner(workspace_id)', OLD_TG = "private.app_workspace_has_feature(workspace_id, 'telegram')";
const OLD_FEED = "private.app_workspace_has_feature(workspace_id, case source when 'call' then 'calls' when 'telegram' then 'telegram' else null end)";
const NEW = 'workspace_id = any (array(select private.app_my_owner_workspaces()))';
const feature = f => `workspace_id = any (array(select private.app_my_feature_workspaces('${f}')))`;
const NEW_FEED = `(source = 'call' and ${feature('calls')}) or (source = 'telegram' and ${feature('telegram')})`;
// [표, 정책, 명령, 원래 식, 새 식]
const POLICIES = [
  ['app_tg_day_senders', 'tg_day_senders_owner_read', 'select', OLD, NEW], ['app_tg_day_senders', 'op_feature_read', 'select', OLD_TG, feature('telegram')],
  ['app_tg_senders', 'tg_senders_owner_read', 'select', OLD, NEW], ['app_tg_senders', 'op_feature_read', 'select', OLD_TG, feature('telegram')],
  ['app_feed_items', 'feed_items_owner_all', 'all', OLD, NEW], ['app_feed_items', 'op_feature_read', 'select', OLD_FEED, NEW_FEED],
  ['app_feed_room_days', 'feed_room_days_owner_read', 'select', OLD, NEW], ['app_feed_room_days', 'op_feature_read', 'select', OLD_TG, feature('telegram')],
  ['app_feed_bodies', 'feed_bodies_owner_select', 'select', OLD, NEW], ['app_news_items', 'news_items_owner_all', 'all', OLD, NEW],
  ['app_cloud_items', 'cloud_items_owner_read', 'select', OLD, NEW], ['app_photo_words', 'photo_words_owner_all', 'all', OLD, NEW],
  ['app_photo_alikes', 'photo_alikes_owner_all', 'all', OLD, NEW], ['app_photo_looks', 'photo_looks_owner_all', 'all', OLD, NEW],
  ['app_outside_posts', 'outside_posts_owner_select', 'select', OLD, NEW], ['app_outside_sentences', 'outside_sentences_owner_select', 'select', OLD, NEW],
];
const statement = ([table, name, cmd], expr) => `drop policy ${name} on public.${table}; create policy ${name} on public.${table}${name === 'op_feature_read' ? ' as restrictive' : ''} for ${cmd} to authenticated using (${expr})${cmd === 'all' ? ` with check (${expr})` : ''};`;

test('짝 파일 5개, summary는 일상어 3줄, 확인 SQL은 SELECT 한 문장, 승인형 계획이 받는다', () => {
  for (const x of ['precheck.sql', 'snapshot.sql', 'postcheck.sql', 'rollback.sql', 'summary.md']) assert.ok(existsSync(`docs/${V}_${N}.${x}`), x);
  const lines = doc('summary.md').trim().split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^무엇이 바뀌나:/); assert.match(lines[1], /^잘못되면:/); assert.match(lines[2], /^되돌리는 법:/);
  for (const x of ['precheck', 'snapshot', 'postcheck']) {
    const statements = flat(doc(`${x}.sql`)).split(';').map(t => t.trim()).filter(Boolean);
    assert.equal(statements.length, 1, x); assert.match(statements[0], /^select /, x);
  }
  const plan = prepareMigration({mode: 'apply', version: V, runId: '1', root: process.cwd()});
  assert.equal(plan.name, N); assert.equal(plan.policyReplacements.length, 16); assert.deepEqual(plan.targets, []);
});

test('정책 16개: 이름·표·명령·역할·종류는 그대로, 식만 새 모양. 되돌리기는 원래 식', () => {
  const body = flat(sql), back = flat(doc('rollback.sql'));
  for (const p of POLICIES) {
    assert.ok(body.includes(statement(p, p[4])), `${p[0]}.${p[1]}`);
    assert.ok(back.includes(statement(p, p[3])), `rollback ${p[0]}.${p[1]}`);
  }
  for (const s of [body, back]) assert.equal((s.match(/create policy /g) || []).length, 16);
});

test('새 함수 둘: owner·auth.uid()·기능 조건, DEFINER·빈 search_path, 실행권은 기존 짝 함수와 같게', () => {
  const body = flat(sql);
  assert.ok(body.includes("create function private.app_my_owner_workspaces() returns setof uuid language sql stable security definer set search_path = '' as $$ select wm.workspace_id from public.app_workspace_members wm where wm.user_id = (select auth.uid()) and wm.role = 'owner' $$;"));
  assert.ok(body.includes("create function private.app_my_feature_workspaces(p_feature text) returns setof uuid language sql stable security definer set search_path = '' as $$ select f.workspace_id from public.app_operator_features f where f.feature = p_feature and f.workspace_id in (select private.app_my_owner_workspaces()) $$;"));
  for (const fn of ['app_my_owner_workspaces()', 'app_my_feature_workspaces(text)']) assert.ok(body.includes(`revoke all on function private.${fn} from public, anon, authenticated, service_role;`));
  assert.deepEqual([...body.matchAll(/\bgrant [^;]+;/g)].map(m => m[0]), [
    'grant execute on function private.app_my_owner_workspaces() to authenticated, service_role;',
    'grant execute on function private.app_my_feature_workspaces(text) to authenticated;',
  ]);
  for (const [, text] of sql.matchAll(/^as \$\$([\s\S]*?)\$\$;/gm)) {
    assert.ok(sql.includes(md5(text)), '사후 확인이 새 함수 원문 해시를 본다');
    assert.ok(doc('postcheck.sql').includes(md5(text)));
  }
});

test('표·칸·RLS·자료는 건드리지 않고, 기존 확인 함수도 그대로 둔다', () => {
  const body = flat(sql);
  assert.doesNotMatch(body, /\b(create|alter|drop) (table|index|role|schema|trigger)\b|row level security|\bdelete from\b|\bupdate public\.|or replace function|drop function|rtw_[a-z]/);
  assert.match(body, /lock_timeout = '5s'/); assert.match(body, /commit;\s*$/);
});

test('앞 확인은 원래 정책 식·함수 원문 해시와 글자까지 같을 때만 지나간다', () => {
  const original = [md5(OLD), md5("private.app_workspace_has_feature(workspace_id, 'telegram'::text)"),
    md5("private.app_workspace_has_feature(workspace_id,\nCASE source\n    WHEN 'call'::text THEN 'calls'::text\n    WHEN 'telegram'::text THEN 'telegram'::text\n    ELSE NULL::text\nEND)")];
  const guard = sql.slice(0, sql.indexOf('create function'));
  for (const text of [guard, doc('precheck.sql')]) {
    for (const hash of [...original, 'a46d5763112597f5fec472473a225ec0', '8b3e9f624615470cc648fc4e9c8a286a']) assert.ok(text.includes(hash), hash);
    for (const [table, name] of POLICIES) assert.ok(text.includes(`('${table}','${name}'`), name);
  }
});
