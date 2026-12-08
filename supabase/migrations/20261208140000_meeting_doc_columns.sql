begin;
-- V90-BR1 사업 보고 서식 저장 ①(Expand, 이슈 #3757): 사업 보고 표(app_meetings)에 서식 문서 칸 두 개를 더한다.
-- 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"(또는 폰 경로 C)으로만 한다. 이 브랜치는 적용 직전 정지.
-- 선행: 20261110231000_bizreport_meeting_attendees(같은 표에 칸을 더한 앞 변경 — 이 파일의 본보기) 적용 뒤.
--
-- 왜: 지금 결과 원문·특이사항은 글자 칸(transcript_text·notes)만 있어, 큰 쓰기 창의 서식 문서를 마크다운 글자로 바꿔 넣는다.
--   마크다운 표는 칸 안 여러 줄을 담지 못하고 빈 줄을 '&nbsp;'로 적어서, 작은 칸에 기호가 보이고 보기 화면에서 서식이 깨진다.
--   노트·담당조직 기록·프로젝트 기록처럼(20261023233000_ed_format_columns) 서식 문서를 그대로 저장할 칸을 둔다.
-- 무엇: 칸 두 개와 모양 검사 두 개(Expand만, 기존 칸·기록은 그대로).
--   transcript_doc jsonb null — 결과 원문(transcript_text)의 서식 문서. notes_doc jsonb null — 특이사항(notes)의 서식 문서.
--   비어 있지 않으면 {"v":"ed1","doc":{"content":[…]}} 모양의 객체이고 글자로 1 MiB(1,048,576바이트)까지(노트 doc 칸과 같은 검사).
--   글자 칸(transcript_text·notes)은 그대로 원본 사본이다: 화면이 저장할 때마다 서식 문서에서 뽑은 글자를 함께 넣으므로
--   검색·AI·주간 보고·업무일지·Drive 요약·백업·전사(받아쓰기)처럼 글자를 읽는 곳은 하나도 바뀌지 않는다.
--   글자만 고치는 다른 길(전사 붙이기·합치기 되돌리기 등)이 글자를 바꾸면 화면은 서식 문서가 글자와 어긋난 것을 알아보고 글자를 읽는다.
--   기존 행은 모두 null(지금 화면 그대로). 기본값 없음이라 표를 다시 쓰지 않는다.
-- 권한: 표 grant 변경 없음(기존 표 단위 권한 그대로 — 새 칸도 소유자만 읽고 씀). 정책·함수·트리거·색인 추가 없음. anon·PUBLIC 권한 없음.
-- 짝 파일: docs/20261208140000_meeting_doc_columns.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_meetings in access exclusive mode;

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다(pg_catalog만 읽는다).
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261208140000')
     or (select count(*) from supabase_migrations.schema_migrations
         where version = '20261110231000' and name = 'bizreport_meeting_attendees') <> 1
     or to_regclass('public.app_meetings') is null
     -- 글자 칸 두 개는 text로 있다.
     or (select count(*) from pg_attribute where attrelid = 'public.app_meetings'::regclass and not attisdropped
         and attname in ('transcript_text', 'notes') and atttypid = 'text'::regtype) <> 2
     -- 새 칸·검사가 아직 없다.
     or exists (select 1 from pg_attribute where attrelid = 'public.app_meetings'::regclass and not attisdropped
         and attname in ('transcript_doc', 'notes_doc'))
     or exists (select 1 from pg_constraint where conrelid = 'public.app_meetings'::regclass
         and conname in ('app_meetings_transcript_doc_check', 'app_meetings_notes_doc_check'))
     -- app_meetings: RLS 켜짐, anon·PUBLIC 표 권한 없음.
     or exists (select 1 from pg_class where oid = 'public.app_meetings'::regclass and not relrowsecurity)
     or exists (select 1 from pg_class where oid = 'public.app_meetings'::regclass and relacl::text ~ '(^|[{,])(anon)?=')
     -- 넓히는(permissive) 정책은 task12a 한 개 그대로(소유자만).
     or (select count(*) from pg_policy where polrelid = 'public.app_meetings'::regclass and polpermissive) <> 1
     or not exists (select 1 from pg_policy where polrelid = 'public.app_meetings'::regclass
         and polname = 'task12a_owner_all' and polpermissive and polcmd = '*'
         and polroles = array['authenticated'::regrole]::oid[]
         and regexp_replace(pg_get_expr(polqual, polrelid), '[\s()]', '', 'g') = 'private.app_is_workspace_ownerworkspace_id'
         and regexp_replace(pg_get_expr(polwithcheck, polrelid), '[\s()]', '', 'g') = 'private.app_is_workspace_ownerworkspace_id') then
    raise exception 'MEETING_DOC_COLUMNS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_meetings
  add column transcript_doc jsonb,
  add column notes_doc jsonb,
  add constraint app_meetings_transcript_doc_check check (
    transcript_doc is null or coalesce(
      jsonb_typeof(transcript_doc) = 'object'
      and transcript_doc ->> 'v' = 'ed1'
      and jsonb_typeof(transcript_doc -> 'doc' -> 'content') = 'array'
      and octet_length(transcript_doc::text) <= 1048576, false)),
  add constraint app_meetings_notes_doc_check check (
    notes_doc is null or coalesce(
      jsonb_typeof(notes_doc) = 'object'
      and notes_doc ->> 'v' = 'ed1'
      and jsonb_typeof(notes_doc -> 'doc' -> 'content') = 'array'
      and octet_length(notes_doc::text) <= 1048576, false));

-- 사후 확인: 권한 경계 그대로, 새 칸 두 개는 jsonb·null 허용·기본값 없음·칸 단위 권한 없음·모두 null, 검사 두 개(검증됨),
-- 넓히는 정책은 여전히 하나. 다르면 전체 취소.
do $$
begin
  if exists (select 1 from pg_class where oid = 'public.app_meetings'::regclass and not relrowsecurity)
     or exists (select 1 from pg_class where oid = 'public.app_meetings'::regclass and relacl::text ~ '(^|[{,])(anon)?=')
     or (select count(*) from pg_policy where polrelid = 'public.app_meetings'::regclass and polpermissive) <> 1
     or (select count(*) from pg_attribute a
         where a.attrelid = 'public.app_meetings'::regclass and not a.attisdropped and a.attname in ('transcript_doc', 'notes_doc')
           and a.atttypid = 'jsonb'::regtype and not a.attnotnull and not a.atthasdef and a.attacl is null) <> 2
     or (select count(*) from pg_constraint where conrelid = 'public.app_meetings'::regclass
         and conname in ('app_meetings_transcript_doc_check', 'app_meetings_notes_doc_check') and contype = 'c' and convalidated) <> 2
     or exists (select 1 from public.app_meetings where transcript_doc is not null or notes_doc is not null) then
    raise exception 'MEETING_DOC_COLUMNS_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261208140000', 'meeting_doc_columns', array['V90-BR1: app_meetings.transcript_doc + notes_doc jsonb null + ed1 shape CHECK (<= 1 MiB), no grants/policies/functions/triggers/indexes']);
commit;
