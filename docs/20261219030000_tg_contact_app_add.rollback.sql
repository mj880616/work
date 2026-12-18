begin;
-- 20261219030000_tg_contact_app_add의 짝 되돌리기(SQL Editor 새 쿼리 창, 폰 경로 C). 새 함수 셋과 이번 기록 1행만 지운다. 화면에서 넣은 주소록 줄은 그대로 남는다. 먼저 화면 [+ 사람]과 Edge tg-send를 앞 판으로 되돌린다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261219030000' and name = 'tg_contact_app_add') <> 1 then
    raise exception 'TG_CONTACT_APP_ADD_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop function public.app_tg_contact_app_add(text);
drop function public.app_tg_app_candidates_put(uuid, jsonb);
drop function public.app_tg_app_find_open(uuid);
delete from supabase_migrations.schema_migrations where version = '20261219030000' and name = 'tg_contact_app_add';
commit;
