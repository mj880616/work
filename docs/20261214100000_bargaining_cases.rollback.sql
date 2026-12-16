begin;
-- 20261214100000_bargaining_cases의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 표 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: 교섭 건·위임장·인준투표 차수·교섭 건 파일 연결 표 네 개, 운영자 기능 키 bargaining(허용 행이 있으면 그 행도), 기록 1행.
-- 표에 교섭 기록이 한 줄이라도 있으면 멈춘다(사용자 자료가 생긴 뒤에는 되돌리기 대신 기능 끄기 — 자료 보존).
-- 다른 표·기존 허용 행·자료실 자료·Drive 원본·조직·폴더는 그대로.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_operator_features in access exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261214100000' and name = 'bargaining_cases') <> 1 then
    raise exception 'BARGAINING_CASES_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_bargaining_cases) or exists (select 1 from public.app_bargaining_mandates)
     or exists (select 1 from public.app_bargaining_ratifications) or exists (select 1 from public.app_bargaining_case_files) then
    raise exception 'BARGAINING_CASES_ROLLBACK_BLOCKED: rows exist, turn the feature off instead';
  end if;
end
$$;

drop table if exists public.app_bargaining_case_files;
drop table if exists public.app_bargaining_ratifications;
drop table if exists public.app_bargaining_mandates;
drop table if exists public.app_bargaining_cases;
delete from public.app_operator_features where feature = 'bargaining';
alter table public.app_operator_features drop constraint app_operator_features_feature_check;
alter table public.app_operator_features add constraint app_operator_features_feature_check
  check (feature in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms', 'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus', 'photo_people'));
delete from supabase_migrations.schema_migrations where version = '20261214100000' and name = 'bargaining_cases';
commit;
