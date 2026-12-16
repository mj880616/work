-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록·운영자 키 개수만 읽는다(얼굴·이름 줄 없음).
-- expect: new migration absent = 예
-- expect: brief plus and photo looks applied = 예
-- expect: new tables absent = 예
-- expect: owner and feature check functions present = 예
-- expect: feature key list has brief_plus and not photo_people = 예
-- expect: no unknown feature rows = 예
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261212040000') then '예' else '아니오' end as value
union all select 'brief plus and photo looks applied',case when (select count(*) from supabase_migrations.schema_migrations where (version='20261128130000' and name='brief_plus_feature') or (version='20261211230000' and name='photo_looks'))=2 then '예' else '아니오' end
union all select 'new tables absent',case when to_regclass('public.app_photo_people') is null and to_regclass('public.app_photo_clusters') is null and to_regclass('public.app_photo_faces') is null then '예' else '아니오' end
union all select 'owner and feature check functions present',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) and exists(select 1 from pg_proc where oid=to_regprocedure('private.app_workspace_has_feature(uuid,text)') and prosecdef) then '예' else '아니오' end
union all select 'feature key list has brief_plus and not photo_people',case when (select count(*) from pg_constraint where conrelid='public.app_operator_features'::regclass and conname='app_operator_features_feature_check' and pg_get_constraintdef(oid) ~ '''brief_plus''' and pg_get_constraintdef(oid) !~ '''photo_people''')=1 then '예' else '아니오' end
union all select 'no unknown feature rows',case when not exists(select 1 from public.app_operator_features where feature not in ('calls','telegram','gdrive_photos','files','dev_inbox','family','ai_no_cap','arsenal','outside','ppwu_forms','nojo_words','blog','photo_content','mcp_write','brief_plus')) then '예' else '아니오' end;
