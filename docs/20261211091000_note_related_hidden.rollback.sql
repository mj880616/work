begin;
-- 20261211091000_note_related_hidden의 짝 되돌리기. 새 표 1개(색인·정책 포함)와 이번 기록 1행만 지운다. 숨겨 둔 추천 줄 기록도 함께 사라진다(관련 칸에 다시 보임).
-- 노트(app_notes)·자료(app_documents)는 건드리지 않는다.
-- 지우기 전에 화면을 이 표를 쓰지 않는 이전 판으로 되돌린다(새 화면은 표가 없으면 ✕만 그리지 않고 관련 칸은 그대로 보인다).
-- SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow는 표 삭제를 막는다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261211091000' and name = 'note_related_hidden') <> 1 then
    raise exception 'NOTE_RELATED_HIDDEN_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop table public.app_note_related_hidden;

delete from supabase_migrations.schema_migrations
  where version = '20261211091000' and name = 'note_related_hidden';
commit;
