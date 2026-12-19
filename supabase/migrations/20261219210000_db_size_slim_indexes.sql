begin;
-- CC130(요청 #3646 'DB 용량 정리', 조사 docs/qa/db-size-20261217.md 7절 ③ + 8절 B의 '큰 파일' 색인을 지우지 않고 가볍게): 한도 500MB를 넘은 DB(584MB)에서 색인만 줄인다.
-- 하는 것:
--  1) 파일 '큰 파일'·'최근' 묶음 색인 2개를 긴 파일 번호(item_id) 칸을 뺀 작은 색인으로 바꾼다.
--     읽는 함수 app_cloud_find_in은 정렬 기준에 item_id를 그대로 쓰므로 결과와 순서가 같다(같은 크기·시각끼리만 조금 더 정렬).
--  2) 옛 색인 app_cloud_items_size_idx(출처 칸 없음, 11/03 뒤 쓰임 0)를 지운다.
--  3) app_photo_words_item_idx를 지운다 — 유일 색인 app_photo_words_unique의 앞 3칸과 똑같아 그쪽이 대신한다.
-- 안 하는 것: 표·칸·자료·정책·RLS·권한·함수·예약 변경 없음, rtw 객체 없음.
-- ★ SQL Editor(폰 경로 C) 전용 ★ drop index가 있어 승인형 DB workflow가 거절한다(docs/ops-db-workflow.md).
-- 적용하는 몇 초 동안 두 표의 쓰기만 기다린다. 중간에 실패하면 통째로 취소된다.
-- 짝: docs/20261219210000_db_size_slim_indexes.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261219210000')
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_cloud_items_big_src_idx')) is distinct from 'CREATE INDEX app_cloud_items_big_src_idx ON public.app_cloud_items USING btree (workspace_id, source, size_bytes DESC NULLS LAST, modified_at DESC NULLS LAST, item_id) WHERE ((NOT is_folder) AND (NOT trashed))'
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_cloud_items_recent_src_idx')) is distinct from 'CREATE INDEX app_cloud_items_recent_src_idx ON public.app_cloud_items USING btree (workspace_id, source, modified_at DESC NULLS LAST, item_id) WHERE ((NOT is_folder) AND (NOT trashed))'
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_cloud_items_size_idx')) is distinct from 'CREATE INDEX app_cloud_items_size_idx ON public.app_cloud_items USING btree (workspace_id, size_bytes DESC) WHERE ((NOT is_folder) AND (NOT trashed))'
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_photo_words_item_idx')) is distinct from 'CREATE INDEX app_photo_words_item_idx ON public.app_photo_words USING btree (workspace_id, source, item_key)'
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_photo_words_unique')) is distinct from 'CREATE UNIQUE INDEX app_photo_words_unique ON public.app_photo_words USING btree (workspace_id, source, item_key, word)'
     or to_regclass('public.app_cloud_items_big_idx') is not null
     or to_regclass('public.app_cloud_items_recent_idx') is not null
     or exists (select 1 from pg_catalog.pg_constraint c where c.conindid in (to_regclass('public.app_cloud_items_big_src_idx'), to_regclass('public.app_cloud_items_recent_src_idx'), to_regclass('public.app_cloud_items_size_idx'), to_regclass('public.app_photo_words_item_idx')))
     or pg_catalog.pg_total_relation_size(to_regclass('public.app_cloud_items')) > 300 * 1048576 then
    raise exception 'DB_SIZE_SLIM_PREREQUISITE_CHANGED: already applied, index definition changed, used by a constraint, or table much larger; stop';
  end if;
end
$$;

create index app_cloud_items_big_idx on public.app_cloud_items(workspace_id, source, size_bytes desc nulls last) where not is_folder and not trashed;
create index app_cloud_items_recent_idx on public.app_cloud_items(workspace_id, source, modified_at desc nulls last) where not is_folder and not trashed;
drop index public.app_cloud_items_big_src_idx;
drop index public.app_cloud_items_recent_src_idx;
drop index public.app_cloud_items_size_idx;
drop index public.app_photo_words_item_idx;

do $$
begin
  if pg_catalog.pg_get_indexdef(to_regclass('public.app_cloud_items_big_idx')) is distinct from 'CREATE INDEX app_cloud_items_big_idx ON public.app_cloud_items USING btree (workspace_id, source, size_bytes DESC NULLS LAST) WHERE ((NOT is_folder) AND (NOT trashed))'
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_cloud_items_recent_idx')) is distinct from 'CREATE INDEX app_cloud_items_recent_idx ON public.app_cloud_items USING btree (workspace_id, source, modified_at DESC NULLS LAST) WHERE ((NOT is_folder) AND (NOT trashed))'
     or to_regclass('public.app_cloud_items_big_src_idx') is not null
     or to_regclass('public.app_cloud_items_recent_src_idx') is not null
     or to_regclass('public.app_cloud_items_size_idx') is not null
     or to_regclass('public.app_photo_words_item_idx') is not null
     or to_regclass('public.app_photo_words_unique') is null
     or to_regclass('public.app_cloud_items_pkey') is null then
    raise exception 'DB_SIZE_SLIM_POSTCHECK_FAILED; stop';
  end if;
end
$$;
insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261219210000', 'db_size_slim_indexes', array['CC130 #3646: replace app_cloud_items big/recent shelf indexes with slim ones without item_id, drop old app_cloud_items_size_idx and duplicate app_photo_words_item_idx; no table, column, data, policy, RLS, privilege or function change']);
commit;
