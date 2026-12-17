-- DBSIZE125 PR-A(요청 #3646 'DB 용량 정리', 사용자 결정 12/17 22:24 "8항 4개 추천대로"): 조사 문서 docs/qa/db-size-20261217.md 7절 ②와 3절 이름 규칙 밖 백업.
-- 앞 migration 20261217130000_db_size_trim(①) 뒤에 적용한다(순서는 상관없지만 ①이 먼저 적용되는 줄 세움).
-- 하는 것:
--  1) 이름 규칙 밖 옛 백업 사본 ops_backup.onedrive_photos_taken_fix_20261029(10/29 손 정리 때 사본, migration 기록 없음, 약 2.3MB)를 지운다(사용자 결정 2번 '예').
--  2) 부풀어 있는 색인 4개를 같은 정의로 다시 만든다(REINDEX INDEX CONCURRENTLY — 쓰기를 막지 않음, 자료·정의·이름 그대로, 약 30~35MB 줄어듦 추정):
--     public.app_cloud_items_recent_src_idx(41MB) · public.app_cloud_items_big_src_idx(41MB) · public.app_cloud_items_pkey(29MB) · public.app_photo_words_unique(22MB)
-- 안 하는 것: 표·칸·자료·정책·RLS·권한·함수·예약 변경 없음, 색인 추가·삭제 없음, rtw 객체 없음.
-- ★ SQL Editor(폰 경로 C) 전용 ★ 승인형 DB workflow는 거절한다: reindex는 거래(begin…commit) 안에서 못 돌고, 백업 표 drop은 차단 목록이다(docs/ops-db-workflow.md).
-- ★ 조각 6개를 하나씩 따로 실행한다 ★ 파일 통째로 붙여 넣으면 조각 2에서 'cannot run inside a transaction block'으로 멈춘다(조각 1만 반영, 기록 없음 — 조각 2부터 이어서 하면 된다).
--   조각마다: 새 쿼리 창(+) → '-- ===== 조각 N' 줄부터 다음 '-- =====' 줄 앞까지 붙여 넣기 → 실행 → Success 확인. 조각 1·6은 첫 줄 begin; 마지막 줄 commit;, 조각 2~5는 reindex 한 줄.
--   순서: precheck 캡처 → 조각 1(사전 확인 + 옛 백업 지우기) → 조각 2~5(색인 하나씩) → 조각 6(사후 확인 + 기록) → postcheck 캡처.
--   조각 1이 멈추면(DB_SIZE_REINDEX_PREREQUISITE_CHANGED) 조각 2~6을 실행하지 않는다 — 아무것도 바뀌지 않았다.
--   조각 2~5 하나가 실패하면 그 색인 옆에 '<이름>_ccnew' 빈 색인이 남을 수 있다 → 짝 rollback을 실행해 치운 뒤 그 조각부터 다시.
-- 무료 한도 초과로 DB가 읽기 전용이면(precheck 'read only transaction' = on) 조각 2~5 대신 아래 대체 조각 하나를 쓴다(표 쓰기를 몇 초 막음):
--   begin; set transaction read write; set local lock_timeout = '5s'; set local statement_timeout = '300s';
--   reindex index public.app_cloud_items_recent_src_idx; reindex index public.app_cloud_items_big_src_idx; reindex index public.app_cloud_items_pkey; reindex index public.app_photo_words_unique; commit;
--   (조각 1·6은 맨 위 begin; 다음 줄에 set transaction read write; 를 더한다.)
-- ★ 되돌릴 수 없는 부분 ★ 지운 옛 백업 사본은 되살릴 수 없다(사용자 결정). 색인 다시 만들기는 정의가 같아 되돌릴 것이 없다.
-- 짝: docs/20261217140000_db_size_reindex.{precheck,snapshot,postcheck,rollback}.sql, .summary.md

