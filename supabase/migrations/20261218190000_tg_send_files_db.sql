begin;
-- TGSEND2-FILE DB(요청 #4636, 설계 docs/design/tg-send-2.md 5·8.1절 PR6b의 DB): 1:1 보내기 초안에 파일·사진을 붙일 수 있게 첨부 칸(files)을 연다.
-- 왜 필요한가: 20261217140000은 files 칸을 만들되 '늘 빈 목록'으로 잠갔고, 글이 빈 초안·첨부가 든 확인 해시·하루 통 수를 아직 모른다.
-- 무엇:
--  ① 새 도움 함수 넷(모양 검사·확인 전인지·한 사람에게 가는 통 수·크기 글자). ② 표 검사 둘(글·초안)을 첨부에 맞게.
--  ③ 초안: private.app_tg_send_prepare_files(첨부 개수를 받음, 앞 본문 그대로 + 개수). 앞 이름 app_tg_send_prepare_core는 0개로 부르는 껍데기.
--     Claude 쪽 입력은 개수(file_count)만 — 파일 이름·크기·md5는 받지 않는다(Edge가 본인 드라이브에서 읽어 서버 키로만 채움).
--  ④ 서버 키 전용 app_tg_send_files_put: 열린 초안의 첨부를 한 번만 채우고 내용 해시를 다시 계산(해시 함수는 이미 files를 넣고 있음), 중복 확인, 남은 사본 id.
--  ⑤ 확인(app_tg_send_confirm_core): 첨부가 안 채워진 초안 거절, 하루 50통을 실제 가는 통 수로. 미리 보기 글·일 잡기·보낸 기록 목록에 첨부.
-- 그대로: 초안 10분·한 번만·해시 세 개·확인 등급, 정책·표 권한, 위임 열쇠·주인 검사, 단체방 규칙, 크기 사용 한도 없음(D-S5 — 기술 최대 크기는 Edge).
-- 안 하는 것: anon·PUBLIC 권한, RLS·정책 바꿈, 새 표, cron, rtw_*. 파일 내용은 DB에 두지 않는다.
-- 안전: 바꾸는 함수 원문 해시가 저장소 원문과 다르면 멈춘다.
-- 짝: docs/20261218190000_tg_send_files_db.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261218190000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261217140000' and name = 'tg_send_2_db') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_tg_send_prepare_core(uuid,text,jsonb)') and prosecdef and md5(prosrc) = '426db7e5cc7cb240d4633943e5215cb5') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_tg_send_confirm_core(uuid,uuid,text,text)') and prosecdef and md5(prosrc) = '5cf22b9f7635d87414536beea5c49e9a') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_tg_send_preview_text(uuid)') and not prosecdef and md5(prosrc) = '524faab4a2204bcbbdabba87b661b63a') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_w_tg_send_prepare(jsonb)') and not prosecdef and md5(prosrc) = '8c917aff82d096d96f89eb2ab0f5f687') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('public.app_tg_send_claim(uuid)') and prosecdef and md5(prosrc) = 'b30d1a494a6b5e042388a68da0fb2943') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_w_tg_sends_list(jsonb)') and not prosecdef and md5(prosrc) = '7cf3ae116dd96756ea55f2887dc38e99') <> 1
     or to_regprocedure('private.app_tg_files_ok(jsonb)') is not null
     or to_regprocedure('private.app_tg_files_pending(jsonb)') is not null
     or to_regprocedure('private.app_tg_send_units(text,jsonb)') is not null
     or to_regprocedure('private.app_tg_file_size(jsonb)') is not null
     or to_regprocedure('private.app_tg_send_prepare_files(uuid,text,jsonb,integer)') is not null
     or to_regprocedure('public.app_tg_send_files_put(uuid,jsonb)') is not null
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_tg_sends') and conname in ('app_tg_sends_text_check', 'app_tg_sends_draft_check')) <> 2 then
    raise exception 'TG_SEND_FILES_DB_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

-- ① 첨부 목록 모양(검사만) -------------------------------------------------------------------------------------------
-- 10개까지. 모두 '아직 확인 전'({"pending": true})이거나 모두 채워진 줄: src(drive = 내 드라이브 파일 / temp = Claude 대화에서 올려 '보낼 파일' 폴더에 둔 사본),
-- id(드라이브 파일 id), name, size(바이트), mime, md5, modified(드라이브 바뀐 시각), as(photo·file). gone = 사본을 치우라고 Edge에 알려 준 표시. 파일 내용은 저장하지 않는다.
create function private.app_tg_files_ok(p_files jsonb)
returns boolean
language sql
immutable
security invoker
set search_path = ''
as $$
  select case when p_files is null or pg_catalog.jsonb_typeof(p_files) <> 'array' then false
              when pg_catalog.jsonb_array_length(p_files) > 10 then false
              when exists (select 1 from pg_catalog.jsonb_array_elements(p_files) je(e) where pg_catalog.jsonb_typeof(e) <> 'object') then false
              when p_files @> '[{"pending": true}]'::jsonb then not exists (select 1 from pg_catalog.jsonb_array_elements(p_files) je(e) where e <> '{"pending": true}'::jsonb)
              else not exists (select 1 from pg_catalog.jsonb_array_elements(p_files) je(e)
                     where not (e ?& array['src', 'id', 'name', 'size', 'mime', 'md5', 'modified', 'as'])
                        or exists (select 1 from pg_catalog.jsonb_each(e) x(k, v)
                                    where not case k
                                      when 'src' then v in ('"drive"'::jsonb, '"temp"'::jsonb)
                                      when 'as' then v in ('"photo"'::jsonb, '"file"'::jsonb)
                                      when 'gone' then v = 'true'::jsonb
                                      when 'size' then pg_catalog.jsonb_typeof(v) = 'number' and v::text ~ '^[1-9][0-9]{0,11}$'
                                      when 'id' then pg_catalog.jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^[A-Za-z0-9_-]{1,255}$'
                                      when 'name' then pg_catalog.jsonb_typeof(v) = 'string' and pg_catalog.char_length(v #>> '{}') between 1 and 255 and (v #>> '{}') !~ '[\x01-\x1f\x7f]'
                                      when 'mime' then pg_catalog.jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^[^/[:space:]]{1,127}/[^/[:space:]]{1,127}$'
                                      when 'md5' then pg_catalog.jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^[0-9a-f]{32}$'
                                      when 'modified' then pg_catalog.jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]{8,15}Z$'
                                      else false end)) end
