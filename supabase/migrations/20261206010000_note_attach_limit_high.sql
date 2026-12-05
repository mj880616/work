begin;
-- NOTE-첨부한도없애기 ②(DB): 노트 한 개에 붙는 첨부 개수 20개 상한을 없앤다(사용자 결정 2026-12-05 "한도를 없애"). 앱·Edge의 20개 검사는 #3585에서 이미 없어졌고, 남은 마지막 벽이 이 DB 검사다.
-- 바꾸는 것: 기존 표 app_notes의 검사 app_notes_attachments_check 하나를 같은 이름으로 다시 만든다.
--  · 개수 상한 20 → 1000(사람이 닿을 수 없는 비정상 입력 방어선. 완전 제거가 아니라 높은 한 줄).
--  · 20번째 뒤 칸은 OCR 글자 수를 칸마다 직접 막을 수 없으므로(PostgreSQL 정규식 반복 한도) attachments 전체 크기 16 MiB 상한(octet_length)을 더한다. 지금까지 가능한 최대치(20칸)는 약 1.3 MB라 기존 행은 모두 통과한다.
--  · 그 밖의 칸 모양 검사(drive_file_id·file_name·mime_type·size_bytes·ocr 내용)는 글자 그대로 같다.
-- 바꾸지 않는 것: 인증·RLS·정책·권한·트리거·함수·기존 행(데이터 변경 없음). Claude 연결 첨부 함수(20개 검사)는 이번 파일 밖이다(별도 결정 대기).
-- 앞 단계: 20261013034836_basket_photo_ocr_db(현재 검사의 정의)와 이후 노트 변경이 있어야 한다. 적용은 승인형 DB workflow 확장 규칙(ALTER TABLE 검사 교체)으로만 한다(이 브랜치는 적용 직전 정지).
-- 짝: docs/20261206010000_note_attach_limit_high.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_notes in access exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261206010000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261013034836' and name = 'basket_photo_ocr_db') <> 1
     or to_regclass('public.app_notes') is null
     or (select count(*) from pg_constraint where conrelid = 'public.app_notes'::regclass and conname = 'app_notes_attachments_check' and contype = 'c' and convalidated
          and pg_get_constraintdef(oid) like '%jsonb_array_length(attachments) <= 20)%' and pg_get_constraintdef(oid) like '%{19,ocr,text}%'
          and pg_get_constraintdef(oid) not like '%{20,ocr,text}%' and pg_get_constraintdef(oid) not like '%<= 1000)%') <> 1
     or (select count(*) from pg_constraint where connamespace = 'public'::regnamespace and conname = 'app_notes_attachments_check') <> 1
     or exists (select 1 from public.app_notes where octet_length(attachments::text) > 16777216 or jsonb_array_length(attachments) > 1000)
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_notes') and polname = 'notes_owner_all' and polpermissive) <> 1
     or (select count(*) from pg_class where oid = to_regclass('public.app_notes') and relrowsecurity and not relforcerowsecurity) <> 1
     or has_table_privilege('anon', 'public.app_notes', 'select,insert,update,delete')
     or (select count(*) from pg_class c join pg_roles r on r.rolname = current_user and (r.rolbypassrls or r.oid = c.relowner)
         where c.oid = to_regclass('public.app_notes')) <> 1 then
    raise exception 'NOTE_ATTACH_LIMIT_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_notes drop constraint app_notes_attachments_check;
