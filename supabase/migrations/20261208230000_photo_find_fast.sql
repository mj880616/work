begin;
-- V91-PS1(이슈 3829번): 사진 찾기 서버 함수 public.app_photo_find가 찾는 말 표 전체(모든 작업공간 줄)를 처음부터 끝까지 읽으며 줄마다 주인 확인
-- (RLS 정책의 private.app_is_workspace_owner)을 불렀다. 낱말 앞부분 색인(20261130150000 app_photo_words_word_idx)은 lower(word) 식이라
-- RLS가 걸린 INVOKER 함수 안에서는 쓰이지 않는다(lower는 leakproof가 아니어서 주인 확인보다 먼저 볼 수 없음).
-- 폰 앱 0.5.40(사진 뜻 모델)부터 사진마다 자동 찾는 말이 8개까지 붙고 전체를 다시 훑어 표가 크게 늘었다 → 찾기 시간이 표 전체 크기에 비례해 늘어
-- 서버 시간 상한에 걸리면 화면은 '맞는 사진이 없어요'로 보였다(화면 쪽 실패 표시는 같은 PR의 app/photos.js).
-- 고침(같은 서명·같은 권한 모양, 표 줄 내용·정책·권한 변경 없음):
--  1) 찾는 말 표에 생성 칸 word_key(= lower(word), 저장형)와 색인 (workspace_id, word_key text_pattern_ops) where hidden_at is null을 더한다.
--     생성 칸은 사람이 넣거나 고칠 수 없다(값은 늘 word에서 계산). 새 칸 권한 부여 없음(표 읽기 권한이 있는 authenticated가 이미 읽는 낱말의 소문자일 뿐).
--  2) 함수: 부른 사람(auth.uid())이 주인인 작업공간 id를 먼저 구해(app_workspace_members, 자기 줄만 읽힘) 모든 갈래에 workspace_id 조건을 두고,
--     낱말은 word_key 범위(~>=~ 낱말, ~<~ 낱말||U+10FFFF — leakproof 연산이라 색인 조건으로 쓰임) + 지금과 같은 앞부분 맞춤(like)으로 거른다.
--     → 읽는 줄 = 내 작업공간에서 그 낱말로 시작하는 줄뿐. 주인 RLS는 그대로 걸린다(INVOKER, 작업공간 조건은 더 좁히기만 함).
--  결과(돌려주는 모양·걸리는 사진·순서·상한·입력 검사)는 20261130150100 판과 같다(시험: tests/auth-handoff/photo-find-fast-db.test.mjs).
-- 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"으로만 한다. 이 브랜치는 적용 직전 정지.
-- 되돌리기: docs/20261208230000_photo_find_fast.rollback.sql(SQL Editor 전용: 함수를 20261130150100 판으로, 새 색인·칸을 지우고 기록 1행을 지운다).
-- 짝: docs/20261208230000_photo_find_fast.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다. 찾기 함수는 20261130150100 원문 판(길이·해시 같음), 찾는 말 표에 word_key 칸이 아직 없어야 한다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261208230000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261130150000' and name = 'photo_words') <> 1
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261130150100' and name = 'photo_find') <> 1
     or to_regclass('public.app_photo_words') is null
     or to_regclass('public.app_workspace_members') is null
     or not has_table_privilege('authenticated', 'public.app_workspace_members', 'select')
     or to_regclass('public.app_photo_words_key_idx') is not null
     or exists (select 1 from pg_attribute where attrelid = 'public.app_photo_words'::regclass and attname = 'word_key' and not attisdropped)
     or not (select relrowsecurity from pg_class where oid = 'public.app_photo_words'::regclass)
     or (select count(*) from pg_proc where proname = 'app_photo_find' and pronamespace = 'public'::regnamespace) <> 1
     or not exists (select 1 from pg_proc where oid = to_regprocedure('public.app_photo_find(text[],date,date,integer)')
         and not prosecdef and provolatile = 's' and proconfig = array['search_path=""']
         and length(prosrc) = 2601 and md5(prosrc) = 'c61fe3dbe4b38964475baf29a8a9e4cc') then
    raise exception 'PHOTO_FIND_FAST_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_photo_words add column word_key text generated always as (lower(word)) stored;
create index app_photo_words_key_idx on public.app_photo_words(workspace_id, word_key text_pattern_ops) where hidden_at is null;

create or replace function public.app_photo_find(p_words text[], p_from date, p_to date, p_limit integer)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_words text[];
  v_n integer;
  v_limit integer := coalesce(p_limit, 2000);
  v_ws uuid[];
  v_out jsonb;
