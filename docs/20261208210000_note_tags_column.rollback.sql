begin;
-- 20261208210000_note_tags_column의 짝 되돌리기. 검사 app_notes_tags_check·tags 칸과 이번 기록 1행을 지운다.
-- 태그가 하나라도 든 노트가 있으면(tags가 비지 않은 행) 태그를 지우지 않고 멈춘다: 먼저 화면이 이 칸을 쓰지 않게 되돌리고
-- 그 태그를 어떻게 할지(본문으로 되돌려 쓰기 등) 정한 뒤 다시 계획한다. 노트 행·본문·정책·권한은 건드리지 않는다.
-- SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 확인 DO 블록이 든 이 파일을 받지 않는다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_notes in access exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261208210000' and name = 'note_tags_column') <> 1 then
    raise exception 'NOTE_TAGS_COLUMN_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_notes where cardinality(tags) <> 0) then
    raise exception 'NOTE_TAGS_COLUMN_ROLLBACK_BLOCKED: notes with tags exist; keep the column';
  end if;
end
$$;

alter table public.app_notes drop constraint if exists app_notes_tags_check;
alter table public.app_notes drop column if exists tags;

delete from supabase_migrations.schema_migrations where version = '20261208210000' and name = 'note_tags_column';
commit;
