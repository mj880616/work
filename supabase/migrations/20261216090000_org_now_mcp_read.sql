begin;
-- ORGNOW ⑤(요청 #4511 ⑤, 설계 docs/design/org-now-summary.md 2-6절, 사용자 결정 docs/design/approved/org-now.md Q5):
-- Claude 연결 읽기 도구 org_status가 조직의 '지금' 문단(app_org_key_people_briefs.now_text, 20261215230000이 만든 칸)을 먼저 읽게 한다.
--
-- 무엇: public.app_mcp_org_status(text) 하나를 같은 이름·같은 서명·SECURITY INVOKER·search_path ''·같은 실행권(authenticated만)으로 다시 만든다.
--   바뀌는 곳은 조직 줄의 'summary' 하나뿐이다. 고르는 규칙(drive-summary core.mjs orgSummaryOf와 같은 규칙):
--     1) '지금' 문단이 있고 만든 지 30일 안쪽이면 그 문단(600자까지)
--     2) 아니면 옛 '최근 1달 요약'(recent_month_summary, 지금처럼 300자까지)
--     3) 옛 요약도 비면 30일 넘은 '지금' 문단(만든 날짜를 함께 줌) — 둘 다 없으면 null(지금과 같음)
--   조직 줄에 두 칸을 더한다: summary_from('now'·'old'·null), summary_at('지금' 문단을 만든 날, KST — 옛 요약이면 null).
--   그 밖의 칸(이름·활동·쟁의 단계)과 한 조직일 때 28일 기록 요지, 문지기·상한·기록 1행은 그대로다.
-- 보안: '지금' 문단은 내 작업공간(문지기가 열쇠로 정한 v_ws) 조직의 행만 붙인다(b.workspace_id = v_ws, 표 owner RLS 그대로).
--   공유로 본 남의 조직은 이 함수가 원래 읽지 않는다(v_ws 조직만) — 남의 '지금' 문단은 나가지 않는다.
--   표·칸·정책·권한·다른 함수·자료는 바꾸지 않는다. anon·PUBLIC·service_role 실행권 없음 그대로.
-- 안전: 지금 운영 함수 원문 해시가 저장소 원문(20261120090000)과 다르면 멈춘다(그사이 다른 손이 고쳤으면 덮지 않음).
-- 짝: docs/20261216090000_org_now_mcp_read.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261216090000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261120090000' and name = 'mcp_claude_read') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261215230000' and name = 'org_now_columns') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_org_status(text)')
           and not prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = 'dee11895cbcc2bc12a0e01aace732059') <> 1
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_org_key_people_briefs') and not attisdropped
           and attname in ('now_text', 'now_at', 'workspace_id', 'organization_id')) <> 4 then
    raise exception 'ORG_NOW_MCP_READ_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