$$;
revoke all on function private.app_tg_files_ok(jsonb) from public, anon, service_role;
grant execute on function private.app_tg_files_ok(jsonb) to authenticated;

create function private.app_tg_files_pending(p_files jsonb)
returns boolean
language sql
immutable
security invoker
set search_path = ''
as $$
  select coalesce(p_files @> '[{"pending": true}]'::jsonb, false)
$$;
revoke all on function private.app_tg_files_pending(jsonb) from public, anon, service_role;
grant execute on function private.app_tg_files_pending(jsonb) to authenticated;

-- 한 사람에게 가는 통 수(하루 50통에 셈): 사진 묶음 1 + 파일 묶음 1 + 글이 1,024자를 넘어 따로 가면 1. 첨부가 없으면 1(지금과 같음).
create function private.app_tg_send_units(p_text text, p_files jsonb)
returns integer
language sql
immutable
security invoker
set search_path = ''
as $$
  select greatest(1, case when coalesce(p_files, '[]'::jsonb) = '[]'::jsonb then 1 else
           (case when p_files @> '[{"as": "photo"}]'::jsonb then 1 else 0 end)
         + (case when p_files @> '[{"as": "file"}]'::jsonb then 1 else 0 end)
         + (case when pg_catalog.char_length(p_text) > 1024 then 1 else 0 end) end)
$$;
revoke all on function private.app_tg_send_units(text, jsonb) from public, anon, service_role;
grant execute on function private.app_tg_send_units(text, jsonb) to authenticated;

