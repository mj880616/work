begin;
-- BOARD-사진칸(요청 3642 ⑤, 사용자 결정 2026-12-11 21:08 "⑤ 사진 = 노트 없는 사진 칸(파일 칸처럼 사진을 가리킴, 노트 목록에서 빠짐) — DB 1건").
-- 앞 단계: 20261212010000_note_board_text_font_empty 기록이 있어야 한다. 설계: docs/design/board-freeform.md 5-4절 2번.
-- 바꾸는 것: 기존 표 app_note_board_texts(보드에만 있는 칸)에서
--  · 칸 종류 kind에 'photo'(사진 칸) 하나를 더한다(검사 app_note_board_texts_mindmap_check — 나머지 범위는 앞 판 그대로).
--  · 새 칸 photo_src·photo_key: 사진 칸이 가리키는 사진 메뉴 사진(출처 'onedrive'·'gdrive' + 그 출처의 사진 열쇠, 1~300자).
--    사진 칸이면 둘 다 있고, 아니면 둘 다 비어 있다(검사 app_note_board_texts_photo_check). 사진 파일·노트는 만들지 않는다(가리키기만).
--    그림은 화면이 기존 사진 메뉴 길(내 원드라이브·구글 드라이브 연결, 기존 Edge 함수)로 그린다 — 남의 연결로 읽지 않는다.
-- 기존 행: 한 줄도 바꾸지 않는다(새 칸은 비어 있음 = 지금 모양 그대로).
-- 권한: owner만(기존 정책 그대로). 새 칸 넣기·고치기 권한만 authenticated에 더한다. anon·PUBLIC·service_role 권한 없음.
--   공유(COLLAB) 함수는 이 표를 읽지 않는다.
-- 적용 경로: 승인형 DB workflow 확장 규칙(기존 표의 새 칸 권한).
--   짝: docs/20261212020000_note_board_photo_cells.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261212020000')
     or not exists (select 1 from supabase_migrations.schema_migrations where version = '20261212010000' and name = 'note_board_text_font_empty')
     or to_regclass('public.app_note_board_texts') is null
     or exists (select 1 from pg_attribute where attrelid = to_regclass('public.app_note_board_texts')
         and attname in ('photo_src', 'photo_key') and not attisdropped)
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_note_board_texts')
         and conname = 'app_note_board_texts_mindmap_check' and contype = 'c'
         and pg_get_constraintdef(oid) like '%font <= 8%' and pg_get_constraintdef(oid) not like '%''photo''%') <> 1
     or exists (select 1 from pg_constraint where conrelid = to_regclass('public.app_note_board_texts')
         and conname = 'app_note_board_texts_photo_check')
     or (select count(*) from pg_policy where polrelid = to_regclass('public.app_note_board_texts')) <> 2 then
    raise exception 'NOTE_BOARD_PHOTO_CELLS_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

alter table public.app_note_board_texts add column photo_src text;
alter table public.app_note_board_texts add column photo_key text;
alter table public.app_note_board_texts drop constraint app_note_board_texts_mindmap_check;
alter table public.app_note_board_texts add constraint app_note_board_texts_mindmap_check check (
  (parent_id is null or parent_id <> id)
  and ord between 0 and 1000000
  and (side is null or side in (-1, 1))
  and kind in ('topic', 'sticky', 'label', 'shape', 'photo')
  and (color is null or color between -1 and 9)
  and shape in ('round', 'rect', 'pill', 'plain', 'ellipse', 'diamond', 'triangle', 'arrow')
  and font between 1 and 8
  and (w is null or w between 60 and 600));
alter table public.app_note_board_texts add constraint app_note_board_texts_photo_check check (
  (kind = 'photo') = (photo_src is not null and photo_key is not null)
  and (photo_src is null or photo_src in ('onedrive', 'gdrive'))
  and (photo_key is null or (char_length(photo_key) between 1 and 300 and photo_key !~ '[[:cntrl:][:space:]]'))
  and (photo_src is not null or photo_key is null));

grant insert (photo_src, photo_key) on table public.app_note_board_texts to authenticated;
grant update (photo_src, photo_key) on table public.app_note_board_texts to authenticated;

-- 사후 확인: RLS 켜짐, 정책 2개 그대로, anon·PUBLIC·service_role 권한 없음, 작업공간·보드 고치기 권한 없음, 새 칸 권한, 트리거 없음. 다르면 전체 취소.
do $$
declare t regclass := 'public.app_note_board_texts'::regclass;
begin
  if not (select relrowsecurity from pg_class where oid = t)
     or exists (select 1 from pg_class where oid = t and relacl::text ~ '(^|[{,])(anon|service_role)?=')
     or exists (select 1 from pg_attribute where attrelid = t and attacl::text ~ '(^|[{,])(anon|service_role)?=')
     or has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('authenticated', t, 'insert,update,truncate,references,trigger')
     or not has_table_privilege('authenticated', t, 'select,delete')
     or has_column_privilege('authenticated', t, 'workspace_id', 'update')
     or has_column_privilege('authenticated', t, 'board_id', 'update')
     or has_column_privilege('authenticated', t, 'id', 'insert')
     or not has_column_privilege('authenticated', t, 'photo_src', 'insert')
     or not has_column_privilege('authenticated', t, 'photo_key', 'update')
     or (select count(*) from pg_policy where polrelid = t) <> 2
     or (select count(*) from pg_trigger where tgrelid = t and not tgisinternal) <> 0
     or (select count(*) from pg_constraint where conrelid = t and conname = 'app_note_board_texts_mindmap_check'
         and pg_get_constraintdef(oid) like '%''photo''%') <> 1
     or (select count(*) from pg_constraint where conrelid = t and conname = 'app_note_board_texts_photo_check') <> 1 then
    raise exception 'NOTE_BOARD_PHOTO_CELLS_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261212020000', 'note_board_photo_cells', array['BOARD: note board photo cells (kind photo, photo_src onedrive|gdrive, photo_key) pointing at photo menu photos without notes']);
commit;
