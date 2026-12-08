begin;
-- V90-TG1 노트 태그 칸 ①(Expand, 이슈 #3777): 노트 표(app_notes)에 태그 칸 하나를 더한다.
-- 사용자 결정(2026-12-08): 노트 본문의 #글자는 태그가 아니다. 노트 고치기 창 아래 태그 칸에서 더하고·고치고·뺀 것만 태그다.
--   지금은 태그 원본이 본문(제목·raw_text)의 #낱말이라, 태그 칸에서 더하면 본문 끝에 '#낱말' 줄이 써진다. 그 원본을 이 칸으로 옮긴다.
-- 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"(또는 폰 경로 C)으로만 한다. 이 브랜치는 적용 직전 정지.
-- 선행: 20261203120000_note_parent(노트 표에 칸을 더한 앞 변경, 운영 적용됨) 적용 뒤.
--
-- 무엇: 칸 하나와 모양 검사 하나(Expand만, 기존 칸·기록·본문은 그대로).
--   tags text[] not null default '{}' — 이 노트의 태그(앞의 # 없이). 기존 행은 모두 빈 목록(기본값이 상수라 표를 다시 쓰지 않는다).
--   검사 app_notes_tags_check: 비었거나, 50개 이하·1차원·빈 칸(null) 없음·낱말 안 줄바꿈 없음이고, 낱말마다
--     1~40자, 쓸 수 있는 글자는 ASCII 글자·숫자·_·- 와 ASCII 밖 글자(띄어쓰기 종류 빼고), '-'로 시작하지 않음,
--     숫자·_·-만으로 된 낱말이 아님(글자가 하나는 있어야 함). 화면 규칙(app/note-tags.mjs cleanTagInput)이 더 좁고, 이 검사는 서버 안전망이다.
--   같은 태그 두 번(대소문자 무시)은 화면이 저장 전에 하나로 합친다(검사 식에서 표를 다시 읽을 수 없어 서버 검사는 모양만 본다).
-- 기존 본문 #태그를 이 칸으로 옮기는 한 번 정리는 이 파일에 넣지 않는다: 화면(PR ②) 배포 뒤 커맨드센터가 별도 migration으로 한다
--   (옛 화면이 아직 본문에 #태그를 쓰는 동안 옮기면 그 사이 붙인 태그를 놓친다).
-- 권한: 표 grant 변경 없음(기존 표 단위 권한 그대로 — 새 칸도 owner 정책 notes_owner_all·휴지통 정책 그대로). 정책·함수·트리거·색인 추가 없음. anon·PUBLIC 권한 없음.
-- 짝 파일: docs/20261208210000_note_tags_column.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_notes in access exclusive mode;

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다(pg_catalog와 migration 기록만 읽는다).
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261208210000')
     or (select count(*) from supabase_migrations.schema_migrations
         where version = '20261203120000' and name = 'note_parent') <> 1
     or to_regclass('public.app_notes') is null
     -- 새 칸·검사가 아직 없다.
     or exists (select 1 from pg_attribute where attrelid = 'public.app_notes'::regclass and attname = 'tags' and not attisdropped)
     or exists (select 1 from pg_constraint where conrelid = 'public.app_notes'::regclass and conname = 'app_notes_tags_check')
     -- 노트 표: RLS 켜짐(force 아님), 정책은 owner(넓히는 것 하나) + 휴지통 숨김(좁히는 것 하나)뿐.
     or (select count(*) from pg_class where oid = 'public.app_notes'::regclass and relrowsecurity and not relforcerowsecurity) <> 1
     or (select count(*) from pg_policy where polrelid = 'public.app_notes'::regclass) <> 2
     or (select count(*) from pg_policy where polrelid = 'public.app_notes'::regclass and polname = 'notes_owner_all' and polpermissive
         and polcmd = '*' and polroles = array['authenticated'::regrole]::oid[]) <> 1
     or (select count(*) from pg_policy where polrelid = 'public.app_notes'::regclass and polname = 'app_notes_trash_hidden' and not polpermissive) <> 1
     -- anon 표 권한 없음, authenticated는 표 단위 읽기·쓰기 그대로.
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or not has_table_privilege('authenticated', 'public.app_notes', 'select,insert,update,delete') then
    raise exception 'NOTE_TAGS_COLUMN_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_notes
  add column tags text[] not null default '{}',
  add constraint app_notes_tags_check check (
    cardinality(tags) = 0 or coalesce(
      cardinality(tags) <= 50
      and array_ndims(tags) = 1
      and array_position(tags, null) is null
      -- 낱말 안에 줄바꿈이 있으면 이어 붙인 글에서 낱말 수가 늘어난다(아래 모양 검사가 낱말을 줄바꿈으로 나눠 보므로 먼저 막는다).
      and cardinality(string_to_array(array_to_string(tags, chr(10)), chr(10))) = cardinality(tags)
      and array_to_string(tags, chr(10)) ~ '^(?!-)(?![0-9_\-]*(\n|$))[^\x01-\x2c\x2e\x2f\x3a-\x40\x5b-\x5e\x60\x7b-\x7f   -​    　﻿]{1,40}(\n(?!-)(?![0-9_\-]*(\n|$))[^\x01-\x2c\x2e\x2f\x3a-\x40\x5b-\x5e\x60\x7b-\x7f   -​    　﻿]{1,40})*$', false));

-- 사후 확인: 권한 경계 그대로, 새 칸은 text[]·not null·기본값 '{}'·칸 단위 권한 없음·모두 빈 목록, 검사 하나(검증됨),
-- 정책 두 개 그대로. 다르면 전체 취소.
do $$
begin
  if (select count(*) from pg_class where oid = 'public.app_notes'::regclass and relrowsecurity and not relforcerowsecurity) <> 1
     or (select count(*) from pg_policy where polrelid = 'public.app_notes'::regclass) <> 2
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or (select count(*) from pg_attribute a join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
         where a.attrelid = 'public.app_notes'::regclass and a.attname = 'tags' and not a.attisdropped
           and a.atttypid = 'text[]'::regtype and a.attnotnull and a.attacl is null
           and pg_get_expr(d.adbin, d.adrelid) = '''{}''::text[]') <> 1
     or (select count(*) from pg_constraint where conrelid = 'public.app_notes'::regclass
         and conname = 'app_notes_tags_check' and contype = 'c' and convalidated) <> 1
     or exists (select 1 from public.app_notes where cardinality(tags) <> 0) then
    raise exception 'NOTE_TAGS_COLUMN_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261208210000', 'note_tags_column', array['V90-TG1: app_notes.tags text[] not null default {} + shape CHECK (<= 50 words, 1-40 chars each), no grants/policies/functions/triggers/indexes']);
commit;
