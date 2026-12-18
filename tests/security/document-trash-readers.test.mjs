import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// TRASH-자료실자료 ①(20261217150000_document_trash_cols, 이슈 #3636, 설계 docs/design/library-document-trash.md 3절): 자료 휴지통 행(deleted_at)이 다른 길로 새지 않게 하는 구조 시험.
// 숨김 정책(restrictive, 대상 PUBLIC)은 로그인 사용자 권한으로 읽는 길을 거른다. 건너뛰는 길은 SECURITY DEFINER 함수·서버 키(service_role) Edge뿐이라 그 목록을 저장소 원문으로 고정한다.
// 새 읽기 길이 생기면 여기서 실패하므로, 그때 거르기를 넣고 목록(과 migration 사전 확인 목록)을 고친다.
const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const STEM = '20261217150000_document_trash_cols';
const MIGRATION = read(`supabase/migrations/${STEM}.sql`);

function latestFunctions() {
  const dir = new URL('supabase/migrations/', root);
  const files = readdirSync(dir).filter((f) => /^\d{14}_.*\.sql$/.test(f)).sort();
  const latest = new Map();
  const head = /create\s+(?:or\s+replace\s+)?function\s+([\w.]+)\s*\(/gi;
  for (const file of files) {
    const sql = readFileSync(new URL(file, dir), 'utf8');
    for (const m of sql.matchAll(head)) {
      let name = m[1].toLowerCase();
      if (!name.includes('.')) name = `public.${name}`;
      const rest = sql.slice(m.index);
      const tag = rest.match(/\sas\s+(\$[\w]*\$)/i);
      if (!tag) continue;
      const start = tag.index + tag[0].length;
      latest.set(name, { file, header: rest.slice(0, tag.index), body: rest.slice(start, rest.indexOf(tag[1], start)) });
    }
    for (const m of sql.matchAll(/drop\s+function\s+(?:if\s+exists\s+)?([\w.]+)/gi)) {
      let name = m[1].toLowerCase();
      if (!name.includes('.')) name = `public.${name}`;
      latest.delete(name);
    }
  }
  return latest;
}

test('app_documents를 읽는 SECURITY DEFINER 함수는 migration 사전 확인의 알려진 목록뿐이다', () => {
  const known = new Set([...MIGRATION.matchAll(/p\.proname in \(([^)]*)\)/g)].flatMap((m) => [...m[1].matchAll(/'([a-z_0-9]+)'/g)].map((x) => x[1])));
  const definers = [...latestFunctions()].filter(([, f]) => /security\s+definer/i.test(f.header) && /app_documents(?![a-z0-9_])/.test(f.body)).map(([n]) => n.split('.')[1]);
  assert.ok(definers.length >= 6, '목록을 못 찾음');
  for (const name of definers) assert.ok(known.has(name), `${name}: 사전 확인 알려진 목록에 없음 — 휴지통 자료를 거르는지 정하고 목록에 더하세요`);
});

test('서버 키로 자료를 읽는 Edge는 휴지통 자료를 직접 거른다', () => {
  assert.match(read('supabase/functions/document-actions/index.ts'), /app_documents\?id=eq\.\$\{encodeURIComponent\(id\)\}&deleted_at=is\.null&select=id,workspace_id,file_id,file_name,mime_type,file_size,extraction_status/);
  const lib = read('supabase/functions/library-files/index.ts');
  assert.equal((lib.match(/\.eq\('id',documentId\)\.is\('deleted_at',null\)\.maybeSingle\(\)/g) || []).length, 2);
  assert.match(read('supabase/functions/document-ai-index/index.ts'), /\.in\('id',ids\)\.is\('deleted_at',null\)/);
  assert.match(read('supabase/functions/workspace-drive/index.ts'), /\.eq\('id',documentId\)\.is\('deleted_at',null\)\.maybeSingle\(\)/);
  assert.match(read('supabase/functions/_shared/hwp-edit.ts'), /&deleted_at=is\.null&select=id,workspace_id,file_id,file_name&limit=1/);
});

test('Drive 원본을 지워도 되는지 묻는 곳은 휴지통 자료까지 보는 공용 참조 확인 함수로 묻는다(자료 표를 직접 읽지 않음)', () => {
  for (const [path, rx] of [
    ['supabase/functions/basket-files/note-delete.ts', /rpc\(\s*"app_document_file_refs"/],
    ['supabase/functions/google-calendar/event-files.ts', /rpc\("app_document_file_refs"/],
    ['supabase/functions/meeting-transcribe/index.ts', /rpc\('app_document_file_refs'/],
  ]) {
    const src = read(path);
    assert.match(src, rx, path);
    assert.doesNotMatch(src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''), /\.from\(\s*["']app_documents["']\s*\)\s*\.select\(\s*["']file_id["']|\.from\("app_documents"\)\.select\("id"\)/, `${path}: 자료 표 직접 읽기가 남음`);
  }
  // 같은 파일 참조 확인(서버 키, 휴지통 포함)은 거르지 않는다.
  for (const path of ['supabase/functions/document-actions/file-trash.ts', 'supabase/functions/basket-files/photo-prune.ts']) {
    const lines = read(path).split('\n').filter((l) => /app_documents/.test(l) && !/^\s*\/\//.test(l));
    assert.ok(lines.length > 0, path);
    for (const l of lines) assert.doesNotMatch(l, /deleted_at/, `${path}: 참조 확인은 휴지통 자료도 센다`);
  }
});

test('migration: 칸·숨김 정책·찾기 거르기·공용 참조 확인(주인만·authenticated만)', () => {
  const code = MIGRATION.replace(/--.*$/gm, '');
  assert.match(code, /add column deleted_at timestamptz;/);
  assert.match(code, /create policy app_documents_trash_hidden on public\.app_documents as restrictive for all to public\s+using \(deleted_at is null\) with check \(deleted_at is null\);/);
  assert.equal((code.match(/d\.deleted_at is null/g) || []).length >= 2, true);
  assert.match(code, /create or replace function public\.app_document_file_refs[\s\S]*security definer[\s\S]*private\.app_is_workspace_owner\(p_workspace_id\)/);
  assert.match(code, /revoke all on function public\.app_document_file_refs\(uuid, text\[\]\) from public, anon, authenticated, service_role;\s*grant execute on function public\.app_document_file_refs\(uuid, text\[\]\) to authenticated;/);
  assert.doesNotMatch(code, /to anon|grant\s+(select|insert|update|delete|all)\b/i);
});
