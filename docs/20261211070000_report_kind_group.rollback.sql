begin;
-- 20261211070000_report_kind_group의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 칸·함수·트리거 지우기를 받지 않는다).
-- 하는 일: 트리거 2개·함수 4개·검사 2개·칸 5개(app_meetings 4, app_profiles 1)를 지우고 migration 기록을 지운다.
-- 지워지는 값: 자동 종류·사람이 [종류 바꾸기]로 고른 종류·AI 이유·태그·사람마다 고친 낱말 표(이 기능에서만 쓰는 값, 다른 기록 영향 없음).
-- 정책·표 권한·RLS는 이 migration이 바꾸지 않았으므로 그대로다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_meetings, public.app_profiles in share row exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261211070000' and name = 'report_kind_group') <> 1 then
    raise exception 'REPORT_KIND_GROUP_ROLLBACK_PREREQUISITE; stop';
  end if;
end
$$;

drop trigger app_meetings_report_group_series on public.app_meetings;
drop trigger app_meetings_report_group on public.app_meetings;
drop function private.app_report_group_series();
drop function private.app_report_group_fill();
drop function private.app_report_group_decide(uuid, uuid, text, text, text);
drop function private.app_report_group_words(uuid);
alter table public.app_meetings drop constraint app_meetings_report_group_check;
alter table public.app_meetings drop column report_group, drop column report_group_by, drop column report_group_why, drop column report_group_also;
alter table public.app_profiles drop constraint app_profiles_report_group_words_check;
alter table public.app_profiles drop column report_group_words;
delete from supabase_migrations.schema_migrations where version = '20261211070000' and name = 'report_kind_group';
commit;
