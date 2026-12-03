// SUMMARY-자료요약노트 ②: 옛 브리핑 → 요약 노트 이전 migration과 짝 파일의 모양(DB 없이 파일만 본다 — 실제 PostgreSQL 시험은 tests/auth-handoff/brief-to-summary-notes-db.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {prepareMigration,checkSQL} from '../scripts/ops/db-migration-plan.mjs';
const version='20261203140000',name='brief_to_summary_notes',stem=`${version}_${name}`;
const root=new URL('../',import.meta.url).pathname;
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const migration=read(`supabase/migrations/${stem}.sql`);
const code=migration.replace(/--.*$/gm,'');

test('migration는 승인형 DB workflow 확장 규칙으로 받고, 줄만 더한다(구조·권한 변경 없음)',()=>{
  const plan=prepareMigration({mode:'apply',version,runId:'1',root});
  assert.equal(plan.rules,'expanded');assert.deepEqual(plan.targets,[]);
  assert.equal(prepareMigration({mode:'dry-run',version,runId:'1',root}).rules,'expanded');
  assert.match(code,/^begin;\n/);assert.match(code,/\ncommit;\n$/);
  assert.doesNotMatch(code,/\b(grant|revoke)\b|\balter\s+(table|policy|role)\b|\bcreate\s+(table|function|trigger|policy|index)\b|\bdrop\b|\btruncate\b|disable\s+row\s+level|\bto\s+(anon|public|authenticated)\b|rtw_/i);
  // 넣는 곳은 노트·노트 폴더·기록 셋뿐. 옛 브리핑·자료 표는 읽기만 한다.
  const inserts=[...code.matchAll(/insert\s+into\s+([\w.]+)/gi)].map(m=>m[1]);
  assert.deepEqual(inserts,['public.app_note_folders','public.app_notes','supabase_migrations.schema_migrations']);
  assert.doesNotMatch(code,/^\s*(update\s+\S+\s+set|delete\s+from)\b/im); // 줄을 고치거나 지우는 문장 없음
});

test('옮기는 규칙: 자료마다 가장 최근에 다 된 한 건·고친 글 우선·표지로 멱등·AI 재료 기본값 그대로·sig 없음',()=>{
  assert.match(code,/distinct on \(b\.document_id\)/);assert.match(code,/b\.status = 'done'/);
  assert.match(code,/case when jsonb_typeof\(b\.edited\) = 'object' then b\.edited else b\.brief end/);
  assert.match(code,/n\.metadata ->> 'summary_from' = l\.id::text/); // 이미 옮긴 브리핑은 건너뜀
  assert.match(code,/'summary_from', t\.id/);
  assert.doesNotMatch(code.match(/insert into public\.app_notes \([^)]*\)/)[0],/ai_export_allowed/); // 노트 기본값(true)을 건드리지 않음(넣는 칸 목록에 없음)
  assert.doesNotMatch(code,/'sig'/); // 옮긴 글은 '고친 글'로 취급(다시 만들기가 덮지 못함)
  assert.match(code,/'by', 'ai'/);assert.match(code,/'markdown', true/);
  assert.match(code,/left\(concat_ws\(E'\\n\\n',[\s\S]*?\), 100000\)/); // 글 10만 자 안
  assert.match(code,/left\('자료 요약 · ' \|\| t\.nm, 200\)/);
});

test('짝 파일 5개: summary 3줄, precheck expect, postcheck 마지막 줄은 예/아니오(숫자 줄 금지 — 값은 DB 시험이 모두 예/아니오로 확인), snapshot은 카탈로그만',()=>{
  for(const e of ['precheck','snapshot','postcheck','rollback'])assert.ok(existsSync(new URL(`../docs/${stem}.${e}.sql`,import.meta.url)),e);
  const summary=read(`docs/${stem}.summary.md`).trim().split('\n');
  assert.deepEqual(summary.map(l=>l.split(':')[0]),['무엇이 바뀌나','잘못되면','되돌리는 법']);
  const pre=read(`docs/${stem}.precheck.sql`),post=read(`docs/${stem}.postcheck.sql`),snap=read(`docs/${stem}.snapshot.sql`),back=read(`docs/${stem}.rollback.sql`);
  for(const sql of [pre,post,snap])assert.equal(checkSQL(sql).baselineNull,false);
  assert.match(pre,/-- expect: already migrated notes = 0/);assert.match(pre,/-- expect: docs with done brief = 0~5000/);assert.match(pre,/-- expect: new migration absent = 예/);
  const postCode=post.replace(/--.*$/gm,'');
  const items=[...postCode.matchAll(/select\s+'([^']+)'/g)].map(m=>m[1]);assert.ok(items.length>=9);
  assert.match(postCode.trim().split(/\n/).at(-1),/'예' else '아니오' end;$/); // 마지막 줄 = 예/아니오
  assert.match(snap,/to_regclass\('public\.app_notes'\)/);assert.doesNotMatch(snap.replace(/--.*$/gm,''),/from public\.app_(notes|note_folders|document_briefs|documents)\b/);
  assert.match(back,/SQL Editor\(폰 경로 C\) 전용/);assert.match(back,/created_at = n\.updated_at/);assert.match(back,/app_news_highlights/);assert.match(back,/app_note_comments/);
  assert.throws(()=>prepareMigration({mode:'rollback',version,runId:'1',root}));
});
