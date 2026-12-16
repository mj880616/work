-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록과 설정 표의 개수만 읽는다(줄 id·작업공간 id·이름·본문 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 개수 항목은 사후 확인과 비교용으로 값만 남긴다(기록).
-- expect: new migration absent = 예
-- expect: tg archive migration applied = 예
-- expect: tg mask matches repository = 예
-- expect: settings columns present = 예
-- expect: no row has the marker time = 예
-- expect: family settings rows off = 기록
-- expect: family settings rows on = 기록
-- expect: other settings rows family on = 기록
-- expect: tg mask grants = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261212180000') then '예' else '아니오' end as value
union all select 'tg archive migration applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261201153000' and name='tg_archive')=1 then '예' else '아니오' end
union all select 'tg mask matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_mcp_tg_mask(text)') and not prosecdef and md5(prosrc)='41d7b1c022bfc6e5c275540b49088039')=1 then '예' else '아니오' end
union all select 'settings columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_mcp_settings') and attname in ('area_family','updated_at','workspace_id') and not attisdropped)=3 then '예' else '아니오' end
union all select 'no row has the marker time',case when not exists(select 1 from public.app_mcp_settings s where s.updated_at=timestamptz '2026-12-12 17:04:00+09') then '예' else '아니오' end
union all select 'family settings rows off',(select count(*) from public.app_mcp_settings s where s.area_family is false and exists(select 1 from public.app_operator_features f where f.workspace_id=s.workspace_id and f.feature='family') and (select count(*) from public.app_workspace_members m where m.workspace_id=s.workspace_id and m.role='owner')=1)::text
union all select 'family settings rows on',(select count(*) from public.app_mcp_settings s where s.area_family is true and exists(select 1 from public.app_operator_features f where f.workspace_id=s.workspace_id and f.feature='family'))::text
union all select 'other settings rows family on',(select count(*) from public.app_mcp_settings s where s.area_family is true and not exists(select 1 from public.app_operator_features f where f.workspace_id=s.workspace_id and f.feature='family'))::text
union all select 'tg mask grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('private.app_mcp_tg_mask(text)'));
