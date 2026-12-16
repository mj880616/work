begin;
-- 20261216090000_org_now_mcp_read의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 함수 원문 되돌리기라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: public.app_mcp_org_status(text)를 앞 원문(20261120090000_mcp_claude_read) 그대로 다시 만들고 기록 1행을 지운다.
-- 같은 서명이라 실행권(authenticated만)은 그대로다. '지금' 문단 자료(app_org_key_people_briefs)는 건드리지 않는다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261216090000' and name = 'org_now_mcp_read') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_mcp_org_status(text)') and md5(prosrc) = 'af822d7d4a1230bdc48d8736a125b928') <> 1 then
    raise exception 'ORG_NOW_MCP_READ_ROLLBACK_BLOCKED: function or record differs';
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
      'summary', private.app_mcp_clip(o.recent_month_summary, 300),
      'dispute_stage', (select pg_catalog.jsonb_build_object('name', private.app_mcp_clip(d.stage_name, 20), 'date', d.stage_date)
                          from public.app_suborganization_dispute_stages d
                         where d.organization_id = o.id
                         order by d.stage_date desc, d.created_at desc limit 1))
      order by o.name), '[]'::jsonb) into v_records
    from public.app_suborganizations o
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

delete from supabase_migrations.schema_migrations where version = '20261216090000' and name = 'org_now_mcp_read';
commit;
