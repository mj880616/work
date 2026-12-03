begin;
-- 20261203140000_brief_to_summary_notes의 짝 되돌리기. SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow의 rollback 모드는 자료 DELETE를 막는다).
-- 지우는 것: 이 이전이 만든 노트(metadata.summary_from 표지) 중 '이전 뒤 아무도 고치지 않은'(만든 날 = 고친 날) 것, 그리고 밑줄(app_news_highlights)·메모(app_note_comments)가 없는 것만.
--   고쳤거나 밑줄·메모를 단 노트는 지우지 않고 남긴다(그 사용자의 글이 되었다). 남은 개수는 실행 끝의 확인 문구가 알려 준다 — CC가 사용자에게 따로 알린다.
--   노트 표의 지우기는 휴지통 트리거가 가로채 '휴지통으로 보내기'가 되므로(20261026100000), 먼저 휴지통으로 보낸 뒤 한 번 더 지워 영구 삭제한다. 하나씩은 앱 휴지통에서도 지울 수 있다.
-- 남기는 것: 옛 브리핑 행·자료·밑줄(애초에 건드리지 않음), 이 이전이 더한 '자료 요약' 폴더(비어 있어도 남김 — 노트 쪽 기본 폴더로 앱이 다시 만들기도 한다).
-- 기록 한 줄(20261203140000)을 지운다. 다른 표·칸·권한·정책·함수·트리거는 건드리지 않는다.
-- 실행 전 확인: 첫 줄 begin; · 마지막 줄 commit; · 대상 프로젝트. 실행 뒤 짝 precheck의 'new migration absent'가 예인지 본다(고친 노트가 남았다면 'already migrated notes'는 그만큼 0보다 크다).
set local lock_timeout = '5s';
set local statement_timeout = '120s';
lock table public.app_notes in share row exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261203140000' and name = 'brief_to_summary_notes') <> 1
     or to_regclass('public.app_news_highlights') is null
     or to_regclass('public.app_note_comments') is null then
    raise exception 'BRIEF_TO_SUMMARY_NOTES_ROLLBACK_BLOCKED: migration record or tables differ';
  end if;
end
$$;

create temp table brief_to_summary_notes_ids on commit drop as
select n.id from public.app_notes n
 where n.metadata ->> 'summary_from' is not null and n.kind = 'note' and n.created_at = n.updated_at
   and not exists (select 1 from public.app_news_highlights h where h.source_type = 'note' and h.source_id = n.id)
   and not exists (select 1 from public.app_note_comments c where c.note_id = n.id);

-- 휴지통 밖 노트를 먼저 휴지통으로(삭제 트리거와 같은 표시), 그다음 영구 삭제.
update public.app_notes set deleted_at = now()
 where id in (select id from brief_to_summary_notes_ids) and deleted_at is null;
delete from public.app_notes
 where id in (select id from brief_to_summary_notes_ids) and deleted_at is not null;

do $$
begin
  if exists (select 1 from public.app_notes n join brief_to_summary_notes_ids i on i.id = n.id) then
    raise exception 'BRIEF_TO_SUMMARY_NOTES_ROLLBACK_CHECK_FAILED';
  end if;
end
$$;

delete from supabase_migrations.schema_migrations
  where version = '20261203140000' and name = 'brief_to_summary_notes';
commit;
