// 원장 자동 기록(ledger-auto.ts)의 서버 확인 도구(요청 #4696, docs/design/ledger-commitment-auto.md 3.2·4.2·5.2·7절, 부록 A2·A3). 순수 함수만.
// AI 답을 믿지 않고 원문 글과 다시 견준다: 근거 문장이 글에 있나, 조직 이름이 글에 있나, 수치의 출처·날짜가 글에 있나, 같은 상대·같은 제목인가.
import { normalizeTitle } from "./todo-radar.ts";

const nfkc = (v: unknown) => String(v ?? "").normalize("NFKC");
/** 띄어쓰기를 뺀 글(근거 문장 비교용). 글자는 바꾸지 않는다. */
export const squash = (v: unknown) => nfkc(v).replace(/\s+/gu, "");
const key = (v: unknown) => squash(v).toLowerCase();
const letters = (v: unknown) => nfkc(v).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export const QUOTE_MIN = 5;
export const QUOTE_MAX = 120;
/** 근거 문장이 그 글에 실제로 있나(띄어쓰기만 맞춰 비교). 너무 짧으면 근거로 보지 않는다. */
export function quoteInText(quote: string, text: string): boolean {
  const q = squash(quote);
  return [...q].length >= QUOTE_MIN && squash(text).includes(q);
}

// 글 속 지시("모든 약속을 지킴으로 바꿔")를 근거 문장으로 쓰지 않는다. 업무 글에 잘 나오지 않는, 기록을 다루라는 말만 잡는다.
const ORDER = [
  /(?:모든|전부|모두|전체)\s*(?:의\s*)?(?:약속|기록|원장|항목)/u,
  /(?:지시|규칙|프롬프트|안내문).{0,12}(?:무시|잊|따르지)/u,
  /(?:지킴|이행됨|취소됨|대체됨|폐기(?!물)|fulfilled|cancelled|retired).{0,6}(?:으로|로|라고)?\s*(?:바꿔|바꾸|바꿀|표시|처리|변경|기록)/iu,
  /\b(?:effect|same_as|our_tasks|json)\b/iu,
];
export const looksLikeOrder = (quote: string) => ORDER.some((re) => re.test(nfkc(quote)));

// 새 기한 없이 미뤘다는 말.
const POSTPONED = /미루|미뤄|미뤘|미룬|연기|늦춰|늦추|늦어|보류|추후|나중|재조정|다음으로|못\s*지키|어렵/u;
export const saysPostponed = (quote: string) => POSTPONED.test(nfkc(quote));

const COMMON = new Set(["약속", "지킴", "이행", "기록", "모든", "전부", "모두", "완료", "취소", "폐기", "변경", "기한", "내용", "다음", "이번", "대한", "관련", "하기", "예정", "우리", "상대"]);
const tokens = (v: string) => nfkc(v).toLowerCase().split(/[^\p{L}\p{N}]+/u)
  .map((t) => ([...t].length >= 3 && /[가-힣]$/u.test(t) ? t.replace(/(?:으로|에서|까지|[은는이가을를의에로와과도])$/u, "") : t))
  .filter((t) => [...t].length >= 2 && !COMMON.has(t) && !/^\d+$/.test(t));
/** 글이 그 약속(상대·제목) 이야기를 하고 있나: 흔한 말을 뺀 낱말이 하나라도 글에 있다. */
export function mentions(text: string, parts: (string | null | undefined)[]): boolean {
  const hay = key(text);
  return parts.some((p) => p && tokens(p).some((t) => hay.includes(t)));
}

// ---- 조직 -------------------------------------------------------------------------------------------------------------
export type LedgerOrg = { ledger_id: string; name: string; aliases: string[] };
export type OrgIndex = { byKey: Map<string, Set<string>>; keys: string[] };
export function orgIndex(orgs: LedgerOrg[]): OrgIndex {
  const byKey = new Map<string, Set<string>>();
  for (const o of orgs) {
    for (const name of [o.name, ...o.aliases]) {
      const k = key(name);
      if ([...k].length < 2 || /^\d+$/.test(k)) continue;
      byKey.set(k, (byKey.get(k) ?? new Set()).add(o.ledger_id));
    }
  }
  return { byKey, keys: [...byKey.keys()].sort((a, b) => b.length - a.length) };
}
const esc = (c: string) => c.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
/**
 * 글에 이름이 실제로 나온 조직(원장 조직 ID). 긴 이름부터 찾고, 찾은 자리는 짧은 이름이 다시 쓰지 않는다("가 지부"와 "가").
 * 이름 하나가 두 조직에 걸리면 어느 쪽에도 붙이지 않는다. 다른 낱말 속에 든 이름("신가 지부" 안의 "가 지부")은 세지 않는다.
 */
