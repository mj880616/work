begin;
-- BOARD-글자8단계·빈상자(요청 3642, 사용자 결정 2026-12-11 21:08 "3 글자 크기 1~8단계(12·기본·17·21·28·36·48·64px) — migration 먼저", "4 빈 새 상자도 서버에 저장해 그 자리에 남김").
-- 앞 단계: 20261126230000_note_board_branch_all 기록이 있어야 한다. 설계: docs/design/board-freeform.md 5-2·5-4절.
-- 바꾸는 것: 기존 표 app_note_board_texts(보드에만 있는 글 상자)의 검사 두 개만.
--  · app_note_board_texts_mindmap_check: 글자 크기 font 1~4 → 1~8. 나머지 범위(가지·순서·종류·색·모양·폭)는 그대로.
--  · app_note_board_texts_body_check: 빈 글('')을 도형만이 아니라 모든 상자에 허용(글을 쓰기 전 자리 잡기). 글이 있으면 지금 규칙 그대로
--    (1~300자, 띄어쓰기·줄바꿈만은 안 됨, 줄바꿈 밖 제어 문자 안 됨).
-- 기존 행: 한 줄도 바꾸지 않는다(지금 값은 모두 새 범위 안). 칸·권한·정책·트리거·색인은 그대로.
-- 적용 경로: 승인형 DB workflow 엄격 규칙(기존 표 check 교체만, 권한 변경 없음).
--   짝: docs/20261212010000_note_board_text_font_empty.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 사전 조건이 다르면 아무것도 바꾸지 않고 멈춘다.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261212010000')
     or not exists (select 1 from supabase_migrations.schema_migrations where version = '20261126230000' and name = 'note_board_branch_all')
     or to_regclass('public.app_note_board_texts') is null
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_note_board_texts')
         and conname = 'app_note_board_texts_mindmap_check' and contype = 'c'
         and pg_get_constraintdef(oid) like '%font >= 1%' and pg_get_constraintdef(oid) like '%font <= 4%') <> 1
     or (select count(*) from pg_constraint where conrelid = to_regclass('public.app_note_board_texts')
         and conname = 'app_note_board_texts_body_check' and contype = 'c'
         and pg_get_constraintdef(oid) like '%''shape''%') <> 1 then
    raise exception 'NOTE_BOARD_TEXT_FONT_EMPTY_PREREQUISITE_CHANGED; stop';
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
  and font between 1 and 8
  and (w is null or w between 60 and 600));
alter table public.app_note_board_texts drop constraint app_note_board_texts_body_check;
alter table public.app_note_board_texts add constraint app_note_board_texts_body_check check (
  body = ''
  or (char_length(body) between 1 and 300 and btrim(body, E' \n') <> '' and translate(body, E'\n', '') !~ '[[:cntrl:]]'));

-- 사후 확인: RLS 켜짐, anon·service_role 권한 없음, 작업공간·보드 고치기 권한 없음, 새 검사 두 개가 있음, 트리거 없음. 다르면 전체 취소.
do $$
declare t regclass := 'public.app_note_board_texts'::regclass;
begin
  if not (select relrowsecurity from pg_class where oid = t)
     or exists (select 1 from pg_class where oid = t and relacl::text ~ '(^|[{,])(anon|service_role)?=')
     or has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('authenticated', t, 'insert,update,truncate,references,trigger')
     or (select count(*) from pg_trigger where tgrelid = t and not tgisinternal) <> 0
     or (select count(*) from pg_constraint where conrelid = t and conname = 'app_note_board_texts_mindmap_check'
         and pg_get_constraintdef(oid) like '%font <= 8%') <> 1
     or (select count(*) from pg_constraint where conrelid = t and conname = 'app_note_board_texts_body_check'
         and pg_get_constraintdef(oid) not like '%''shape''%') <> 1 then
    raise exception 'NOTE_BOARD_TEXT_FONT_EMPTY_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261212010000', 'note_board_text_font_empty', array['BOARD: note board text font steps 1..8, empty body allowed for every box (place holders)']);
commit;