begin
  if auth.uid() is null then
    raise exception 'PHOTO_FIND_LOGIN_REQUIRED' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_words), 0) > 10
     or exists (select 1 from unnest(p_words) x where x is null or char_length(btrim(x)) > 30 or x ~ '[[:cntrl:]]')
     or v_limit < 1 or v_limit > 2000
     or (p_from is not null and p_to is not null and p_from > p_to) then
    raise exception 'PHOTO_FIND_INPUT_INVALID' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct lower(btrim(x))), '{}'::text[]) into v_words
    from unnest(p_words) x where btrim(x) <> '';
  v_n := cardinality(v_words);
  if v_n = 0 and p_from is null and p_to is null then
    raise exception 'PHOTO_FIND_INPUT_INVALID' using errcode = '22023';
  end if;
  -- 부른 사람이 주인인 작업공간(자기 줄만 읽힌다). 없으면 빈 결과.
  select coalesce(array_agg(wm.workspace_id), '{}'::uuid[]) into v_ws
    from public.app_workspace_members wm
   where wm.user_id = auth.uid() and wm.role = 'owner';

  with q as (
    select x as w, x || chr(1114111) as hi, replace(replace(replace(x, '\', '\\'), '%', '\%'), '_', '\_') as p from unnest(v_words) x
  ), hits as (
    -- 낱말마다 그 낱말로 시작하는 줄만 색인으로 읽는다(lateral + offset 0: 낱말마다 따로 돌게 해, 묶어 둔 계획(generic plan)에서도 표를 통째로 읽지 않게).
    select pw.source, pw.item_key, pw.taken_day, q.w, 'word' as why
      from q cross join lateral (
        select x.source, x.item_key, x.taken_day from public.app_photo_words x
         where x.workspace_id = any(v_ws) and x.hidden_at is null
           and x.word_key ~>=~ q.w and x.word_key ~<~ q.hi and x.word_key like q.p || '%'
        offset 0) pw
    union all
    select ti.source, ti.item_key, ti.taken_day, q.w, 'album'
      from public.app_photo_tags tg join q on lower(tg.name) like '%' || q.p || '%'
      join public.app_photo_tag_items ti on ti.tag_id = tg.id and ti.workspace_id = tg.workspace_id
     where tg.workspace_id = any(v_ws)
    union all
    select pw.source, pw.item_key, pw.taken_day, null, 'date'
      from public.app_photo_words pw where v_n = 0 and pw.workspace_id = any(v_ws) and pw.hidden_at is null
    union all
    select ti.source, ti.item_key, ti.taken_day, null, 'date'
      from public.app_photo_tag_items ti where v_n = 0 and ti.workspace_id = any(v_ws)
  ), photos as (
    select h.source, h.item_key, max(h.taken_day) as d,
           case when bool_or(h.why = 'word') then 'word' when bool_or(h.why = 'album') then 'album' else 'date' end as why
      from hits h
     group by h.source, h.item_key
    having count(distinct h.w) = v_n
  ), picked as (
    select * from photos ph
     where (p_from is null or ph.d >= p_from) and (p_to is null or ph.d <= p_to)
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('s', z.source, 'k', z.item_key, 'd', z.d, 'w', z.why)
                                        order by z.d desc nulls last, z.source, z.item_key)
                         from (select * from picked order by d desc nulls last, source, item_key limit v_limit) z), '[]'::jsonb),
    'more', (select count(*) from picked) > v_limit)
    into v_out;
  return v_out;
end
$$;

revoke all on function public.app_photo_find(text[], date, date, integer) from public, anon, service_role;
grant execute on function public.app_photo_find(text[], date, date, integer) to authenticated;

-- 사후 확인: 찾기 함수 하나(INVOKER·stable·search_path 빈칸·authenticated만, anon·service_role·PUBLIC 실행 없음, 새 판),
-- 생성 칸 word_key(= lower(word), 저장형)·새 색인, 표 RLS 켜짐·정책 하나 그대로, 새 칸에 따로 준 권한 없음. 다르면 전체 취소.
do $$
declare
  f regprocedure := to_regprocedure('public.app_photo_find(text[],date,date,integer)');
  t regclass := 'public.app_photo_words'::regclass;
begin
  if f is null
     or (select count(*) from pg_proc where proname = 'app_photo_find' and pronamespace = 'public'::regnamespace) <> 1
     or (select prosecdef from pg_proc where oid = f)
     or (select provolatile from pg_proc where oid = f) <> 's'
     or (select proconfig from pg_proc where oid = f) is distinct from array['search_path=""']
     or (select prosrc from pg_proc where oid = f) not like '%x.word_key ~>=~ q.w%'
     or has_function_privilege('anon', f, 'execute')
     or has_function_privilege('service_role', f, 'execute')
     or not has_function_privilege('authenticated', f, 'execute')
     or exists (select 1 from pg_proc where oid = f and proacl::text ~ '(^|[{,])=')
     or not exists (select 1 from pg_attribute a join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
         where a.attrelid = t and a.attname = 'word_key' and a.attgenerated = 's' and a.atttypid = 'text'::regtype and not a.attisdropped
           and pg_get_expr(d.adbin, d.adrelid) = 'lower(word)')
     or exists (select 1 from pg_attribute where attrelid = t and attname = 'word_key' and attacl is not null)
     or to_regclass('public.app_photo_words_key_idx') is null
     or not (select relrowsecurity from pg_class where oid = t)
     or (select count(*) from pg_policy where polrelid = t) <> 1
     or has_table_privilege('anon', t, 'select,insert,update,delete')
     or has_column_privilege('authenticated', t, 'word_key', 'insert')
     or has_column_privilege('authenticated', t, 'word_key', 'update') then
    raise exception 'PHOTO_FIND_FAST_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261208230000', 'photo_find_fast', array['V91-PS1: app_photo_words.word_key generated lower(word) + index (workspace_id, word_key text_pattern_ops) where hidden_at is null; app_photo_find same signature and result, filters owned workspaces and word_key range so the index is used (SECURITY INVOKER, authenticated only, no policy/grant change)']);
commit;
