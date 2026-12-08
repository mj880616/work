begin;
-- 20261208140000_meeting_doc_columns의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 칸 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 이번에 만든 것만 지운다: 검사 2개·칸 2개(transcript_doc·notes_doc)·이번 기록 1행. 기존 표·정책·권한·다른 칸·사업 보고 글자에는 손대지 않는다.
-- 서식 문서가 저장된 보고가 하나라도 있으면(화면이 쓰기 시작한 뒤) 멈춘다: 칸을 지우면 그 서식이 사라지기 때문이다(글자 칸의 글은 그대로 남는다).
-- 그런 경우: ① 화면을 서식 칸을 쓰지 않는 판(이 PR 앞 main 커밋)으로 되돌림 — 화면은 서식 칸이 없거나 비어 있으면 글자를 읽는다
--   ② 서식을 버려도 된다고 사용자가 정하면, 그 칸을 비우는 쓰기는 커맨드센터가 별도로 승인한 SQL로만 한 뒤 이 파일을 다시 실행.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_meetings in access exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261208140000' and name = 'meeting_doc_columns') <> 1 then
    raise exception 'MEETING_DOC_COLUMNS_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_meetings where transcript_doc is not null or notes_doc is not null) then
    raise exception 'MEETING_DOC_COLUMNS_ROLLBACK_BLOCKED: reports with a saved format; roll the screen back first';
  end if;
end
$$;

alter table public.app_meetings drop constraint app_meetings_transcript_doc_check;
alter table public.app_meetings drop constraint app_meetings_notes_doc_check;
alter table public.app_meetings drop column transcript_doc;
alter table public.app_meetings drop column notes_doc;

delete from supabase_migrations.schema_migrations
  where version = '20261208140000' and name = 'meeting_doc_columns';
commit;
