-- SELECT only. Run before dry-run/apply (SQL Editor, phone path C). pg_catalog와 migration 기록만 읽는다(행 값 없음).
-- 적용 전 기대: 모두 예. recent migrations는 기록만.
-- expect: recent migrations = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261212020000') then '예' else '아니오' end as value
union all select 'font/empty migration recorded',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261212010000' and name='note_board_text_font_empty') then '예' else '아니오' end
union all select 'photo columns absent',case when not exists(select 1 from pg_attribute where attrelid=to_regclass('public.app_note_board_texts') and attname in ('photo_src','photo_key') and not attisdropped) then '예' else '아니오' end
union all select 'mindmap check without photo kind',case when exists(select 1 from pg_constraint where conrelid=to_regclass('public.app_note_board_texts') and conname='app_note_board_texts_mindmap_check'
  and pg_get_constraintdef(oid) like '%font <= 8%' and pg_get_constraintdef(oid) not like '%''photo''%') then '예' else '아니오' end
union all select 'two policies',case when (select count(*) from pg_policy where polrelid=to_regclass('public.app_note_board_texts'))=2 then '예' else '아니오' end
union all select 'recent migrations',(select string_agg(version||':'||name,' / ' order by version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 3) r);
