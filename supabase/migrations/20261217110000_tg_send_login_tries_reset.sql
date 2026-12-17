begin;
-- TGSEND 연결 시도 횟수 한 번 되돌리기(사용자 결정 2026-12-17 20:00 "2", 요청 #4380). 데이터 한 번 정리(AGENTS.md 4절 — 화면 버튼 없음).
-- 무엇: 텔레그램 보내기 로그인 시작 하루 5번 제한(app_tg_send_sessions.login_tries)이 12/17 고장 난 판(라이브러리 브라우저용 판,
--   #4627로 고침)에서 텔레그램에 닿지도 못한 실패 5번으로 다 찼다. 그날(2026-12-17 KST) 5번을 다 쓴 '연결 안 됨'(off) 줄만 0으로 돌린다.
-- 그대로: 하루 5번 제한·검사·함수·표·정책·권한. 연결된 줄·로그인 중인 줄·다른 날 줄은 손대지 않는다. rtw_* 없음.
-- 안전: 바꿀 줄이 1줄을 넘으면 멈춘다(운영자 작업공간 하나만 이 기능이 열려 있음). 줄 id·작업공간 id는 어디에도 적지 않는다.
-- 짝: docs/20261217110000_tg_send_login_tries_reset.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261217110000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261215030000' and name = 'tg_send_db') <> 1
     or (select count(*) from public.app_tg_send_sessions s
          where s.status = 'off' and s.login_day = date '2026-12-17' and s.login_tries = 5) > 1 then
    raise exception 'TG_LOGIN_RESET_PREREQUISITE_CHANGED: stop';
  end if;
end
$$;

update public.app_tg_send_sessions s
   set login_tries = 0,
       updated_at = now()
 where s.status = 'off'
   and s.login_day = date '2026-12-17'
   and s.login_tries = 5;

do $$
begin
  if exists (select 1 from public.app_tg_send_sessions s
              where s.status = 'off' and s.login_day = date '2026-12-17' and s.login_tries = 5) then
    raise exception 'TG_LOGIN_RESET_CHECK_FAILED: stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261217110000', 'tg_send_login_tries_reset', array['TGSEND one-time data fix (user decision 2026-12-17 20:00): app_tg_send_sessions rows with status off, login_day 2026-12-17 (KST) and login_tries 5 get login_tries 0, because those five tries failed before reaching Telegram (browser build of the library, fixed by #4627); at most one row; the daily limit of five, checks, functions, policies and grants stay as they are']);
commit;
