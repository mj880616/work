begin;
-- PHO3 ②(요청 #4092, 사용자 12/11 07:20~07:22 '모두 필요'): 사진 자동 찾는 말이 사용자가 고친·지운 말을 보고 배운다. 작업공간 안에서만, 서버 저장.
-- 무엇:
--  1) 새 표 public.app_photo_word_fixes(작업공간, 자동 말(작은 글자) 한 줄): to_word = 사용자가 그 자동 말을 고쳐 단 말(없으면 지우기만),
--     hides = 그 자동 말을 지운 사진 수(지우면 +1, 되돌리거나 다시 내 말로 넣으면 -1, 0 밑으로 안 감).
--     RLS 켜짐, authenticated는 읽기만(작업공간 주인 정책 하나). 쓰기는 아래 함수·트리거만.
--  2) 새 함수 public.app_photo_word_learn(p_workspace uuid, p_from text, p_to text) -> void
--     자동 말을 다른 말로 고쳤을 때 화면이 부른다: (자동 말 → 고친 말) 짝을 기록(같은 자동 말이면 마지막 짝으로 바꿈). 작업공간 주인만.
--  3) 트리거 함수 private.app_photo_words_auto_fix() + BEFORE INSERT 트리거(app_photo_words, origin auto 줄만):
--     ㄱ. 같은 사진에서 같은 말(큰·작은 글자 같게)을 사람이 지운 적이 있으면 넣지 않음(지운 자동 말은 다시 안 붙음 — 지금 규칙을 글자 크기까지).
--     ㄴ. 짝이 있으면 고친 말로 바꿔 넣음(그 사진에 그 말이 이미 있거나 지운 적이 있으면 넣지 않음). 줄은 그대로 자동 말(origin auto·label 그대로).
--     ㄷ. 짝 없이 지우기만 한 자동 말이 3장 이상이면 이 작업공간에서는 더 붙이지 않음.
--  4) 트리거 함수 private.app_photo_words_hide_count() + AFTER UPDATE OF hidden_at 트리거: 자동 말 줄의 숨김이 바뀌면 hides를 하나 늘리거나 줄인다.
-- 세 함수 모두 SECURITY DEFINER·빈 search_path. learn은 authenticated만 실행, 두 트리거 함수는 실행권 없음. 트리거는 넣는·고치는 줄의 작업공간만 본다(주인 확인 뒤).
-- 남의 작업공간: 표는 주인 정책, 함수는 주인 확인(42501), 트리거는 주인이 아니면 아무것도 하지 않음(그 줄은 기존 RLS가 거절).
-- 안 하는 것: 기존 정책·표 권한·기존 줄 변경, 지난 지우기 소급(이번 뒤 지우기부터 셈), anon·PUBLIC 권한, RLS 약화, rtw_* 객체. 얼굴 정보 없음.
-- 앞 단계: 20261130150000_photo_words.
-- 짝 파일: docs/20261211081000_photo_word_fixes.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261211081000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261130150000' and name = 'photo_words') <> 1
     or to_regclass('public.app_photo_words') is null
     or to_regclass('public.app_photo_word_fixes') is not null
     or to_regprocedure('public.app_photo_word_learn(uuid,text,text)') is not null
     or to_regprocedure('private.app_photo_words_auto_fix()') is not null
     or to_regprocedure('private.app_photo_words_hide_count()') is not null
     or exists (select 1 from pg_trigger where tgname in ('app_photo_words_auto_fix', 'app_photo_words_hide_count'))
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_photo_words') and not attisdropped
         and attname in ('workspace_id', 'source', 'item_key', 'word', 'origin', 'hidden_at')) <> 6
     or to_regclass('public.app_workspaces') is null
     or not exists (select 1 from pg_proc where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then
    raise exception 'PHOTO_WORD_FIXES_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

-- 1) 고친 짝·지운 수(작업공간 × 자동 말 하나에 한 줄).
create table public.app_photo_word_fixes (
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  from_word text not null,
  to_word text,
  hides integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint app_photo_word_fixes_pkey primary key (workspace_id, from_word),
  constraint app_photo_word_fixes_from_check check (char_length(from_word) between 1 and 30 and from_word = lower(btrim(from_word)) and from_word !~ '[[:cntrl:]]'),
  constraint app_photo_word_fixes_to_check check (to_word is null or (char_length(to_word) between 1 and 30 and to_word = btrim(to_word) and to_word !~ '[[:cntrl:]]' and lower(to_word) <> from_word)),
  constraint app_photo_word_fixes_hides_check check (hides >= 0)
);
alter table public.app_photo_word_fixes enable row level security;
revoke all on table public.app_photo_word_fixes from public, anon, authenticated, service_role;
grant select on table public.app_photo_word_fixes to authenticated;
create policy photo_word_fixes_owner_read on public.app_photo_word_fixes for select to authenticated
  using (private.app_is_workspace_owner(workspace_id));

-- 2) 짝 기록(자동 말을 다른 말로 고쳤을 때).
create function public.app_photo_word_learn(p_workspace uuid, p_from text, p_to text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  f text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_from, '')));
  w text := pg_catalog.btrim(coalesce(p_to, ''));
