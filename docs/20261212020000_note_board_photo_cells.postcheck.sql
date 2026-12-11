-- SELECT only. pg_catalog와 migration 기록만 읽는다. 적용 뒤 모두 예, 되돌린 뒤에도 모두 예(기록이 없으면 옛 모양, 있으면 새 모양).
with history as (select count(*) filter(where name='note_board_photo_cells') as named,count(*) as n from supabase_migrations.schema_migrations where version='20261212020000'),
cols as (select count(*) as n from pg_attribute where attrelid=to_regclass('public.app_note_board_texts') and attname in ('photo_src','photo_key') and not attisdropped),
chk as (select count(*) as n from pg_constraint where conrelid=to_regclass('public.app_note_board_texts') and conname='app_note_board_texts_photo_check'),
kind as (select count(*) as n from pg_constraint where conrelid=to_regclass('public.app_note_board_texts') and conname='app_note_board_texts_mindmap_check' and pg_get_constraintdef(oid) like '%''photo''%')
select 'columns, checks and history agree' as item,case when (history.n=0 and cols.n=0 and chk.n=0 and kind.n=0) or (history.n=1 and history.named=1 and cols.n=2 and chk.n=1 and kind.n=1) then '예' else '아니오' end as ok
  from history,cols,chk,kind
union all select 'RLS on, two policies, no triggers, anon nothing',case when (select relrowsecurity from pg_class where oid=to_regclass('public.app_note_board_texts'))
  and (select count(*) from pg_policy where polrelid=to_regclass('public.app_note_board_texts'))=2
  and not exists(select 1 from pg_trigger where tgrelid=to_regclass('public.app_note_board_texts') and not tgisinternal)
  and not has_table_privilege('anon',to_regclass('public.app_note_board_texts'),'select,insert,update,delete') then '예' else '아니오' end;
