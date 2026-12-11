-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록과 찾는 말 표의 개수만 읽는다(낱말·열쇠·id 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 개수 항목은 기록만(판정 안 함).
--   hidden auto words: 사람이 지운 자동 말 줄 수(이번 뒤 지우기부터 세므로 이 수는 소급하지 않는다 — 기록)
-- expect: new migration absent = 예
-- expect: photo words applied = 예
-- expect: new objects absent = 예
-- expect: needed columns present = 예
-- expect: owner check function present = 예
-- expect: RLS enabled on photo words = 예
-- expect: hidden auto words = 기록
-- expect: photo words grants hash = 기록
-- expect: photo words policies hash = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261211081000') then '예' else '아니오' end as value
union all select 'photo words applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261130150000' and name='photo_words')=1 then '예' else '아니오' end
union all select 'new objects absent',case when to_regclass('public.app_photo_word_fixes') is null and to_regprocedure('public.app_photo_word_learn(uuid,text,text)') is null and to_regprocedure('private.app_photo_words_auto_fix()') is null and to_regprocedure('private.app_photo_words_hide_count()') is null and not exists(select 1 from pg_trigger where tgname in ('app_photo_words_auto_fix','app_photo_words_hide_count')) then '예' else '아니오' end
union all select 'needed columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_photo_words') and not attisdropped and attname in ('workspace_id','source','item_key','word','origin','hidden_at'))=6 then '예' else '아니오' end
union all select 'owner check function present',case when exists(select 1 from pg_proc where oid=to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then '예' else '아니오' end
union all select 'RLS enabled on photo words',case when exists(select 1 from pg_class where oid=to_regclass('public.app_photo_words') and relrowsecurity) then '예' else '아니오' end
union all select 'hidden auto words',(select count(*)::text from public.app_photo_words where origin='auto' and hidden_at is not null)
union all select 'photo words grants hash',(select md5(coalesce(relacl::text,'none')||'|'||coalesce((select string_agg(attname||':'||coalesce(attacl::text,'none'),',' order by attnum) from pg_attribute where attrelid=c.oid and attnum>0 and not attisdropped),'')) from pg_class c where oid=to_regclass('public.app_photo_words'))
union all select 'photo words policies hash',(select md5(string_agg(polname||':'||polcmd::text||':'||polpermissive::text||':'||polroles::text||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),''),'|' order by polname)) from pg_policy where polrelid=to_regclass('public.app_photo_words'));
