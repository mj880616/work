// X1-1 옷장(요청 #4185): '내 몸' 새 표 app_body_measures·app_body_shapes와 그림 검사 함수 migration의 정적 지킴. DB·production 없음.
// 주인만(RLS 1개) · anon/PUBLIC/service_role 없음 · 칸별 권한(id·workspace_id·created_at 고치기 없음) · 그림 허용 목록 · 짝 파일 5개 · 옷·코디는 표 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {prepareMigration} from '../../scripts/ops/db-migration-plan.mjs';

const V = '20261216223000', N = 'wardrobe_body';
const sql = readFileSync(`supabase/migrations/${V}_${N}.sql`, 'utf8');
const rollback = readFileSync(`docs/${V}_${N}.rollback.sql`, 'utf8');
const flat = s => s.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();
const body = flat(sql);
const TABLES = ['app_body_measures', 'app_body_shapes'];

test('짝 파일 5개, summary는 일상어 3줄, 확인 SQL은 SELECT 한 문장', () => {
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

test('승인형 DB workflow 계획(확장 규칙)이 받는다', () => {
  const plan = prepareMigration({mode: 'apply', version: V, runId: '1', root: process.cwd()});
  assert.equal(plan.name, N);
  assert.deepEqual([...plan.createdTables].sort(), TABLES);
});

test('옷·코디·입은 날은 새 표가 없다(노트에 담음, 설계 결정 3)', () => {
  const created = [...body.matchAll(/create table public\.(\w+)/g)].map(m => m[1]);
  assert.deepEqual(created, TABLES);
  assert.doesNotMatch(body, /create table public\.app_(wardrobe|outfit|clothes|worn)/);
});

test('권한: anon·PUBLIC·service_role 없음, authenticated는 읽기·지우기 + 칸별 넣기·고치기', () => {
  for (const t of TABLES) {
    assert.match(body, new RegExp(`alter table public\\.${t} enable row level security;`));
    assert.match(body, new RegExp(`revoke all on table public\\.${t} from public, anon, authenticated, service_role;`));
    assert.match(body, new RegExp(`grant select, delete on table public\\.${t} to authenticated;`));
    const ins = body.match(new RegExp(`grant insert \\(([^)]+)\\) on table public\\.${t} to authenticated;`));
    const upd = body.match(new RegExp(`grant update \\(([^)]+)\\) on table public\\.${t} to authenticated;`));
    assert.ok(ins && upd, t);
    const insCols = ins[1].split(',').map(s => s.trim()), updCols = upd[1].split(',').map(s => s.trim());
    assert.ok(insCols.includes('workspace_id') && !insCols.includes('created_at') && !insCols.includes('deleted_at'), t + ' 넣기 칸');
    for (const c of ['id', 'workspace_id', 'created_at']) assert.ok(!updCols.includes(c), `${t} ${c} 고치기 없음`);
    assert.ok(updCols.includes('deleted_at') && updCols.includes('updated_at'), t + ' 휴지통·판');
  }
  assert.doesNotMatch(body, /\bto (anon|public|service_role)\b/);
  // DEFINER는 원문 해시를 확인하고 교체하는 폴더 보기 설정 함수 하나뿐(새 DEFINER 없음).
  assert.equal((body.match(/security definer/g) || []).length, 1);
  assert.match(body, /create or replace function public\.app_note_folder_set_table_view\(p_id uuid, p_view jsonb\) returns jsonb language plpgsql volatile security definer set search_path = ''/);
});

test('정책: 표마다 주인 하나(authenticated만), 공유 함수·트리거 없음', () => {
  const policies = [...body.matchAll(/create policy (\w+) on public\.(\w+)( as restrictive)? for (\w+) to (\w+) using \(([^;]+?)\) with check \(([^;]+?)\);/g)]
    .map(m => [m[2], !!m[3], m[4], m[5], m[6], m[7]]);
  assert.deepEqual(policies, TABLES.map(t => [t, false, 'all', 'authenticated',
    'private.app_is_workspace_owner(workspace_id)', 'private.app_is_workspace_owner(workspace_id)']));
  assert.doesNotMatch(body, /app_collab_|create trigger/);
});

test('그림 검사: 허용 요소·속성 목록, 위험 요소·on*·바깥 주소 거절, href는 #만', () => {
  assert.match(body, /create function private\.app_drawing_svg_ok\(p_svg text\) returns boolean language sql immutable set search_path = ''/);
  assert.match(body, /char_length\(raw\) between 20 and 48000/);
  assert.match(body, /\(script\|foreignobject\|image\|style\|iframe\)/);
  assert.match(body, /\\son\[a-z\]\+\\s\*=/);
  assert.match(body, /\(https\?:\|\/\/\|data:\|javascript:\|vbscript:\)/);
  assert.match(body, /\^#\[a-za-z0-9_-\]\{1,64\}\$/);
  assert.match(body, /constraint app_body_shapes_svg_check check \(svg is null or private\.app_drawing_svg_ok\(svg\)\)/);
  for (const f of ['app_drawing_svg_ok\\(text\\)', 'app_body_json_ok\\(text, jsonb\\)']) {
    assert.match(body, new RegExp(`revoke all on function private\\.${f} from public, anon, service_role;`));
    assert.match(body, new RegExp(`grant execute on function private\\.${f} to authenticated;`));
  }
});

test('몸 칸 범위·하루 한 줄·jsonb 모양 검사', () => {
  assert.match(body, /kg is null or kg between 20 and 300/);
  assert.match(body, /fat_pct is null or fat_pct between 0 and 70/);
  assert.match(body, /coalesce\(kg, fat_pct, muscle_kg, fat_kg, water_kg, visceral, bmr\) is not null/);
  assert.match(body, /create unique index app_body_measures_day_key on public\.app_body_measures \(workspace_id, day\) where deleted_at is null;/);
  for (const k of ['segments', 'ranges', 'anchors', 'measures', 'photo']) assert.match(body, new RegExp(`private\\.app_body_json_ok\\('${k}', ${k}\\)`));
  assert.match(body, /p->>'src' in \('gd', 'od'\)/);
});

test('폴더 보기 설정 함수: 앞 판 원문 해시 확인 뒤 wardrobe 칸만 더함, 되돌리기는 앞 판 원문', () => {
  const old = readFileSync('supabase/migrations/20261211080000_note_properties.sql', 'utf8');
  const i = old.indexOf('create function public.app_note_folder_set_table_view'), a = old.indexOf('$$', i) + 2, oldSrc = old.slice(a, old.indexOf('$$', a));
  const j = sql.indexOf('create or replace function public.app_note_folder_set_table_view'), b = sql.indexOf('$$', j) + 2, newSrc = sql.slice(b, sql.indexOf('$$', b));
  assert.match(sql, /md5\(prosrc\) = '0f7a4f3b5a64886e7fa0b205b1734f7b'/);
  // 새 원문 = 앞 판 원문 + 키 목록에 'wardrobe' + wardrobe 모양 검사만(주인 확인·쓰는 칸은 그대로).
  assert.equal(newSrc.replace(/, 'wardrobe'\)\)/, '))').replace(/\n       -- X1 옷장[\s\S]*?\)\)\)\)\)\) then/, ')) then'), oldSrc);
  assert.match(newSrc, /k not in \('on', 'region', 'fit', 'goal_kg', 'goal_fat', 'height', 'ref', 'more'\)/);
  const r = rollback.indexOf('create or replace function public.app_note_folder_set_table_view'), c = rollback.indexOf('$$', r) + 2;
  assert.equal(rollback.slice(c, rollback.indexOf('$$', c)), oldSrc);
  assert.match(flat(rollback), /grant execute on function public\.app_note_folder_set_table_view\(uuid, jsonb\) to authenticated;/);
});

test('기록 한 줄·사후 확인·되돌리기(줄이 있으면 멈춤, 표·함수·기록만)', () => {
  assert.match(body, new RegExp(`insert into supabase_migrations\\.schema_migrations \\(version, name, statements\\) values \\('${V}', '${N}'`));
  assert.match(body, /wardrobe_body_postcheck_failed/);
  assert.match(body, /commit;\s*$/);
  const rb = flat(rollback);
  assert.match(rb, /raise exception 'wardrobe_body_rollback_blocked: rows exist'/);
  for (const t of TABLES) assert.match(rb, new RegExp(`drop table public\\.${t};`));
  assert.match(rb, /drop function private\.app_body_json_ok\(text, jsonb\);/);
  assert.match(rb, /drop function private\.app_drawing_svg_ok\(text\);/);
  assert.doesNotMatch(rb, /\bdelete from public\./);
  assert.match(rb, /commit;\s*$/);
});
