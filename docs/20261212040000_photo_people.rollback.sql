begin;
-- 20261212040000_photo_people의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 표 삭제라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: 사람·묶음·얼굴 표 세 개(안의 이름·얼굴 숫자값도 함께 지워짐 — 되살릴 수 없음), 운영자 기능 키 photo_people(허용 행이 있으면 그 행도), 기록 1행.
-- 다른 표·기존 허용 행·사진 찾는 말·생김새 숫자 묶음·닮은 사진 줄은 그대로.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_operator_features in access exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261212040000' and name = 'photo_people') <> 1 then
    raise exception 'PHOTO_PEOPLE_ROLLBACK_BLOCKED: migration record differs';
  end if;
end
$$;

drop table if exists public.app_photo_faces;
drop table if exists public.app_photo_clusters;
drop table if exists public.app_photo_people;
delete from public.app_operator_features where feature = 'photo_people';
alter table public.app_operator_features drop constraint app_operator_features_feature_check;
alter table public.app_operator_features add constraint app_operator_features_feature_check
  check (feature in ('calls', 'telegram', 'gdrive_photos', 'files', 'dev_inbox', 'family', 'ai_no_cap', 'arsenal', 'outside', 'ppwu_forms', 'nojo_words', 'blog', 'photo_content', 'mcp_write', 'brief_plus'));
delete from supabase_migrations.schema_migrations where version = '20261212040000' and name = 'photo_people';
commit;