alter table public.app_notes
add constraint app_notes_attachments_check check (
    case when jsonb_typeof(attachments) = 'array' then
      jsonb_array_length(attachments) <= 1000
      -- Strict top-level item check prevents lax auto-unwrapping nested arrays.
      and not jsonb_path_exists(attachments, 'strict $[*] ? (@.type() != "object")')
      and not jsonb_path_exists(attachments, '$[*] ? (
        @.type() != "object"
        || !exists(@.drive_file_id) || !exists(@.file_name)
        || !exists(@.mime_type) || !exists(@.size_bytes)
        || @.drive_file_id.type() != "string"
        || !(@.drive_file_id like_regex "^[A-Za-z0-9_-]{1,255}$")
        || @.file_name.type() != "string"
        || !(@.file_name like_regex "^.{1,255}$" flag "s")
        || @.mime_type.type() != "string"
        || !(@.mime_type like_regex "^[^/[:space:]]{1,127}/[^/[:space:]]{1,127}$")
        || @.size_bytes.type() != "number"
        || @.size_bytes < 1 || @.size_bytes > 104857600
        || @.size_bytes != @.size_bytes.floor()
      )')
      and not jsonb_path_exists(attachments, '$[*].keyvalue() ? (
        @.key != "drive_file_id" && @.key != "file_name"
        && @.key != "mime_type" && @.key != "size_bytes" && @.key != "ocr"
      )')
      -- Optional OCR extension. No custom helper in CHECK: the old service-role
      -- uploader must not require a new EXECUTE grant.
      and not jsonb_path_exists(attachments, 'strict $[*] ? (
        exists(@.ocr) && @.ocr.type() != "object"
      )')
      and not jsonb_path_exists(attachments, '$[*] ? (exists(@.ocr) && (
        (@.mime_type != "image/jpeg" && @.mime_type != "image/png")
        || !exists(@.ocr.state) || @.ocr.state.type() != "string"
        || (@.ocr.state != "unread" && @.ocr.state != "reading" && @.ocr.state != "done" && @.ocr.state != "empty" && @.ocr.state != "failed")
        || !exists(@.ocr.original_file_id) || @.ocr.original_file_id.type() != "string"
        || @.ocr.original_file_id != @.drive_file_id
        || !exists(@.ocr.cleanup_state) || @.ocr.cleanup_state.type() != "string"
        || (@.ocr.cleanup_state != "none" && @.ocr.cleanup_state != "create_pending" && @.ocr.cleanup_state != "create_unknown" && @.ocr.cleanup_state != "created" && @.ocr.cleanup_state != "delete_pending" && @.ocr.cleanup_state != "deleted" && @.ocr.cleanup_state != "delete_failed")
        || (exists(@.ocr.attempt_id) && (@.ocr.attempt_id.type() != "string" || !(@.ocr.attempt_id like_regex "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")))
        || (@.ocr.state != "unread" && !exists(@.ocr.attempt_id))
        || (exists(@.ocr.text) && @.ocr.text.type() != "string")
        || (@.ocr.state == "done" && (!exists(@.ocr.text) || @.ocr.text == ""))
        || ((@.ocr.state == "done" || @.ocr.state == "empty") && (@.ocr.cleanup_state == "none" || @.ocr.cleanup_state == "create_pending" || @.ocr.cleanup_state == "create_unknown"))
        || (@.ocr.state == "empty" && (!exists(@.ocr.text) || @.ocr.text != ""))
        || (@.ocr.state == "unread" && (exists(@.ocr.attempt_id) || exists(@.ocr.text) || exists(@.ocr.temp_document_id) || @.ocr.cleanup_state != "none"))
        || (exists(@.ocr.temp_document_id) && (@.ocr.temp_document_id.type() != "string" || !(@.ocr.temp_document_id like_regex "^[A-Za-z0-9_-]{1,255}$") || @.ocr.temp_document_id == @.drive_file_id))
        || ((@.ocr.cleanup_state == "created" || @.ocr.cleanup_state == "delete_pending" || @.ocr.cleanup_state == "deleted" || @.ocr.cleanup_state == "delete_failed") && !exists(@.ocr.temp_document_id))
        || ((@.ocr.cleanup_state == "none" || @.ocr.cleanup_state == "create_pending" || @.ocr.cleanup_state == "create_unknown") && exists(@.ocr.temp_document_id))
        || (exists(@.ocr.error_code) && (@.ocr.error_code.type() != "string" || !(@.ocr.error_code like_regex "^[A-Z][A-Z0-9_]{0,63}$")))
        || (exists(@.ocr.cleanup_error_code) && (@.ocr.cleanup_error_code.type() != "string" || !(@.ocr.cleanup_error_code like_regex "^[A-Z][A-Z0-9_]{0,63}$")))
      ))')
      and not jsonb_path_exists(attachments, '$[*].ocr.keyvalue() ? (
        @.key != "state" && @.key != "attempt_id" && @.key != "original_file_id"
        && @.key != "text" && @.key != "temp_document_id" && @.key != "cleanup_state"
        && @.key != "error_code" && @.key != "cleanup_error_code"
      )')
      -- 20번째까지(색인 0~19)는 칸마다 글자 수를 직접 막고, 그 뒤 칸은 아래 attachments 전체 크기 상한이 묶는다.
      -- PostgreSQL ARE rejects {0,16384}; do not replace this with a giant regex.
      and coalesce(length(attachments #>> '{0,ocr,text}') <= 16384 and octet_length(attachments #>> '{0,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{1,ocr,text}') <= 16384 and octet_length(attachments #>> '{1,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{2,ocr,text}') <= 16384 and octet_length(attachments #>> '{2,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{3,ocr,text}') <= 16384 and octet_length(attachments #>> '{3,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{4,ocr,text}') <= 16384 and octet_length(attachments #>> '{4,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{5,ocr,text}') <= 16384 and octet_length(attachments #>> '{5,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{6,ocr,text}') <= 16384 and octet_length(attachments #>> '{6,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{7,ocr,text}') <= 16384 and octet_length(attachments #>> '{7,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{8,ocr,text}') <= 16384 and octet_length(attachments #>> '{8,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{9,ocr,text}') <= 16384 and octet_length(attachments #>> '{9,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{10,ocr,text}') <= 16384 and octet_length(attachments #>> '{10,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{11,ocr,text}') <= 16384 and octet_length(attachments #>> '{11,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{12,ocr,text}') <= 16384 and octet_length(attachments #>> '{12,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{13,ocr,text}') <= 16384 and octet_length(attachments #>> '{13,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{14,ocr,text}') <= 16384 and octet_length(attachments #>> '{14,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{15,ocr,text}') <= 16384 and octet_length(attachments #>> '{15,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{16,ocr,text}') <= 16384 and octet_length(attachments #>> '{16,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{17,ocr,text}') <= 16384 and octet_length(attachments #>> '{17,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{18,ocr,text}') <= 16384 and octet_length(attachments #>> '{18,ocr,text}') <= 65536,true)
      and coalesce(length(attachments #>> '{19,ocr,text}') <= 16384 and octet_length(attachments #>> '{19,ocr,text}') <= 65536,true)
      -- 노트당 첨부 개수의 사람 쪽 한도는 없다(2026-12-05 사용자 결정). 1000개는 비정상 입력 방어선, 전체 크기 16 MiB는 칸 20번 뒤 OCR 글자의 방어선.
      and octet_length(attachments::text) <= 16777216
    else false end
  );

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261206010000', 'note_attach_limit_high', array['NOTE-첨부한도없애기 ②: app_notes_attachments_check 개수 상한 20 -> 1000, 전체 크기 16 MiB 상한 추가']);
commit;
