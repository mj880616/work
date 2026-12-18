begin;
-- 20261216210000_day_lines의 짝 되돌리기(SQL Editor·폰 경로 C 전용: DEFINER 도우미가 있어 승인형 workflow rollback 모드의 엄격 규칙 대상 아님). 새 쿼리 창(+)에서 실행한다. 새로 만든 함수 둘과 기록 1행만 지운다.
-- 표·칸·정책·권한·자료는 이 migration이 바꾸지 않았으므로 되돌릴 것이 없다. 화면이 이 함수를 쓰기 시작한 뒤라면 화면 PR을 먼저 되돌린다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
drop function if exists public.app_day_lines(date, text[]);
drop function if exists private.app_day_lines_scope();
delete from supabase_migrations.schema_migrations where version = '20261216210000' and name = 'day_lines';
commit;
