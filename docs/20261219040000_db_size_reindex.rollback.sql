begin;
-- 20261219040000_db_size_reindex의 짝 되돌리기. SQL Editor(폰 경로 C) 전용. 두 번 실행해도 된다.
-- 하는 것: 조각 2~5가 중간에 실패해 남은 빈 색인('<이름>_ccnew…', 유효하지 않은 것만)을 치우고, 기록 1행을 지운다.
-- 안 하는 것: 다시 만든 색인은 정의가 같아 되돌릴 것이 없다. 지운 옛 백업 사본은 되살릴 수 없다(사용자 결정). 다른 표·정책·권한·함수 변경 없음.
-- 무료 한도 초과로 읽기 전용이면 begin; 다음 줄에 set transaction read write; 를 더한다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
do $$
declare
  r record;
begin
  for r in
    select c.relname from pg_catalog.pg_index i join pg_catalog.pg_class c on c.oid = i.indexrelid
     where i.indrelid in (to_regclass('public.app_cloud_items'), to_regclass('public.app_photo_words'))
       and not i.indisvalid
       and c.relname ~ '^(app_cloud_items_recent_src_idx|app_cloud_items_big_src_idx|app_cloud_items_pkey|app_photo_words_unique)_ccnew[0-9]*$'
       and not exists (select 1 from pg_catalog.pg_constraint k where k.conindid = i.indexrelid)
  loop
    execute pg_catalog.format('drop index public.%I', r.relname);
  end loop;
end
$$;
delete from supabase_migrations.schema_migrations where version = '20261219040000' and name = 'db_size_reindex';
commit;
