begin;
-- S73-127 PHOTO-찾는말 ② 서버 한 번에 찾기: public.app_photo_find. 설계 docs/design/photo-search-index.md 5-1절.
-- 사진 전체(받아 둔 칸이 아니라)에서 찾는 말(app_photo_words, 숨김 아님, 앞부분 맞춤)과 앨범 이름(app_photo_tags, 부분 맞춤 → 그 앨범 사진)을
--   한 번에 보고, 걸린 사진의 열쇠 목록만 돌려준다: {"items":[{"s":출처,"k":열쇠,"d":찍은 날,"w":"word"|"album"|"date"}…],"more":bool}.
--   낱말이 여럿이면 모두 걸려야 한다(낱말마다 찾는 말 또는 앨범 이름 중 하나). 낱말 없이 날짜만도 된다. 찍은 날 최신순, 최대 p_limit(1~2000, null=2000).
-- 원드라이브·구글 드라이브 이름은 보지 않는다: 그 목록 표(app_onedrive_photos·app_gdrive_photos)는 service_role 전용이라 INVOKER로 못 읽고,
--   읽게 권한을 넓히지 않는다. 이름 찾기는 그 표를 이미 읽는 Edge 문으로 따로(설계 5-1 '② PR에서 고친 점').
-- 권한: SECURITY INVOKER(주인 RLS가 그대로 걸림 → 자기 작업공간 줄만), search_path 빈칸, authenticated만 실행. anon·PUBLIC·service_role 없음.
--   화면이 보낸 작업공간 id는 받지 않는다. 낱말 내용은 돌려주지 않는다(왜 걸렸는지 종류만).
-- 입력 검사: 낱말 0~10개·각 30자 이하·제어 문자 없음, 낱말도 날짜도 없으면 거절, 날짜 거꾸로 거절, 상한 1~2000. 어긋나면 22023.
-- 앞 단계 20261130150000_photo_words가 있어야 한다. 표·정책·권한 변경 없음.
-- 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"(또는 폰 경로 C)으로만 한다. 이 브랜치는 적용 직전 정지.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261130150100')
     or not exists (select 1 from supabase_migrations.schema_migrations where version = '20261130150000' and name = 'photo_words')
     or to_regclass('public.app_photo_words') is null
     or to_regclass('public.app_photo_tags') is null
     or to_regclass('public.app_photo_tag_items') is null
     or to_regprocedure('public.app_photo_find(text[],date,date,integer)') is not null then
    raise exception 'PHOTO_FIND_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

create function public.app_photo_find(p_words text[], p_from date, p_to date, p_limit integer)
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

  with q as (
    select x as w, replace(replace(replace(x, '\', '\\'), '%', '\%'), '_', '\_') as p from unnest(v_words) x
  ), hits as (
    select pw.source, pw.item_key, pw.taken_day, q.w, 'word' as why
      from public.app_photo_words pw join q on lower(pw.word) like q.p || '%'
     where pw.hidden_at is null
    union all
    select ti.source, ti.item_key, ti.taken_day, q.w, 'album'
      from public.app_photo_tags tg join q on lower(tg.name) like '%' || q.p || '%'
      join public.app_photo_tag_items ti on ti.tag_id = tg.id and ti.workspace_id = tg.workspace_id
    union all
    select pw.source, pw.item_key, pw.taken_day, null, 'date'
      from public.app_photo_words pw where v_n = 0 and pw.hidden_at is null
    union all
    select ti.source, ti.item_key, ti.taken_day, null, 'date'
      from public.app_photo_tag_items ti where v_n = 0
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

-- 사후 확인: INVOKER·search_path 빈칸·stable, 실행은 authenticated만. 다르면 전체 취소.
do $$
declare f regprocedure := to_regprocedure('public.app_photo_find(text[],date,date,integer)');
begin
  if f is null
     or (select prosecdef from pg_proc where oid = f)
     or (select provolatile from pg_proc where oid = f) <> 's'
     or (select proconfig from pg_proc where oid = f) is distinct from array['search_path=""']
     or has_function_privilege('anon', f, 'execute')
     or has_function_privilege('service_role', f, 'execute')
     or not has_function_privilege('authenticated', f, 'execute')
     or exists (select 1 from pg_proc where oid = f and proacl::text ~ '(^|[{,])=') then
    raise exception 'PHOTO_FIND_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261130150100', 'photo_find', array['PHOTO-찾는말 2: app_photo_find(text[],date,date,integer) jsonb, SECURITY INVOKER, search_path empty, authenticated only; words + album names, owner RLS']);
commit;
