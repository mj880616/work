// NTR4 migration 모양(정적): ① 20261210200000_record_notes_linked ② 20261210210000_record_notes_backfill.
// 소급은 새 모양을 만들지 않고 DB-1 거울 함수 하나만 부른다, 실행 표는 서버 전용, 연결 기록(사진만 있는 기록 포함)은 같은 거울이 맞춘다,
// anon·PUBLIC 권한·RLS 끄기·정책 변경 없음, 결과는 건수만. 실제 동작은 tests/auth-handoff/record-notes-linked-db.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const code = (sql) => sql.replace(/--[^\n]*/g, '');
const LINKED = code(read('supabase/migrations/20261210200000_record_notes_linked.sql'));
const BACKFILL = code(read('supabase/migrations/20261210210000_record_notes_backfill.sql'));
const body = (sql, fn) => {
  const i = sql.indexOf(`function ${fn}(`);
  assert.ok(i >= 0, fn);
  const a = sql.indexOf('$$', i) + 2;
  return sql.slice(a, sql.indexOf('$$', a));
};

test('두 파일: anon·PUBLIC 권한, RLS 끄기, 정책 변경, 동적 실행, RTW 없음 — 한 거래, 기록 1행', () => {
  for (const [name, sql] of [['linked', LINKED], ['backfill', BACKFILL]]) {
    assert.doesNotMatch(sql, /\bto\s+(anon|public|service_role)\b|disable row level|no force row level|(create|alter|drop) policy|execute format|rtw_|security invoker/i, name);
    assert.match(sql.trim(), /^begin;[\s\S]*commit;$/, name);
    assert.equal((sql.match(/insert into supabase_migrations\.schema_migrations/g) || []).length, 1, name);
  }
});

test('연결 기록: 같은 거울 함수가 조직 기록 표 줄과 연결한 잊지 말기 업데이트(사진만 있는 기록 포함)를 함께 맞춘다', () => {
  const org = body(LINKED, 'private.app_record_note_org_apply');
  // 연결 줄은 같은 조직·같은 작업공간·확정·업데이트 종류만, 휴지통 업데이트는 뺀다.
  const links = org.split(/;\s*\n/).filter((s) => /public\.app_record_links/.test(s));
  assert.ok(links.length >= 2);
  for (const s of links) {
    assert.match(s, /l\.organization_id = o\.id and l\.workspace_id = o\.workspace_id and l\.status = 'confirmed' and l\.google_task_id is null/);
    assert.match(s, /b\.workspace_id = o\.workspace_id and b\.kind = 'basket' and b\.deleted_at is null and b\.record_kind is null/);
  }
  // 사진은 노트 사진(drive:<id>) 블록, 첨부는 노트 첨부 검사 칸 넷만(글자 읽기 값은 옮기지 않음).
  assert.match(org, /'type', 'image', 'attrs', pg_catalog\.jsonb_build_object\('src', 'drive:' \|\| f\.id, 'alt', ''\)/);
  assert.match(org, /jsonb_build_object\('drive_file_id', f\.id, 'file_name', f\.name,\s*'mime_type', f\.mime, 'size_bytes', f\.size\)/);
  assert.doesNotMatch(org, /'ocr'/);
  // 저장 함수: 연결 줄은 서버 몫(바뀌거나 빠지면 거절), 기록 표에 새 줄로 쓰지 않는다.
  const save = body(LINKED, 'public.app_record_note_save');
  assert.match(save, /v_link_line \? coalesce\(e\.node -> 'attrs' ->> 'rid', ''\)/);
  assert.match(save, /not \(v_link_seen \? j\.key\)/);
  assert.match(save, /not private\.app_is_workspace_owner\(n\.workspace_id\)/);
  // 트리거 함수 둘: 실행권 없음, 거울 함수만 부름.
  for (const fn of ['private.app_record_note_on_links', 'private.app_record_note_on_linked_note']) {
    const b = body(LINKED, fn);
    assert.deepEqual([...b.matchAll(/perform ([a-z_.]+)\(/g)].map((m) => m[1]).filter((x, i, a) => a.indexOf(x) === i), ['private.app_record_note_sync'], fn);
    assert.doesNotMatch(b, /\b(insert into|update public|delete from)\b/i, fn);
  }
  assert.match(LINKED, /revoke all on function private\.app_record_note_org_apply\(uuid\), private\.app_record_note_on_links\(\), private\.app_record_note_on_linked_note\(\)\s+from public, anon, authenticated, service_role;/);
  assert.match(LINKED, /grant execute on function public\.app_record_note_save\(uuid, jsonb, timestamptz, jsonb\) to authenticated;/);
});

test('소급: DB-1 거울 함수만 부르고 노트·폴더를 직접 쓰지 않는다, 실행 표는 서버 전용, 결과는 건수만', () => {
  const b = body(BACKFILL, 'private.app_record_note_backfill');
  assert.deepEqual([...b.matchAll(/perform ([a-z_.]+)\(/g)].map((m) => m[1]).filter((x, i, a) => a.indexOf(x) === i), ['private.app_record_note_sync']);
  assert.doesNotMatch(b, /\b(insert|update|delete)\s+(into\s+|from\s+)?public\./i, '새 모양을 만들지 않음 — 쓰기는 거울 함수만');
  // 휴지통 밖 조직·기록·보고만.
  assert.match(b, /o\.deleted_at is null/);
  assert.match(b, /u\.deleted_at is null/);
  assert.match(b, /m\.deleted_at is null/);
  // 다시 맞출 일도 처리, 실행 줄에는 건수만.
  assert.match(b, /from public\.app_record_note_pending x/);
  assert.doesNotMatch(b, /new\.(?!workspace_id|orgs|reports|pending_tried|pending_left|at\b)[a-z_]+/);
  // 실행 표: RLS 켜짐, API 역할 권한 없음, 칸은 범위와 건수뿐.
  assert.match(BACKFILL, /alter table public\.app_record_note_backfill_runs enable row level security;/);
  assert.match(BACKFILL, /revoke all on table public\.app_record_note_backfill_runs from public, anon, authenticated, service_role;/);
  assert.match(BACKFILL, /revoke all on function private\.app_record_note_backfill\(\) from public, anon, authenticated, service_role;/);
  const cols = BACKFILL.slice(BACKFILL.indexOf('create table public.app_record_note_backfill_runs'));
  assert.deepEqual([...cols.slice(0, cols.indexOf(');')).matchAll(/^\s+([a-z_]+) /gm)].map((m) => m[1]),
    ['id', 'workspace_id', 'at', 'orgs', 'reports', 'pending_tried', 'pending_left']);
  // 한 번에 끝나지 않으면 전체 취소(시간 상한), 쓰기만 잠금.
  assert.match(BACKFILL, /set local statement_timeout = '300s';/);
  assert.match(BACKFILL, /in share row exclusive mode;/);
  assert.match(BACKFILL, /insert into public\.app_record_note_backfill_runs \(workspace_id\) values \(null\);/);
});
