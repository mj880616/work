// S73-147 READ-추천 ① DB(설계 docs/design/reading-recommend.md 5·8·9절): migration 글자 검사 + 같은 표를 읽는 곳 전수 검사.
// 실제 DB 동작(적용·되돌리기·남의 작업공간 거절)은 tests/auth-handoff/read-recs-db.test.mjs, 화면 기억 rec_size는
// tests/auth-handoff/profile-view-prefs-rec-size.test.mjs가 새 PostgreSQL에서 확인한다. 이 파일은 DB 없이 돈다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {isReadInterest, readInterestRows} from '../app/now-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const code = sql => sql.replace(/--.*$/gm, '');
const MIG = 'supabase/migrations/20261201170000_read_recs.sql';
const PREFS = 'supabase/migrations/20261201170100_profile_view_prefs_rec_size.sql';
const sql = code(read(MIG));
const PLACES = ['read', 'weekly', 'brief', 'basket', 'note_related'];

test('version: 14 digits, after the last migration on main at the time (20261130150100), view_prefs right after', () => {
  const files = readdirSync(new URL('../supabase/migrations/', import.meta.url));
  for (const f of [MIG, PREFS]) assert.ok(files.includes(f.split('/').pop()), f);
  assert.ok('20261201170000' > '20261130150100' && '20261201170100' > '20261201170000');
  for (const stem of ['20261201170000_read_recs', '20261201170100_profile_view_prefs_rec_size'])
    for (const k of ['precheck.sql', 'snapshot.sql', 'postcheck.sql', 'rollback.sql', 'summary.md']) assert.ok(read(`docs/${stem}.${k}`).length > 50, `${stem}.${k}`);
  assert.match(read(MIG), /^begin;\n/);
  assert.match(read(MIG), /values \('20261201170000', 'read_recs', array\[[^\n]*\]\);\ncommit;\n$/);
});

test('app_ai_feedback: columns, five places from the start, shape checks, one-level replies in the same workspace and place', () => {
  const table = sql.slice(sql.indexOf('create table public.app_ai_feedback'), sql.indexOf('create unique index app_ai_feedback_rate_unique'));
  for (const col of ['id uuid primary key default gen_random_uuid()', 'workspace_id uuid not null references public.app_workspaces(id) on delete cascade',
    'place text not null', 'kind text not null', 'parent_id uuid', 'body text', 'target_key text', 'rating smallint',
    'active boolean not null default true', 'applied text', 'created_at timestamptz not null default now()', 'updated_at timestamptz not null default now()'])
    assert.ok(table.includes(col), col);
  assert.ok(table.includes(`check (place in (${PLACES.map(p => `'${p}'`).join(', ')}))`), 'place check has the five places');
  assert.ok(table.includes("check (kind in ('note', 'rate'))"));
  assert.match(table, /foreign key \(parent_id, workspace_id, place\)\s+references public\.app_ai_feedback \(id, workspace_id, place\) on delete cascade/);
  assert.match(table, /parent_id is null or \(parent_id <> id and kind = 'note'\)/);
  assert.match(table, /char_length\(body\) between 1 and 300/);
  assert.match(table, /target_key ~ '\^\[A-Za-z0-9:_-\]\{1,80\}\$'/);
  assert.match(table, /rating in \(-1, 1\)/);
  assert.match(table, /char_length\(applied\) between 1 and 120/);
  assert.match(sql, /create unique index app_ai_feedback_rate_unique on public\.app_ai_feedback \(workspace_id, place, target_key\) where kind = 'rate';/);
});

test('app_ai_feedback: owner RLS, authenticated edits body and active only, no anon/PUBLIC/service_role, no function or trigger', () => {
  assert.match(sql, /alter table public\.app_ai_feedback enable row level security;/);
  assert.match(sql, /revoke all on table public\.app_ai_feedback from public, anon, authenticated, service_role;/);
  assert.match(sql, /grant select, delete on table public\.app_ai_feedback to authenticated;/);
  assert.match(sql, /grant insert \(workspace_id, place, kind, parent_id, body, target_key, rating\) on table public\.app_ai_feedback to authenticated;/);
  assert.match(sql, /grant update \(body, active, updated_at\) on table public\.app_ai_feedback to authenticated;/);
  assert.match(sql, /create policy ai_feedback_owner_all on public\.app_ai_feedback for all to authenticated\s+using \(private\.app_is_workspace_owner\(workspace_id\)\)\s+with check \(private\.app_is_workspace_owner\(workspace_id\)\);/);
  const grants = sql.match(/^grant [^;]*;/gm) || [];
  assert.ok(grants.every(g => /to authenticated;$/.test(g)), 'every grant goes to authenticated only');
  assert.ok(!grants.some(g => /applied/.test(g)), 'applied is never granted');
  assert.doesNotMatch(sql, /security definer|create (or replace )?function|create trigger|disable row level|rtw_|cron\./i);
  assert.equal((sql.match(/create policy/g) || []).length, 1);
});

