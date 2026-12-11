begin;
-- PHO3 ③(요청 #4092): 같은 날 가까운 시각에 찍은 사진의 내 찾는 말을 '추천'(점선 칩)으로 보이고, 사람이 ✕로 거절한 추천은 그 사진에 다시 안 보인다.
-- 추천 계산은 화면이 한다(이미 읽는 사진 목록·찾는 말 표). 서버에 새로 두는 것은 '이 사진에 이 말은 추천하지 않음' 한 줄뿐.
--  1) public.app_photo_word_skips(작업공간, 출처, 사진 열쇠, 낱말(작은 글자)) 한 줄. 출처·열쇠 모양은 app_photo_words와 같다.
-- 권한: 새 표 1개만, app_photo_words와 같은 모양. authenticated: 작업공간 소유자(private.app_is_workspace_owner)만, 정책 하나.
--   읽기·지우기, 넣기(작업공간·출처·열쇠·낱말). 고치기 없음. anon·PUBLIC·service_role: 없음.
-- 안 하는 것: 함수·트리거·기존 표·기존 자료 변경. 낱말 내용은 로그·확인 SQL에 나오지 않는다(사후 확인은 카탈로그만).
-- 짝 파일: docs/20261211082000_photo_word_skips.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261211082000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261130150000' and name = 'photo_words') <> 1
     or to_regclass('public.app_workspaces') is null
     or to_regclass('public.app_photo_word_skips') is not null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then
    raise exception 'PHOTO_WORD_SKIPS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

create table public.app_photo_word_skips (
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  source text not null,
  item_key text not null,
  word text not null,
  created_at timestamptz not null default now(),
  constraint app_photo_word_skips_pkey primary key (workspace_id, source, item_key, word),
  constraint app_photo_word_skips_source_check check (source in ('phone', 'onedrive', 'gdrive')),
  constraint app_photo_word_skips_key_check check (char_length(item_key) between 1 and 300),
  constraint app_photo_word_skips_word_check check (char_length(word) between 1 and 30 and word = lower(btrim(word)) and word !~ '[[:cntrl:]]')
);

alter table public.app_photo_word_skips enable row level security;
revoke all on table public.app_photo_word_skips from public, anon, authenticated, service_role;

grant select, delete on table public.app_photo_word_skips to authenticated;
grant insert (workspace_id, source, item_key, word) on table public.app_photo_word_skips to authenticated;

create policy photo_word_skips_owner_all on public.app_photo_word_skips for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));

do $$
declare t regclass := 'public.app_photo_word_skips'::regclass;
begin
  if not (select relrowsecurity from pg_class where oid = t)
     or has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger')
     or has_any_column_privilege('anon', t, 'select,insert,update,references')
     or has_table_privilege('service_role', t, 'select,insert,update,delete,truncate,references,trigger')
     or has_any_column_privilege('service_role', t, 'select,insert,update,references')
     or not has_table_privilege('authenticated', t, 'select,delete')
     or has_table_privilege('authenticated', t, 'insert,update,truncate,references,trigger')
     or has_any_column_privilege('authenticated', t, 'update')
     or not has_column_privilege('authenticated', t, 'word', 'insert')
     or has_column_privilege('authenticated', t, 'created_at', 'insert')
     or (select count(*) from pg_policy where polrelid = t) <> 1
     or exists (select 1 from pg_policy where polrelid = t and not (polroles = array[to_regrole('authenticated')::oid])) then
    raise exception 'PHOTO_WORD_SKIPS_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261211082000', 'photo_word_skips', array['PHO3 3: app_photo_word_skips (owner RLS, insert/select/delete only, no anon/PUBLIC/service_role) — refused nearby word suggestions']);
commit;