create or replace function public.app_mcp_org_status(p_organization text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_q text := private.app_mcp_arg(p_organization, 50);
  v_ws uuid;
  v_ids uuid[];
  v_records jsonb;
  v_updates jsonb := '[]'::jsonb;
  v_since timestamptz := (((pg_catalog.now() at time zone 'Asia/Seoul')::date - 27)::timestamp) at time zone 'Asia/Seoul';
  v_fresh timestamptz := pg_catalog.now() - interval '30 days';
begin
  v_ws := private.app_mcp_gate('web2_org_status');
  if v_q is null then
    select pg_catalog.array_agg(o.id order by o.name) into v_ids
      from public.app_suborganizations o
     where o.workspace_id = v_ws and o.deleted_at is null and o.active is not false
       and exists (select 1 from public.app_suborganization_assignees a
                    where a.organization_id = o.id and a.user_id = (select auth.uid()));
    if v_ids is null then
      select pg_catalog.array_agg(o.id order by o.name) into v_ids
        from public.app_suborganizations o
       where o.workspace_id = v_ws and o.deleted_at is null and o.active is not false;
    end if;
  else
    select pg_catalog.array_agg(o.id order by o.name) into v_ids
      from public.app_suborganizations o
     where o.workspace_id = v_ws and o.deleted_at is null
       and (o.id::text = pg_catalog.lower(v_q) or pg_catalog.lower(o.name) = pg_catalog.lower(v_q)
            or exists (select 1 from pg_catalog.unnest(coalesce(o.aliases, '{}'::text[])) x where pg_catalog.lower(x) = pg_catalog.lower(v_q)));
    if v_ids is null then
      select pg_catalog.array_agg(k.id order by k.name) into v_ids
        from (select o.id, o.name from public.app_suborganizations o
               where o.workspace_id = v_ws and o.deleted_at is null
                 and pg_catalog.strpos(pg_catalog.lower(o.name), pg_catalog.lower(v_q)) > 0
               order by o.name limit 6) k;
    end if;
  end if;
  v_ids := coalesce(v_ids[1:50], '{}'::uuid[]);

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'type', 'organization', 'id', o.id, 'name', private.app_mcp_clip(o.name, 100), 'active', o.active is not false,
      'summary', case s.src when 'now' then private.app_mcp_clip(b.now_text, 600) when 'old' then private.app_mcp_clip(o.recent_month_summary, 300) end,
      'summary_from', s.src,
      'summary_at', case when s.src = 'now' then (b.now_at at time zone 'Asia/Seoul')::date end,
      'dispute_stage', (select pg_catalog.jsonb_build_object('name', private.app_mcp_clip(d.stage_name, 20), 'date', d.stage_date)
                          from public.app_suborganization_dispute_stages d
                         where d.organization_id = o.id
                         order by d.stage_date desc, d.created_at desc limit 1))
      order by o.name), '[]'::jsonb) into v_records
    from public.app_suborganizations o
    left join public.app_org_key_people_briefs b on b.organization_id = o.id and b.workspace_id = v_ws
    cross join lateral (select case
        when private.app_mcp_clip(b.now_text, 600) is not null and b.now_at >= v_fresh then 'now'
        when private.app_mcp_clip(o.recent_month_summary, 300) is not null then 'old'
        when private.app_mcp_clip(b.now_text, 600) is not null then 'now'
      end as src) s
   where o.id = any (v_ids) and o.workspace_id = v_ws;

  if v_q is not null and pg_catalog.cardinality(v_ids) = 1 then
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'type', 'org_update', 'id', k.id, 'organization', private.app_mcp_clip(k.name, 100),
        'date', (k.occurred_at at time zone 'Asia/Seoul')::date, 'text', private.app_mcp_clip(k.raw_text, 300))
        order by k.occurred_at desc), '[]'::jsonb) into v_updates
      from (select u.id, u.occurred_at, u.raw_text, o.name
              from public.app_suborganization_updates u
              join public.app_suborganizations o on o.id = u.organization_id and o.workspace_id = v_ws and o.deleted_at is null
             where u.organization_id = v_ids[1] and u.occurred_at >= v_since
             order by u.occurred_at desc limit 20) k;
  end if;
  v_records := v_records || v_updates;
  perform private.app_mcp_gate_done('web2_org_status', pg_catalog.jsonb_array_length(v_records), 0);
  return pg_catalog.jsonb_build_object('records', v_records, 'truncated', false, 'withheld', pg_catalog.jsonb_build_object());
end
$$;
revoke all on function public.app_mcp_org_status(text) from public, anon, service_role;
grant execute on function public.app_mcp_org_status(text) to authenticated;

-- 사후 확인: 새 원문, INVOKER·search_path, authenticated만 실행. 다르면 전체 취소.
do $$
begin
  if (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_org_status(text)')
        and not prosecdef and proconfig = array['search_path=""'] and md5(prosrc) = 'af822d7d4a1230bdc48d8736a125b928'
        and has_function_privilege('authenticated', oid, 'execute')
        and not has_function_privilege('anon', oid, 'execute')
        and not has_function_privilege('service_role', oid, 'execute')) <> 1 then
    raise exception 'ORG_NOW_MCP_READ_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261216090000', 'org_now_mcp_read', array['ORGNOW 5: public.app_mcp_org_status(text) recreated with the same name, signature, SECURITY INVOKER, empty search_path and authenticated-only execute; the organization summary now prefers the caller workspace org now paragraph (app_org_key_people_briefs.now_text) made within 30 days, else the old recent_month_summary, else an older now paragraph, and adds summary_from and summary_at; gate, limits, logs and other fields unchanged; no table, column, policy, grant or other function change']);
commit;
