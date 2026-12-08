begin;
-- V88-N2 READ-새카테고리수집(소급 선행): 주제 묶음 매체 글 35일 보관. 사용자 요청 "읽을 거리 새 카테고리(취미·축구·AI·역사) 글을 지난 1개월 소급 수집".
-- 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"으로만 한다(이 브랜치는 적용 직전 정지). 적용한 뒤에야 news-feed ?action=backfill을 돌린다.
--
-- 무엇: public.app_news_prune(timestamptz, integer)를 같은 서명으로 다시 만든다(create or replace). 바뀌는 것은 딱 하나 —
--  공용 기사(app_news_articles)가 주제 묶음 매체(source_key가 아래 56곳 중 하나)의 글이면 받은 지(created_at) 35일까지 두고, 그 밖의 매체는 지금처럼 72시간.
--  남길 규칙(별표·읽을 거리 줄·직접 넣은 기사·손으로 고친 기사·노트 메모·밑줄·옛 별표)은 한 글자도 안 바꿨다(그 글은 매체와 상관없이 계속 남음). 옛 표(app_news_items)·사회운동 글 규칙도 그대로.
--  주제 묶음 목록은 카탈로그(_shared/news-catalog.ts)에서 region이 life·culture·history·football·tech인 매체 키를 그대로 옮긴 고정 글자다.
--  카탈로그의 주제 매체가 바뀌면 이 목록도 바꿔야 하므로 다음 migration이 이 함수를 다시 만들어야 한다(시험 tests/news-topic-retention.test.mjs가 카탈로그와 이 목록이 다르면 실패해 알려 줌).
--  매체 표(app_outside_sources)에는 묶음 칸이 없고(켬·끔·읽은 시각만), 기사 줄에도 없어서 DB에서 읽을 구분 칸이 없다 → 고정 목록.
-- 적용 순간에는 한 줄도 지우지 않는다(최상위 UPDATE·DELETE 없음). 다음 매일 정리(새벽 2시 43분)부터 새 규칙.
-- 권한: 서명·DEFINER·search_path ''·service_role만 실행 — 지금과 똑같이 다시 부여(PUBLIC·anon·authenticated 회수). 표·칸·검사·정책·표 권한·트리거 변경 없음.
-- 되돌리기: 짝 rollback(SQL Editor 전용) — 함수를 20261122230000 판으로 되돌리고 기록 1행 지움. 되돌리면 35일 보관 글도 다음 정리에서 72시간 기준으로 지워진다.
-- 짝: docs/20261207120000_news_topic_retention.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261207120000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261122230000' and name = 'reading_one_store') <> 1
     or to_regclass('public.app_news_articles') is null or to_regclass('public.app_news_items') is null
     or not exists (select 1 from pg_attribute where attrelid = 'public.app_news_articles'::regclass and attname = 'source_key' and not attisdropped)
     -- 지금 지우기 함수는 저장소 20261122230000 판이어야 한다. 다르면 멈춘다.
     or not exists (select 1 from pg_proc where oid = to_regprocedure('public.app_news_prune(timestamptz,integer)')
         and prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = 'e8f32b5ecdd8933ca542d1a6ea8b510c') then
    raise exception 'NEWS_TOPIC_RETENTION_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