create function private.app_tg_file_size(p_size jsonb)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select case when (p_size #>> '{}')::numeric >= 1048576 then pg_catalog.round((p_size #>> '{}')::numeric / 1048576, 1)::text || ' MB'
              else pg_catalog.ceil((p_size #>> '{}')::numeric / 1024)::text || ' KB' end
$$;
revoke all on function private.app_tg_file_size(jsonb) from public, anon, service_role;
grant execute on function private.app_tg_file_size(jsonb) to authenticated;

-- ② 보낸 일: 첨부 칸을 연다. 글은 첨부가 있을 때만 비울 수 있고, 확인 전 첨부('pending')는 줄 서거나 보낸 상태로 갈 수 없다(표가 지킴).
alter table public.app_tg_sends drop constraint app_tg_sends_text_check;
alter table public.app_tg_sends add constraint app_tg_sends_text_check check (char_length(text) <= 4096 and (char_length(text) >= 1 or files <> '[]'::jsonb));
alter table public.app_tg_sends drop constraint app_tg_sends_draft_check;
alter table public.app_tg_sends add constraint app_tg_sends_draft_check check (
  (content_hash is null or content_hash ~ '^[0-9a-f]{64}$')
  and (confirm_level is null or confirm_level in ('normal', 'strict'))
  and (confirm_via is null or confirm_via in ('chat', 'app'))
  and (status <> 'draft' or (drafted_at is not null and draft_expires_at is not null and content_hash is not null and confirm_level is not null
                              and confirm_via is null and confirmed_at is null))
  and ((confirm_via is null) = (confirmed_at is null))
  and private.app_tg_files_ok(files)
  and (status not in ('queued', 'sending', 'done') or not private.app_tg_files_pending(files))
  and (preview is null or (pg_catalog.jsonb_typeof(preview) = 'object' and pg_catalog.octet_length(preview::text) <= 20000)));

-- ③ 초안 ------------------------------------------------------------------------------------------------------
-- 미리 보기 글(20261217140000 원문 + 첨부 줄).
create or replace function private.app_tg_send_preview_text(p_job uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select '텔레그램에서는 이렇게 보입니다' || pg_catalog.chr(10)
      || '받는 곳(' || (select pg_catalog.count(*) from public.app_tg_send_items i where i.job_id = s.id and i.status = 'draft') || '):' || pg_catalog.chr(10)
      || coalesce((select pg_catalog.string_agg('- ' || case when i.peer_kind = 'user' then '' else '[단체방] ' end || i.name
                     || coalesce(' · ' || (select pg_catalog.string_agg(coalesce(o.name || ' ', '') || coalesce(e ->> 'title', ''), ', ')
                                             from public.app_tg_contacts c cross join lateral pg_catalog.jsonb_array_elements(c.roles) je(e)
                                             left join public.app_suborganizations o on o.workspace_id = c.workspace_id and o.id::text = (e ->> 'org_id')
                                            where c.id = i.contact_id and (e ->> 'until') is null), '')
                     || coalesce(' · ' || (p.e ->> 'member_count') || '명', '')
                     || ' (텔레그램: ' || pg_catalog.regexp_replace(coalesce(p.e ->> 'tg_name', i.name), '[\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]', '', 'g')
                     || ' · …' || pg_catalog.right(i.tg_user_id::text, 4) || ')'
                     || case when c2.id is null then ' — 주소록에 없음' when c2.trusted_at > pg_catalog.now() then ' — 주소록 새 줄(24시간 안)' else '' end,
                     pg_catalog.chr(10) order by i.position)
                     from public.app_tg_send_items i
                     left join public.app_tg_contacts c2 on c2.id = i.contact_id and c2.workspace_id = i.workspace_id and c2.deleted_at is null
                     left join lateral (select e from pg_catalog.jsonb_array_elements(coalesce(s.preview -> 'recipients', '[]'::jsonb)) je(e)
                                         where e ->> 'item_id' = i.id::text limit 1) p on true
                    where i.job_id = s.id and i.status = 'draft'), '')
      || coalesce(pg_catalog.chr(10) || '(10분 안에 같은 글을 받은 ' || nullif((select pg_catalog.count(*) from public.app_tg_send_items i
                    where i.job_id = s.id and i.status = 'skipped' and i.reason = 'DUPLICATE'), 0) || '명은 뺍니다)', '')
      || pg_catalog.chr(10) || '────────' || pg_catalog.chr(10) || case when s.text = '' then '(글 없이 파일만)' else s.text end || pg_catalog.chr(10) || '────────' || pg_catalog.chr(10)
      || coalesce((select pg_catalog.string_agg(case when e ? 'pending' then '📎 (파일 확인 전)' else
                     case e ->> 'as' when 'photo' then '🖼 ' else '📎 ' end
                     || pg_catalog.regexp_replace(e ->> 'name', '[\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]', '', 'g')
                     || ' · ' || private.app_tg_file_size(e -> 'size') || case e ->> 'as' when 'photo' then ' (사진)' else ' (파일)' end end, pg_catalog.chr(10) order by o)
                     from pg_catalog.jsonb_array_elements(s.files) with ordinality x(e, o)) || pg_catalog.chr(10), '')
      || case s.confirm_level when 'strict' then '확인: WORK ON+ → 텔레그램 보내기 → 보낼 글 확인에서 [보내기]를 눌러야 보내집니다(대화의 "예"로는 보내지 않음).'
                              else '확인: 사용자가 "예"라고 하면 보냅니다(10분 안, 한 번만).' end
    from public.app_tg_sends s
   where s.id = p_job
$$;
revoke all on function private.app_tg_send_preview_text(uuid) from public, anon, service_role;
grant execute on function private.app_tg_send_preview_text(uuid) to authenticated;

-- 초안 만들기(20261217140000 app_tg_send_prepare_core 원문 + 첨부 개수). 첨부 줄은 pending으로만 만든다.
create function private.app_tg_send_prepare_files(p_ws uuid, p_text text, p_to jsonb, p_files integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ready text;
  v_n integer := coalesce(pg_catalog.jsonb_array_length(p_to), 0);
  v_pick jsonb;
  v_missing text;
  v_groups integer;
  v_strict boolean;
  v_hash text;
  v_new integer;
  v_today integer;
  v_gtoday integer;
  v_job uuid;
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul';
begin
  if coalesce((select auth.jwt()) ->> 'client_id', '') = '' then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  v_ready := private.app_tg_send_ready(p_ws, true);
  if v_ready <> 'ok' then
    raise exception using errcode = 'PT403', message = v_ready;
  end if;
  if p_files is null or p_files not between 0 and 10
     or p_text is null or pg_catalog.char_length(p_text) not between (case when p_files > 0 then 0 else 1 end) and 4096 or pg_catalog.jsonb_typeof(p_to) is distinct from 'array' or v_n not between 1 and 20
     or exists (select 1 from pg_catalog.jsonb_array_elements(p_to) je(e)
                 where pg_catalog.jsonb_typeof(e) <> 'object'
                    or (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(e)) <> 1
                    or not (   (e ? 'contact_id' and pg_catalog.jsonb_typeof(e -> 'contact_id') = 'string'
                                and (e ->> 'contact_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
                            or (e ? 'candidate_user_id' and pg_catalog.jsonb_typeof(e -> 'candidate_user_id') = 'string'
                                and (e ->> 'candidate_user_id') ~ '^[1-9][0-9]{0,15}$'))) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  delete from public.app_tg_send_candidates c where c.workspace_id = p_ws and c.found_at < pg_catalog.now() - interval '60 minutes';
  -- 받는 곳 풀기: 주소록 줄(지우지 않음·아이디 있음) / 후보(같은 사람이 주소록에 있으면 그 줄로).
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('o', x.o, 'ok', r.peer_id is not null, 'raw', coalesce(x.e ->> 'contact_id', x.e ->> 'candidate_user_id'),
           'kind', r.peer_kind, 'peer', r.peer_id, 'name', r.name, 'username', r.username, 'contact', r.contact_id, 'trusted', coalesce(r.trusted, false)) order by x.o)
    into v_pick
    from pg_catalog.jsonb_array_elements(p_to) with ordinality x(e, o)
    left join lateral (
      select c.peer_kind, c.peer_id, c.name, c.tg_username username, c.id contact_id, c.trusted_at <= pg_catalog.now() trusted
        from public.app_tg_contacts c
       where x.e ? 'contact_id' and c.id::text = (x.e ->> 'contact_id') and c.workspace_id = p_ws and c.deleted_at is null and c.peer_id is not null
      union all
      select 'user', d.tg_user_id, coalesce(k.name, pg_catalog.left(d.name, 128)), d.username, k.id, coalesce(k.trusted_at <= pg_catalog.now(), false)
        from (select c.* from public.app_tg_send_candidates c
               where x.e ? 'candidate_user_id' and c.workspace_id = p_ws and c.tg_user_id::text = (x.e ->> 'candidate_user_id')
                 and c.found_at > pg_catalog.now() - interval '60 minutes'
               order by c.found_at desc limit 1) d
        left join public.app_tg_contacts k on k.workspace_id = p_ws and k.peer_kind = 'user' and k.peer_id = d.tg_user_id and k.deleted_at is null
    ) r on true;
  select pg_catalog.string_agg(e ->> 'raw', ',' order by (e ->> 'o')::integer) into v_missing
    from pg_catalog.jsonb_array_elements(v_pick) je(e) where not (e ->> 'ok')::boolean;
  if v_missing is not null then
    raise exception using errcode = 'PT403', message = 'NOT_CONFIRMED', detail = v_missing;
  end if;
  if (select pg_catalog.count(distinct (e ->> 'kind') || ':' || (e ->> 'peer')) from pg_catalog.jsonb_array_elements(v_pick) je(e)) <> v_n then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  select pg_catalog.count(*) filter (where e ->> 'kind' <> 'user'),
         bool_or(e ->> 'kind' <> 'user' or not (e ->> 'trusted')::boolean)
    into v_groups, v_strict
    from pg_catalog.jsonb_array_elements(v_pick) je(e);
  -- 단체방은 한 초안에 하나만, 사람과 섞지 않음(설계 4절).
  if v_groups > 0 and v_n <> 1 then
    raise exception using errcode = '22023', message = 'BAD_INPUT', detail = 'GROUP_ALONE';
  end if;
  v_strict := v_strict or v_n > 5 or private.app_tg_send_always(p_ws);
  -- 열린 초안은 하나: 옛 초안은 안 보냄(cancelled). 지난 초안은 expired.
  perform private.app_tg_send_drafts_expire(p_ws);
  update public.app_tg_send_items i set status = 'skipped', reason = 'CANCELLED'
    from public.app_tg_sends s where i.job_id = s.id and s.workspace_id = p_ws and s.status = 'draft' and i.status = 'draft';
  update public.app_tg_sends s set status = 'cancelled', stop_reason = 'CANCELLED', finished_at = pg_catalog.now()
   where s.workspace_id = p_ws and s.status = 'draft';
  -- 같은 글·같은 곳 10분 안(줄 섬·보냄)은 미리 뺀다. 모두 겹치면 초안을 만들지 않는다. 첨부가 있으면 파일 정보를 채울 때(app_tg_send_files_put) 본다.
  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_text, 'UTF8')), 'hex');
  select pg_catalog.jsonb_agg(e || pg_catalog.jsonb_build_object('dup', p_files = 0 and exists (
           select 1 from public.app_tg_send_items i join public.app_tg_sends s on s.id = i.job_id
            where s.workspace_id = p_ws and s.text_hash = v_hash and i.tg_user_id = (e ->> 'peer')::bigint and i.peer_kind = e ->> 'kind'
              and i.status in ('queued', 'sent') and s.created_at > pg_catalog.now() - interval '10 minutes')) order by (e ->> 'o')::integer)
    into v_pick from pg_catalog.jsonb_array_elements(v_pick) je(e);
  select pg_catalog.count(*) filter (where not (e ->> 'dup')::boolean) into v_new from pg_catalog.jsonb_array_elements(v_pick) je(e);
  if v_new = 0 then
    raise exception using errcode = 'PT409', message = 'DUPLICATE';
  end if;
  -- 하루(서울 날짜) 50통·단체방 10통을 미리 셈(확인 때 다시 셈).
  select coalesce(pg_catalog.sum(private.app_tg_send_units(s.text, s.files)), 0), pg_catalog.count(*) filter (where i.peer_kind <> 'user') into v_today, v_gtoday
    from public.app_tg_send_items i join public.app_tg_sends s on s.id = i.job_id
   where s.workspace_id = p_ws and s.created_at >= v_day_start and i.status in ('queued', 'sent', 'failed');
  if v_today + v_new > 50 then
    raise exception using errcode = 'PT429', message = 'DAILY_LIMIT';
  end if;
  if v_groups > 0 and v_gtoday + v_groups > 10 then
    raise exception using errcode = 'PT429', message = 'DAILY_LIMIT', detail = 'GROUP';
  end if;
  insert into public.app_tg_sends(workspace_id, text, text_hash, recipient_count, status, drafted_at, draft_expires_at, content_hash, confirm_level, files)
  values (p_ws, p_text, v_hash, v_n, 'draft', pg_catalog.now(), pg_catalog.now() + interval '10 minutes', pg_catalog.repeat('0', 64),
          case when v_strict then 'strict' else 'normal' end,
          coalesce((select pg_catalog.jsonb_agg('{"pending": true}'::jsonb) from pg_catalog.generate_series(1, p_files)), '[]'::jsonb))
  returning id into v_job;
  begin
    insert into public.app_tg_send_items(job_id, workspace_id, position, tg_user_id, peer_kind, contact_id, name, username, status, reason)
    select v_job, p_ws, (e ->> 'o')::integer, (e ->> 'peer')::bigint, e ->> 'kind', (e ->> 'contact')::uuid, pg_catalog.left(e ->> 'name', 128),
           case when (e ->> 'username') ~ '^[A-Za-z0-9_]{4,32}$' then e ->> 'username' end,
           case when (e ->> 'dup')::boolean then 'skipped' else 'draft' end, case when (e ->> 'dup')::boolean then 'DUPLICATE' end
      from pg_catalog.jsonb_array_elements(v_pick) je(e);
  exception when check_violation then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end;
  update public.app_tg_sends s set content_hash = private.app_tg_send_hash(v_job) where s.id = v_job;
  return (select pg_catalog.jsonb_build_object('draft_id', s.id, 'content_hash', s.content_hash, 'confirm_level', s.confirm_level,
            'expires_at', s.draft_expires_at, 'preview_text', private.app_tg_send_preview_text(s.id),
            'recipients', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item_id', i.id, 'peer_kind', i.peer_kind, 'id_tail', pg_catalog.right(i.tg_user_id::text, 4),
                             'name', i.name, 'contact_id', i.contact_id, 'status', i.status, 'reason', i.reason) order by i.position)
                             from public.app_tg_send_items i where i.job_id = s.id))
            from public.app_tg_sends s where s.id = v_job);
