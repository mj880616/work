begin;
-- 20261217193000_reading_note의 짝 되돌리기(SQL Editor 새 쿼리 창 — 폰 경로 C 가능).
-- 되돌리기 전에 [직접 쓰기] 화면(SAVEDWRITE ②)을 이전 판으로 먼저 되돌린다(아직 배포 전이면 바로 실행).
-- 노트 줄(직접 쓴 글, 휴지통 포함)이 하나라도 있으면 멈춘다 — 지우지 않는다(노트 자체는 노트 화면에 그대로 남아 있음).
-- 개수 확인(숫자만): select count(*) from public.app_reading_items where note_id is not null;
--   0이 아니면 그 줄을 지울지 사용자가 정한 뒤, 정했으면 이 파일 맨 아래 주석의 지우기 한 줄을 먼저 실행한다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261217193000' and name = 'reading_note') <> 1 then
    raise exception 'READING_NOTE_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_reading_items where note_id is not null or url is null or origin = 'note') then
    raise exception 'READING_NOTE_ROLLBACK_BLOCKED: note rows exist';
  end if;
end
$$;

drop function public.app_reading_add_note(uuid);
drop index public.app_reading_items_note_unique;
alter table public.app_reading_items drop constraint app_reading_items_note_shape_check;
alter table public.app_reading_items drop constraint app_reading_items_origin_check;
alter table public.app_reading_items
  add constraint app_reading_items_origin_check check (origin in ('direct', 'news', 'outside'));
alter table public.app_reading_items alter column url set not null;
alter table public.app_reading_items drop constraint app_reading_items_note_fkey;
alter table public.app_reading_items drop column note_id;
delete from supabase_migrations.schema_migrations where version = '20261217193000' and name = 'reading_note';
commit;
-- (사용자가 지우기로 정했을 때만, 위 되돌리기보다 먼저 별도 창에서) 직접 쓴 글 줄 영구 삭제 — 노트는 남는다:
-- (휴지통 가로채기 때문에 먼저 휴지통 표시를 채운 뒤 지운다)
-- begin; update public.app_reading_items set deleted_at = now() where note_id is not null and deleted_at is null; delete from public.app_reading_items where note_id is not null; commit;
