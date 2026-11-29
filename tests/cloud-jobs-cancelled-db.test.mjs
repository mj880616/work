// FILES-전송취소 DB(20261129230000_cloud_jobs_cancelled): 전송 작업표 상태 값 검사에 'cancelled' 하나만 더한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {prepareMigration} from '../scripts/ops/db-migration-plan.mjs';

const root = new URL('../', import.meta.url).pathname;
const stem = '20261129230000_cloud_jobs_cancelled';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const sql = read(`supabase/migrations/${stem}.sql`);
const back = read(`docs/${stem}.rollback.sql`);

test('짝 파일 5개가 있고 승인형 workflow가 받는다(엄격 또는 확장 규칙, 전체 흐름)', () => {
  for (const kind of ['precheck.sql', 'snapshot.sql', 'postcheck.sql', 'rollback.sql', 'summary.md'])
    assert.ok(existsSync(new URL(`../docs/${stem}.${kind}`, import.meta.url)), kind);
  const plan = prepareMigration({mode: 'apply', version: '20261129230000', runId: '1', root});
  assert.equal(plan.flow, 'full');
  assert.deepEqual(plan.review?.definer ?? [], [], 'SECURITY DEFINER 함수 없음');
});

test('상태 검사식만 바꾼다: 기존 여섯 값 + cancelled, 권한·정책·RLS·함수 변경 없음, 기록 1행', () => {
  assert.match(sql, /add constraint app_cloud_jobs_status_check check \(\s*status in \('queued', 'running', 'paused', 'done', 'failed', 'skipped', 'cancelled'\)\);/);
  assert.doesNotMatch(sql, /\b(grant|revoke|create policy|drop policy|disable row level security|security definer|create function|create trigger)\b/i);
  assert.equal((sql.match(/insert into supabase_migrations\.schema_migrations/g) || []).length, 1);
  assert.match(sql, /values \('20261129230000', 'cloud_jobs_cancelled'/);
  assert.match(sql.trim(), /commit;$/);
});

test('되돌리기: cancelled 줄이 있으면 멈추고, 앞 단계 값으로 되돌린 뒤 기록 1행만 지운다', () => {
  assert.match(back, /where status = 'cancelled'\) then\s*raise exception/);
  assert.match(back, /status in \('queued', 'running', 'paused', 'done', 'failed', 'skipped'\)\);/);
  assert.match(back, /delete from supabase_migrations\.schema_migrations where version = '20261129230000' and name = 'cloud_jobs_cancelled';/);
  assert.doesNotMatch(back, /\bupdate public\./i);
});
