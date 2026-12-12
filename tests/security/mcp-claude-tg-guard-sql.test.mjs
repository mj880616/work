import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateExpanded} from '../../scripts/ops/db-migration-expanded.mjs';

// TG-수집함찾기 ② L1 요청 전 허용 목록(SQL Editor 전용 짝 파일)을 지킨다.
const read=(n)=>readFileSync(new URL(`../../docs/ops/mcp-claude-tg-guard.${n}`,import.meta.url),'utf8');
const apply=read('apply.sql'), rollback=read('rollback.sql'), pre=read('precheck.sql'), post=read('postcheck.sql');
const OLD='org_status|business_reports|project_status|ledger_search|ledger_get|notes_search|google_where|day_list|day_get|calls_list|call_get|recordings_list|recording_get|basket_search|basket_get|family_list|family_get|write|write_tools|attach_check';
const NEW=`${OLD}|tg_search|tg_get`;
const body=(sql)=>sql.slice(sql.indexOf('create or replace function'),sql.indexOf('notify pgrst'));
const listOf=(sql)=>body(sql).match(/app_mcp_\(([^)]*)\)\$/)[1];

test('apply는 목록에 텔레그램 찾기·읽기 둘만 더하고, rollback은 앞 판 목록으로 되돌린다',()=>{
  assert.equal(listOf(apply),NEW);
  assert.equal(listOf(rollback),OLD);
  assert.equal(body(apply).replace(NEW,OLD),body(rollback),'목록 말고는 본문이 같다');
  assert.match(body(apply),/security invoker/);
  assert.match(body(apply),/set search_path = ''/);
  assert.doesNotMatch(listOf(apply),/archive|mask|senders/,'텔레그램 표·도우미는 목록에 없다');
});

test('apply·rollback은 한 트랜잭션이고, 실행권은 앞 판과 같은 세 역할만',()=>{
  for(const sql of [apply,rollback]){
    assert.match(sql,/^begin;/);
    assert.match(sql.trim(),/commit;$/);
    const grants=[...sql.matchAll(/^grant [^;]*;/gm)].map(m=>m[0]);
    assert.deepEqual(grants,['grant execute on function public.app_mcp_pre_request() to anon, authenticated, service_role;']);
    assert.doesNotMatch(sql,/app_operator_features|schema_migrations\s*\(|insert into|security definer/i);
  }
});

test('precheck·postcheck는 SELECT만',()=>{
  for(const sql of [pre,post]){
    const code=sql.replace(/--.*$/gm,'').replace(/'[^']*'/g,"''").trim();
    assert.match(code,/^select\b/i);
    assert.doesNotMatch(code,/\b(insert|update|delete|create|alter|drop|grant|revoke|truncate|notify|perform|execute)\b/i);
    assert.doesNotMatch(code,/;[\s\S]+\S/,'문장 하나');
  }
  assert.match(post,/ok_new_list/);
  assert.ok(post.includes(NEW));
  assert.match(post,/ok_execute_roles_same/);
});

test('같은 본문을 migration 모양으로 바꾸면 승인형 workflow가 거절한다(그래서 SQL Editor 전용)',()=>{
  const asMigration=apply.replace(/\ncommit;\s*$/,"\ninsert into supabase_migrations.schema_migrations (version, name, statements) values ('20261212210000', 'mcp_tg_guard', array['x']);\ncommit;\n");
  assert.throws(()=>validateExpanded(asMigration,{version:'20261212210000',name:'mcp_tg_guard'}));
  // notify를 빼고 anon 실행권을 그대로 두어도 거절(anon 실행권 부여).
  const noNotify=asMigration.replace(/^notify .*$/m,'');
  assert.throws(()=>validateExpanded(noNotify,{version:'20261212210000',name:'mcp_tg_guard'}),e=>e.reason==='grant-anon-public');
});
