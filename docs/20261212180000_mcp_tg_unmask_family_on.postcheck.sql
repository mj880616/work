-- SELECT only. pg_catalog·migration 기록과 설정 표의 개수만 읽는다(줄 id·작업공간 id·이름·본문 없음). 적용 뒤 예/아니오는 모두 예, 개수·권한은 기록(사전 확인과 대조).
-- 대조: 'family settings rows on'은 사전의 off + on 합, 'marked rows'는 사전의 off, 'other settings rows family on'은 사전과 같다. 권한 값은 사전과 같다.
-- expect: history row = 예
-- expect: tg mask returns text unchanged = 예
-- expect: tg mask invoker with fixed search_path = 예
-- expect: no family settings row left off = 예
-- expect: marked rows only in family workspaces = 예
-- expect: family settings rows on = 기록
-- expect: marked rows = 기록
-- expect: other settings rows family on = 기록
-- expect: tg mask grants = 기록
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261212180000' and name='mcp_tg_unmask_family_on')=1 then '예' else '아니오' end as value
union all select 'tg mask returns text unchanged',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_mcp_tg_mask(text)') and md5(prosrc)='a53af4c79d982d47217ac773aba16908')=1 then '예' else '아니오' end
union all select 'tg mask invoker with fixed search_path',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_mcp_tg_mask(text)') and not prosecdef and provolatile='i' and proconfig=array['search_path=""'])=1 then '예' else '아니오' end
union all select 'no family settings row left off',case when not exists(select 1 from public.app_mcp_settings s where s.area_family is false and exists(select 1 from public.app_operator_features f where f.workspace_id=s.workspace_id and f.feature='family') and (select count(*) from public.app_workspace_members m where m.workspace_id=s.workspace_id and m.role='owner')=1) then '예' else '아니오' end
union all select 'marked rows only in family workspaces',case when not exists(select 1 from public.app_mcp_settings s where s.updated_at=timestamptz '2026-12-12 17:04:00+09' and not exists(select 1 from public.app_operator_features f where f.workspace_id=s.workspace_id and f.feature='family')) then '예' else '아니오' end
union all select 'family settings rows on',(select count(*) from public.app_mcp_settings s where s.area_family is true and exists(select 1 from public.app_operator_features f where f.workspace_id=s.workspace_id and f.feature='family'))::text
union all select 'marked rows',(select count(*) from public.app_mcp_settings s where s.updated_at=timestamptz '2026-12-12 17:04:00+09')::text
union all select 'other settings rows family on',(select count(*) from public.app_mcp_settings s where s.area_family is true and not exists(select 1 from public.app_operator_features f where f.workspace_id=s.workspace_id and f.feature='family'))::text
union all select 'tg mask grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('private.app_mcp_tg_mask(text)'));