begin
  if p_workspace is null or not private.app_is_workspace_owner(p_workspace) then
    raise exception using errcode = '42501', message = 'PHOTO_WORD_LEARN_FORBIDDEN';
  end if;
  if pg_catalog.char_length(f) not between 1 and 30 or pg_catalog.char_length(w) not between 1 and 30
     or f ~ '[[:cntrl:]]' or w ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'PHOTO_WORD_LEARN_ARGS';
  end if;
  if pg_catalog.lower(w) = f then
    return;
  end if;
  insert into public.app_photo_word_fixes as x (workspace_id, from_word, to_word, updated_at)
  values (p_workspace, f, w, pg_catalog.now())
  on conflict (workspace_id, from_word) do update set to_word = excluded.to_word, updated_at = excluded.updated_at
   where x.workspace_id = excluded.workspace_id;
end
$$;
revoke all on function public.app_photo_word_learn(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.app_photo_word_learn(uuid, text, text) to authenticated;

-- 3) 자동 말을 넣기 전에: 지운 말은 다시 안 붙음, 짝이면 고친 말로, 자주 지운 말은 안 붙음.
create function private.app_photo_words_auto_fix()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  fix record;
  w text;
begin
  if new.origin is distinct from 'auto' or new.word is null or not private.app_is_workspace_owner(new.workspace_id) then
    return new;
  end if;
  if exists (select 1 from public.app_photo_words p
              where p.workspace_id = new.workspace_id and p.source = new.source and p.item_key = new.item_key
                and pg_catalog.lower(p.word) = pg_catalog.lower(new.word) and p.hidden_at is not null) then
    return null;
  end if;
  select x.to_word, x.hides into fix from public.app_photo_word_fixes x
   where x.workspace_id = new.workspace_id and x.from_word = pg_catalog.lower(new.word);
  if not found then
    return new;
  end if;
  if fix.to_word is not null then
    w := fix.to_word;
    if exists (select 1 from public.app_photo_words p
                where p.workspace_id = new.workspace_id and p.source = new.source and p.item_key = new.item_key
                  and pg_catalog.lower(p.word) = pg_catalog.lower(w)) then
      return null;
    end if;
    new.word := w;
    return new;
  end if;
  if fix.hides >= 3 then
    return null;
  end if;
  return new;
end
$$;
revoke all on function private.app_photo_words_auto_fix() from public, anon, authenticated, service_role;

create trigger app_photo_words_auto_fix
before insert on public.app_photo_words
for each row execute function private.app_photo_words_auto_fix();

-- 4) 자동 말을 지우거나(숨김) 되돌리면 그 말의 지운 수를 늘리고 줄인다.
create function private.app_photo_words_hide_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  f text;
begin
  if old.origin is distinct from 'auto' or (old.hidden_at is null) = (new.hidden_at is null)
     or not private.app_is_workspace_owner(new.workspace_id) then
    return null;
  end if;
  f := pg_catalog.lower(pg_catalog.btrim(old.word));
  if pg_catalog.char_length(f) not between 1 and 30 then
    return null;
  end if;
  if new.hidden_at is not null then
    insert into public.app_photo_word_fixes as x (workspace_id, from_word, hides, updated_at)
    values (new.workspace_id, f, 1, pg_catalog.now())
    on conflict (workspace_id, from_word) do update set hides = x.hides + 1, updated_at = excluded.updated_at
     where x.workspace_id = excluded.workspace_id;
  else
    update public.app_photo_word_fixes x set hides = greatest(x.hides - 1, 0), updated_at = pg_catalog.now()
     where x.workspace_id = new.workspace_id and x.from_word = f;
  end if;
  return null;
end
$$;
revoke all on function private.app_photo_words_hide_count() from public, anon, authenticated, service_role;

create trigger app_photo_words_hide_count
after update of hidden_at on public.app_photo_words
for each row execute function private.app_photo_words_hide_count();

do $$
declare t regclass := 'public.app_photo_word_fixes'::regclass;
begin
  if not (select relrowsecurity from pg_class where oid = t)
     or (select count(*) from pg_policy where polrelid = t) <> 1
     or exists (select 1 from pg_policy where polrelid = t and (polcmd <> 'r' or not (polroles = array[to_regrole('authenticated')::oid])))
     or not has_table_privilege('authenticated', t, 'select')
     or has_table_privilege('authenticated', t, 'insert,update,delete,truncate,references,trigger')
     or has_any_column_privilege('authenticated', t, 'insert,update')
     or has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('service_role', t, 'select,insert,update,delete,truncate,references,trigger')
     or not exists (select 1 from pg_proc where oid = to_regprocedure('public.app_photo_word_learn(uuid,text,text)') and prosecdef
                    and proconfig = array['search_path=""'] and has_function_privilege('authenticated', oid, 'execute')
                    and not has_function_privilege('anon', oid, 'execute') and not has_function_privilege('service_role', oid, 'execute'))
     or (select count(*) from pg_proc where oid in (to_regprocedure('private.app_photo_words_auto_fix()'), to_regprocedure('private.app_photo_words_hide_count()'))
         and prosecdef and proconfig = array['search_path=""'] and not has_function_privilege('authenticated', oid, 'execute')
         and not has_function_privilege('anon', oid, 'execute') and not has_function_privilege('service_role', oid, 'execute')) <> 2
     or (select count(*) from pg_trigger where tgrelid = to_regclass('public.app_photo_words') and tgenabled = 'O'
         and tgname in ('app_photo_words_auto_fix', 'app_photo_words_hide_count')) <> 2
     or not (select relrowsecurity from pg_class where oid = to_regclass('public.app_photo_words')) then
    raise exception 'PHOTO_WORD_FIXES_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261211081000', 'photo_word_fixes', array['PHO3 2: app_photo_word_fixes (owner read only), app_photo_word_learn (definer, owner), auto word insert trigger (hidden stays out, learned fix, often removed stops), hide count trigger']);
commit;
