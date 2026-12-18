// TRASH-자료실자료 ④(요청 #3636): 매일 예약 실행(.github/workflows/library-prev-prune.yml의 document-trash)이 부르는 스크립트.
// drive-summary POST ?action=document_trash_purge[&dry_run=1]을 x-drive-summary-cron-secret 헤더로 부른다.
// 비밀값은 환경변수로만 받고 출력하지 않는다. 응답은 건수·단계 코드만 읽고, 자료 이름·id·작업공간은 받지도 출력하지도 않는다(공개 저장소의 실행 기록).
import { BASE_URL as PREV_URL } from './library-prev-prune.mjs';

export const PURGE_URL = PREV_URL.replace('library_prev_prune', 'document_trash_purge');
const STAGE = /^[A-Z][A-Z0-9_]{0,63}$/;
export const KEYS = ['due', 'workspaces', 'purged', 'drive_trashed', 'drive_kept', 'changed', 'no_owner', 'drive_unavailable', 'failed', 'deferred'];
export class PurgeFailure extends Error {
  constructor(message, { retryable = false } = {}) { super(message); this.name = 'PurgeFailure'; this.retryable = retryable; }
}

async function once({ secret, fetcher, url, timeoutMs, dryRun }) {
  let response;
  try {
    response = await fetcher(url, { method: 'POST', headers: { 'x-drive-summary-cron-secret': secret }, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new PurgeFailure('자료 휴지통 비우기 요청이 서버에 닿지 않았습니다(네트워크·시간 초과).', { retryable: true });
  }
  const data = await response.json().catch(() => null);
  const stage = typeof data?.error === 'string' && STAGE.test(data.error) ? data.error : null;
  if (response.status === 401) throw new PurgeFailure('비밀값 불일치: Supabase Edge Function 비밀값 DRIVE_SUMMARY_CRON_SECRET이 등록되지 않았거나 GitHub 비밀값과 다릅니다.');
  if (!response.ok || data?.ok !== true) throw new PurgeFailure(`자료 휴지통 비우기 실패: HTTP ${response.status}${stage ? `, 단계 ${stage}` : ''}`, { retryable: response.status >= 500 && stage !== 'SERVER_CONFIG_MISSING' });
  if (data.dry_run !== dryRun) throw new PurgeFailure('응답에 시험 실행 여부가 없거나 요청과 다릅니다(함수가 아직 이 기능 전 판일 수 있음).');
  return Object.fromEntries(KEYS.map(key => {
    if (!Number.isInteger(data[key]) || data[key] < 0) throw new PurgeFailure('자료 휴지통 비우기 응답에 건수가 없습니다(함수가 아직 이 기능 전 판일 수 있음).');
    return [key, data[key]];
  }));
}

// 네트워크·서버(5xx) 오류만 한 번 다시 시도한다. 서버가 이미 지운 자료는 다음 호출 대상에 없으므로 겹쳐도 안전하다.
export async function runPurge({ secret, dryRun = false, fetcher = fetch, url = PURGE_URL, timeoutMs = 170000, retryDelayMs = 60000, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  if (typeof secret !== 'string' || !secret.trim()) throw new PurgeFailure('비밀값 미등록: GitHub 저장소 Actions 비밀값 DRIVE_SUMMARY_CRON_SECRET이 없습니다.');
  const options = { secret, fetcher, url: dryRun ? `${url}&dry_run=1` : url, timeoutMs, dryRun };
  try { return await once(options); } catch (error) {
    if (!(error instanceof PurgeFailure) || !error.retryable) throw error;
    await sleep(retryDelayMs);
    return once(options);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const dryRun = process.env.DRY_RUN === '1';
    const c = await runPurge({ secret: process.env.DRIVE_SUMMARY_CRON_SECRET, dryRun });
    if (dryRun) console.log(`[시험 실행: 아무것도 바꾸지 않음] 휴지통에 든 지 30일 지난 업무 자료 ${c.due}개`);
    else {
      console.log(`자료 휴지통 비우기: 30일 지난 것 ${c.due}개 중 영구 삭제 ${c.purged}(Drive 휴지통으로 ${c.drive_trashed} · 원본 그대로 ${c.drive_kept}) · 그사이 바뀜 ${c.changed} · Drive 연결 없음 ${c.drive_unavailable} · 한도로 미룸 ${c.deferred}`);
      if (c.failed + c.no_owner > 0) console.log(`::warning title=자료 휴지통 비우기::지우지 못한 자료 ${c.failed + c.no_owner}개(다음 실행에서 다시 시도)`);
    }
  } catch (error) {
    console.log(`::error title=자료 휴지통 비우기::${error instanceof PurgeFailure ? error.message : '자료 휴지통 비우기 실패(예상하지 못한 오류)'}`);
    process.exitCode = 1;
  }
}
