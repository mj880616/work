-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
-- 이번에 바꾸는 함수 여섯·검사 둘의 정의 해시와, 새 함수가 없음(또는 있음)과 migration 기록을 남긴다(되돌린 뒤 같은지 대조).
select 'function' as kind,p.oid::regprocedure::text as name,p.prosecdef::text||':'||coalesce(array_to_string(p.proconfig,','),'')||':'||coalesce(p.proacl::text,'default')||':'||md5(p.prosrc) as definition
  from pg_proc p where p.oid in (to_regprocedure('private.app_tg_send_prepare_core(uuid,text,jsonb)'),to_regprocedure('private.app_tg_send_confirm_core(uuid,uuid,text,text)'),to_regprocedure('private.app_tg_send_preview_text(uuid)'),to_regprocedure('private.app_mcp_w_tg_send_prepare(jsonb)'),to_regprocedure('public.app_tg_send_claim(uuid)'),to_regprocedure('private.app_mcp_w_tg_sends_list(jsonb)'))
union all select 'new function',f,coalesce(to_regprocedure(f)::text,'absent') from unnest(array['private.app_tg_files_ok(jsonb)','private.app_tg_files_pending(jsonb)','private.app_tg_send_units(text,jsonb)','private.app_tg_file_size(jsonb)','private.app_tg_send_prepare_files(uuid,text,jsonb,integer)','public.app_tg_send_files_put(uuid,jsonb)']) f
union all select 'constraint',conrelid::regclass::text||'.'||conname,md5(pg_get_constraintdef(oid)) from pg_constraint
  where conrelid='public.app_tg_sends'::regclass and conname like 'app_tg_sends_%'
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261217140000','20261218190000')
order by 1,2,3;
