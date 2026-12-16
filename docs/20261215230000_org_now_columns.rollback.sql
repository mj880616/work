begin;
-- 20261215230000_org_now_columns의 짝 되돌리기(SQL Editor 새 쿼리 창 — 폰 경로 C 가능).
-- 되돌리기 전에 새 칸을 쓰는 ai-assist(org_now, ③)와 조직 상세 '지금' 화면(④)을 이전 판으로 먼저 되돌린다(아직 배포 전이면 바로 실행).
-- '지금' 문단만 있고 brief가 빈 행은 brief NOT NULL을 되살릴 수 없으므로 먼저 지운다(그 행은 AI가 다시 만들 수 있는 글이다 — 주요 인물 '요즘' 한 문장은 없음).
-- 지울 개수 확인(되돌리기 전, 숫자만): select count(*) from public.app_org_key_people_briefs where brief is null;
-- 새 칸(문단 글·근거·지문·횟수)은 칸과 함께 사라진다. brief가 있는 행의 brief·detail·people_ids는 그대로.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261215230000' and name = 'org_now_columns') <> 1 then
    raise exception 'ORG_NOW_COLUMNS_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

delete from public.app_org_key_people_briefs where brief is null;
revoke insert (now_text, now_parts, now_evidence, now_key, now_at, now_day, now_count)
  on table public.app_org_key_people_briefs from authenticated;
revoke update (now_text, now_parts, now_evidence, now_key, now_at, now_day, now_count)
  on table public.app_org_key_people_briefs from authenticated;
alter table public.app_org_key_people_briefs drop constraint app_org_key_people_briefs_now_content_check;
alter table public.app_org_key_people_briefs drop constraint app_org_key_people_briefs_now_made_check;
alter table public.app_org_key_people_briefs drop constraint app_org_key_people_briefs_now_count_check;
alter table public.app_org_key_people_briefs drop constraint app_org_key_people_briefs_now_key_check;
alter table public.app_org_key_people_briefs drop constraint app_org_key_people_briefs_now_evidence_check;
alter table public.app_org_key_people_briefs drop constraint app_org_key_people_briefs_now_parts_check;
alter table public.app_org_key_people_briefs drop constraint app_org_key_people_briefs_now_text_check;
alter table public.app_org_key_people_briefs
  drop column now_text,
  drop column now_parts,
  drop column now_evidence,
  drop column now_key,
  drop column now_at,
  drop column now_day,
  drop column now_count;
alter table public.app_org_key_people_briefs alter column brief set not null;
delete from supabase_migrations.schema_migrations where version = '20261215230000' and name = 'org_now_columns';
commit;
