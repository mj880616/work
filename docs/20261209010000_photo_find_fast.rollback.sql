begin;
-- 20261209010000_photo_find_fast의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다.
-- 찾기 함수를 20261130150100 판(원문 그대로)으로 다시 정의하고, 새 색인·생성 칸 word_key와 이번 기록 1행을 지운다.
-- 찾는 말 줄(낱말·자동/직접·숨김)은 그대로다(word_key는 word에서 계산한 칸이라 지워도 잃는 값이 없다). 화면은 그대로 둬도 된다(같은 서명·같은 결과).
set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261209010000' and name = 'photo_find_fast') <> 1 then
    raise exception 'PHOTO_FIND_FAST_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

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

drop index public.app_photo_words_key_idx;
alter table public.app_photo_words drop column word_key;

delete from supabase_migrations.schema_migrations
  where version = '20261209010000' and name = 'photo_find_fast';
commit;
