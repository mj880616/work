begin;
-- OLDDATA(요청 #3646 ②, 사용자 결정 12/13 '옛 Web1 표 = 지움'): 더 이상 쓰지 않는 옛 Web1 표 2개를 백업한 뒤 지운다.
--   public.main_project_archive_state (Web1 첫 페이지·옛 게시판 '지나간 업무' 구분)
--   public.main_upcoming_events       (옛 Web1 일정)
-- 둘 다 저장소 migration 밖에서 만든 표다. 부르는 곳 0: 앱(app/)·Edge 함수·Worker·scripts·workflow·폰 앱에 이름이 없고(저장소 전수 grep),
--   적용 전 확인이 운영에서 다시 본다(아래 DO: 다른 표의 외래 키·뷰·다른 표 정책·함수 본문·cron 명령·상속·발행 — 하나라도 있으면 멈춤).
--   표 자신의 정책·트리거·색인은 의존 대상이 아니다(표와 함께 지워짐).
-- 순서: ① 적용 전 확인(멈춤 조건) → ② 백업 사본 ops_backup."<버전>_<표>_1" (열·not null·제약·색인·값 그대로 + 표 설명에 정책·권한·기본값·줄 수 JSON)
--       → ③ 사본 줄 수 = 원본 줄 수 확인 → ④ drop table(CASCADE 없음) → ⑤ 기록 1행.
-- ★ 되돌릴 수 없는 부분 ★ 백업 사본은 'ops_backup' 14일 규칙(docs/design/db-retention.md 3절)에 따라 14일 뒤 지워진다. 그 뒤에는 되살릴 수 없다.
--   되살리기는 짝 rollback(사본에서 표·값·정책·권한을 다시 만든다. 자동 번호는 identity로 대신한다).
-- 안 하는 것: app_public_post 함수·권한(Web2 표를 읽는 함수 — 따로 결정), 다른 표·정책·함수·권한 변경, rtw 객체, 확장.
-- ★ SQL Editor(폰 경로 C) 전용 ★ drop table·동적 실행이 있어 승인형 DB workflow가 거절한다(docs/ops-db-workflow.md 차단 목록).
-- 사용법: precheck 캡처 → 새 쿼리 창(+)에 begin;~commit; 붙여 넣기 → 첫 줄·마지막 줄(commit;)·대상 프로젝트 확인 → 실행 → postcheck 캡처.
-- 무료 한도 초과로 읽기 전용이면 같은 창 맨 위에 set session characteristics as transaction read write; 한 줄을 더한다.
-- 짝: docs/20261213130100_olddata_drop_web1_tables.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
declare
  t text;
  v_oid oid;
  v_blockers integer;
  v_cron bigint;
  v_rows bigint;
  v_found integer := 0;
  v_meta jsonb;
  v_backup text;
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261213130100') then
    raise exception 'OLDDATA_WEB1_PREREQUISITE_CHANGED: already recorded; stop';
  end if;
  if pg_catalog.to_regnamespace('ops_backup') is null then
    create schema ops_backup;
    revoke all on schema ops_backup from public, anon, authenticated;
  end if;

  foreach t in array array['main_project_archive_state', 'main_upcoming_events'] loop
    v_oid := pg_catalog.to_regclass(pg_catalog.format('public.%I', t));
    if v_oid is null then
      continue; -- 이미 없으면 건너뜀(그 표는 지울 것이 없음)
    end if;
    v_found := v_found + 1;
    v_backup := '20261213130100_' || t || '_1';

    -- ① 부르는 곳 0 (표 자신의 정책·트리거·색인·자동 번호는 세지 않는다)
    select
        (select count(*) from pg_catalog.pg_constraint k where k.confrelid = v_oid)
      + (select count(*) from pg_catalog.pg_depend d join pg_catalog.pg_rewrite r on r.oid = d.objid
          where d.classid = 'pg_catalog.pg_rewrite'::regclass and d.refobjid = v_oid and r.ev_class <> v_oid)
      + (select count(*) from pg_catalog.pg_depend d join pg_catalog.pg_policy p on p.oid = d.objid
          where d.classid = 'pg_catalog.pg_policy'::regclass and d.refobjid = v_oid and p.polrelid <> v_oid)
      + (select count(*) from pg_catalog.pg_proc f join pg_catalog.pg_namespace n on n.oid = f.pronamespace
          where n.nspname !~ '^(pg_|information_schema$)' and f.prokind in ('f', 'p') and f.prosrc like '%' || t || '%')
      + (select count(*) from pg_catalog.pg_inherits i where i.inhparent = v_oid or i.inhrelid = v_oid)
      + (select count(*) from pg_catalog.pg_publication_rel pr where pr.prrelid = v_oid)
      + (select count(*) from pg_catalog.pg_trigger g where g.tgrelid = v_oid and not g.tgisinternal)
      into v_blockers;
    if pg_catalog.to_regclass('cron.job') is not null then
      execute pg_catalog.format('select count(*) from cron.job j where j.command like %L', '%' || t || '%') into v_cron;
      v_blockers := v_blockers + v_cron;
    end if;
    if v_blockers <> 0 then
      raise exception 'OLDDATA_WEB1_DEPENDENTS_FOUND: % has % dependent object(s); stop', t, v_blockers;
    end if;
    if pg_catalog.to_regclass(pg_catalog.format('ops_backup.%I', v_backup)) is not null then
      raise exception 'OLDDATA_WEB1_BACKUP_EXISTS: ops_backup.% already exists; stop', v_backup;
    end if;

    -- ② 백업 사본
    execute pg_catalog.format('select count(*) from public.%I', t) into v_rows;
    execute pg_catalog.format('create table ops_backup.%I (like public.%I including constraints including indexes including identity including generated including comments)', v_backup, t);
    execute pg_catalog.format('insert into ops_backup.%I select * from public.%I', v_backup, t);
    execute pg_catalog.format('revoke all on table ops_backup.%I from public, anon, authenticated, service_role', v_backup);

    select pg_catalog.jsonb_build_object(
      'source', pg_catalog.format('public.%I', t),
      'rows', v_rows,
      'rls', c.relrowsecurity,
      'defaults', coalesce((select pg_catalog.jsonb_object_agg(a.attname, pg_catalog.pg_get_expr(ad.adbin, ad.adrelid))
                              from pg_catalog.pg_attrdef ad join pg_catalog.pg_attribute a on a.attrelid = ad.adrelid and a.attnum = ad.adnum
                             where ad.adrelid = c.oid and not a.attisdropped), '{}'::jsonb),
      'policies', coalesce((select pg_catalog.jsonb_agg(pg_catalog.format('create policy %I on public.%I as %s for %s to %s%s%s',
                              p.polname, t, case when p.polpermissive then 'permissive' else 'restrictive' end,
                              case p.polcmd when 'r' then 'select' when 'a' then 'insert' when 'w' then 'update' when 'd' then 'delete' else 'all' end,
                              case when p.polroles = '{0}'::oid[] then 'public'
                                   else (select pg_catalog.string_agg(pg_catalog.quote_ident(ro.rolname), ', ' order by ro.rolname) from pg_catalog.pg_roles ro where ro.oid = any (p.polroles)) end,
                              case when p.polqual is not null then ' using (' || pg_catalog.pg_get_expr(p.polqual, p.polrelid) || ')' else '' end,
                              case when p.polwithcheck is not null then ' with check (' || pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) || ')' else '' end)
                              order by p.polname) from pg_catalog.pg_policy p where p.polrelid = c.oid), '[]'::jsonb),
      'grants', coalesce((select pg_catalog.jsonb_agg(pg_catalog.format('grant %s on table public.%I to %s', x.privilege_type, t,
                              case when x.grantee = 0 then 'public' else pg_catalog.quote_ident(ro.rolname) end) order by x.grantee, x.privilege_type)
                            from pg_catalog.aclexplode(c.relacl) x left join pg_catalog.pg_roles ro on ro.oid = x.grantee
                           where x.grantee <> c.relowner), '[]'::jsonb))
      into v_meta
      from pg_catalog.pg_class c where c.oid = v_oid;
    execute pg_catalog.format('comment on table ops_backup.%I is %L', v_backup, v_meta::text);

    -- ③ 사본 줄 수 확인
    execute pg_catalog.format('select count(*) from ops_backup.%I', v_backup) into v_rows;
    if v_rows <> (v_meta ->> 'rows')::bigint then
      raise exception 'OLDDATA_WEB1_BACKUP_COUNT_MISMATCH: %; stop', t;
    end if;

    -- ④ 지움 (CASCADE 없음: 의존 객체가 남아 있으면 여기서 실패해 전체 취소)
    execute pg_catalog.format('drop table public.%I', t);
  end loop;

  if v_found = 0 then
    raise exception 'OLDDATA_WEB1_PREREQUISITE_CHANGED: neither table exists; nothing to do; stop';
  end if;
  if pg_catalog.to_regclass('public.main_project_archive_state') is not null or pg_catalog.to_regclass('public.main_upcoming_events') is not null then
    raise exception 'OLDDATA_WEB1_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261213130100', 'olddata_drop_web1_tables', array['OLDDATA #3646: back up (ops_backup, structure+rows+policies+grants in table comment) then drop retired Web1 tables public.main_project_archive_state and public.main_upcoming_events (no dependents, no CASCADE); no other table, policy, privilege, function or job change']);
commit;
