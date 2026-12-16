-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C).
-- pg_catalog·migration 기록을 읽고, 한 번 정리할 음주 챙길 것은 개수만 센다(내용·이름 안 읽음).
-- expect: new migration absent = 예
-- expect: repeat tracks migration present = 예
-- expect: entries fkey has kind = 예
-- expect: drink log check absent = 예
-- expect: reshape function absent = 예
-- expect: drink tracks to fix (count) = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261212213000') then '예' else '아니오' end as value
union all select 'repeat tracks migration present',case when exists(select 1 from supabase_migrations.schema_migrations where version='20261212110000') and to_regclass('public.app_repeat_entries') is not null then '예' else '아니오' end
union all select 'entries fkey has kind',case when (select pg_get_constraintdef(oid) from pg_constraint where conrelid=to_regclass('public.app_repeat_entries') and conname='app_repeat_entries_track_fkey')='FOREIGN KEY (track_id, workspace_id, kind) REFERENCES app_repeat_tracks(id, workspace_id, shape) ON DELETE CASCADE' then '예' else '아니오' end
union all select 'drink log check absent',case when not exists(select 1 from pg_constraint where conname='app_repeat_tracks_drink_log_check') then '예' else '아니오' end
union all select 'reshape function absent',case when to_regprocedure('public.app_repeat_track_reshape(uuid,timestamptz,text,text,text,integer,integer[],jsonb,integer,timestamptz)') is null and to_regprocedure('private.app_repeat_entry_kind_check()') is null then '예' else '아니오' end
union all select 'drink tracks to fix (count)',(select count(*)::text from public.app_repeat_tracks where shape='drink' and cadence<>'log');
