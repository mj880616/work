-- TRASH4 사전 확인 멈춤 원인 찾기(20261210300000_project_record_trash_cols dry-run: 'no anon or public policy on three' = 아니오).
-- 사업 기록 세 표(app_business_records·app_project_progress_updates·app_project_workstreams)의 정책 이름·명령·대상 역할과,
-- 넓은 대상(PUBLIC·anon) 정책이 실제로 넓은지 판단할 재료(표 권한에 anon·PUBLIC이 있는지, 조건식이 로그인 사용자·주인 검사를 쓰는지 예/아니오)만 본다.
-- 안전: SELECT 하나뿐이며 카탈로그(pg_policy, pg_class)만 읽는다. 표의 행 자료·행 수는 읽지 않고, 조건식 글은 내보내지 않으며(해시·예/아니오만) 쓰기 문장도 없다.
-- 사용: 승인형 DB workflow로는 돌릴 수 없으므로(check 모드는 고정 SQL) Supabase SQL Editor 새 창(+)에 통째로 붙여 한 번 실행하고 결과를 캡처한다.
-- 읽는 법:
--   wide_roles가 빈 줄은 authenticated 등 좁은 대상이다(정상).
--   wide_roles가 PUBLIC인 줄이 app_project_workstreams에만 있고, 그 표의 anon_or_public_table_grant = 아니오, uses_login_check = 예,
--     always_true = 아니오이면 고친 20261210300000이 그대로 통과한다(그 정책은 표 권한 단계에서 비로그인이 막히고, 휴지통 숨김 정책이 PUBLIC 전체에 걸린다).
--   그 밖(app_business_records·app_project_progress_updates에 넓은 정책, anon 대상 정책, 표 권한에 anon·PUBLIC 있음, 항상 참 조건)이면 고친 migration도 멈춘다 —
--     그 결과를 그대로 작업 세션에 넘긴다.
select c.relname as table_name,
       p.polname as policy_name,
       case p.polcmd when '*' then 'ALL' when 'r' then 'SELECT' when 'a' then 'INSERT' when 'w' then 'UPDATE' when 'd' then 'DELETE' end as cmd,
       case when p.polpermissive then 'permissive' else 'restrictive' end as kind,
       trim(case when 0::oid = any(p.polroles) then 'PUBLIC ' else '' end
         || case when 'anon'::regrole::oid = any(p.polroles) then 'anon' else '' end) as wide_roles,
       (select string_agg(case when r = 0::oid then 'PUBLIC' else r::regrole::text end, ',' order by 1) from unnest(p.polroles) r) as roles,
       case when coalesce(c.relacl::text ~ '(^|[{,])(anon)?=', false) then '예' else '아니오' end as anon_or_public_table_grant,
       case when coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')
                 ~ '(auth\.uid\(\)|app_is_workspace_owner|app_workspace_|app_can_|app_is_)' then '예' else '아니오' end as uses_login_check,
       case when lower(btrim(coalesce(pg_get_expr(p.polqual, p.polrelid), ''))) in ('true', '(true)')
              or lower(btrim(coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''))) in ('true', '(true)') then '예' else '아니오' end as always_true,
       left(md5(coalesce(pg_get_expr(p.polqual, p.polrelid), '') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')), 12) as expr_hash
  from pg_policy p
  join pg_class c on c.oid = p.polrelid
 where p.polrelid in (to_regclass('public.app_business_records'), to_regclass('public.app_project_progress_updates'), to_regclass('public.app_project_workstreams'))
 order by 1, 2;
