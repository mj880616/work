// ai-assist 쓰임 read_recs(READ-추천 ② 서버, S73-147, 설계 docs/design/reading-recommend.md 4-1·4-3절): 읽기 › 추천의 그날 묶음.
// 순수 함수만 둔다(입출력·저장은 handler.ts runReadRecs). 점수 계산은 공용 _shared/read-rank.ts(홈과 같은 점수).
// - 화면은 날짜만 보낸다. 글·평가·관심/제외 키워드·반응 기록·하루 개수는 서버가 사용자 로그인 토큰으로 읽는다(owner RLS).
// - AI 없음(규칙 점수만). 하루 한 번: 그날 묶음이 이미 있으면 다시 고르지 않고 저장된 묶음을 돌려준다.
// - 저장은 owner RLS 표 app_home_day_picks의 recs·recs_at 칸(20261201170000 — authenticated가 이 두 칸만 고칠 수 있음).
// - 예약 입구(read_recs_daily)는 이 PR에 없다: 로그인 없는 예약은 service_role로 남의 작업공간 표를 읽고 써야 하는데
//   ① DB가 그 권한을 주지 않았다(PR #3450 '결정 요청' (가)안 — 그날 처음 화면을 열 때 이 쓰임으로 만든다).
import { recItems } from "../_shared/read-rank.ts";
import type { RecItem } from "../_shared/read-rank.ts";
import { seoulDayOf } from "./home-day-picks.ts";

export const RECS_BACK_DAYS = 3; // 뉴스: 오늘 포함 최근 사흘(홈과 같음)
export const RECS_OUTSIDE_BACK_DAYS = 7; // 사회운동 글은 드물게 들어와 이레
export const RECS_NEWS_READ_MAX = 300; // 일반 기사 읽는 수(최근 것부터)
export const RECS_LEISURE_READ_MAX = 60; // READ-큐레이션: 취미·생활·책·문화·역사 묶음(업무 묶음 120과 별도)
export const RECS_GROUP_READ_MAX = 120; // 읽을 거리 묶음(사설·칼럼·외국 등) 기사를 따로 읽는 수(홈과 같음)
export const RECS_OUTSIDE_READ_MAX = 100;
export const RECS_SEEN_BACK_DAYS = 6; // 지난 엿새 묶음에 넣은 글은 다시 넣지 않는다
export const RECS_READS_MAX = 1000; // 읽음·숨김 기록 읽는 수
export const RECS_SIGNALS_MAX = 500;
export const RECS_SIGNAL_LOOKUP_MAX = 150; // 반응 기록의 글 매체 키를 찾아보는 수

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export type ReadRecsRequest = { day: string };
// 요청: {kind, day}만. day는 실제 있는 날짜. 하나라도 틀리면 null(400).
export function parseReadRecsRequest(b: Record<string, unknown>): ReadRecsRequest | null {
  if (Object.keys(b).sort().join(",") !== "day,kind") return null;
  if (typeof b.day !== "string" || !DAY.test(b.day)) return null;
  const ms = Date.parse(`${b.day}T00:00:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== b.day) return null;
  return { day: b.day };
}

// 그날 묶음이 이미 있는지: recs_at이 그날(한국 날짜)이고 묶음이 비어 있지 않음. 비어 있으면(그때 새 글이 없었음) 다음 열기에 다시 고른다.
export function recsFresh(row: Record<string, unknown> | null, day: string): boolean {
  return !!row && seoulDayOf(row.recs_at) === day && recItems(row.recs).length > 0;
}

// 화면에 돌려줄 모양(저장된 줄 그대로, 모양이 틀린 항목은 버림).
export function recsOut(row: Record<string, unknown> | null): { recs: RecItem[]; recs_at: string | null } {
  const at = row && typeof row.recs_at === "string" && Number.isFinite(Date.parse(row.recs_at)) ? row.recs_at : null;
  return { recs: recItems(row?.recs), recs_at: at };
}
