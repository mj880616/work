-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(앱 표 행·폴더 id 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 권한·정책 해시는 사후 확인과 비교용으로 값만 남긴다(기록).
-- expect: new migration absent = 예
-- expect: basket2 migration applied = 예
-- expect: settings table with unique workspace key = 예
-- expect: new columns absent = 예
-- expect: lock table absent = 예
-- expect: lock functions absent = 예
-- expect: settings grants = 기록
-- expect: settings policies hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261215120000') then '예' else '아니오' end as value
union all select 'basket2 migration applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261010180000' and name='basket2_drive_folder')=1 then '예' else '아니오' end
union all select 'settings table with unique workspace key',case when exists(select 1 from pg_index i join pg_attribute a on a.attrelid=i.indrelid and a.attnum=i.indkey[0] where i.indrelid=to_regclass('public.app_drive_settings') and a.attname='workspace_id' and i.indisunique and i.indimmediate and i.indisvalid and i.indnkeyatts=1 and i.indpred is null) then '예' else '아니오' end
union all select 'new columns absent',case when not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_drive_settings') and not attisdropped and attname in ('backup_folder_id','read_copy_folder_id','ledger_backup_folder_id','edit_backup_folder_id')) then '예' else '아니오' end
union all select 'lock table absent',case when to_regclass('public.app_drive_folder_locks') is null then '예' else '아니오' end
union all select 'lock functions absent',case when to_regprocedure('public.app_drive_folder_lock_take(uuid,text,integer)') is null and to_regprocedure('public.app_drive_folder_lock_free(uuid,text,uuid)') is null then '예' else '아니오' end
union all select 'settings grants',(select coalesce(relacl::text,'default')||':'||relrowsecurity::text from pg_class where oid=to_regclass('public.app_drive_settings'))
union all select 'settings policies hash',(select md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_drive_settings'));
