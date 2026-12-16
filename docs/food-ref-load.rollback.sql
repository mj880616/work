-- 음식 영양 참고 표 넣기(FOODLOAD, 요청 #4424) 되돌리기 — SQL Editor 전용, workflow가 자동 실행하지 않는다.
-- 무엇이 바뀌나: 승인형 workflow mode ref-load로 넣은 식약처 자료 줄(source = 'mfds')을 지운다. 표·권한·정책은 그대로 남는다(빈 표로 돌아감).
-- 잘못되면: 앱 '음식 찾기'가 '찾는 음식 없음'이 되고 서버 AI는 AI 추정 숫자를 쓴다. 지난 식사 기록의 숫자는 기록 줄에 복사돼 있어 바뀌지 않는다.
-- 다시 넣는 방법: workflow mode ref-load를 다시 실행(같은 코드는 새 값으로 덮어 쓰므로 몇 번 돌려도 같은 결과).
-- 실행: SQL Editor 새 쿼리 창(+)에 붙여 넣고 첫 줄 begin;·마지막 줄 commit;·대상 프로젝트를 확인한 뒤 실행.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
delete from public.app_food_ref where source = 'mfds';
select count(*)::int as left_rows from public.app_food_ref where source = 'mfds';
commit;
