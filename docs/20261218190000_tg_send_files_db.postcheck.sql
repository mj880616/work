-- SELECT only. pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수 없음). 적용 뒤 예/아니오는 모두 예, 권한 값은 적용 전과 같아야 한다.
-- expect: history row = 예
-- expect: prepare core is new text = 예
-- expect: confirm core is new text = 예
-- expect: preview text is new text = 예
-- expect: prepare tool is new text = 예
-- expect: claim is new text = 예
-- expect: sends list is new text = 예
-- expect: new functions present = 예
-- expect: files open with shape check = 예
-- expect: no anon or public execute = 예
-- expect: definer functions have fixed search path = 예
-- expect: service functions service role only = 예
-- expect: send tables still select only = 예
-- expect: prepare core grants = 기록
-- expect: confirm core grants = 기록
-- expect: preview text grants = 기록
-- expect: prepare tool grants = 기록
-- expect: claim grants = 기록
-- expect: sends list grants = 기록
select 'history row' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261218190000' and name='tg_send_files_db')=1 then '예' else '아니오' end as value
union all select 'prepare core is new text',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_tg_send_prepare_core(uuid,text,jsonb)') and prosecdef and md5(prosrc)='577c649e0c83cdddb39c4af24a318e87')=1 then '예' else '아니오' end
union all select 'confirm core is new text',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_tg_send_confirm_core(uuid,uuid,text,text)') and prosecdef and md5(prosrc)='55b96db70d31b63ae9a3261ca973b600')=1 then '예' else '아니오' end
union all select 'preview text is new text',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_tg_send_preview_text(uuid)') and not prosecdef and md5(prosrc)='ed93212dcfdcb766dbf13121ec47ea0f')=1 then '예' else '아니오' end
union all select 'prepare tool is new text',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_mcp_w_tg_send_prepare(jsonb)') and not prosecdef and md5(prosrc)='13684be39d2fb6b54bf262c621fde49d')=1 then '예' else '아니오' end
union all select 'claim is new text',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_tg_send_claim(uuid)') and prosecdef and md5(prosrc)='54e7b79bea001f0505b8fe2a79283f20')=1 then '예' else '아니오' end
union all select 'sends list is new text',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_mcp_w_tg_sends_list(jsonb)') and not prosecdef and md5(prosrc)='004d1758b402c11901e03eb8a9035817')=1 then '예' else '아니오' end
union all select 'new functions present',case when (select count(*) from unnest(array['private.app_tg_files_ok(jsonb)','private.app_tg_files_pending(jsonb)','private.app_tg_send_units(text,jsonb)','private.app_tg_file_size(jsonb)','private.app_tg_send_prepare_files(uuid,text,jsonb,integer)','public.app_tg_send_files_put(uuid,jsonb)']) f where to_regprocedure(f) is not null)=6 then '예' else '아니오' end
union all select 'files open with shape check',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_tg_sends') and ((conname='app_tg_sends_draft_check' and pg_get_constraintdef(oid) ~ 'app_tg_files_ok' and pg_get_constraintdef(oid) ~ 'app_tg_files_pending') or (conname='app_tg_sends_text_check' and pg_get_constraintdef(oid) ~ 'files')))=2 then '예' else '아니오' end
union all select 'no anon or public execute',case when (select count(*) from unnest(array['private.app_tg_files_ok(jsonb)','private.app_tg_files_pending(jsonb)','private.app_tg_send_units(text,jsonb)','private.app_tg_file_size(jsonb)','private.app_tg_send_prepare_files(uuid,text,jsonb,integer)','public.app_tg_send_files_put(uuid,jsonb)','private.app_tg_send_prepare_core(uuid,text,jsonb)','private.app_tg_send_confirm_core(uuid,uuid,text,text)','private.app_tg_send_preview_text(uuid)','private.app_mcp_w_tg_send_prepare(jsonb)','public.app_tg_send_claim(uuid)','private.app_mcp_w_tg_sends_list(jsonb)']) f join pg_proc p on p.oid=to_regprocedure(f) where has_function_privilege('anon',p.oid,'execute') or coalesce(p.proacl::text,'') ~ '(^|[{,])=X' or p.proacl is null)=0 then '예' else '아니오' end
union all select 'definer functions have fixed search path',case when (select count(*) from unnest(array['private.app_tg_files_ok(jsonb)','private.app_tg_files_pending(jsonb)','private.app_tg_send_units(text,jsonb)','private.app_tg_file_size(jsonb)','private.app_tg_send_prepare_files(uuid,text,jsonb,integer)','public.app_tg_send_files_put(uuid,jsonb)','private.app_tg_send_prepare_core(uuid,text,jsonb)','private.app_tg_send_confirm_core(uuid,uuid,text,text)','private.app_tg_send_preview_text(uuid)','private.app_mcp_w_tg_send_prepare(jsonb)','public.app_tg_send_claim(uuid)','private.app_mcp_w_tg_sends_list(jsonb)']) f join pg_proc p on p.oid=to_regprocedure(f) where p.prosecdef and p.proconfig is distinct from array['search_path=""'])=0 and (select count(*) from unnest(array['private.app_tg_files_ok(jsonb)','private.app_tg_files_pending(jsonb)','private.app_tg_send_units(text,jsonb)','private.app_tg_file_size(jsonb)','private.app_tg_send_prepare_files(uuid,text,jsonb,integer)','public.app_tg_send_files_put(uuid,jsonb)','private.app_tg_send_prepare_core(uuid,text,jsonb)','private.app_tg_send_confirm_core(uuid,uuid,text,text)','private.app_tg_send_preview_text(uuid)','private.app_mcp_w_tg_send_prepare(jsonb)','public.app_tg_send_claim(uuid)','private.app_mcp_w_tg_sends_list(jsonb)']) f join pg_proc p on p.oid=to_regprocedure(f) where p.prosecdef)=5 then '예' else '아니오' end
union all select 'service functions service role only',case when (select count(*) from unnest(array['public.app_tg_send_files_put(uuid,jsonb)','public.app_tg_send_claim(uuid)']) f join pg_proc p on p.oid=to_regprocedure(f) where has_function_privilege('service_role',p.oid,'execute') and not has_function_privilege('authenticated',p.oid,'execute'))=2 then '예' else '아니오' end
union all select 'send tables still select only',case when (select count(*) from unnest(array['public.app_tg_sends','public.app_tg_send_items']) t where has_table_privilege('authenticated',t,'select') and not has_table_privilege('authenticated',t,'insert') and not has_table_privilege('authenticated',t,'update') and not has_table_privilege('authenticated',t,'delete') and not has_table_privilege('anon',t,'select') and not has_table_privilege('service_role',t,'select'))=2 then '예' else '아니오' end
union all select 'prepare core grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('private.app_tg_send_prepare_core(uuid,text,jsonb)'))
union all select 'confirm core grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('private.app_tg_send_confirm_core(uuid,uuid,text,text)'))
union all select 'preview text grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('private.app_tg_send_preview_text(uuid)'))
union all select 'prepare tool grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('private.app_mcp_w_tg_send_prepare(jsonb)'))
union all select 'claim grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('public.app_tg_send_claim(uuid)'))
union all select 'sends list grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('private.app_mcp_w_tg_sends_list(jsonb)'));
