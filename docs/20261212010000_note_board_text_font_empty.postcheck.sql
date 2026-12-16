-- SELECT only. pg_catalog와 migration 기록만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록이 없으면 옛 검사, 있으면 새 검사).
with history as (select count(*) filter(where name='note_board_text_font_empty') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261212010000'),
font as (select count(*) as n from pg_constraint where conrelid=to_regclass('public.app_note_board_texts') and conname='app_note_board_texts_mindmap_check' and pg_get_constraintdef(oid) like '%font <= 8%'),
body as (select count(*) as n from pg_constraint where conrelid=to_regclass('public.app_note_board_texts') and conname='app_note_board_texts_body_check' and pg_get_constraintdef(oid) not like '%''shape''%')
select 'checks and history agree' as item,case when (history.n=0 and font.n=0 and body.n=0) or (history.n=1 and history.named=1 and font.n=1 and body.n=1) then '예' else '아니오' end as ok
  from history,font,body
union all select 'table keeps both checks',case when exists(select 1 from pg_constraint where conrelid=to_regclass('public.app_note_board_texts') and conname='app_note_board_texts_mindmap_check')
  and exists(select 1 from pg_constraint where conrelid=to_regclass('public.app_note_board_texts') and conname='app_note_board_texts_body_check') then '예' else '아니오' end
union all select 'RLS on, no triggers, anon nothing',case when (select relrowsecurity from pg_class where oid=to_regclass('public.app_note_board_texts'))
  and not exists(select 1 from pg_trigger where tgrelid=to_regclass('public.app_note_board_texts') and not tgisinternal)
  and not has_table_privilege('anon',to_regclass('public.app_note_board_texts'),'select,insert,update,delete') then '예' else '아니오' end;
