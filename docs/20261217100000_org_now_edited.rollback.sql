begin;
-- 20261217100000_org_now_edited의 짝 되돌리기(SQL Editor 새 쿼리 창 — 폰 경로 C 가능).
-- 되돌리기 전에 새 칸을 쓰는 ai-assist(org_now)와 조직 상세 '지금' 화면을 이전 판으로 먼저 되돌린다(아직 배포 전이면 바로 실행).
-- 사용자 글만 있고 brief·AI 문단이 모두 빈 행은 옛 검사('brief 또는 now_text')를 되살릴 수 없으므로 먼저 지운다 — 그 행의 사용자 글은 사라진다.
-- 지울 개수 확인(되돌리기 전, 숫자만): select count(*) from public.app_org_key_people_briefs where brief is null and now_text is null;
-- 사용자 글(now_edited·쓴 시각·본 시각)은 칸과 함께 사라진다. brief·AI 문단(now_*)은 그대로.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261217100000' and name = 'org_now_edited') <> 1 then
    raise exception 'ORG_NOW_EDITED_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

delete from public.app_org_key_people_briefs where brief is null and now_text is null;
revoke insert (now_edited, now_edited_at, now_edited_seen)
  on table public.app_org_key_people_briefs from authenticated;
revoke update (now_edited, now_edited_at, now_edited_seen)
  on table public.app_org_key_people_briefs from authenticated;
alter table public.app_org_key_people_briefs drop constraint app_org_key_people_briefs_now_content_check;
alter table public.app_org_key_people_briefs drop constraint app_org_key_people_briefs_now_edited_made_check;
alter table public.app_org_key_people_briefs drop constraint app_org_key_people_briefs_now_edited_check;
alter table public.app_org_key_people_briefs
  drop column now_edited,
  drop column now_edited_at,
  drop column now_edited_seen;
alter table public.app_org_key_people_briefs add constraint app_org_key_people_briefs_now_content_check
  check (brief is not null or now_text is not null);
delete from supabase_migrations.schema_migrations where version = '20261217100000' and name = 'org_now_edited';
commit;