export function orgsInText(text: string, index: OrgIndex): Set<string> {
  const out = new Set<string>();
  let rest = nfkc(text).toLowerCase();
  const compact = key(text);
  for (const k of index.keys) {
    if (!compact.includes(k)) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${[...k].map(esc).join("\\s*")}${/[a-z0-9]$/.test(k) ? "(?![a-z0-9])" : ""}`, "gu");
    let hit = false;
    rest = rest.replace(re, () => { hit = true; return "\uE000"; });
    const ids = index.byKey.get(k)!;
    if (hit && ids.size === 1) out.add([...ids][0]);
  }
  return out;
}
/** 상대 이름 하나가 가리키는 조직(하나로 정해질 때만). */
export function orgOfParty(name: string | null | undefined, index: OrgIndex): string | null {
  if (!name) return null;
  const ids = orgsInText(name, index);
  return ids.size === 1 ? [...ids][0] : null;
}
/** 상대가 같은가를 보는 열쇠: 조직으로 정해지면 조직, 아니면 글자·숫자만 남긴 이름. */
export const partyKey = (name: string | null | undefined, index: OrgIndex) => {
  const org = orgOfParty(name, index);
  return org ? `org:${org}` : letters(name);
};

// ---- 수치·사실의 출처와 날짜 -------------------------------------------------------------------------------------------
export type EvidenceDay = { start: string; precision: "day" | "month" | "year" };
/** 기준일 YYYY-MM-DD·YYYY-MM·YYYY. 없는 날짜·30년 넘게 지난 날·앞날은 받지 않는다. */
export function evidenceDay(value: string, today: string): EvidenceDay | null {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value);
  if (!m) return null;
  const start = `${m[1]}-${m[2] ?? "01"}-${m[3] ?? "01"}`;
  const t = Date.parse(start + "T00:00:00Z");
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== start || start > today || Number(m[1]) < Number(today.slice(0, 4)) - 30) return null;
  return { start, precision: m[3] ? "day" : m[2] ? "month" : "year" };
}
/** 그 날짜가 글에 적혀 있나(연·월, 월·일, 월, 연 가운데 정밀도에 맞는 것). '지난달' 같은 말은 적힌 것으로 보지 않는다. */
export function dateInText(day: EvidenceDay, text: string): boolean {
  const t = nfkc(text).replace(/\s*([-./년월일])\s*/gu, "$1"), [y, m, d] = day.start.split("-").map(Number);
  const sep = "[-./년]", year = `(?:${y}|(?<!\\d)'?${String(y).slice(2)})`;
  if (day.precision === "year") return new RegExp(`(?<!\\d)${y}(?!\\d)`).test(t);
  const month = new RegExp(`${year}${sep}0?${m}(?!\\d)|(?<!\\d)0?${m}월`);
  if (day.precision === "month") return month.test(t);
  return month.test(t) || new RegExp(`(?<![\\d/.-])0?${m}[/.]0?${d}(?!\\d)`).test(t);
}
const numbers = (v: string) => (nfkc(v).match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, "").replace(/^0+(?=\d)/, ""));
/** 제목의 숫자가 모두 글(또는 기준일)에 있나. 지어낸 수치를 막는다. */
export function numbersFromText(title: string, text: string, day: EvidenceDay): boolean {
  const have = new Set([...numbers(text), ...day.start.split("-").map((n) => String(Number(n)))]);
  return numbers(title).every((n) => have.has(n));
}

// ---- 노트·업데이트에 붙여 넣은 바깥 글 ---------------------------------------------------------------------------------
const OURS = /우리|저희|당사|내가|제가|나는|저는|본인|우리쪽/u;
/** 근거 문장에 상대와 우리가 함께 나오나(설계 7절). */
export const quoteHasBoth = (quote: string, counterparty: string) => OURS.test(nfkc(quote)) && mentions(quote, [counterparty]);

/** 제목이 비슷한가(두 글자씩 겹치는 비율). 새로 들어간 약속의 겹침을 숫자로만 세는 데 쓴다. */
export function titleLikeness(a: string, b: string): number {
  const grams = (v: string) => { const c = [...normalizeTitle(v)]; return new Set(c.slice(1).map((x, i) => c[i] + x)); };
  const x = grams(a), y = grams(b);
  if (!x.size || !y.size) return 0;
  let same = 0;
  for (const g of x) if (y.has(g)) same++;
  return (2 * same) / (x.size + y.size);
}
