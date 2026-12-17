begin;
-- 20261217110000_tg_send_login_tries_reset의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 자료 UPDATE라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: 그날(2026-12-17 KST) 시도 0인 '연결 안 됨' 줄을 다시 5로(그날은 더 시도 못 함), 기록 1행을 지운다.
-- 되돌리지 못하는 것: 적용 뒤 이미 한 시도(텔레그램이 보낸 코드 등)와 바뀐 updated_at. 날짜가 바뀌면(KST 자정) 제한은 저절로 풀리므로 되돌릴 일이 없다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

update public.app_tg_send_sessions s
   set login_tries = 5,
       updated_at = now()
 where s.status = 'off'
   and s.login_day = date '2026-12-17'
   and s.login_tries < 5;

delete from supabase_migrations.schema_migrations where version = '20261217110000' and name = 'tg_send_login_tries_reset';
commit;
