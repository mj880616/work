begin;
-- V93-BR6 사업요약표 자동 줄 = 바탕 글(이슈 #3881, 사용자 2026-12-09 "요약표는 자유롭게 내가 수기 수정하는 편이 나음").
-- 사업 '지금 상황' 표(app_business_now)에 칸 하나를 더한다: 그 주 그 사업 칸 글 끝에 저절로 덧붙인 줄(사업 보고 줄·사업 기록 줄)의 표시.
--   화면은 그 주에 처음 보는 줄만 칸 글(body)에 한 번 덧붙이고, 그 뒤로는 사람이 쓴 글처럼 고치고 지운다. 이 칸은 '이미 덧붙였음(지웠어도 다시 넣지 않음)'과
--   덧붙인 글 그대로를 남긴다(다음 주로 이어 보일 때 손대지 않은 자동 줄만 빼려고). 규칙은 app/business-now-model.mjs seedChange·carryBody 한 곳.
-- 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"(또는 폰 경로 C)으로만 한다. 이 브랜치는 적용 직전 정지.
-- 선행: 20261109110000_record_one_biz(이 표를 만든 변경, 운영 적용됨).
--
-- 무엇: 칸 하나와 모양 검사 하나, 새 칸에만 칸 권한(넣기·고치기). 기존 칸·행·글은 그대로(새 칸은 모두 비움 = null, 표를 다시 쓰지 않는다).
--   auto_lines jsonb null — null = 한 번도 덧붙인 적 없는 행, 배열 = [{k:'m:보고 id'|'r:기록 id', t:덧붙인 글}](200개·64KiB 이하).
--   열쇠가 남의 것인지는 보지 않는다: 이 칸은 그 작업공간 주인만 읽고 쓰며(기존 owner 정책 business_now_owner_all), 화면이 같은 줄을 두 번 넣지 않는 데만 쓴다
--   (권한 판단에 쓰지 않음). 기존 트리거(같은 작업공간 사업·updated_at)는 그대로다.
-- 권한: 정책·함수·트리거·색인 추가 없음. anon·PUBLIC·service_role 권한 없음. authenticated에는 새 칸 넣기·고치기만(읽기는 기존 표 단위 select).
-- 짝 파일: docs/20261209110000_business_now_auto_lines.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다(pg_catalog와 migration 기록만 읽는다).
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261209110000')
     or (select count(*) from supabase_migrations.schema_migrations
         where version = '20261109110000' and name = 'record_one_biz') <> 1
     or to_regclass('public.app_business_now') is null
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_business_now') and attname = 'auto_lines' and not attisdropped)
     or exists (select 1 from pg_constraint where conrelid = to_regclass('public.app_business_now') and conname = 'app_business_now_auto_lines_check')
     or not (select relrowsecurity from pg_class where oid = to_regclass('public.app_business_now'))
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_business_now')) <> 1
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_business_now')
         and polname = 'business_now_owner_all' and polcmd = '*' and polroles = array['authenticated'::regrole]::oid[]) <> 1
     or (select count(*) from pg_trigger where tgrelid = to_regclass('public.app_business_now') and not tgisinternal) <> 1
     or coalesce(has_table_privilege('anon', to_regclass('public.app_business_now'), 'select,insert,update,delete'), true) then
    raise exception 'BUSINESS_NOW_AUTO_LINES_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_business_now add column auto_lines jsonb;
alter table public.app_business_now add constraint app_business_now_auto_lines_check check (
  auto_lines is null or case when jsonb_typeof(auto_lines) = 'array'
    then jsonb_array_length(auto_lines) <= 200 and octet_length(auto_lines::text) <= 65536 else false end);

grant insert (auto_lines) on table public.app_business_now to authenticated;
grant update (auto_lines) on table public.app_business_now to authenticated;

-- 사후 확인: RLS 켜짐, 정책 1개(authenticated만), anon·service_role 권한 없음, 고칠 수 없는 칸 그대로, 새 칸 jsonb·비움 허용·검사 검증됨,
-- 새 칸 넣기·고치기는 authenticated만, 트리거 1개, 모든 행 새 칸 비움. 다르면 전체 취소.
do $$
declare t regclass := 'public.app_business_now'::regclass;
begin
  if not (select relrowsecurity from pg_class where oid = t)
     or exists (select 1 from pg_class where oid = t and relacl::text ~ '(^|[{,])(anon|service_role)?=')
     or exists (select 1 from pg_attribute where attrelid = t and attacl::text ~ '(^|[{,])(anon|service_role)?=')
     or has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger')
     or has_any_column_privilege('anon', t, 'select,insert,update,references')
     or has_table_privilege('authenticated', t, 'insert,update,truncate,references,trigger')
     or not has_table_privilege('authenticated', t, 'select,delete')
     or has_column_privilege('authenticated', t, 'workspace_id', 'update')
     or has_column_privilege('authenticated', t, 'space_id', 'update')
     or has_column_privilege('authenticated', t, 'week_start', 'update')
     or has_column_privilege('authenticated', t, 'id', 'insert')
     or not has_column_privilege('authenticated', t, 'body', 'update')
     or not has_column_privilege('authenticated', t, 'auto_lines', 'insert')
     or not has_column_privilege('authenticated', t, 'auto_lines', 'update')
     or (select count(*) from pg_attribute where attrelid = t and attname = 'auto_lines' and not attisdropped
         and atttypid = 'jsonb'::regtype and not attnotnull and not atthasdef) <> 1
     or (select count(*) from pg_constraint where conrelid = t and conname = 'app_business_now_auto_lines_check'
         and contype = 'c' and convalidated) <> 1
     or (select count(*) from pg_policy where polrelid = t) <> 1
     or (select count(*) from pg_policy where polrelid = t and polname = 'business_now_owner_all'
         and polroles = array['authenticated'::regrole]::oid[] and polcmd = '*') <> 1
     or (select count(*) from pg_trigger where tgrelid = t and not tgisinternal) <> 1
     or exists (select 1 from public.app_business_now where auto_lines is not null) then
    raise exception 'BUSINESS_NOW_AUTO_LINES_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261209110000', 'business_now_auto_lines', array['V93-BR6: app_business_now.auto_lines jsonb null + shape CHECK (array, <= 200 items, <= 64KiB), column insert/update grant to authenticated only, no policies/functions/triggers/indexes']);
commit;
