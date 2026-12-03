begin;
-- 20261203120000_note_parent의 짝 되돌리기. 입력 길목 트리거·함수·색인·검사·parent_note_id 칸과 이번 기록 1행을 지운다.
-- 하위 노트가 하나라도 있으면(parent_note_id가 채워진 행) 데이터를 지우지 않고 멈춘다: 먼저 화면 쓰임을 끊고 그 연결을 어떻게 할지 정한 뒤 다시 계획한다.
-- 노트 행·본문·정책·권한·휴지통 트리거는 건드리지 않는다.
-- SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 트리거 삭제를 받지 않는다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_notes in access exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261203120000' and name = 'note_parent') <> 1 then
    raise exception 'NOTE_PARENT_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_notes where parent_note_id is not null) then
    raise exception 'NOTE_PARENT_ROLLBACK_BLOCKED: sub-notes exist; keep the column';
  end if;
end
$$;

drop trigger if exists app_notes_parent_guard on public.app_notes;
drop function if exists private.app_note_parent_guard();
drop index if exists public.app_notes_parent_idx;
alter table public.app_notes drop constraint if exists app_notes_parent_not_self;
alter table public.app_notes drop column if exists parent_note_id;

delete from supabase_migrations.schema_migrations where version = '20261203120000' and name = 'note_parent';
commit;
