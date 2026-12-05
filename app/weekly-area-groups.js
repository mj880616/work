// WEEKLY-요약표사업관리마감: 요약표 첫 칸(양식 묶음)을 '자기 화면이 한글 파일 상자를 열지 않아도' 알아내는 공용 읽기 하나.
// 주간 보고(journal-hwpx.js)는 그 주 바탕을 연 상자에서 같은 draft.areaGroups 로 묶음을 얻는다. 사업 관리 화면에는 그 상자가 없으므로
// 같은 바탕 찾기(weekly-base.js findBase·openWeekBase)와 같은 묶음 계산(weekly-hwpx/draft.mjs areaGroups)을 이 모듈이 한 번 돌려 준다.
// 쓰는 쪽(team.js)이 묻는 것은 셋뿐이다 — pending(week) 아직 기다려야 하나 / failed(week) 읽지 못했나 / groups(week, names) 묶음 Map 또는 null.
// 요약표 부품(weekly-summary-table.js)은 기다리는 동안 표 구조를 그리지 않고, 오면 처음부터 묶음 모양으로 한 번에 그린다.
// 읽기만 한다 — 어떤 자료도 만들거나 고치지 않는다(임시저장 행도 읽기만). 브라우저 저장소 없음. 글은 로그에 쓰지 않는다.
import {openWeekBase} from './weekly-base.js';
import {engineForm} from './weekly-engine-form.js';
import {readWeekDraft, readCarriedPlaces} from './weekly-draft-store.js';
import {readExtras} from './weekly-feedback.mjs';
import {reportDay} from './journal-data.js';

const encode = encodeURIComponent;

// 내 이름(프로필 표시 이름, 없으면 로그인 정보의 이름). 한글 파일 상자(journal-hwpx.js readContext)도 이 한 곳을 쓴다.
export async function readMyName(rt = window.KPTURuntime) {
  const c = rt.context.read(), user = c?.user?.id;
  const rows = user ? await rt.api(`/rest/v1/app_profiles?user_id=eq.${encode(user)}&select=display_name&limit=1`).catch(() => []) : [];
  return String(rows?.[0]?.display_name || c?.user?.user_metadata?.display_name || '').trim();
}

// 한 주의 묶음을 읽는다 → {status:'ready', team, me, draft, places} | {status:'none'}(바탕 없음) | 던짐(읽지 못함).
async function openWeek(rt, week, lib) {
  const day = reportDay(week);
  const form = await engineForm(rt);
  if (form.status === 'readFailed') throw new Error('form');
  let engine = null;
  try {
    const toHwpx = async (bytes, name) => { engine ||= lib.createEngine(); return engine.toHwpx(bytes, name); };
    const base = await openWeekBase({rt, day, mods:{draft:lib.draft, drive:lib.drive}, toHwpx, profile:form.profile ?? undefined, cellsOf:() => new Map()});
    if (base.status === 'none') return {status:'none'};
    if (base.status !== 'ok') throw new Error(base.status);
    const [name, saved, carried] = await Promise.all([readMyName(rt), readWeekDraft(week, rt).catch(() => null), readCarriedPlaces(week, rt).catch(() => null)]);
    const who = lib.draft.resolveMe(base.team, name);
    const places = (readExtras(saved?.row?.draft).places ?? carried)?.map ?? null;
    return {status:'ready', team:base.team, me:who.me, date:lib.draft.reportDate(day), draft:lib.draft, places};
  } finally { engine?.close(); }
}

// onChange(week): 한 주의 읽기가 끝났을 때(성공이든 실패든) — 쓰는 쪽이 요약표를 다시 불러 그리게 한다.
export function createWeekGroupSource({rt = null, onChange = () => {}, load = null} = {}) {
  const weeks = new Map(); // 주(월요일 날짜) → {status:'loading'|'ready'|'none'|'failed', read}
  let lib = null;
  const loadLib = () => lib ||= Promise.all([import('./weekly-hwpx/draft.mjs'), import('./hwp-drive.js'), import('./hwp-engine.js')]).then(([draft, drive, eng]) => ({draft, drive, createEngine:eng.createEngine}));
  function ensure(week) {
    if (!week) return null;
    const known = weeks.get(week);
    if (known) return known.promise;
    const entry = {status:'loading', read:null, promise:null};
    weeks.set(week, entry);
    entry.promise = (load ? load(week) : loadLib().then(l => openWeek(rt ?? window.KPTURuntime, week, l)))
      .then(read => { if (weeks.get(week) !== entry) return; entry.read = read; entry.status = read?.status === 'ready' ? 'ready' : 'none'; },
        () => { if (weeks.get(week) === entry) entry.status = 'failed'; })
      .finally(() => { if (weeks.get(week) === entry) onChange(week); });
    return entry.promise;
  }
  return {
    ensure,
    // 묻는 순간 읽기를 시작한다(접힌 칸은 묻지 않으므로 읽지 않는다). 읽는 중이거나 아직 시작 전이면 true.
    pending(week) { if (!week) return false; ensure(week); return weeks.get(week)?.status === 'loading'; },
    failed: week => weeks.get(week)?.status === 'failed',
    groups(week, names) {
      const e = weeks.get(week);
      if (e?.status !== 'ready' || !Array.isArray(names) || !names.length) return null;
      const r = e.read;
      const base = r.draft.startDraft(r.team, {me:r.me, myOrgs:[], orgList:null, date:r.date});
      return r.draft.areaGroups(base, r.me, names, {places:r.places});
    },
    forget() { weeks.clear(); },
  };
}
