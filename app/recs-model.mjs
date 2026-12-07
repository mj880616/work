// READ-추천 ③ 화면(설계 docs/design/reading-recommend.md 3절, 시안 docs/design/mockups/reading-recommend.html): 읽기 › 추천의 셈만(화면 없음, 단위 시험 대상).
// 서버(ai-assist read_recs, ②)가 고른 그날 묶음 {type,id,score,why}[]을 화면 줄 값으로 바꾼다. 점수·고르기는 서버 한 곳이고 여기서는 다시 계산하지 않는다.
import {itemView} from './news-clipping-model.mjs';
import {postView} from './outside-statements-model.mjs';
import {newsColor, outsideColor} from './news-colors.mjs';
import {shortDay} from './text-highlights-model.mjs';

export const REC_SIZES = Object.freeze([10, 12, 15, 20]);
export const DEFAULT_REC_SIZE = 15;
export const RECS_DAYS_MAX = 30; // ▾ 날짜에 오르는 지난 묶음 수(설계 3-5)
export const recSizeOf = v => (REC_SIZES.includes(v) ? v : DEFAULT_REC_SIZE);
export const recKey = (type, id) => `${type}:${id}`;
const TYPES = Object.freeze(['news', 'outside']);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 서버 답의 묶음(모양이 틀린 항목은 버림, 같은 글은 한 번) — 점수 큰 순 그대로(서버가 이미 정렬해 저장).
export function cleanRecs(list) {
  const seen = new Set(), out = [];
  for (const r of Array.isArray(list) ? list : []) {
    if (!r || !TYPES.includes(r.type) || typeof r.id !== 'string' || !UUID.test(r.id)) continue;
    const k = recKey(r.type, r.id);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({type: r.type, id: r.id, score: Number.isFinite(r.score) ? r.score : 0, why: typeof r.why === 'string' ? r.why.trim().slice(0, 80) : ''});
  }
  return out;
}

// 묶음 + 글 자료(Map key → 줄) → 화면에 그릴 줄. 글을 못 찾은 항목(지워졌거나 못 읽음)은 뺀다.
// 별로예요(rating -1)는 지우지 않고 맨 아래로(설계 3-4, 다시 눌러 취소하면 제자리로). size = 하루 개수(저장된 묶음이 더 길어도 그만큼만).
export function recRows(recs, articles, {size = DEFAULT_REC_SIZE, ratingOf = () => 0} = {}) {
  const rows = [];
  for (const r of cleanRecs(recs).slice(0, recSizeOf(size))) {
    const a = articles.get(recKey(r.type, r.id));
    if (!a) continue;
    const v = r.type === 'news' ? itemView(a) : postView(a);
    rows.push({
      key: recKey(r.type, r.id), type: r.type, id: r.id, why: r.why,
      title: v.title || '', titleLang: r.type === 'news' ? (v.titleLang || '') : (a.lang === 'en' && !a.title_ko ? 'en' : ''),
      src: r.type === 'news' ? (v.publisher || '') : String(a.source_key || ''),
      color: r.type === 'news' ? newsColor(a) : outsideColor(a.source_key),
      time: shortDay(a.published_at || a.created_at || a.fetched_at || ''),
      rating: ratingOf({type: r.type, id: r.id}),
    });
  }
  return [...rows.filter(r => r.rating !== -1), ...rows.filter(r => r.rating === -1)];
}

// ▾ 날짜: 만든 날(recs가 있는 날)만, 오늘은 늘 맨 위(아직 안 만들었어도 — 열면 만든다), 최근 30일.
export function dayChoices(days, today) {
  const set = new Set((Array.isArray(days) ? days : []).filter(d => typeof d === 'string' && DAY.test(d) && d <= today));
  set.add(today);
  return [...set].sort().reverse().slice(0, RECS_DAYS_MAX);
}
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
export function dayLabel(day, today) {
  if (day === today) return '오늘';
  if (!DAY.test(day || '')) return '';
  const d = new Date(`${day}T00:00:00Z`);
  return `${Number(day.slice(5, 7))}.${Number(day.slice(8, 10))}.(${WEEK[d.getUTCDay()]})`;
}
// 서버 답 → 화면 상태. skipped: 새 글이 없거나(no_material) 기능이 없는 계정 — 둘 다 '비어 있음' 한 줄.
export function recsState(data) {
  const recs = cleanRecs(data?.recs);
  return {recs, size: recSizeOf(data?.size), empty: !recs.length, skipped: typeof data?.skipped === 'string' ? data.skipped : ''};
}
export const EMPTY_TEXT = '새 글이 아직 없어요';
export const SIZE_NOTE = '내일 묶음부터 맞춰져요';
// ④ AI 갱신 알림(새 관심 키워드 후보 n개). 서버에 다시 묻는 간격(같은 화면을 여러 번 열어도).
export const LEARN_GAP_MS = 60000;
export const learnedText = n => `관심 키워드 후보 ${n}개가 생겼어요`;
