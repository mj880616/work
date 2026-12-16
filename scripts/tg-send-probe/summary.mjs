// TGSEND PR1 가능성 시험 결과를 표로 만든다(Job summary). 입력: 결과 폴더(*.json, 한 파일 한 경우). 글·비밀값 없음.
//   node scripts/tg-send-probe/summary.mjs <결과 폴더>
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const rows = [];
for (const name of readdirSync(dir).filter(n => n.endsWith('.json')).sort()) {
  const text = readFileSync(join(dir, name), 'utf8').trim();
  let data = null;
  try { data = JSON.parse(text.split('\n').filter(Boolean).at(-1) || ''); } catch { data = { parse_error: text.slice(0, 200) }; }
  const cacheFile = join(dir, name.replace(/\.json$/, '.cache'));
  if (data && existsSync(cacheFile)) data.cache_mb = readFileSync(cacheFile, 'utf8').trim();
  rows.push([name.replace(/\.json$/, ''), data]);
}

const cell = v => (v === null || v === undefined ? '—' : String(v).replace(/\|/g, '/'));
const stageText = r => (r?.stages || []).map(s => `${s.name} ${s.ms}ms${s.cpu_ms !== null && s.cpu_ms !== undefined ? `(cpu ${s.cpu_ms})` : ''}${s.ok ? '' : ` ✗ ${s.error}`}`).join('<br>');

const out = ['## TGSEND 가능성 시험 결과', '', '| 경우 | 런타임 | 라이브러리·판 | 판정 | 단계(벽시계, cpu ms) | 메모리 rss/heap MB | 기타 |', '| --- | --- | --- | --- | --- | --- | --- |'];
for (const [name, d] of rows) {
  // Edge 런타임 결과는 주 서비스가 감싼 모양({worker_create_ms, status, body})이다.
  let r = d;
  let extra = '';
  if (d && ('worker_create_ms' in d || 'worker_error' in d)) {
    extra = `작업자 만들기 ${cell(d.worker_create_ms)}ms · 전체 ${cell(d.total_ms)}ms · HTTP ${cell(d.status)}${d.worker_error ? ` · ✗ ${d.worker_error}` : ''}`;
    try { r = JSON.parse(d.body || 'null'); } catch { r = null; extra += ` · 본문: ${cell((d.body || '').slice(0, 200))}`; }
  }
  if (d && d.parse_error) extra = `결과 읽기 실패: ${cell(d.parse_error)}`;
  if (d && d.cache_mb !== undefined) extra = `${extra}${extra ? ' · ' : ''}모듈 캐시 ${d.cache_mb} MB`;
  out.push(`| ${cell(name)} | ${cell(r?.runtime)} | ${cell(r?.lib)} ${cell(r?.version)} | ${cell(r?.verdict)} | ${stageText(r)} | ${cell(r?.rss_mb)}/${cell(r?.heap_mb)} | ${extra} |`);
}
out.push('', '- 판정 "됨(서버 왕복까지)" = 텔레그램 서버 연결·암호 열쇠 만들기(핸드셰이크)·암호화된 요청 한 번이 되고 서버가 답했다(틀린 앱 번호라 API_ID_INVALID로 답하는 것이 정상).');
out.push('- 로그인은 하지 않았다. 전화번호·세션·비밀값을 쓰지 않는다.');
console.log(out.join('\n'));
