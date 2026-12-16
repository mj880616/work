begin;
-- 20261215160000_call_counterpart_basis의 짝 되돌리기(SQL Editor 새 쿼리 창 전용 — 승인형 workflow rollback 모드는 이 모양을 받지 않는다: 짝 migration이 확장 규칙이라 함수 지우기 대조를 못 한다).
-- 되돌리기 전에 collector-feed Edge 함수를 이전 운영 소스로, 통화 화면(app/feed-data.js)을 이전 main으로 먼저 되돌린다(둘 다 새 칸을 부른다).
-- 새 함수 둘을 지우고, 근거 칸·검사를 지우고(칸에 든 근거 낱말도 함께 사라짐 — 상대 글 counterpart는 그대로), 기록 1행을 지운다.
-- 이미 다시 확정해 바뀐 상대 글은 되돌리지 않는다(되돌릴 원래 값이 없다). 바뀐 개수 확인(되돌리기 전):
--   select count(*) filter (where counterpart_basis is not null) from public.app_feed_items;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261215160000' and name = 'call_counterpart_basis') <> 1 then
    raise exception 'CALL_COUNTERPART_BASIS_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop function if exists public.app_call_counterpart_set(uuid, text, text, text);
drop function if exists public.app_call_tg_names_near(uuid, date);
alter table public.app_feed_items drop constraint app_feed_items_counterpart_basis_check;
alter table public.app_call_personal drop constraint app_call_personal_counterpart_basis_check;
alter table public.app_feed_items drop column counterpart_basis;
alter table public.app_call_personal drop column counterpart_basis;
delete from supabase_migrations.schema_migrations where version = '20261215160000' and name = 'call_counterpart_basis';
commit;
