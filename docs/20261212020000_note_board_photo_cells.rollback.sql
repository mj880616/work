begin;
-- 20261212020000_note_board_photo_cells의 짝 되돌리기(SQL Editor·폰 경로 C 전용).
-- 지우기 전에 화면을 이전 판으로 되돌린다(새 화면은 이 칸이 없으면 사진 칸 넣기만 '준비 중'으로 알린다).
-- 지우는 것: 새 칸 photo_src·photo_key와 그 칸 권한·사진 칸 검사, 종류 검사를 옛 검사('photo' 없음)로, 이번 기록 1행.
-- 이미 사진 칸이 있으면 지우지 않고 멈춘다(자료를 지워 통과시키지 않음 — 화면에서 사진 칸을 지운 뒤 다시 실행).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261212020000' and name = 'note_board_photo_cells') <> 1 then
    raise exception 'NOTE_BOARD_PHOTO_CELLS_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_note_board_texts where kind = 'photo' or photo_src is not null or photo_key is not null) then
    raise exception 'NOTE_BOARD_PHOTO_CELLS_ROLLBACK_BLOCKED: photo cells in use';
  end if;
end
$$;

alter table public.app_note_board_texts drop constraint app_note_board_texts_photo_check;
alter table public.app_note_board_texts drop constraint app_note_board_texts_mindmap_check;
alter table public.app_note_board_texts add constraint app_note_board_texts_mindmap_check check (
  (parent_id is null or parent_id <> id)
  and ord between 0 and 1000000
  and (side is null or side in (-1, 1))
  and kind in ('topic', 'sticky', 'label', 'shape')
  and (color is null or color between -1 and 9)
  and shape in ('round', 'rect', 'pill', 'plain', 'ellipse', 'diamond', 'triangle', 'arrow')
  and font between 1 and 8
  and (w is null or w between 60 and 600));
alter table public.app_note_board_texts drop column photo_key;
alter table public.app_note_board_texts drop column photo_src;

delete from supabase_migrations.schema_migrations
  where version = '20261212020000' and name = 'note_board_photo_cells';
commit;