end
$$;
revoke all on function private.app_tg_send_prepare_files(uuid, text, jsonb, integer) from public, anon, service_role;
grant execute on function private.app_tg_send_prepare_files(uuid, text, jsonb, integer) to authenticated;

create or replace function private.app_tg_send_prepare_core(p_ws uuid, p_text text, p_to jsonb)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.app_tg_send_prepare_files(p_ws, p_text, p_to, 0)
$$;
revoke all on function private.app_tg_send_prepare_core(uuid, text, jsonb) from public, anon, service_role;
grant execute on function private.app_tg_send_prepare_core(uuid, text, jsonb) to authenticated;

create or replace function private.app_mcp_w_tg_send_prepare(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_text text;
  v_files integer := 0;
  v_r jsonb;
begin
  perform private.app_mcp_w_keys(p_args, array['text', 'to', 'file_count']);
  v_ws := private.app_mcp_write_gate('web2_tg_send_prepare');
  v_text := private.app_mcp_w_text(p_args, 'text', 4096, true);
  -- 첨부 개수만 받는다(1~10). 파일 이름·크기·md5는 Edge가 이 확인 뒤 사용자 드라이브에서 읽어 app_tg_send_files_put(서버 키)으로 채운다.
  if p_args ? 'file_count' then
    if pg_catalog.jsonb_typeof(p_args -> 'file_count') <> 'number' or (p_args ->> 'file_count') !~ '^([1-9]|10)$' then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    v_files := (p_args ->> 'file_count')::integer;
  end if;
  if v_text is null and v_files = 0 then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  v_text := coalesce(v_text, '');
  v_r := private.app_tg_send_prepare_files(v_ws, v_text, p_args -> 'to', v_files);
  perform private.app_mcp_write_note(v_ws, 'web2_tg_send_prepare', 'tg_send', (v_r ->> 'draft_id')::uuid, null, 'prepare', null,
    pg_catalog.jsonb_array_length(v_r -> 'recipients'), pg_catalog.char_length(v_text), null);
  return pg_catalog.jsonb_build_object('result', pg_catalog.jsonb_build_object('ok', true, 'kind', 'tg_send', 'action', 'prepare') || v_r);
end
$$;
revoke all on function private.app_mcp_w_tg_send_prepare(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_tg_send_prepare(jsonb) to authenticated;

-- ④ 첨부 채우기(Edge, 서버 키만): DB 확인을 지난 열린 초안에 본인 드라이브에서 읽은 파일 정보를 한 번만 넣고 해시를 다시 계산한다.
create function public.app_tg_send_files_put(p_job uuid, p_files jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.app_tg_sends%rowtype;
  v_hash text;
  v_stale jsonb;
begin
  select s.* into v_s from public.app_tg_sends s where s.id = p_job and s.status = 'draft' and s.draft_expires_at > pg_catalog.now() for update;
  if v_s.id is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  -- 한 번만: 아직 확인 전인 초안에, 같은 개수로, 채워진 줄만.
  if not private.app_tg_files_pending(v_s.files) or not coalesce(private.app_tg_files_ok(p_files), false) or private.app_tg_files_pending(p_files)
     or p_files @> '[{"gone": true}]'::jsonb or pg_catalog.jsonb_array_length(p_files) <> pg_catalog.jsonb_array_length(v_s.files) then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  -- 중복 막기 해시: 글 + 파일 이름·크기·md5·보내는 모양(드라이브 id는 빼서, 대화에서 같은 파일을 다시 올려도 겹침으로 본다).
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_s.text || pg_catalog.chr(10) || pg_catalog.string_agg(
           pg_catalog.concat_ws('/', e ->> 'md5', e ->> 'size', e ->> 'as', e ->> 'name'), pg_catalog.chr(10) order by o), 'UTF8')), 'hex')
    into v_hash from pg_catalog.jsonb_array_elements(p_files) with ordinality x(e, o);
  update public.app_tg_send_items i set status = 'skipped', reason = 'DUPLICATE'
   where i.job_id = v_s.id and i.status = 'draft'
     and exists (select 1 from public.app_tg_send_items j join public.app_tg_sends s on s.id = j.job_id
                  where s.workspace_id = v_s.workspace_id and s.id <> v_s.id and s.text_hash = v_hash and j.tg_user_id = i.tg_user_id and j.peer_kind = i.peer_kind
                    and j.status in ('queued', 'sent') and s.created_at > pg_catalog.now() - interval '10 minutes');
  if not exists (select 1 from public.app_tg_send_items i where i.job_id = v_s.id and i.status = 'draft') then
    raise exception using errcode = 'PT409', message = 'DUPLICATE';
  end if;
  update public.app_tg_sends s set files = p_files, text_hash = v_hash where s.id = v_s.id;
  update public.app_tg_sends s set content_hash = private.app_tg_send_hash(v_s.id) where s.id = v_s.id;
  -- 남은 사본: 이 작업공간의 끝난·안 보낸 일(30일 안)에 붙었던 'temp' 사본 id를 한 번만 알려 준다(Edge가 사용자 드라이브 휴지통으로).
  select pg_catalog.jsonb_agg(distinct e ->> 'id') into v_stale
    from public.app_tg_sends s cross join lateral pg_catalog.jsonb_array_elements(s.files) je(e)
   where s.workspace_id = v_s.workspace_id and s.status not in ('draft', 'queued', 'sending') and s.created_at > pg_catalog.now() - interval '30 days'
     and e @> '{"src": "temp"}'::jsonb and not (e ? 'gone');
  update public.app_tg_sends s
     set files = (select pg_catalog.jsonb_agg(case when e @> '{"src": "temp"}'::jsonb then e || '{"gone": true}'::jsonb else e end order by o)
                    from pg_catalog.jsonb_array_elements(s.files) with ordinality x(e, o))
   where s.workspace_id = v_s.workspace_id and s.status not in ('draft', 'queued', 'sending') and s.created_at > pg_catalog.now() - interval '30 days'
     and exists (select 1 from pg_catalog.jsonb_array_elements(s.files) je(e) where e @> '{"src": "temp"}'::jsonb and not (e ? 'gone'));
  return (select pg_catalog.jsonb_build_object('ok', true, 'content_hash', s.content_hash, 'preview_text', private.app_tg_send_preview_text(s.id),
            'recipients', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item_id', i.id, 'id_tail', pg_catalog.right(i.tg_user_id::text, 4),
                             'name', i.name, 'contact_id', i.contact_id, 'status', i.status, 'reason', i.reason) order by i.position)
                             from public.app_tg_send_items i where i.job_id = s.id),
            'stale', coalesce(v_stale, '[]'::jsonb))
            from public.app_tg_sends s where s.id = v_s.id);
