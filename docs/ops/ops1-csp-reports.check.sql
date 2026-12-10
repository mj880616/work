-- OPS1(#3646) ① CSP 2단계 전 읽기 전용 확인(SELECT만). SQL Editor 새 쿼리 창 또는 승인형 DB workflow check 모드.
-- 읽는 것: CSP 보고 표 app_csp_reports의 날짜·지시어·막힌 주소 출처(origin) 또는 낱말·개수뿐(이 표에는 원래 그 밖의 값이 없다).
-- 표·함수가 아직 없으면(보고 받는 곳 미적용) 1번 줄이 '아니오'이고 나머지는 빈 결과다. 그때는 2단계 판단 근거가 없다는 뜻이다.

-- 1. 보고 받는 곳 준비 상태
select 'csp migration applied' as item,
       case when (select count(*) from supabase_migrations.schema_migrations where version = '20261125220000' and name = 'csp_reports') = 1 then '예' else '아니오' end as value
union all select 'csp table present', case when to_regclass('public.app_csp_reports') is not null then '예' else '아니오' end
union all select 'csp add function present', case when to_regprocedure('public.app_csp_report_add(jsonb)') is not null then '예' else '아니오' end;

-- 2. 최근 14일 합계(지시어·출처별). 표가 없으면 이 줄은 오류가 나므로 1번이 '예'일 때만 실행한다.
select directive, blocked, sum(hits) as hits, min(day) as first_day, max(day) as last_day, count(*) as days
from public.app_csp_reports
where day >= (now() at time zone 'Asia/Seoul')::date - 14
group by directive, blocked
order by hits desc
limit 100;

-- 3. 날짜별 합계(보고가 실제로 들어오고 있는지)
select day, sum(hits) as hits, count(*) as kinds
from public.app_csp_reports
group by day
order by day desc
limit 30;
