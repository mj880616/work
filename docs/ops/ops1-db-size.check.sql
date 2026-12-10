-- OPS1(#3646) ② DB 용량 읽기 전용 확인(SELECT만). SQL Editor 새 쿼리 창 또는 승인형 DB workflow check 모드.
-- 읽는 것: 카탈로그의 크기·예상 줄 수·저장소(Storage) 묶음별 파일 개수·크기 합계뿐. 표의 내용·파일 이름·사람 정보는 읽지 않는다(AGENTS.md 3절 '남의 기록 안 보기').
-- 예상 줄 수(reltuples)는 통계값이라 정확한 개수가 아니다(줄을 세면 표를 훑게 되어 피했다). -1이면 아직 통계가 없음.

-- 1. DB 전체 크기
select 'database size MB' as item, round(pg_database_size(current_database()) / 1048576.0)::text as value;

-- 2. 큰 표 40개(색인·TOAST 포함). 스키마 이름까지 본다(public·private·ops_backup·cron·net·storage·auth 등).
select n.nspname as schema_name,
       c.relname as table_name,
       round(pg_total_relation_size(c.oid) / 1048576.0, 1) as total_mb,
       round(pg_relation_size(c.oid) / 1048576.0, 1) as heap_mb,
       round(pg_indexes_size(c.oid) / 1048576.0, 1) as index_mb,
       c.reltuples::bigint as approx_rows
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'm', 'p')
  and n.nspname not in ('pg_catalog', 'information_schema')
order by pg_total_relation_size(c.oid) desc
limit 40;

-- 3. 스키마별 합계(어느 쪽이 큰지 한눈에)
select n.nspname as schema_name,
       count(*) as tables,
       round(sum(pg_total_relation_size(c.oid)) / 1048576.0, 1) as total_mb
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'm', 'p')
  and n.nspname not in ('pg_catalog', 'information_schema')
group by n.nspname
order by sum(pg_total_relation_size(c.oid)) desc;

-- 4. 적용 뒤 남은 백업 사본(ops_backup) 개수·크기. 이름에 migration 버전이 들어 있어 14일 규칙(db-retention.md 3절) 대조용.
select count(*) as backup_tables,
       coalesce(round(sum(pg_total_relation_size(c.oid)) / 1048576.0, 1), 0) as total_mb,
       min(c.relname) as oldest_name_sample
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'ops_backup' and c.relkind = 'r';

-- 5. 저장소(Storage) 묶음별 파일 개수·크기 합계. 파일 이름·주인은 읽지 않는다.
--    Storage 크기는 DB 크기와 별개 한도이지만, storage.objects 표 자체(줄)는 DB 크기에 들어간다.
select bucket_id,
       count(*) as files,
       round(coalesce(sum((metadata ->> 'size')::bigint), 0) / 1048576.0, 1) as stored_mb
from storage.objects
group by bucket_id
order by sum((metadata ->> 'size')::bigint) desc nulls last;

-- 6. 매일 정리 예약이 살아 있는지(지우는 규칙이 이미 도는 표는 정리 후보에서 뺀다)
select jobname, schedule, active
from cron.job
where jobname like 'web2\_%'
order by jobname;