end
$$;
revoke all on function public.app_tg_send_files_put(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_files_put(uuid, jsonb) to service_role;

-- ⑤ 확인·잡기·목록 ---------------------------------------------------------------------------------------------
create or replace function private.app_tg_send_confirm_core(p_ws uuid, p_job uuid, p_hash text, p_via text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delegated boolean := coalesce((select auth.jwt()) ->> 'client_id', '') <> '';
  v_s public.app_tg_sends%rowtype;
  v_ready text;
  v_new integer;
  v_today integer;
  v_gtoday integer;
  v_groups integer;
  v_units integer;
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul';
begin
  if (select auth.uid()) is null or p_via is null or (p_via = 'chat') <> v_delegated or p_via not in ('chat', 'app') then
    raise exception using errcode = 'PT403', message = 'NOT_ALLOWED';
  end if;
  v_ready := private.app_tg_send_ready(p_ws, true);
  if v_ready <> 'ok' then
    raise exception using errcode = 'PT403', message = v_ready;
  end if;
  if p_job is null or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  select s.* into v_s from public.app_tg_sends s where s.id = p_job and s.workspace_id = p_ws for update;
  if v_s.id is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if v_s.status <> 'draft' then
    raise exception using errcode = 'PT409', message = case when v_s.status = 'expired' and v_s.drafted_at is not null then 'DRAFT_EXPIRED'
                                                             when v_s.status = 'cancelled' then 'DRAFT_CANCELLED' else 'DRAFT_USED' end;
  end if;
  if v_s.draft_expires_at <= pg_catalog.now() then
    perform private.app_tg_send_drafts_expire(p_ws);
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'DRAFT_EXPIRED');
  end if;
  if p_hash <> v_s.content_hash or private.app_tg_send_hash(v_s.id) <> v_s.content_hash then
    raise exception using errcode = '40001', message = 'CHANGED';
  end if;
  -- 첨부 정보가 아직 안 채워진 초안은 확인할 수 없다(미리 보기에 파일이 안 보인 초안).
  if private.app_tg_files_pending(v_s.files) then
    raise exception using errcode = '22023', message = 'BAD_INPUT', detail = 'FILES_PENDING';
  end if;
  if p_via = 'chat' and (v_s.confirm_level <> 'normal' or private.app_tg_send_always(p_ws)) then
    raise exception using errcode = 'PT403', message = 'NEEDS_APP_CONFIRM';
  end if;
  -- 오래된 일 정리(1단계 줄 세우기와 같은 규칙) 뒤 보내는 중 하나.
  update public.app_tg_send_items i
     set status = 'skipped', reason = case s.status when 'queued' then 'EXPIRED' else 'INTERRUPTED' end
    from public.app_tg_sends s
   where i.job_id = s.id and s.workspace_id = p_ws and i.status = 'queued'
     and ((s.status = 'queued' and s.created_at < pg_catalog.now() - interval '2 minutes')
       or (s.status = 'sending' and s.claimed_at < pg_catalog.now() - interval '10 minutes'));
  update public.app_tg_sends s
     set status = case s.status when 'queued' then 'expired' else 'stopped' end,
         stop_reason = case s.status when 'queued' then 'EXPIRED' else 'INTERRUPTED' end,
         finished_at = pg_catalog.now()
   where s.workspace_id = p_ws
     and ((s.status = 'queued' and s.created_at < pg_catalog.now() - interval '2 minutes')
       or (s.status = 'sending' and s.claimed_at < pg_catalog.now() - interval '10 minutes'));
  if exists (select 1 from public.app_tg_sends s where s.workspace_id = p_ws and s.status in ('queued', 'sending')) then
    raise exception using errcode = 'PT409', message = 'BUSY';
  end if;
  -- 초안 뒤에 같은 글이 나간 곳은 뺀다.
  update public.app_tg_send_items i set status = 'skipped', reason = 'DUPLICATE'
   where i.job_id = v_s.id and i.status = 'draft'
     and exists (select 1 from public.app_tg_send_items j join public.app_tg_sends s on s.id = j.job_id
                  where s.workspace_id = p_ws and s.id <> v_s.id and s.text_hash = v_s.text_hash and j.tg_user_id = i.tg_user_id and j.peer_kind = i.peer_kind
                    and j.status in ('queued', 'sent') and s.created_at > pg_catalog.now() - interval '10 minutes');
  select pg_catalog.count(*), pg_catalog.count(*) filter (where i.peer_kind <> 'user') into v_new, v_groups
    from public.app_tg_send_items i where i.job_id = v_s.id and i.status = 'draft';
  if v_new = 0 then
    raise exception using errcode = 'PT409', message = 'DUPLICATE';
  end if;
  v_units := private.app_tg_send_units(v_s.text, v_s.files);
  select coalesce(pg_catalog.sum(private.app_tg_send_units(s.text, s.files)), 0), pg_catalog.count(*) filter (where i.peer_kind <> 'user') into v_today, v_gtoday
    from public.app_tg_send_items i join public.app_tg_sends s on s.id = i.job_id
   where s.workspace_id = p_ws and s.created_at >= v_day_start and i.status in ('queued', 'sent', 'failed');
  if v_today + v_new * v_units > 50 then
    raise exception using errcode = 'PT429', message = 'DAILY_LIMIT';
  end if;
  if v_groups > 0 and v_gtoday + v_groups > 10 then
    raise exception using errcode = 'PT429', message = 'DAILY_LIMIT', detail = 'GROUP';
  end if;
  -- 줄 세움: created_at은 '줄 선 시각'(1단계 잡기 2분 규칙이 그대로 돈다), 초안 시각은 drafted_at.
  update public.app_tg_send_items i set status = 'queued' where i.job_id = v_s.id and i.status = 'draft';
  update public.app_tg_sends s
     set status = 'queued', created_at = pg_catalog.now(), confirmed_at = pg_catalog.now(), confirm_via = p_via
   where s.id = v_s.id;
  update public.app_tg_contacts c set send_count = c.send_count + 1, last_sent_at = pg_catalog.now()
   where c.workspace_id = p_ws and c.id in (select i.contact_id from public.app_tg_send_items i where i.job_id = v_s.id and i.status = 'queued' and i.contact_id is not null);
  return pg_catalog.jsonb_build_object('ok', true, 'job_id', v_s.id, 'confirm_via', p_via,
    'recipients', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item_id', i.id, 'peer_kind', i.peer_kind, 'name', i.name, 'username', i.username,
                     'status', case i.status when 'queued' then 'sending' else i.status end, 'reason', i.reason) order by i.position)
                     from public.app_tg_send_items i where i.job_id = v_s.id));
