begin;
-- 20261218180000_note_attach_taken_at의 짝 되돌리기. app_notes_attachments_check를 20261206010000_note_attach_limit_high의 정의로 되돌리고 이번 기록 1행을 지운다.
-- 찍은 시각(taken_at)이 든 첨부가 하나라도 있으면 자료를 고치거나 지우지 않고 멈춘다(그 노트가 옛 검사를 어기게 되므로).
-- 정책·권한·트리거·함수·노트 행은 건드리지 않는다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_notes in access exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261218180000' and name = 'note_attach_taken_at') <> 1 then
    raise exception 'NOTE_ATTACH_TAKEN_AT_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_notes where jsonb_path_exists(attachments, '$[*].taken_at')) then
    raise exception 'NOTE_ATTACH_TAKEN_AT_ROLLBACK_BLOCKED: attachments with taken_at exist; keep the new check';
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

delete from supabase_migrations.schema_migrations where version = '20261218180000' and name = 'note_attach_taken_at';
commit;
