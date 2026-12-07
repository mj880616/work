// READ-추천 ③ 화면의 서버 읽기·부탁(설계 docs/design/reading-recommend.md 4-3절). 저장은 모두 서버(그날 묶음 app_home_day_picks.recs, 평가 app_read_ratings, 하루 개수 view_prefs.rec_size).
// - 그날 묶음 만들기·읽기는 ai-assist kind=read_recs 하나(사용자 로그인, AI 없음, 하루 한 번 — 서버가 지킴). 화면은 날짜만 보낸다.
// - 글 자료는 공용 글 표를 읽기만(readArticlesByIds). 기기 저장 없음(탭 메모리만).
import {callAiAssist} from './basket-ai-summary.js';
import {readArticlesByIds} from './feed-shared.js';
import {recsState, recKey, RECS_DAYS_MAX} from './recs-model.mjs';

const enc = encodeURIComponent;
const ctx = rt => rt?.context?.read?.();
export const RECS_TIMEOUT_MS = 30000; // AI 없는 규칙 점수라 홈 고르기보다 짧게
export const NEWS_COLS = 'id,lane,url,title,lang,publisher,source_key,published_at,scrapped_at,created_at,state,title_ko,origin';
export const POST_COLS = 'id,source_key,kind,lang,title,title_ko,url,published_at,fetched_at';

// 그날 묶음 → {ok:true, state} | {ok:false, code}. 오늘이면 서버가 없을 때 만들고, 지난 날이면 저장된 묶음만 준다.
export async function askRecs(day, {call = callAiAssist, rt = window.KPTURuntime} = {}) {
  try {
    const r = await call({kind: 'read_recs', day}, {rt, timeoutMs: RECS_TIMEOUT_MS});
    if (r?.ok && r.data) return {ok: true, state: recsState(r.data)};
    return {ok: false, code: r?.code || 'internal_error'};
  } catch { return {ok: false, code: 'internal_error'}; }
}

// READ-추천 ④ AI 갱신: 관심 키워드 후보 만들기(ai-assist now_interests — 반응 기록·좋아요/별로예요·켠 의견을 재료로, 하루 한도 안에서
// 서버가 '지금 만들 때인지'를 정한다. 안 만들면 AI를 부르지 않음). 화면은 결과 수만 받는다. 실패는 조용히 0(묶음·키워드는 그대로).
export const LEARN_TIMEOUT_MS = 60000;
export async function askLearn({call = callAiAssist, rt = window.KPTURuntime} = {}) {
  try {
    const r = await call({kind: 'now_interests'}, {rt, timeoutMs: LEARN_TIMEOUT_MS});
    const n = r?.ok ? Number(r.data?.added) : 0;
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
  } catch { return 0; }
}

// ▾ 날짜에 올릴 만든 날들(최근 30). 못 읽으면 빈 목록(오늘만 보임).
export async function readRecDays(rt = window.KPTURuntime) {
  const ws = ctx(rt)?.workspace?.id;
  if (!ws) return [];
  try {
    const rows = await rt.api(`/rest/v1/app_home_day_picks?workspace_id=eq.${enc(ws)}&recs_at=not.is.null&select=day&order=day.desc&limit=${RECS_DAYS_MAX}`, {singleFlight: false});
    return (Array.isArray(rows) ? rows : []).map(r => r?.day).filter(d => typeof d === 'string');
  } catch { return []; }
}

// 묶음의 글 자료 → Map('news:<id>' → 줄).
export async function readRecArticles(recs) {
  const out = new Map();
  await Promise.all(['news', 'outside'].map(async type => {
    const ids = recs.filter(r => r.type === type).map(r => r.id);
    if (!ids.length) return;
    try {
      const got = await readArticlesByIds(type, ids, type === 'news' ? NEWS_COLS : POST_COLS);
      for (const [id, row] of got) out.set(recKey(type, id), row);
    } catch { /* 한 종류를 못 읽어도 다른 종류는 보인다 */ }
  }));
  return out;
}