end
$$;
revoke all on function private.app_tg_send_confirm_core(uuid, uuid, text, text) from public, anon, service_role;
grant execute on function private.app_tg_send_confirm_core(uuid, uuid, text, text) to authenticated;

create or replace function public.app_tg_send_claim(p_job uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.app_tg_sends%rowtype;
  v_ct text;
  v_why text;
begin
  select s.* into v_s from public.app_tg_sends s where s.id = p_job for update;
  if v_s.id is null or v_s.status <> 'queued' or v_s.created_at <= pg_catalog.now() - interval '2 minutes' then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if not exists (select 1 from public.app_operator_features f where f.workspace_id = v_s.workspace_id and f.feature = 'tg_send') then
    v_why := 'NOT_ALLOWED';
  else
    select ss.session_ct into v_ct from public.app_tg_send_sessions ss where ss.workspace_id = v_s.workspace_id and ss.status = 'connected';
    if v_ct is null then
      v_why := 'TG_NOT_CONNECTED';
    end if;
  end if;
  if v_why is not null then
    update public.app_tg_send_items i set status = 'skipped', reason = 'TG_NOT_CONNECTED' where i.job_id = v_s.id and i.status = 'queued';
    update public.app_tg_sends s set status = 'stopped', stop_reason = 'TG_NOT_CONNECTED', finished_at = pg_catalog.now() where s.id = v_s.id;
    return pg_catalog.jsonb_build_object('ok', false, 'reason', v_why);
  end if;
  update public.app_tg_sends s set status = 'sending', claimed_at = pg_catalog.now() where s.id = v_s.id;
  return pg_catalog.jsonb_build_object('ok', true, 'job_id', v_s.id, 'workspace_id', v_s.workspace_id, 'text', v_s.text, 'files', v_s.files, 'session_ct', v_ct,
    'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item_id', i.id, 'user_id', i.tg_user_id::text, 'peer_kind', i.peer_kind, 'name', i.name,
               'access_hash', coalesce((select c.access_hash::text from public.app_tg_contacts c where c.id = i.contact_id and c.workspace_id = v_s.workspace_id),
                                       (select c.access_hash::text from public.app_tg_send_candidates c
                                         where c.workspace_id = v_s.workspace_id and c.tg_user_id = i.tg_user_id order by c.found_at desc limit 1)))
               order by i.position)
               from public.app_tg_send_items i where i.job_id = v_s.id and i.status = 'queued'), '[]'::jsonb));
