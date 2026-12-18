-- SELECT only. pg_catalog·migration 기록만 읽는다(원장 줄·행 수·이름·본문 없음).
-- expect: new migration absent = 예
-- expect: columns migration present = 예
-- expect: new functions absent = 예
-- expect: follow up trigger absent = 예
-- expect: app_auto_ledger_insert is the expected body = 예
-- expect: app_auto_ledger_begin is the expected body = 예
-- expect: app_auto_ledger_record is the expected body = 예
-- expect: app_auto_ledger_undo is the expected body = 예
-- expect: app_mcp_w_ledger_supersede is the expected body = 예
-- expect: four tables RLS on and no anon or service_role grant = 예
-- expect: four tables policies hash = 기록
-- expect: four tables columns and column grants hash = 기록
-- expect: table grants hash = 기록
-- expect: other triggers hash = 기록
-- expect: outbox definition hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261218110100') then '예' else '아니오' end as value
union all select 'columns migration present',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261218110000' and name='ledger_commitment_cols') then '예' else '아니오' end
union all select 'new functions absent',case when not exists(select 1 from pg_proc where oid in (to_regprocedure('private.app_ledger_follow_up_default()'),to_regprocedure('private.app_ledger_user_touched_at(uuid)'),to_regprocedure('private.app_ledger_touched_after(uuid,uuid,timestamptz)'),to_regprocedure('private.app_ledger_add_line(uuid,uuid,uuid,jsonb)'),to_regprocedure('private.app_ledger_copy_lines(uuid,uuid,uuid)'),to_regprocedure('private.app_ledger_task_add(uuid,uuid,uuid,jsonb)'),to_regprocedure('private.app_auto_ledger_replace(uuid,uuid,jsonb,timestamptz)'),to_regprocedure('private.app_ledger_tidy_retired(uuid)'),to_regprocedure('public.app_auto_ledger_undo_change(uuid)'),to_regprocedure('public.app_ledger_tidy_begin(uuid,boolean)'),to_regprocedure('public.app_ledger_tidy(uuid,jsonb)'))) then '예' else '아니오' end
union all select 'follow up trigger absent',case when not exists(select 1 from pg_trigger where tgname='app_ledger_records_follow_up') then '예' else '아니오' end
union all select 'app_auto_ledger_insert is the expected body',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_auto_ledger_insert(uuid,text,text,text,jsonb)') and md5(prosrc) in ('79dfe8356864a05dae8faace58448130')) then '예' else '아니오' end
union all select 'app_auto_ledger_begin is the expected body',case when exists(select 1 from pg_proc where oid=to_regprocedure('public.app_auto_ledger_begin(uuid)') and md5(prosrc) in ('60e59c5c210d3b1e10bcee93d0525b73')) then '예' else '아니오' end
union all select 'app_auto_ledger_record is the expected body',case when exists(select 1 from pg_proc where oid=to_regprocedure('public.app_auto_ledger_record(uuid,jsonb)') and md5(prosrc) in ('49bceed3815e02d13e302497797a5f1d')) then '예' else '아니오' end
union all select 'app_auto_ledger_undo is the expected body',case when exists(select 1 from pg_proc where oid=to_regprocedure('public.app_auto_ledger_undo(uuid)') and md5(prosrc) in ('87b27a5c153348c4d9203cfeb2bf4a62','0fb6065809e65d5a0c221b58c9582bdd')) then '예' else '아니오' end
union all select 'app_mcp_w_ledger_supersede is the expected body',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_mcp_w_ledger_supersede(jsonb)') and md5(prosrc) in ('c3025720d7e9342f91ccd5bd7fc17687')) then '예' else '아니오' end
union all select 'four tables RLS on and no anon or service_role grant',case when (select count(*) from pg_class where oid in (select oid from pg_class where relnamespace='public'::regnamespace and relname in ('app_ledger_records','app_ledger_record_sources','app_ledger_auto_runs','app_ledger_record_changes')) and relrowsecurity and coalesce(relacl::text,'') !~ '(^|[{,])(anon|service_role)?=')=4 then '예' else '아니오' end
union all select 'four tables policies hash',(select md5(coalesce(string_agg(polrelid::regclass::text||polname||polcmd::text||polpermissive::text||polroles::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),'|' order by polrelid::regclass::text,polname),'none')) from pg_policy where polrelid in (select oid from pg_class where relnamespace='public'::regnamespace and relname in ('app_ledger_records','app_ledger_record_sources','app_ledger_auto_runs','app_ledger_record_changes')))
union all select 'four tables columns and column grants hash',(select md5(string_agg(attrelid::regclass::text||'.'||attname||':'||format_type(atttypid,atttypmod)||':'||attnotnull::text||':'||coalesce(attacl::text,'none'),'|' order by attrelid::regclass::text,attnum)) from pg_attribute where attrelid in (select oid from pg_class where relnamespace='public'::regnamespace and relname in ('app_ledger_records','app_ledger_record_sources','app_ledger_auto_runs','app_ledger_record_changes')) and attnum>0 and not attisdropped and attname not in ('follow_up_basis','event_turn','said_on','said_by','said_where','run_kind','counts'))
union all select 'table grants hash',(select md5(string_agg(relname||':'||coalesce(relacl::text,'none'),'|' order by relname)) from pg_class where oid in (select oid from pg_class where relnamespace='public'::regnamespace and relname in ('app_ledger_records','app_ledger_record_sources','app_ledger_auto_runs','app_ledger_record_changes')))
union all select 'other triggers hash',(select md5(coalesce(string_agg(tgrelid::regclass::text||tgname||tgenabled::text||tgfoid::regprocedure::text,'|' order by tgrelid::regclass::text,tgname),'none')) from pg_trigger where tgrelid in (select oid from pg_class where relnamespace='public'::regnamespace and relname in ('app_ledger_records','app_ledger_record_sources','app_ledger_auto_runs','app_ledger_record_changes')) and not tgisinternal and tgname<>'app_ledger_records_follow_up')
union all select 'outbox definition hash',(select md5(string_agg(attname||':'||format_type(atttypid,atttypmod)||':'||coalesce(attacl::text,'none'),'|' order by attnum)) from pg_attribute where attrelid=to_regclass('public.app_ledger_task_outbox') and attnum>0 and not attisdropped);