-- ===== 조각 1: 사전 확인 + 이름 규칙 밖 옛 백업 지우기
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
do $$
declare
  v_backup regclass := to_regclass('ops_backup.onedrive_photos_taken_fix_20261029');
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261217140000')
     or to_regclass('public.app_cloud_items') is null
     or to_regclass('public.app_photo_words') is null
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_cloud_items_recent_src_idx'))
        is distinct from 'CREATE INDEX app_cloud_items_recent_src_idx ON public.app_cloud_items USING btree (workspace_id, source, modified_at DESC NULLS LAST, item_id) WHERE ((NOT is_folder) AND (NOT trashed))'
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_cloud_items_big_src_idx'))
        is distinct from 'CREATE INDEX app_cloud_items_big_src_idx ON public.app_cloud_items USING btree (workspace_id, source, size_bytes DESC NULLS LAST, modified_at DESC NULLS LAST, item_id) WHERE ((NOT is_folder) AND (NOT trashed))'
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_cloud_items_pkey'))
        is distinct from 'CREATE UNIQUE INDEX app_cloud_items_pkey ON public.app_cloud_items USING btree (workspace_id, source, item_id)'
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_photo_words_unique'))
        is distinct from 'CREATE UNIQUE INDEX app_photo_words_unique ON public.app_photo_words USING btree (workspace_id, source, item_key, word)'
     -- 크기: 색인 하나 100MB 이하, 표 하나(색인 포함) 300MB 이하 — 조사 때(41·41·29·22MB, 210·79MB)보다 훨씬 크면 시간이 길어지니 멈춘다.
     or exists (select 1 from (values ('public.app_cloud_items_recent_src_idx'), ('public.app_cloud_items_big_src_idx'),
                                      ('public.app_cloud_items_pkey'), ('public.app_photo_words_unique')) v(n)
                 where pg_catalog.pg_relation_size(to_regclass(v.n)) > 100 * 1048576)
     or pg_catalog.pg_total_relation_size(to_regclass('public.app_cloud_items')) > 300 * 1048576
     or pg_catalog.pg_total_relation_size(to_regclass('public.app_photo_words')) > 300 * 1048576
     -- 앞선 다시 만들기가 남긴 빈 색인(유효하지 않은 색인)이 있으면 먼저 rollback으로 치운다.
     or exists (select 1 from pg_catalog.pg_index i
                 where i.indrelid in (to_regclass('public.app_cloud_items'), to_regclass('public.app_photo_words'))
                   and not (i.indisvalid and i.indisready and i.indislive))
     -- 옛 백업: 있으면 일반 표·이름 규칙 밖·migration 기록 없음·10MB 이하여야 한다(없으면 이미 지운 것 — 그대로 진행).
     or (v_backup is not null and (
           (select c.relkind from pg_catalog.pg_class c where c.oid = v_backup) <> 'r'
           or pg_catalog.pg_total_relation_size(v_backup) > 10 * 1048576
           or exists (select 1 from supabase_migrations.schema_migrations m where m.version = 'onedrive_photos_taken_fix_20261029'))) then
    raise exception 'DB_SIZE_REINDEX_PREREQUISITE_CHANGED: already recorded, index definition or size differs, invalid index left, or old backup differs; stop';
  end if;
end
$$;
drop table if exists ops_backup.onedrive_photos_taken_fix_20261029;
commit;

-- ===== 조각 2: 파일 목록 '최근' 색인
reindex index concurrently public.app_cloud_items_recent_src_idx;

-- ===== 조각 3: 파일 목록 '큰 파일' 색인
reindex index concurrently public.app_cloud_items_big_src_idx;

-- ===== 조각 4: 파일 목록 기본 키 색인
reindex index concurrently public.app_cloud_items_pkey;

-- ===== 조각 5: 사진 찾는 말 유일 색인
reindex index concurrently public.app_photo_words_unique;

-- ===== 조각 6: 사후 확인 + 기록
begin;
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261217140000')
     or to_regclass('ops_backup.onedrive_photos_taken_fix_20261029') is not null
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_cloud_items_recent_src_idx'))
        is distinct from 'CREATE INDEX app_cloud_items_recent_src_idx ON public.app_cloud_items USING btree (workspace_id, source, modified_at DESC NULLS LAST, item_id) WHERE ((NOT is_folder) AND (NOT trashed))'
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_cloud_items_big_src_idx'))
        is distinct from 'CREATE INDEX app_cloud_items_big_src_idx ON public.app_cloud_items USING btree (workspace_id, source, size_bytes DESC NULLS LAST, modified_at DESC NULLS LAST, item_id) WHERE ((NOT is_folder) AND (NOT trashed))'
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_cloud_items_pkey'))
        is distinct from 'CREATE UNIQUE INDEX app_cloud_items_pkey ON public.app_cloud_items USING btree (workspace_id, source, item_id)'
     or pg_catalog.pg_get_indexdef(to_regclass('public.app_photo_words_unique'))
        is distinct from 'CREATE UNIQUE INDEX app_photo_words_unique ON public.app_photo_words USING btree (workspace_id, source, item_key, word)'
     or not exists (select 1 from pg_catalog.pg_constraint c where c.conname = 'app_cloud_items_pkey' and c.contype = 'p'
                     and c.conindid = to_regclass('public.app_cloud_items_pkey'))
     or not exists (select 1 from pg_catalog.pg_constraint c where c.conname = 'app_photo_words_unique' and c.contype = 'u'
                     and c.conindid = to_regclass('public.app_photo_words_unique'))
     or exists (select 1 from pg_catalog.pg_index i
                 where i.indrelid in ('public.app_cloud_items'::regclass, 'public.app_photo_words'::regclass)
                   and not (i.indisvalid and i.indisready and i.indislive)) then
    raise exception 'DB_SIZE_REINDEX_POSTCHECK_FAILED: old backup still there, index definition changed, or an invalid index is left; stop';
  end if;
end
$$;
insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261217140000', 'db_size_reindex', array['DBSIZE125 #3646: drop old hand-made backup copy ops_backup.onedrive_photos_taken_fix_20261029 (no migration record, user decision); REINDEX INDEX CONCURRENTLY public.app_cloud_items_recent_src_idx, app_cloud_items_big_src_idx, app_cloud_items_pkey, app_photo_words_unique with the same definitions; no table, column, data, policy, RLS, privilege, function or schedule change']);
commit;
