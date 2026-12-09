begin;
-- HLS1(요청 3946번, 사용자 2026-12-09): 읽을 거리 글 아래 AI '요약' 칸·'시사점' 칸에서도 본문처럼 형광펜을 칠하고 메모를 단다.
-- 바꾸는 것: 기존 밑줄 표 app_news_highlights에 칸 하나(source_part)만 더한다(새 표·함수·트리거·정책 바꾸기 없음).
--  source_part : 비움 = 글 본문(지금까지의 모든 줄 그대로), 'summary' = 요약 칸, 'implications' = 시사점 칸.
--   위치(고른 글·앞뒤 글)는 그 칸 글자 기준이라, 칸 구분이 없으면 같은 글자가 본문과 요약에 함께 있을 때 두 곳에 칠해지고
--   본문을 고칠 때 요약 칸 형광펜이 '본문에서 사라진 줄'로 잘못 지워진다. 그래서 줄마다 어느 칸인지 남긴다.
-- 기존 행: 한 줄도 바꾸지 않는다(비움 = 본문).
-- 권한: owner만(기존 정책 news_highlights_owner_all 그대로). 새 칸 넣기(source_part)만 authenticated에 칸 권한으로 더한다 — 고치기 권한은 주지 않는다(칠한 칸은 바뀌지 않음).
--   anon·PUBLIC·service_role 권한 없음. 공유(COLLAB) 함수는 이 표를 읽지 않는다.
-- 적용 경로: 기존 표의 새 칸에만 칸 권한을 주므로 승인형 DB workflow 확장 규칙(기존 표의 새 칸 권한)이 받는다.
--   짝: docs/20261209230000_news_highlights_part.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261209230000')
     or not exists (select 1 from supabase_migrations.schema_migrations where version = '20261125113000' and name = 'news_highlights_marks')
     or to_regclass('public.app_news_highlights') is null
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_news_highlights')
         and attname = 'source_part' and not attisdropped)
     or exists (select 1 from pg_constraint where connamespace = 'public'::regnamespace and conname = 'app_news_highlights_part_check')
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_news_highlights')) <> 1
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_news_highlights')
         and polname = 'news_highlights_owner_all') <> 1
     or (select count(*) from pg_class where oid = to_regclass('public.app_news_highlights') and relrowsecurity) <> 1 then
    raise exception 'NEWS_HIGHLIGHTS_PART_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_news_highlights add column source_part text;
alter table public.app_news_highlights add constraint app_news_highlights_part_check check (
  source_part is null or source_part in ('summary', 'implications'));

grant insert (source_part) on table public.app_news_highlights to authenticated;

-- 사후 확인: RLS 켜짐, 정책 1개(authenticated만), anon·PUBLIC·service_role 권한 없음, 작업공간·출처·글·칸 고치기 권한 없음, 트리거 없음. 다르면 전체 취소.
do $$
declare t regclass := 'public.app_news_highlights'::regclass;
begin
  if not (select relrowsecurity from pg_class where oid = t)
     or exists (select 1 from pg_class where oid = t and relacl::text ~ '(^|[{,])(anon|service_role)?=')
     or exists (select 1 from pg_attribute where attrelid = t and attacl::text ~ '(^|[{,])(anon|service_role)?=')
     or has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('service_role', t, 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('authenticated', t, 'insert,update,truncate,references,trigger')
     or not has_table_privilege('authenticated', t, 'select,delete')
     or has_column_privilege('authenticated', t, 'workspace_id', 'update')
     or has_column_privilege('authenticated', t, 'source_id', 'update')
     or has_column_privilege('authenticated', t, 'quote', 'update')
     or has_column_privilege('authenticated', t, 'source_part', 'update')
     or has_column_privilege('authenticated', t, 'id', 'insert')
     or not has_column_privilege('authenticated', t, 'source_part', 'insert')
     or (select count(*) from pg_policy where polrelid = t) <> 1
     or (select count(*) from pg_policy where polrelid = t and polname = 'news_highlights_owner_all'
         and polroles = array['authenticated'::regrole]::oid[] and polcmd = '*') <> 1
     or (select count(*) from pg_trigger where tgrelid = t and not tgisinternal) <> 0 then
    raise exception 'NEWS_HIGHLIGHTS_PART_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261209230000', 'news_highlights_part', array['HLS1: app_news_highlights source_part column (summary, implications; empty = body) with insert column grant; no policy, function or row changes']);
commit;
