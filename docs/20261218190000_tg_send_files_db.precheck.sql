-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 권한 항목은 사후 확인과 비교용 기록.
-- expect: new migration absent = 예
-- expect: tg send 2 db applied = 예
-- expect: prepare core matches repository = 예
-- expect: confirm core matches repository = 예
-- expect: preview text matches repository = 예
-- expect: prepare tool matches repository = 예
-- expect: claim matches repository = 예
-- expect: sends list matches repository = 예
-- expect: new functions absent = 예
-- expect: files still locked empty = 예
-- expect: prepare core grants = 기록
-- expect: confirm core grants = 기록
-- expect: preview text grants = 기록
-- expect: prepare tool grants = 기록
-- expect: claim grants = 기록
-- expect: sends list grants = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261218190000') then '예' else '아니오' end as value
union all select 'tg send 2 db applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261217140000' and name='tg_send_2_db')=1 then '예' else '아니오' end
union all select 'prepare core matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_tg_send_prepare_core(uuid,text,jsonb)') and prosecdef and md5(prosrc)='426db7e5cc7cb240d4633943e5215cb5')=1 then '예' else '아니오' end
union all select 'confirm core matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_tg_send_confirm_core(uuid,uuid,text,text)') and prosecdef and md5(prosrc)='5cf22b9f7635d87414536beea5c49e9a')=1 then '예' else '아니오' end
union all select 'preview text matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_tg_send_preview_text(uuid)') and not prosecdef and md5(prosrc)='524faab4a2204bcbbdabba87b661b63a')=1 then '예' else '아니오' end
union all select 'prepare tool matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_mcp_w_tg_send_prepare(jsonb)') and not prosecdef and md5(prosrc)='8c917aff82d096d96f89eb2ab0f5f687')=1 then '예' else '아니오' end
union all select 'claim matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_tg_send_claim(uuid)') and prosecdef and md5(prosrc)='b30d1a494a6b5e042388a68da0fb2943')=1 then '예' else '아니오' end
union all select 'sends list matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_mcp_w_tg_sends_list(jsonb)') and not prosecdef and md5(prosrc)='7cf3ae116dd96756ea55f2887dc38e99')=1 then '예' else '아니오' end
union all select 'new functions absent',case when (select count(*) from unnest(array['private.app_tg_files_ok(jsonb)','private.app_tg_files_pending(jsonb)','private.app_tg_send_units(text,jsonb)','private.app_tg_file_size(jsonb)','private.app_tg_send_prepare_files(uuid,text,jsonb,integer)','public.app_tg_send_files_put(uuid,jsonb)']) f where to_regprocedure(f) is not null)=0 then '예' else '아니오' end
union all select 'files still locked empty',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_tg_sends') and conname='app_tg_sends_draft_check' and pg_get_constraintdef(oid) ~ 'jsonb_array_length\(files\) = 0')=1 then '예' else '아니오' end
union all select 'prepare core grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('private.app_tg_send_prepare_core(uuid,text,jsonb)'))
union all select 'confirm core grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('private.app_tg_send_confirm_core(uuid,uuid,text,text)'))
union all select 'preview text grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('private.app_tg_send_preview_text(uuid)'))
union all select 'prepare tool grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('private.app_mcp_w_tg_send_prepare(jsonb)'))
union all select 'claim grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('public.app_tg_send_claim(uuid)'))
union all select 'sends list grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('private.app_mcp_w_tg_sends_list(jsonb)'));
