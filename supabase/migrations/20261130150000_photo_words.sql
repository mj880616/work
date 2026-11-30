begin;
-- S73-127 PHOTO-찾는말 ① DB: 사진마다 '찾는 말'(낱말) 표 하나. 설계 docs/design/photo-search-index.md 2절(PR #3412).
-- 사용자 결정(2026-11-30 23:12~23:14, PR #3412 댓글): 정보 수정 칸은 시안 A(찾는 말 칩 따로, 자동/직접 구분, 지운 자동 말은 다시 안 붙음),
--   폰 앱 '폰 사진 찾는 말 만들기' 기본 켬, 찾는 말은 서버 목록에 저장(사진 파일 안 키워드 칸에 쓰지 않음).
--  1) public.app_photo_words(새): (작업공간, 출처, 사진 열쇠, 낱말) 한 줄. 출처 phone·onedrive·gdrive, 열쇠는 앨범 표와 같은 값.
--     origin auto(폰 인식 또는 같은 사진의 구글 드라이브 낱말 이어 붙이기) / me(사람이 넣음). auto는 label(어디서 왔는지: 'mlkit:<번호>'·'gd:<파일 id>') 필수.
--     hidden_at = 사람이 지운 자동 말(줄은 남겨 폰이 같은 낱말을 다시 넣어도 겹침 무시로 살아나지 않음).
-- 권한: 새 표 1개만, 앨범 표(20261029150000_photo_tags)와 같은 모양.
--   authenticated: 작업공간 소유자(private.app_is_workspace_owner)만, 정책 하나.
--     읽기·지우기, 넣기(작업공간·출처·열쇠·낱말·origin·label·score·찍은 날), 고치기(낱말·origin·hidden_at·고친 시각). 작업공간·출처·열쇠는 못 고친다.
--   anon·PUBLIC·service_role: 없음(Edge는 이 표를 읽지 않는다. 찾기는 다음 단계의 SECURITY INVOKER 함수가 주인 RLS 그대로 읽는다).
-- 사진 파일·작은 그림은 여기 없다. 낱말 내용은 로그·확인 SQL에 나오지 않는다(사후 확인은 카탈로그만).
-- 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"(또는 폰 경로 C)으로만 한다. 이 브랜치는 적용 직전 정지.
-- 안 하는 것: 함수·트리거·기존 표·기존 자료 변경. 한 사진 낱말 개수 상한은 DB로 막지 않는다(폰·화면이 지킴, 설계 2-1).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261130150000')
     or to_regclass('public.app_workspaces') is null
     or to_regclass('public.app_photo_words') is not null
     or not exists (select 1 from pg_proc
         where oid = to_regprocedure('private.app_is_workspace_owner(uuid)') and prosecdef) then
    raise exception 'PHOTO_WORDS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

create table public.app_photo_words (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  source text not null,
  item_key text not null,
  word text not null,
  origin text not null default 'me',
  label text,
  score real,
  hidden_at timestamptz,
  taken_day date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint app_photo_words_source_check check (source in ('phone', 'onedrive', 'gdrive')),
  constraint app_photo_words_key_check check (char_length(item_key) between 1 and 300),
  constraint app_photo_words_word_check check (char_length(word) between 1 and 30 and word = btrim(word) and word !~ '[[:cntrl:]]'),
  constraint app_photo_words_origin_check check (origin in ('auto', 'me')),
  constraint app_photo_words_label_check check ((label is null or (char_length(label) between 1 and 120 and label !~ '[[:cntrl:][:space:]]'))
    and (origin = 'me' or label is not null)),
  constraint app_photo_words_score_check check (score is null or (score >= 0 and score <= 1)),
  constraint app_photo_words_hidden_check check (hidden_at is null or origin = 'auto'),
  constraint app_photo_words_unique unique (workspace_id, source, item_key, word)
);
create index app_photo_words_word_idx on public.app_photo_words(workspace_id, lower(word) text_pattern_ops) where hidden_at is null;
create index app_photo_words_item_idx on public.app_photo_words(workspace_id, source, item_key);

alter table public.app_photo_words enable row level security;
revoke all on table public.app_photo_words from public, anon, authenticated, service_role;

grant select, delete on table public.app_photo_words to authenticated;
grant insert (workspace_id, source, item_key, word, origin, label, score, taken_day) on table public.app_photo_words to authenticated;
grant update (word, origin, hidden_at, updated_at) on table public.app_photo_words to authenticated;

create policy photo_words_owner_all on public.app_photo_words for all to authenticated
  using (private.app_is_workspace_owner(workspace_id))
  with check (private.app_is_workspace_owner(workspace_id));

-- 사후 확인: RLS 켜짐·authenticated 정책 하나, anon·PUBLIC·service_role 권한 없음,
-- 작업공간·출처·열쇠·label·score는 고치기 불가, hidden_at은 넣기 불가. 다르면 전체 취소.
do $$
declare t regclass := 'public.app_photo_words'::regclass;
begin
  if not (select relrowsecurity from pg_class where oid = t)
     or exists (select 1 from pg_class where oid = t and relacl::text ~ '(^|[{,])(anon)?=')
     or exists (select 1 from pg_attribute where attrelid = t and attacl::text ~ '(^|[{,])(anon)?=')
     or has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger')
     or has_any_column_privilege('anon', t, 'select,insert,update,references')
     or has_table_privilege('service_role', t, 'select,insert,update,delete,truncate,references,trigger')
     or has_any_column_privilege('service_role', t, 'select,insert,update,references')
     or not has_table_privilege('authenticated', t, 'select,delete')
     or has_table_privilege('authenticated', t, 'insert,update,truncate,references,trigger')
     or not has_column_privilege('authenticated', t, 'word', 'insert')
     or has_column_privilege('authenticated', t, 'id', 'insert')
     or has_column_privilege('authenticated', t, 'hidden_at', 'insert')
     or not has_column_privilege('authenticated', t, 'hidden_at', 'update')
     or has_column_privilege('authenticated', t, 'workspace_id', 'update')
     or has_column_privilege('authenticated', t, 'item_key', 'update')
     or has_column_privilege('authenticated', t, 'source', 'update')
     or has_column_privilege('authenticated', t, 'label', 'update')
     or (select count(*) from pg_policy where polrelid = t) <> 1
     or exists (select 1 from pg_policy where polrelid = t and not (polroles = array[to_regrole('authenticated')::oid])) then
    raise exception 'PHOTO_WORDS_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261130150000', 'photo_words', array['PHOTO-찾는말 1: app_photo_words (owner RLS, column grants like photo tags, no anon/PUBLIC/service_role, hidden auto words stay)']);
commit;
