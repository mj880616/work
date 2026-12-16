begin;
-- 20261216223000_wardrobe_body의 짝 되돌리기. 새 표 2개·새 함수 2개·이번 기록 1행만 되돌린다. 다른 표·권한·정책은 그대로.
-- 새 표에 줄이 하나라도 있으면 멈춘다(사용자가 넣은 체중·체성분·체형이 사라지므로). 줄이 있는데 꼭 되돌려야 하면 그 판단은 사용자가 한다.
-- 되돌리면 옷장 [내 몸] 화면은 '불러오지 못함'으로 빈 자리만 그리고, 옷·코디(노트)에는 영향이 없다.
-- SQL Editor(폰 경로 C) 전용이다(승인형 DB workflow rollback 모드는 표 삭제를 받지 않는다).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261216223000' and name = 'wardrobe_body') <> 1
     or to_regclass('public.app_body_measures') is null
     or to_regclass('public.app_body_shapes') is null then
    raise exception 'WARDROBE_BODY_ROLLBACK_BLOCKED: migration record differs';
  end if;
  if exists (select 1 from public.app_body_measures) or exists (select 1 from public.app_body_shapes) then
    raise exception 'WARDROBE_BODY_ROLLBACK_BLOCKED: rows exist';
  end if;
end
$$;

drop table public.app_body_shapes;
drop table public.app_body_measures;
drop function private.app_body_json_ok(text, jsonb);
drop function private.app_drawing_svg_ok(text);

delete from supabase_migrations.schema_migrations
  where version = '20261216223000' and name = 'wardrobe_body';
commit;
