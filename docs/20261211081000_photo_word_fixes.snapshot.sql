-- SELECT only. Save before apply. System catalogs and the migration history only (no app table rows).
-- 찾는 말 표의 정책·트리거·권한과, 이번에 더하는 표·함수가 없음을 기록한다(되돌린 뒤 같은지 대조).
select 'policy' as kind,polrelid::regclass::text||'.'||polname as name,polcmd::text||':'||polpermissive::text||':'||polroles::text||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'') as definition
  from pg_policy where polrelid in (to_regclass('public.app_photo_words'),to_regclass('public.app_photo_word_fixes'))
union all select 'trigger',tgrelid::regclass::text||'.'||tgname,tgenabled::text||':'||tgtype::text||':'||tgfoid::regprocedure::text
  from pg_trigger where tgrelid in (to_regclass('public.app_photo_words'),to_regclass('public.app_photo_word_fixes')) and not tgisinternal
union all select 'owner RLS grants',relname,relowner::regrole::text||':'||relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,'none')
  from pg_class where oid in (to_regclass('public.app_photo_words'),to_regclass('public.app_photo_word_fixes'))
union all select 'column grants',attrelid::regclass::text||'.'||attname,coalesce(attacl::text,'none')
  from pg_attribute where attrelid=to_regclass('public.app_photo_words') and attnum>0 and not attisdropped
union all select 'function',p.oid::regprocedure::text,p.prosecdef::text||':'||coalesce(array_to_string(p.proconfig,','),'')||':'||coalesce(p.proacl::text,'default')||':'||md5(p.prosrc)
  from pg_proc p where p.oid in (to_regprocedure('public.app_photo_word_learn(uuid,text,text)'),to_regprocedure('private.app_photo_words_auto_fix()'),to_regprocedure('private.app_photo_words_hide_count()'))
union all select 'history',version,name from supabase_migrations.schema_migrations where version in ('20261130150000','20261211081000')
order by 1,2,3;