create or replace function public.app_news_prune(p_now timestamptz, p_limit integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $prune$
declare
  v_cut timestamptz := coalesce(p_now, pg_catalog.now()) - interval '72 hours';
  -- 주제 묶음 매체(카탈로그 region life·culture·history·football·tech 56곳, supabase/functions/_shared/news-catalog.ts)의 공용 기사만 35일.
  v_cut_topic timestamptz := coalesce(p_now, pg_catalog.now()) - interval '35 days';
  v_topic text[] := array[
    'news-simonwillison', 'news-lucumr', 'news-mitchellh', 'news-addyosmani', 'news-harperreed', 'news-martinfowler', 'news-latentspace',
    'news-steipete', 'news-geeknews', 'news-arseblog', 'news-arseblognews', 'news-spielverlagerung', 'news-mastermind', 'news-analyticsfc',
    'news-gqkorea', 'news-putthison', 'news-permanentstyle', 'news-heddels', 'news-ivystyle', 'news-dieworkwear', 'news-dezeen-interiors',
    'news-designmilk', 'news-guardian-gardens', 'news-guardian-food', 'news-bonappetit', 'news-saveur', 'news-parisreview', 'news-lithub',
    'news-electricliterature', 'news-wwb', 'news-guardian-books', 'news-guardian-film', 'news-guardian-music', 'news-pitchfork', 'news-quietus',
    'news-bandcampdaily', 'news-mubi', 'news-letterboxd', 'news-filmcomment', 'news-khan-culture', 'news-idology', 'news-smithsonian-history',
    'news-publicdomainreview', 'news-jstordaily', 'news-medievalists', 'news-ageofrevolutions', 'news-historyextra', 'news-chinaheritage',
    'news-historyworkshop', 'news-sslh', 'news-madeinchina', 'news-monthlyreview', 'news-historicalmaterialism', 'news-oneusefulthing',
    'news-registerspill', 'news-guardian-football'
  ];
  v_limit integer := least(greatest(coalesce(p_limit, 500), 1), 5000);
  v_a integer;
  v_i integer;
begin
  with kept_ids as (
    select pg_catalog.lower(n.metadata ->> 'news_item_id') as id
      from public.app_notes n where n.metadata ->> 'news_item_id' is not null
    union
    select h.source_id::text from public.app_news_highlights h where h.source_type = 'news'
  ), kept as (
    select a.url_key from public.app_news_articles a
     where a.origin = 'user' or a.manual_at is not null or a.id::text in (select k.id from kept_ids k)
    union
    select a.url_key from public.app_reading_items r join public.app_news_articles a on a.id = r.news_article_id
    union
    select a.url_key from public.app_news_articles a where a.url in (select r.url from public.app_reading_items r)
    union
    select a.url_key from public.app_news_id_map mp join public.app_news_articles a on a.id = mp.article_id
     where mp.old_id::text in (select k.id from kept_ids k)
    union
    select i.url_key from public.app_news_items i where i.starred_at is not null or i.id::text in (select k.id from kept_ids k)
  ), doomed as (
    select a.id from public.app_news_articles a
     where a.created_at < case when a.source_key = any (v_topic) then v_cut_topic else v_cut end
       and not exists (select 1 from kept k where k.url_key = a.url_key)
     order by a.created_at
     limit v_limit
  )
  delete from public.app_news_articles a using doomed d where a.id = d.id;
  get diagnostics v_a = row_count;

  with kept_ids as (
    select pg_catalog.lower(n.metadata ->> 'news_item_id') as id
      from public.app_notes n where n.metadata ->> 'news_item_id' is not null
    union
    select h.source_id::text from public.app_news_highlights h where h.source_type = 'news'
  ), kept as (
    select a.url_key from public.app_news_articles a
     where a.origin = 'user' or a.manual_at is not null or a.id::text in (select k.id from kept_ids k)
    union
    select a.url_key from public.app_reading_items r join public.app_news_articles a on a.id = r.news_article_id
    union
    select a.url_key from public.app_news_articles a where a.url in (select r.url from public.app_reading_items r)
    union
    select a.url_key from public.app_news_id_map mp join public.app_news_articles a on a.id = mp.article_id
     where mp.old_id::text in (select k.id from kept_ids k)
    union
    select i.url_key from public.app_news_items i where i.starred_at is not null or i.id::text in (select k.id from kept_ids k)
  ), doomed as (
    select i.id from public.app_news_items i
     where i.created_at < v_cut
       and not exists (select 1 from kept k where k.url_key = i.url_key)
     order by i.created_at
     limit v_limit
  )
  delete from public.app_news_items i using doomed d where i.id = d.id;
  get diagnostics v_i = row_count;
  return v_a + v_i;
end
$prune$;
revoke all on function public.app_news_prune(timestamptz, integer) from public;
revoke all on function public.app_news_prune(timestamptz, integer) from anon;
revoke all on function public.app_news_prune(timestamptz, integer) from authenticated;
revoke all on function public.app_news_prune(timestamptz, integer) from service_role;
grant execute on function public.app_news_prune(timestamptz, integer) to service_role;

revoke all on function public.app_news_prune(timestamptz, integer) from public;
revoke all on function public.app_news_prune(timestamptz, integer) from anon;
revoke all on function public.app_news_prune(timestamptz, integer) from authenticated;
revoke all on function public.app_news_prune(timestamptz, integer) from service_role;
grant execute on function public.app_news_prune(timestamptz, integer) to service_role;

-- 사후 확인: DEFINER·search_path ''·service_role만 실행·주제 규칙이 들어감. 다르면 전체 취소.
do $$
declare f regprocedure := 'public.app_news_prune(timestamptz,integer)'::regprocedure;
begin
  if not (select prosecdef from pg_proc where oid = f)
     or (select proconfig from pg_proc where oid = f) is distinct from array['search_path=""']
     or not has_function_privilege('service_role', f, 'execute')
     or has_function_privilege('authenticated', f, 'execute')
     or has_function_privilege('anon', f, 'execute')
     or exists (select 1 from pg_proc where oid = f and proacl::text ~ '(^|[{,])(anon|authenticated)?=')
     or (select prosrc from pg_proc where oid = f) not like '%v_cut_topic%' then
    raise exception 'NEWS_TOPIC_RETENTION_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261207120000', 'news_topic_retention', array['V88-N2 news topic retention: recreate public.app_news_prune(timestamptz,integer) with the same signature, SECURITY DEFINER, empty search_path and service_role-only execute; shared news articles whose source_key is one of the 56 topic catalog sources (life, culture, history, football, tech) are kept 35 days from created_at, every other source stays 72 hours; keep rules and the old table unchanged; no row changed at apply time; no table, column, policy, grant or trigger change']);
commit;