test('app_now_interests: place (default read) and side (default like), unique per place, 30 chars for read else 60, screen cannot change place', () => {
  assert.match(sql, /alter table public\.app_now_interests add column place text not null default 'read';/);
  assert.match(sql, /alter table public\.app_now_interests add column side text not null default 'like';/);
  assert.ok(sql.includes(`check (place in (${PLACES.map(p => `'${p}'`).join(', ')}))`));
  assert.match(sql, /check \(side in \('like', 'avoid', 'rule'\)\)/);
  assert.match(sql, /drop constraint app_now_interests_topic_unique;\nalter table public\.app_now_interests add constraint app_now_interests_place_topic_unique unique \(workspace_id, place, topic\);/);
  assert.match(sql, /char_length\(topic\) between 1 and \(case when place = 'read' then 30 else 60 end\)/);
  assert.match(sql, /grant insert \(place, side\), update \(side\) on table public\.app_now_interests to authenticated;/);
});

test('app_home_day_picks: recs (0-20, size cap) and recs_at, screen may update but not insert them', () => {
  assert.match(sql, /add column recs jsonb not null default '\[\]'::jsonb;/);
  assert.match(sql, /add column recs_at timestamptz;/);
  assert.match(sql, /jsonb_array_length\(recs\) <= 20 and octet_length\(recs::text\) <= 16000/);
  assert.match(sql, /grant update \(recs, recs_at\) on table public\.app_home_day_picks to authenticated;/);
});

test('view_prefs: rec_size is one of 10, 12, 15, 20 (number) on top of the theme earthy version', () => {
  const prefs = read(PREFS);
  assert.match(prefs, /@\.key == "note_open" \|\| @\.key == "rec_size"\)\)/);
  assert.match(prefs, /jsonb_typeof\(view_prefs -> 'rec_size'\) = 'number' and view_prefs ->> 'rec_size' in \('10', '12', '15', '20'\)/);
  assert.match(prefs, /where version = '20261130130000' and name = 'profile_view_prefs_theme_earthy'\) <> 1/);
});

// 설계 9절 위험: app_now_interests를 읽는 곳이 place·side를 거르지 않으면 제외 키워드·다른 곳 규칙이 관심 주제로 보인다 — 읽는 곳 전수.
function sources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (!/node_modules|vendor|rhwp-/.test(name)) sources(p, out); }
    else if (/\.(m?js|ts)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}
test('every reader of app_now_interests keeps to the read place (and to like for interests); the screen filters with readInterestRows', () => {
  const root = new URL('../', import.meta.url).pathname;
  const hits = [];
  for (const file of [...sources(join(root, 'app')), ...sources(join(root, 'supabase/functions'))]) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/app_now_interests\?([^`"'\n]*)/g)) hits.push({file: file.slice(root.length), query: m[1]});
  }
  assert.ok(hits.length >= 5, 'readers found: ' + hits.map(h => h.file).join(', '));
  for (const h of hits) {
    if (h.file === 'app/now-interests.js') continue; // 화면: '*'로 받아 readInterestRows로 거른다(아래)
    assert.match(h.query, /place=eq\.read/, `${h.file}: ${h.query}`);
    // 관심 주제로 쓰는 곳은 like만. now_interests 후보 만들기의 겹침 읽기는 제외 키워드까지 읽는다(다시 후보로 안 만들려고).
    // READ-추천 ②: 추천 묶음(read_recs)은 관심(like)·제외(avoid)를 함께 읽어 recKeywords가 side로 나눈다(아래에서 나누기를 본다).
    const recsReader = h.file.endsWith('ai-assist/handler.ts') && /select=workspace_id,place,side,topic,state&/.test(h.query);
    if (!(h.file.endsWith('ai-assist/now-detail.ts') && /select=id,topic,state,origin/.test(h.query)) && !recsReader) assert.match(h.query, /side=eq\.like/, `${h.file}: ${h.query}`);
  }
  const ni = read('app/now-interests.js');
  assert.match(ni, /readInterestRows\(got\)/);
  assert.match(ni, /const COLS = '\*';/);
  assert.match(read('supabase/functions/ai-assist/now-detail.ts'), /"on_conflict=workspace_id,place,topic&select=id"/);
  assert.doesNotMatch(read('supabase/functions/ai-assist/now-detail.ts'), /on_conflict=workspace_id,topic\b/);
});

test('isReadInterest: rows without the new columns count as read/like; avoid and other places are left out', () => {
  assert.equal(isReadInterest({topic: '가상'}), true);
  assert.equal(isReadInterest({topic: '가상', place: 'read', side: 'like'}), true);
  assert.equal(isReadInterest({topic: '가상', place: 'read', side: 'avoid'}), false);
  assert.equal(isReadInterest({topic: '가상', place: 'brief', side: 'rule'}), false);
  assert.equal(isReadInterest(null), false);
  assert.deepEqual(readInterestRows([{topic: 'a'}, {topic: 'b', side: 'avoid'}, {topic: 'c', place: 'basket'}]).map(r => r.topic), ['a']);
});

test('READ-추천 ②: 관심·제외를 함께 읽는 추천은 side로 나눈다 — 제외 칩·다른 곳 규칙은 관심 주제가 되지 않는다', async () => {
  const {recKeywords} = await import('../supabase/functions/_shared/read-rank.ts');
  const {topics, avoid} = recKeywords([
    {place: 'read', side: 'avoid', state: 'confirmed', topic: '가상제외'},
    {place: 'brief', side: 'rule', state: 'confirmed', topic: '가상규칙'},
    {place: 'read', side: 'like', state: 'confirmed', topic: '가상관심'},
  ]);
  const names = topics.map(t => t.topic);
  assert.ok(names.includes('가상관심'));
  assert.ok(!names.includes('가상제외') && !names.includes('가상규칙'));
  assert.deepEqual(avoid, ['가상제외']);
});
