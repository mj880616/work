begin;
-- BARGAIN ② DB(요청 #4399): 운영자 기능 키 'bargaining'(교섭 건)을 운영자 작업공간 한 곳에만 켠다.
-- 키·표·정책은 앞 단계 20261214100000_bargaining_cases에서 이미 들어갔다(그때는 허용 행 0개). 화면은 PR #4405로 main에 들어갔다.
-- 무엇: 허용 행은 '통화(calls)가 허용된 작업공간이 정확히 하나일 때'만 그 작업공간에 1행(고정 id·이름·메일 없음, brief_plus·photo_content와 같은 방식).
-- 쓰는 곳: 교섭 건 표 네 개의 좁히기 정책(private.app_workspace_has_feature)과 화면의 app_my_features() — 키가 있는 작업공간만 교섭 건을 읽고 쓴다.
-- 권한: 바꾸지 않는다. app_operator_features는 RLS 켬·정책 없음·API 역할 권한 없음 그대로. 검사 제약·표·함수·정책·트리거·권한 변경 없음.
-- 안 하는 것: 기존 허용 행·키 검사·교섭 건 표 변경, rtw_* 객체.
-- 짝: docs/20261214110000_bargaining_feature_on.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_operator_features in access exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261214110000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261214100000' and name = 'bargaining_cases') <> 1
     or to_regclass('public.app_operator_features') is null
     or to_regclass('public.app_bargaining_cases') is null
     or to_regprocedure('public.app_my_features()') is null
     or (select count(*) from pg_constraint where conrelid = 'public.app_operator_features'::regclass
         and conname = 'app_operator_features_feature_check' and contype = 'c' and convalidated
         and pg_get_constraintdef(oid) ~ '''bargaining''') <> 1 then
    raise exception 'BARGAINING_ON_PREREQUISITE_CHANGED; stop';
  end if;
  if exists (select 1 from public.app_operator_features where feature = 'bargaining') then
    raise exception 'BARGAINING_ON_ALREADY_ON; stop';
  end if;
  if (select count(*) from public.app_operator_features where feature = 'calls') <> 1 then
    raise exception 'BARGAINING_ON_SEED_WORKSPACE_NOT_SINGLE; stop';
  end if;
end
$$;

insert into public.app_operator_features (workspace_id, feature)
  select f.workspace_id, 'bargaining' from public.app_operator_features f where f.feature = 'calls';

-- 사후 확인: 운영자 표는 RLS 켜짐·정책 없음·API 역할·PUBLIC 권한 없음 그대로, bargaining 행은 calls 작업공간 하나뿐. 다르면 전체 취소.
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.app_operator_features'::regclass)
     or exists (select 1 from pg_policy where polrelid = 'public.app_operator_features'::regclass)
     or exists (select 1 from pg_class where oid = 'public.app_operator_features'::regclass and relacl::text ~ '(^|[{,])(anon)?=')
     or has_table_privilege('authenticated', 'public.app_operator_features', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('anon', 'public.app_operator_features', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('service_role', 'public.app_operator_features', 'select,insert,update,delete,truncate,references,trigger')
     or (select count(*) from public.app_operator_features where feature = 'bargaining') <> 1
     or not exists (select 1 from public.app_operator_features p join public.app_operator_features c
                     on c.workspace_id = p.workspace_id and c.feature = 'calls' where p.feature = 'bargaining') then
    raise exception 'BARGAINING_ON_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261214110000', 'bargaining_feature_on', array['BARGAIN 2: one allow row for operator feature key bargaining on the single calls workspace; no constraint, grants, policies, functions or table changes']);
commit;
