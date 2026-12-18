// NOTE-첨부한도없애기 ②: 노트 한 개의 첨부·본문 사진 개수 한도가 앱·DB 어디에도 20으로 남지 않고, 아주 높은 보호선(1000)만 남는다.
// DB 검사의 실제 동작(21·80개 허용, 1000 넘으면 거절, 되돌리기 막이)은 tests/auth-handoff/note-attach-limit-db.test.mjs가 PostgreSQL에서 지킨다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {NOTE_PHOTOS_MAX} from '../app/note-doc.mjs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const stem = '20261206010000_note_attach_limit_high';
const code = sql => sql.replace(/--.*$/gm, '');

test('본문 사진 보호선은 20장이 아니라 DB 보호선(1000)과 같다', () => {
  assert.equal(NOTE_PHOTOS_MAX, 1000);
  assert.ok(NOTE_PHOTOS_MAX > 80);
  for (const file of ['app/note-body.js', 'app/note-window.js']) {
    const text = read(file);
    assert.match(text, /NOTE_PHOTOS_MAX/, file);
    assert.doesNotMatch(text, /photos: \{max: 20\b|^\s+max: 20,$/m, file);
  }
});

test('편집기는 사진 수를 photos.max로만 막으므로 21장·80장은 그대로 들어간다', () => {
  const editor = read('app/ed-editor.js');
  assert.match(editor, /const room = \(photos\.max \|\| 40\) - photoCount\(\);/);
  for (const count of [21, 80, 1000]) assert.ok(NOTE_PHOTOS_MAX - 0 >= count, `${count}장`);
  // 20이라는 낱말이 노트 사진 길목에 남아 있지 않다.
  assert.doesNotMatch(read('app/note-body.js'), /\b20\b.*(장|photos)|(장|photos).*\b20\b/);
});

test('migration: 개수 상한 20 → 1000, 전체 크기 상한, 나머지 칸 모양 검사는 그대로, 권한·정책은 건드리지 않는다', () => {
  const sql = read('supabase/migrations/' + stem + '.sql'), body = code(sql);
  const old = read('supabase/migrations/20261013034836_basket_photo_ocr_db.sql');
  assert.match(body, /^\s*begin;/);
  assert.match(body, /\ncommit;\s*$/);
  assert.match(body, /jsonb_array_length\(attachments\) <= 1000\b/);
  assert.doesNotMatch(body.slice(body.indexOf('add constraint app_notes_attachments_check')), /jsonb_array_length\(attachments\) <= 20\b/); // (앞 확인 블록은 옛 정의를 글자로 찾는다)
  assert.match(body, /octet_length\(attachments::text\) <= 16777216/);
  assert.match(body, /insert into supabase_migrations\.schema_migrations \(version, name, statements\)\s+values \('20261206010000', 'note_attach_limit_high'/);
  // 새 검사는 옛 검사와 개수 줄·크기 줄·주석만 다르다(칸 모양·OCR 검사 글자 그대로).
  const fold = text => code(text).replace(/\s+/g, ' ').replace(/jsonb_array_length\(attachments\) <= (20|1000)\b/, 'CAP').replace(/ and octet_length\(attachments::text\) <= 16777216/, '');
  const block = text => text.slice(text.indexOf('add constraint app_notes_attachments_check'), text.indexOf('else false end') + 'else false end'.length);
  assert.equal(fold(block(body)), fold(block(code(old))));
  assert.doesNotMatch(body, /\b(grant|revoke)\b|create policy|drop policy|alter policy|disable row level|create trigger|create function|to (anon|public)\b|rtw_/i);
});

test('migration 짝 파일: 운영 정의를 직접 판정하는 사전 확인·rollback은 20개 넘는 노트가 있으면 멈춤', () => {
  const pre = read('docs/' + stem + '.precheck.sql'), post = read('docs/' + stem + '.postcheck.sql'), snap = read('docs/' + stem + '.snapshot.sql');
  const rollback = read('docs/' + stem + '.rollback.sql'), summary = read('docs/' + stem + '.summary.md');
  assert.match(pre, /^-- SELECT only/m);
  assert.match(pre, /attachments check still caps at 20 per note/);
  assert.match(pre, /pg_get_constraintdef\(oid\) like '%jsonb_array_length\(attachments\) <= 20\)%'/);
  assert.match(pre, /-- expect: attachments check definition = 기록/);
  assert.match(post, /history and attachments check agree/);
  assert.match(post, /anon has nothing on notes/);
  assert.doesNotMatch(snap, /raw_text|attachments\s*(,|from)|select \* /i); // 노트 행 값은 읽지 않는다
  assert.match(rollback, /NOTE_ATTACH_LIMIT_ROLLBACK_BLOCKED: notes with more than 20 attachments exist/);
  assert.match(rollback, /jsonb_array_length\(attachments\) <= 20\b/);
  assert.match(rollback, /delete from supabase_migrations\.schema_migrations where version = '20261206010000'/);
  assert.deepEqual(summary.trim().split('\n').map(l => l.split(':')[0]), ['무엇이 바뀌나', '잘못되면', '되돌리는 법']);
  assert.match(read('docs/migration-history.md'), /20261206010000_note_attach_limit_high\.sql/);
  for (const text of [pre, post, snap]) for (const line of text.split('\n')) assert.ok(line.length < 700 || /^\s*(union all|select)/.test(line), line.slice(0, 60));
});

test('Claude 연결 첨부(mcp_claude_attach)의 20개 검사는 이번 범위 밖이라 그대로다(별도 결정 대기)', () => {
  const sql = read('supabase/migrations/20261128120000_mcp_claude_attach.sql');
  assert.equal((sql.match(/jsonb_array_length\(v_note\.attachments\) >= 20/g) || []).length, 2);
  assert.match(read('supabase/functions/mcp-read/core.mjs'), /20개까지/);
});

test('서버가 첨부 한 줄에 넣는 칸은 모두 최신 DB 검사가 아는 칸이다(요청 #4724 — 모르는 칸이면 사진 저장 전체가 거절된다)', () => {
  const dir = new URL('../supabase/migrations/', import.meta.url);
  const last = readdirSync(dir).filter(f => f.endsWith('.sql')).sort().filter(f => /add constraint app_notes_attachments_check check/.test(readFileSync(new URL(f, dir), 'utf8'))).at(-1);
  const check = code(read('supabase/migrations/' + last)), keys = check.match(/'\$\[\*\]\.keyvalue\(\) \? \(([\s\S]*?)\)'\)/)[1];
  const known = new Set([...keys.matchAll(/@\.key != "(\w+)"/g)].map(m => m[1]));
  const pushed = read('supabase/functions/basket-files/handler.ts').match(/attachments\.push\(\{([\s\S]*?)\n\s*\}\);/)[1];
  const sent = [...pushed.matchAll(/(?:^|[\s{,])([a-z_]+):/g)].map(m => m[1]);
  assert.ok(sent.includes('drive_file_id') && sent.includes('taken_at'), sent.join());
  for (const key of sent) assert.ok(known.has(key), `${key} 칸을 DB 검사가 모름(${last})`);
});
