// ai-assist 쓰임 report_group(NTK1, 요청 #4081, docs/design/report-kind-group.md 3절 ③): 사업 보고 묶어 보기 종류 중 규칙(DB 트리거)으로
// 못 정한 것만 AI가 고른다. 순수 함수만 둔다(입출력은 handler.ts).
// - 화면은 kind 하나만 보낸다. 고를 보고는 서버가 내 로그인(owner RLS)으로 읽는다: 휴지통 밖·report_group_by가 빈 것, 최근 고친 것 먼저 20개.
// - AI에 보내는 것은 제목·회의 이름뿐(본문·참석자·장소 없음). 연락처 모양은 지우고, 비밀 모양 글이 든 줄은 보내지 않는다.
// - AI 답은 믿지 않는 입력: 받은 번호·종류·태그·이유를 다시 검사한다. 정기 회의(regular)는 AI가 고르지 않는다(같은 회의 이름 규칙 몫).
// - 저장은 그 보고가 아직 비어 있을 때만(report_group_by=is.null) — 그 사이 사람이 고쳤으면 덮지 않는다. 기록(로그·사용량)에는 숫자만.
import { looksSecret } from "./note-title.ts";

export const REPORT_GROUP_BATCH = 20;
export const REPORT_GROUP_TITLE_CHARS = 120;
export const REPORT_GROUP_WHY_CHARS = 80;
export const REPORT_GROUP_MAX_OUTPUT_TOKENS = 1600;
export const REPORT_GROUP_AI_KINDS = ["branch", "negotiation", "action", "policy", "other"] as const;
export type ReportGroupKind = typeof REPORT_GROUP_AI_KINDS[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_ALL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2028\u2029\u2060-\u2069]/g;
const PHONE = /(?:\+?82[-\s]?)?0\d{1,2}[-\s.]?\d{3,4}[-\s.]?\d{4}/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const cut = (s: string, n: number) => [...s].slice(0, n).join("");
const clean = (v: unknown) => typeof v === "string" ? cut(v.replace(CONTROL_ALL, " ").replace(EMAIL, "[이메일]").replace(PHONE, "[전화]").replace(/\s+/g, " ").trim(), REPORT_GROUP_TITLE_CHARS) : "";

export function parseReportGroupRequest(b: Record<string, unknown>): Record<string, never> | null {
  return Object.keys(b).join(",") === "kind" ? {} : null;
}

export type ReportRow = { id: string; title: string; series: string };
// 서버가 읽은 보고 줄 → AI에 보낼 줄(제목·회의 이름이 모두 비거나 비밀 모양이면 뺀다).
export function reportRows(rows: unknown): ReportRow[] {
  const out: ReportRow[] = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r !== "object") continue;
    const row = r as Record<string, unknown>;
    const id = String(row.id ?? "").toLowerCase();
    if (!UUID.test(id)) continue;
    const title = clean(row.title), series = clean(row.series_name);
    if (!title && !series) continue;
    if (looksSecret(`${title}\n${series}`)) continue;
    out.push({ id, title, series: series === title ? "" : series });
    if (out.length >= REPORT_GROUP_BATCH) break;
  }
  return out;
}

export const REPORT_GROUP_INSTRUCTIONS = [
  "너는 개인 업무 기록의 '사업 보고'(회의·활동 기록) 제목을 보고 종류를 고른다.",
  "종류: branch=산하조직(총회·간담회·교육·지부·지회 등 소속 조직 안의 모임), negotiation=교섭·협의(면담·협의·교섭, 정부 부처·기관과 만남),",
  "action=투쟁·행동(기자회견·집회·선전전·결의대회 등 밖으로 하는 행동), policy=국회·정책(국회·토론회·기고·정책·법안), other=그 밖이나 알 수 없음.",
  "줄마다 번호(n)를 그대로 돌려주고, 주 종류(group) 하나, 함께 걸치는 다른 종류(also, 0~2개, group과 다름), 이유(why, 한국어 한 줄 40자 안팎)를 준다.",
  "제목에 없는 사실을 지어내지 말고, 모르면 other로 둔다. 이유에 사람 이름·연락처를 쓰지 않는다.",
].join("\n");

export const REPORT_GROUP_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["items"],
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["n", "group", "also", "why"],
        properties: {
          n: { type: "integer" },
          group: { type: "string", enum: [...REPORT_GROUP_AI_KINDS] },
          also: { type: "array", items: { type: "string", enum: [...REPORT_GROUP_AI_KINDS] } },
          why: { type: "string" },
        },
      },
    },
  },
} as const;

export function reportGroupMaterial(rows: ReportRow[]): string {
  return rows.map((r, i) => `${i + 1}. 제목: ${r.title || "(없음)"}${r.series ? ` / 회의 이름: ${r.series}` : ""}`).join("\n");
}

export type ReportGroupPick = { id: string; group: ReportGroupKind; also: ReportGroupKind[] | null; why: string | null };
// AI 답 → 저장할 값. 번호가 범위 밖·겹침·모르는 종류는 버린다. 다른 종류(other)면 why·also 없이 'none'으로 저장한다(handler).
export function parseReportGroup(text: string, rows: ReportRow[]): ReportGroupPick[] | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  const items = raw && typeof raw === "object" && Array.isArray((raw as Record<string, unknown>).items) ? (raw as Record<string, unknown[]>).items : null;
  if (!items) return null;
  const kinds = new Set<string>(REPORT_GROUP_AI_KINDS), seen = new Set<number>(), out: ReportGroupPick[] = [];
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const x = it as Record<string, unknown>;
    const n = Number(x.n);
    if (!Number.isInteger(n) || n < 1 || n > rows.length || seen.has(n)) continue;
    if (typeof x.group !== "string" || !kinds.has(x.group)) continue;
    seen.add(n);
    const group = x.group as ReportGroupKind;
    const also = [...new Set((Array.isArray(x.also) ? x.also : []).filter((k): k is ReportGroupKind => typeof k === "string" && kinds.has(k) && k !== group && k !== "other"))].slice(0, 2);
    let why = typeof x.why === "string" ? x.why.replace(CONTROL_ALL, " ").replace(/[<>&'\u0060]/g, " ").replace(/\s+/g, " ").trim() : "";
    if (EMAIL.test(why) || PHONE.test(why)) why = "";
    EMAIL.lastIndex = 0; PHONE.lastIndex = 0;
    why = cut(why, REPORT_GROUP_WHY_CHARS).trim();
    out.push(group === "other"
      ? { id: rows[n - 1].id, group, also: null, why: null }
      : { id: rows[n - 1].id, group, also: also.length ? also : null, why: why || null });
  }
  return out;
}
