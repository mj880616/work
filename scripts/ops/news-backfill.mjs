// 뉴스 소급 수집(손으로만 실행): .github/workflows/news-backfill.yml이 부르는 스크립트.
// news-feed POST ?action=backfill {source, days}(Edge, cron 비밀값 필수, 한 번에 최대 120건)를 매체 한 곳씩 순서대로 부른다.
// source는 매체 키 하나 또는 'topic-all'(카탈로그의 주제 묶음 매체 전부 — 언론 묶음(국내·사설·칼럼·해외)이 아닌 region, 정하는 곳은 news-catalog.ts 한 곳).
// 한 곳이 실패해도 다음으로 계속한다.
// 비밀값은 환경변수로만 받고 출력하지 않는다. 응답은 건수·상태 코드만 읽는다(기사 제목·본문·주소는 받아도 담지 않고 찍지 않음).
import { appendFileSync } from 'node:fs';
import { NEWS_CATALOG, NEWS_TOPIC_REGIONS, newsTopicKeys } from '../../supabase/functions/_shared/news-catalog.ts';

export const FUNCTION_BASE = 'https://xmlkxfjeagycwttklxjw.supabase.co/functions/v1/news-feed';
// RC1: 주제 묶음 region 목록을 여기 다시 적지 않는다(새 카테고리를 더하면 저절로 들어오게) — 카탈로그 값 그대로.
export const TOPIC_REGIONS = NEWS_TOPIC_REGIONS;
export const DEFAULT_DAYS = 30;
export const MAX_DAYS = 35;
const KEY = /^news-[a-z0-9-]{1,34}$/;
const CODE = /^[a-z0-9_-]{1,40}$/;
const STAGE = /^[A-Z][A-Z0-9_]{0,63}$/;
const COUNT = v => (Number.isInteger(v) && v >= 0 ? v : 0);

export class BackfillFailure extends Error {
  constructor(message, { retryable = false } = {}) {
    super(message);
    this.name = 'BackfillFailure';
    this.retryable = retryable;
  }
}

export const topicSourceKeys = (catalog = NEWS_CATALOG) => newsTopicKeys(catalog);

export function parseInput({ source, days } = {}, catalog = NEWS_CATALOG) {
  const d = days === undefined || days === '' ? String(DEFAULT_DAYS) : days;
  if (typeof d !== 'string' || !/^[0-9]{1,2}$/.test(d) || +d < 1 || +d > MAX_DAYS) throw new BackfillFailure(`days는 1~${MAX_DAYS} 사이 정수여야 합니다(기본 ${DEFAULT_DAYS}).`);
  if (source === 'topic-all') return { sources: topicSourceKeys(catalog), days: +d };
  if (typeof source !== 'string' || !KEY.test(source) || !catalog.some(s => s.key === source)) throw new BackfillFailure("source는 카탈로그의 매체 키 하나('news-…') 또는 'topic-all'이어야 합니다.");
  return { sources: [source], days: +d };
}

async function post({ secret, fetcher, base, timeoutMs }, body) {
  let response;
  try {
    response = await fetcher(`${base}?action=backfill`, {
      method: 'POST',
      headers: { 'x-news-feed-cron-secret': secret, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new BackfillFailure('요청이 서버에 닿지 않았습니다(네트워크·시간 초과).', { retryable: true });
  }
  let data = null;
  try { data = await response.json(); } catch { /* JSON이 아니면 아래에서 실패 */ }
  const stage = typeof data?.error === 'string' && STAGE.test(data.error) ? data.error : null;
  if (response.status === 401) throw new BackfillFailure('비밀값 불일치: Supabase Edge 비밀값 NEWS_FEED_CRON_SECRET이 등록되지 않았거나 GitHub 비밀값과 다릅니다.');
  if (!response.ok || data?.ok !== true) {
    throw new BackfillFailure(`HTTP ${response.status}${stage ? ` ${stage}` : ''}`, { retryable: response.status >= 500 && stage !== 'SERVER_CONFIG_MISSING' });
  }
  return data;
}

async function call(options, body) {
  try { return await post(options, body); } catch (error) {
    if (!(error instanceof BackfillFailure) || !error.retryable) throw error;
    await options.sleep(options.retryDelayMs);
    return post(options, body);
  }
}

// 매체 한 곳씩 순서대로. 한 곳 실패는 건수 0으로 적고 계속한다. 비밀값 불일치(401)는 바로 멈춘다.
export async function runNewsBackfill({ secret, sources, days, fetcher = fetch, base = FUNCTION_BASE, timeoutMs = 150000, retryDelayMs = 30000, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  if (typeof secret !== 'string' || !secret.trim()) throw new BackfillFailure('비밀값 미등록: GitHub 저장소 Actions 비밀값 NEWS_FEED_CRON_SECRET이 없습니다.');
  const options = { secret, fetcher, base, timeoutMs, retryDelayMs, sleep };
  const results = [];
  for (const name of sources) {
    try {
      const r = await call(options, { source: name, days });
      results.push({ name, status: typeof r.status === 'string' && CODE.test(r.status) ? r.status : 'ok', inserted: COUNT(r.inserted), skipped: COUNT(r.dropped), error: null });
    } catch (error) {
      if (error instanceof BackfillFailure && /^비밀값/.test(error.message)) throw error;
      results.push({ name, status: 'call_failed', inserted: 0, skipped: 0, error: error instanceof BackfillFailure ? error.message : '알 수 없는 오류' });
    }
  }
  return { results };
}

export function renderSummary(results, days) {
  const lines = [`## 뉴스 소급 수집(지난 ${days}일)`, '', '| 매체 | 상태 | 받음 | 건너뜀 | 오류 |', '| --- | --- | ---: | ---: | --- |'];
  for (const r of results) lines.push(`| ${r.name} | ${r.status} | ${r.inserted} | ${r.skipped} | ${r.error ?? '-'} |`);
  const failed = results.filter(r => r.status !== 'ok' && r.status !== 'ok_empty').length;
  const sum = k => results.reduce((n, r) => n + r[k], 0);
  lines.push('', `**합계** ${results.length}곳 · 받음 ${sum('inserted')}건 · 건너뜀 ${sum('skipped')}건 · 오류 ${results.filter(r => r.error).length}곳${failed ? ` · 상태가 ok가 아닌 곳 ${failed}` : ''}`);
  return `${lines.join('\n')}\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const { sources, days } = parseInput({ source: process.env.NEWS_BACKFILL_SOURCE, days: process.env.NEWS_BACKFILL_DAYS });
    const t = await runNewsBackfill({ secret: process.env.NEWS_FEED_CRON_SECRET, sources, days });
    for (const r of t.results) console.log(`${r.name}: ${r.status} · 받음 ${r.inserted}건 · 건너뜀 ${r.skipped}건${r.error ? ` · 오류 ${r.error}` : ''}`);
    const summary = renderSummary(t.results, days);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    const failed = t.results.filter(r => r.error);
    if (failed.length) {
      console.log(`::warning title=뉴스 소급 수집::${failed.length}곳 호출 실패(${failed.map(r => r.name).join(', ')})`);
      if (failed.length === t.results.length) process.exitCode = 1;
    }
  } catch (error) {
    console.log(`::error title=뉴스 소급 수집::${error instanceof BackfillFailure ? error.message : '예상하지 못한 오류'}`);
    process.exitCode = 1;
  }
}
