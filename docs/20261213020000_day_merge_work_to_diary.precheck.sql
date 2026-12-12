-- SELECT only. dry-run/apply 전에 실행한다. 카탈로그·migration 기록과 개수만 읽는다(기록 글은 읽지 않는다 — 길이 비교만 서버 안에서).
-- 적용 전 기대: 예/아니오 항목은 모두 예, 'days over limit'는 0. 개수·해시 항목은 기록(postcheck가 같은 이름 항목과 비교).
-- 'work days'·'work lines'·해시 항목은 적용 뒤에도 같아야 한다(옛 업무일지 행은 그대로 남는다).
-- expect: new migration absent = 예
-- expect: diary ai open applied = 예
-- expect: diary private check gone = 예
-- expect: RLS enabled = 예
-- expect: no anon or public table privilege = 예
-- expect: no merge marks yet = 예
-- expect: days over limit = 0
-- expect: work days = 기록
-- expect: work lines = 기록
-- expect: work days with diary = 기록
-- expect: work days without diary = 기록
-- expect: diary rows = 기록
-- expect: constraints hash = 기록
-- expect: policies hash = 기록
-- expect: triggers hash = 기록
-- expect: owner RLS grants hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261213020000') then '예' else '아니오' end as value
union all select 'diary ai open applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261213010000' and name='diary_ai_open')=1 then '예' else '아니오' end
union all select 'diary private check gone',case when not exists(select 1 from pg_constraint where conrelid=to_regclass('public.app_notes') and conname='app_notes_diary_private_check') then '예' else '아니오' end
union all select 'RLS enabled',case when exists(select 1 from pg_class where oid=to_regclass('public.app_notes') and relrowsecurity) then '예' else '아니오' end
union all select 'no anon or public table privilege',case when not has_table_privilege('anon','public.app_notes','select,insert,update,delete')
  and not exists(select 1 from pg_class where oid=to_regclass('public.app_notes') and relacl::text ~ '(^|[{,])(anon)?=') then '예' else '아니오' end
union all select 'no merge marks yet',case when not exists(select 1 from public.app_notes where kind in ('work','diary') and (metadata ? 'merged_to_diary' or metadata ? 'day_merge')) then '예' else '아니오' end
union all select 'days over limit',count(*)::text from public.app_notes w join public.app_notes d on d.workspace_id=w.workspace_id and d.journal_day=w.journal_day and d.kind='diary'
  where w.kind='work' and w.deleted_at is null
    and length(case when btrim(d.raw_text)='' then replace(w.raw_text,E'\n',E'\n\n') when d.doc is not null then rtrim(d.raw_text,E'\n')||E'\n\n'||replace(w.raw_text,E'\n',E'\n\n') else rtrim(d.raw_text,E'\n')||E'\n'||w.raw_text end)>20000
union all select 'work days',count(*)::text from public.app_notes where kind='work' and deleted_at is null
union all select 'work lines',coalesce(sum(cardinality(string_to_array(raw_text,E'\n'))),0)::text from public.app_notes where kind='work' and deleted_at is null
union all select 'work days with diary',count(*)::text from public.app_notes w where w.kind='work' and w.deleted_at is null
  and exists(select 1 from public.app_notes d where d.kind='diary' and d.workspace_id=w.workspace_id and d.journal_day=w.journal_day)
union all select 'work days without diary',count(*)::text from public.app_notes w where w.kind='work' and w.deleted_at is null
  and not exists(select 1 from public.app_notes d where d.kind='diary' and d.workspace_id=w.workspace_id and d.journal_day=w.journal_day)
union all select 'diary rows',count(*)::text from public.app_notes where kind='diary'
union all select 'constraints hash',md5(coalesce(string_agg(conname||':'||pg_get_constraintdef(oid),',' order by conname),'')) from pg_constraint where conrelid=to_regclass('public.app_notes')
union all select 'policies hash',md5(coalesce(string_agg(polname::text||polcmd::text||polroles::text||polpermissive::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),''),',' order by polname),'')) from pg_policy where polrelid=to_regclass('public.app_notes')
union all select 'triggers hash',md5(coalesce(string_agg(tgname||':'||tgenabled::text||':'||tgfoid::regprocedure::text,'|' order by tgname),'')) from pg_trigger where tgrelid=to_regclass('public.app_notes') and not tgisinternal
union all select 'owner RLS grants hash',md5(coalesce(string_agg(relowner::text||':'||relrowsecurity::text||':'||relforcerowsecurity::text||':'||coalesce(relacl::text,''),''),'')) from pg_class where oid=to_regclass('public.app_notes');
