begin;
-- HAB-식사음주(요청 #4184, 설계 docs/design/repeat-tracks.md 12절, 사용자 결정 12/12 18:31 "걍 앱에 사진 올리면 알아서 되게").
-- 식사 기록의 숫자(kcal·탄수화물·단백질·지방)를 계산하는 공용 영양 참고 표 하나를 만든다. 사용자 기록이 아니라 공개 자료(식약처
-- 식품영양성분 DB 등)에서 옮긴 참고 자료다 — 그래서 작업공간 칸이 없다.
--  public.app_food_ref : 식품코드(code, 출처 안 고유 열쇠) · 음식 이름 · 기준량 g(보통 100) · 1인분 g · 기준량당 kcal·탄·단·지 · 출처.
--    · 앱(꾸준히 식사 칸 '음식 찾기')과 서버 AI(ai-assist meal_photo — AI가 고른 이름을 이 표에서 찾아 숫자를 계산)가 읽는다.
--    · 내 기록 줄(app_repeat_entries)에는 그때 숫자를 복사해 넣고 ref에 식품코드만 남긴다 → 이 표가 바뀌어도 지난 기록 숫자는 그대로.
-- 권한: RLS 켬, 정책 하나 = 로그인 사용자 읽기만(auth.uid()가 있을 때). 넣기·고치기·지우기 권한은 누구에게도 주지 않는다
--   (자료 넣기·갱신은 CC가 승인형 DB workflow의 별도 migration으로, SQL로만). anon·PUBLIC·service_role 없음.
-- 이 migration은 빈 표만 만든다(자료 0줄). 자료가 없으면 앱 찾기는 '찾는 음식 없음', 서버 AI는 AI 추정 숫자를 쓴다(설계 12절 '다' 대체).
-- 안 하는 것: 기존 표·정책·자료 변경, 함수, SECURITY DEFINER, 확장(이름 찾기는 btree 색인 + ilike, 표가 작음), rtw_* 객체.
-- 짝 파일: docs/20261212160000_food_ref.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261212160000')
     or to_regclass('public.app_food_ref') is not null
     or to_regprocedure('auth.uid()') is null then
    raise exception 'FOOD_REF_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

create table public.app_food_ref (
  code text not null,
  name text not null,
  base_g numeric not null default 100,
  serving_g numeric,
  kcal numeric not null,
  carb_g numeric not null default 0,
  protein_g numeric not null default 0,
  fat_g numeric not null default 0,
  source text not null default 'mfds',
  updated_at timestamptz not null default now(),
  constraint app_food_ref_pkey primary key (code),
  constraint app_food_ref_code_check check (code ~ '^[A-Za-z0-9_-]{1,30}$'),
  constraint app_food_ref_name_check check (char_length(name) between 1 and 40 and name = btrim(name) and name !~ '[[:cntrl:]]'),
  constraint app_food_ref_base_check check (base_g > 0 and base_g <= 1000),
  constraint app_food_ref_serving_check check (serving_g is null or (serving_g > 0 and serving_g <= 3000)),
  constraint app_food_ref_kcal_check check (kcal >= 0 and kcal <= 1000),
  constraint app_food_ref_macro_check check (carb_g between 0 and 1000 and protein_g between 0 and 1000 and fat_g between 0 and 1000),
  constraint app_food_ref_source_check check (source ~ '^[a-z0-9_]{1,20}$')
);
create index app_food_ref_name_idx on public.app_food_ref (name);

alter table public.app_food_ref enable row level security;
revoke all on table public.app_food_ref from public, anon, authenticated, service_role;
grant select on table public.app_food_ref to authenticated;
create policy food_ref_signed_in_read on public.app_food_ref for select to authenticated
  using ((select auth.uid()) is not null);

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.app_food_ref'::regclass)
     or has_table_privilege('anon', 'public.app_food_ref', 'select,insert,update,delete,truncate,references,trigger')
     or has_any_column_privilege('anon', 'public.app_food_ref', 'select,insert,update,references')
     or has_table_privilege('service_role', 'public.app_food_ref', 'select,insert,update,delete,truncate,references,trigger')
     or has_any_column_privilege('service_role', 'public.app_food_ref', 'select,insert,update,references')
     or not has_table_privilege('authenticated', 'public.app_food_ref', 'select')
     or has_table_privilege('authenticated', 'public.app_food_ref', 'insert,update,delete,truncate,references,trigger')
     or has_any_column_privilege('authenticated', 'public.app_food_ref', 'insert,update,references')
     or (select count(*) from pg_policy where polrelid = 'public.app_food_ref'::regclass) <> 1
     or exists (select 1 from pg_policy where polrelid = 'public.app_food_ref'::regclass
                and (polcmd <> 'r' or polroles <> array[to_regrole('authenticated')::oid])) then
    raise exception 'FOOD_REF_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261212160000', 'food_ref', array['HAB-식사음주: app_food_ref (shared nutrition reference, no workspace column, RLS on, one select-only policy for signed-in authenticated, no insert/update/delete grants for any API role; rows loaded later by a separate approved migration). No function, no definer, no extension, no anon/PUBLIC/service_role.']);
commit;
