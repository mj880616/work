// V89-HL2 읽기 형광펜 8색(사용자 결정 2026-12-08): 화면 색 목록과 DB 검사(20261208170000)가 같은 여덟 값이고, 옛 다섯 값은 그대로 유효하다.
// DB 검사의 실제 동작(apply 전 새 색 거절·뒤 받음, 되돌리기 막이, 권한 그대로)은 tests/auth-handoff/news-highlights-eight-colors-db.test.mjs가 PostgreSQL에서 지킨다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MARK_COLORS, OLD_MARK_COLORS} from '../app/text-highlights-model.mjs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const stem = '20261208170000_news_highlights_eight_colors';
const code = sql => sql.replace(/--.*$/gm, '');
const colorsIn = text => [...text.matchAll(/mark_color in \(([^)]*)\)/g)].map(m => m[1].match(/'[^']+'/g).map(x => x.slice(1, -1)));

test('migration: 색 검사만 같은 이름으로 다시 만들고 화면의 여덟 색과 같다, 권한·정책은 건드리지 않는다', () => {
  const sql = read('supabase/migrations/' + stem + '.sql'), body = code(sql);
  assert.match(body, /^\s*begin;/);
  assert.match(body, /\ncommit;\s*$/);
  assert.match(body, /alter table public\.app_news_highlights drop constraint app_news_highlights_mark_check;/);
  assert.deepEqual(colorsIn(body), [[...MARK_COLORS]]);
  assert.match(body, /mark_kind = 'highlight' and mark_color is not null/);
  assert.match(body, /and memo is null\)\);/);
  assert.match(body, /insert into supabase_migrations\.schema_migrations \(version, name, statements\)\s+values \('20261208170000', 'news_highlights_eight_colors'/);
  assert.doesNotMatch(body.slice(0, body.indexOf('insert into supabase_migrations')), /\b(grant|revoke)\b|create policy|drop policy|alter policy|disable row level|create trigger|create function|to (anon|public)\b|rtw_|\bupdate public\.|\bdelete from public\./i);
  // 앞 단계(옛 정의)는 다섯 색 — 옛 값은 모두 새 목록에 그대로 있다.
  const old = colorsIn(code(read('supabase/migrations/20261125113000_news_highlights_marks.sql')));
  assert.deepEqual(old, [[...OLD_MARK_COLORS]]);
  for (const c of OLD_MARK_COLORS) assert.ok(MARK_COLORS.includes(c), c);
  // 이 표의 다음 migration 번호보다 뒤(최신 main 위).
  assert.ok(stem.slice(0, 14) > '20261208140000');
});

test('짝 파일: 사전 확인은 운영 정의(다섯 색)를 직접 판정, rollback은 새 세 색 줄이 있으면 멈추고 다섯 색으로 되돌림', () => {
  const pre = read('docs/' + stem + '.precheck.sql'), post = read('docs/' + stem + '.postcheck.sql'), snap = read('docs/' + stem + '.snapshot.sql');
  const rollback = read('docs/' + stem + '.rollback.sql'), summary = read('docs/' + stem + '.summary.md');
  for (const t of [pre, post, snap]) assert.match(t, /^-- SELECT only/m);
  assert.match(pre, /exactly one mark check, validated, five colors/);
  assert.match(pre, /-- expect: mark check definition = 기록/);
  assert.match(post, /history and mark check agree/);
  assert.match(post, /anon PUBLIC service_role have nothing/);
  assert.doesNotMatch(snap, /\bquote\s*(,|from)|select \* /i); // 행 값은 읽지 않는다
  assert.match(rollback, /NEWS_HIGHLIGHTS_EIGHT_COLORS_ROLLBACK_BLOCKED: highlights in the new colors exist/);
  assert.deepEqual(colorsIn(code(rollback)).at(-1), [...OLD_MARK_COLORS]);
  assert.match(rollback, /delete from supabase_migrations\.schema_migrations where version = '20261208170000' and name = 'news_highlights_eight_colors';/);
  assert.doesNotMatch(code(rollback), /\bdelete from public\./i); // 자료는 지우지 않는다
  assert.deepEqual(summary.trim().split('\n').map(l => l.split(':')[0]), ['무엇이 바뀌나', '잘못되면', '되돌리는 법']);
  assert.match(read('docs/migration-history.md'), /20261208170000_news_highlights_eight_colors\.sql/);
  assert.match(read('tests/auth-handoff/package.json'), /news-highlights-eight-colors-db\.test\.mjs/);
});