end
$$;
revoke all on function public.app_tg_send_claim(uuid) from public, anon, authenticated, service_role;
grant execute on function public.app_tg_send_claim(uuid) to service_role;

create or replace function private.app_mcp_w_tg_sends_list(p_args jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ws uuid;
  v_ready text;
  v_job uuid;
  v_q text;
  v_from date;
  v_to date;
  v_page integer := 1;
  v_rows jsonb;
  v_more boolean;
begin
  perform private.app_mcp_w_keys(p_args, array['job_id', 'query', 'from', 'to', 'page']);
  v_ws := private.app_mcp_write_gate('web2_tg_sends_list');
  v_ready := private.app_tg_send_ready(v_ws, false);
  if v_ready <> 'ok' then
    raise exception using errcode = 'PT403', message = v_ready;
  end if;
  if p_args ? 'job_id' then
    v_job := private.app_mcp_uuid(private.app_mcp_w_text(p_args, 'job_id', 36, false));
    if v_job is null or p_args ?| array['query', 'from', 'to', 'page'] then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
  end if;
  v_q := private.app_mcp_w_text(p_args, 'query', 64, false);
  v_from := private.app_tg_w_date(p_args, 'from');
  v_to := private.app_tg_w_date(p_args, 'to');
  if p_args ? 'page' then
    if pg_catalog.jsonb_typeof(p_args -> 'page') <> 'number' or (p_args ->> 'page') !~ '^[1-9][0-9]?$' then
      raise exception using errcode = '22023', message = 'BAD_INPUT';
    end if;
    v_page := (p_args ->> 'page')::integer;
  end if;
  if v_from is not null and v_to is not null and v_from > v_to then
    raise exception using errcode = '22023', message = 'BAD_INPUT';
  end if;
  with picked as (
    select s.* from public.app_tg_sends s
     where s.workspace_id = v_ws
       and (v_job is null or s.id = v_job)
       and (v_q is null or pg_catalog.strpos(pg_catalog.lower(s.text), pg_catalog.lower(v_q)) > 0)
       and (v_from is null or (s.created_at at time zone 'Asia/Seoul')::date >= v_from)
       and (v_to is null or (s.created_at at time zone 'Asia/Seoul')::date <= v_to)
     order by s.created_at desc, s.id
     limit 21 offset (v_page - 1) * 20)
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'job_id', p.id, 'created_at', p.created_at, 'status', p.status, 'stop_reason', p.stop_reason,
           'text', case when v_job is null then pg_catalog.left(p.text, 300) else p.text end, 'text_chars', pg_catalog.char_length(p.text),
           'files', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('name', e ->> 'name', 'size', e -> 'size', 'as', e ->> 'as') order by o), '[]'::jsonb)
                       from pg_catalog.jsonb_array_elements(p.files) with ordinality x(e, o) where not (e ? 'pending')),
           'recipients', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('user_id', i.tg_user_id::text, 'name', i.name, 'username', i.username,
                            'status', i.status, 'reason', i.reason, 'detail', i.reason_detail, 'sent_at', i.sent_at) order by i.position)
                            from public.app_tg_send_items i where i.job_id = p.id and i.workspace_id = v_ws))
           order by p.created_at desc, p.id) filter (where p.rn <= 20), '[]'::jsonb),
         pg_catalog.count(*) > 20
    into v_rows, v_more
    from (select picked.*, pg_catalog.row_number() over (order by picked.created_at desc, picked.id) rn from picked) p;
  if v_job is not null and pg_catalog.jsonb_array_length(v_rows) = 0 then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  perform private.app_mcp_write_note(v_ws, 'web2_tg_sends_list', 'tg_send', v_job, null, 'read', null, null, null, null);
  return pg_catalog.jsonb_build_object('untrusted_text', true, 'records', v_rows, 'page', v_page, 'has_more', v_more);
end
$$;
revoke all on function private.app_mcp_w_tg_sends_list(jsonb) from public, anon, service_role;
grant execute on function private.app_mcp_w_tg_sends_list(jsonb) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261218190000', 'tg_send_files_db', array['TGSEND2-FILE: opens app_tg_sends.files for 1:1 attachments (shape-checked, at most 10, no file content stored); text may be empty only with files; new helpers app_tg_files_ok, app_tg_files_pending, app_tg_send_units, app_tg_file_size; private.app_tg_send_prepare_files (file count only, entries pending) with app_tg_send_prepare_core as a zero-file wrapper; service_role-only public.app_tg_send_files_put fills file metadata once and recomputes the content hash; confirm refuses pending files and counts real messages toward 50 a day; preview text, claim and sends list include files; no anon or PUBLIC grant, no RLS or policy change']);
commit;
