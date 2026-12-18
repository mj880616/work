-- SELECT only. 20261218200000_weekly_meeting_word_narrow. 개수·예/아니오·해시만(목록 값은 출력하지 않는다). 시험 적용 전후 비교에도 쓴다.
-- 'all lists hash'는 모든 행의 목록(순서 포함)을 옛 낱말·새 낱말을 같은 것으로 보고 사용자 id와 함께 해시한 값 — 적용 뒤에도 같아야 한다(순서·다른 항목·다른 행 그대로).
-- expect: rows with the old word = 1
-- expect: rows with the new word = 0
-- expect: profiles rows = 기록
-- expect: all lists hash (both words read as one) = 기록
-- expect: columns hash = 기록
-- expect: constraints hash = 기록
-- expect: owner RLS grants hash = 기록
-- expect: policies hash = 기록
-- expect: triggers hash = 기록
select 'prerequisite recorded' as item,case when (select count(*) from supabase_migrations.schema_migrations where version='20261117190000' and name='weekly_meeting_words')=1 then '예' else '아니오' end as value
union all select 'new migration absent',case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261218200000') then '예' else '아니오' end
union all select 'rows with the old word',(select count(*) from public.app_profiles p where '*집행위*' = any (p.weekly_hidden_meeting_kinds))::text
union all select 'rows with the new word',(select count(*) from public.app_profiles p where '*본부집행위*' = any (p.weekly_hidden_meeting_kinds))::text
union all select 'old word once in the operator row',case when (select count(*) from public.app_profiles p
         where cardinality(array_positions(p.weekly_hidden_meeting_kinds, '*집행위*')) = 1
           and p.user_id in (select m.user_id from public.app_workspace_members m where m.role = 'owner' and m.workspace_id in (select f.workspace_id from public.app_operator_features f where f.feature = 'calls')))=1 then '예' else '아니오' end
union all select 'RLS enabled',case when exists(select 1 from pg_class where oid=to_regclass('public.app_profiles') and relrowsecurity) then '예' else '아니오' end
union all select 'two owner policies',case when (select count(*) from pg_policy where polrelid=to_regclass('public.app_profiles'))=2 then '예' else '아니오' end
union all select 'no anon or public table privilege',case when not has_table_privilege('anon','public.app_profiles','select,insert,update,delete')
  and not exists(select 1 from pg_class where oid=to_regclass('public.app_profiles') and relacl::text ~ '(^|[{,])(anon)?=') then '예' else '아니오' end
union all select 'profiles rows',count(*)::text from public.app_profiles
union all select 'all lists hash (both words read as one)',md5(coalesce(string_agg(p.user_id::text||':'||array_to_string(array_replace(p.weekly_hidden_meeting_kinds,'*집행위*','*본부집행위*'),','),'|' order by p.user_id),'')) from public.app_profiles p
union all select 'columns hash',md5(coalesce(string_agg(a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text||':'||coalesce(pg_get_expr(d.adbin,d.adrelid),'')||':'||coalesce(a.attacl::text,''),',' order by a.attnum),''))
  from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where a.attrelid=to_regclass('public.app_profiles') and a.attnum>0 and not a.attisdropped
union all select 'constraints hash',md5(coalesce(string_agg(conname||':'||pg_get_constraintdef(oid),',' order by conname),'')) from pg_constraint where conrelid=to_regclass('public.app_profiles')
union all select 'owner RLS grants hash',md5(coalesce(string_agg(relowner::text||':'||relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,''),''),''))
  from pg_class where oid=to_regclass('public.app_profiles')
union all select 'policies hash',md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),''))
  from pg_policy where polrelid=to_regclass('public.app_profiles')
union all select 'triggers hash',md5(coalesce(string_agg(tgname||':'||tgenabled::text||':'||pg_get_triggerdef(oid),',' order by tgname),'')) from pg_trigger where tgrelid=to_regclass('public.app_profiles') and not tgisinternal;
