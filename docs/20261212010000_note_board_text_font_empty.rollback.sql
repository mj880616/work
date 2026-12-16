begin;
-- 20261212010000_note_board_text_font_empty의 짝 되돌리기(SQL Editor·폰 경로 C 전용).
-- 지우기 전에 화면을 이전 판으로 되돌린다(새 화면은 글자 크기 5~8과 빈 상자를 저장하려 한다).
-- 되돌리는 것: 두 검사를 옛 모양(글자 크기 1~4, 빈 글은 도형만)으로, 이번 기록 1행.
-- 이미 글자 크기 5~8이거나 빈 글 상자(도형 아닌)가 있으면 지우거나 바꾸지 않고 멈춘다(자료를 바꿔 통과시키지 않음 — 화면에서 고친 뒤 다시 실행).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261212010000' and name = 'note_board_text_font_empty') <> 1 then
    raise exception 'NOTE_BOARD_TEXT_FONT_EMPTY_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_note_board_texts where font > 4) then
    raise exception 'NOTE_BOARD_TEXT_FONT_EMPTY_ROLLBACK_BLOCKED: font steps above 4 in use';
  end if;
  if exists (select 1 from public.app_note_board_texts where body = '' and kind <> 'shape') then
    raise exception 'NOTE_BOARD_TEXT_FONT_EMPTY_ROLLBACK_BLOCKED: empty boxes in use';
  end if;
end
$$;

alter table public.app_note_board_texts drop constraint app_note_board_texts_mindmap_check;
alter table public.app_note_board_texts add constraint app_note_board_texts_mindmap_check check (
  (parent_id is null or parent_id <> id)
  and ord between 0 and 1000000
  and (side is null or side in (-1, 1))
  and kind in ('topic', 'sticky', 'label', 'shape')
  and (color is null or color between -1 and 9)
  and shape in ('round', 'rect', 'pill', 'plain', 'ellipse', 'diamond', 'triangle', 'arrow')
  and font between 1 and 4
  and (w is null or w between 60 and 600));
alter table public.app_note_board_texts drop constraint app_note_board_texts_body_check;
alter table public.app_note_board_texts add constraint app_note_board_texts_body_check check (
  (kind = 'shape' and body = '')
  or (char_length(body) between 1 and 300 and btrim(body, E' \n') <> '' and translate(body, E'\n', '') !~ '[[:cntrl:]]'));

delete from supabase_migrations.schema_migrations
  where version = '20261212010000' and name = 'note_board_text_font_empty';
commit;
