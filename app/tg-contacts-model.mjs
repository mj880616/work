// TGSEND2 PR4 ②(요청 4636, 설계 docs/design/tg-send-2.md 3.3·3.5절): 텔레그램 주소록 줄의 글자·입력 다듬기(화면 없이 시험). 모양 검사는 DB가 다시 한다.
import {cleanName} from './tg-confirm-model.mjs';

const CONTROL = /[\u0000-\u001f\u007f]/g;
const one = v => String(v ?? '').replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
export const nameOf = c => cleanName(c?.name);

/** 줄 아래 작은 글: 지금 직책 · 지난 직책 · 별칭 · 텔레그램 이름(다를 때만). */
export function contactDesc(c, orgs = new Map()) {
  const role = r => cleanName([orgs.get(r.org_id), r.title].filter(Boolean).join(' '));
  const roles = Array.isArray(c.roles) ? c.roles : [];
  const tg = cleanName(c.tg_name);
  return [
    roles.filter(r => !r.until).map(role).filter(Boolean).join(', '),
    roles.filter(r => r.until).map(role).filter(Boolean).map(x => `전 ${x}`).join(', '),
    (c.aliases || []).length ? `별칭 ${c.aliases.map(cleanName).join(', ')}` : '',
    tg && tg !== nameOf(c) ? `텔레그램 ${tg}` : '',
  ].filter(Boolean).join(' · ');
}
/** 아직 대화의 "예"로 못 보내는 새 줄인가(서버가 정한 시각). 아니면 ''. */
export const waitUntil = (c, now = Date.now()) => (Date.parse(c.trusted_at) > now ? c.trusted_at : '');

/** 고친 칸 → 저장할 값. 틀리면 {error}. roles: [{org_id, title, since?, until?}] — 조직·직책이 둘 다 빈 줄은 뺀다. */
export function contactPatch({name, aliases, roles}) {
  const n = one(name);
  if (!n || [...n].length > 64) return {error: '이름은 1~64자로 써 주세요.'};
  const list = [...new Set(String(aliases ?? '').split(',').map(one).filter(Boolean))];
  if (list.some(a => [...a].length < 2 || [...a].length > 40)) return {error: '별칭은 하나에 2~40자로 써 주세요.'};
  if (list.length > 20) return {error: '별칭은 20개까지 넣을 수 있어요.'};
  const kept = roles.map(r => ({...r, org_id: r.org_id || null, title: one(r.title) || null})).filter(r => r.org_id || r.title);
  if (kept.some(r => [...(r.title || '')].length > 40)) return {error: '직책은 40자까지 쓸 수 있어요.'};
  if (kept.length > 10) return {error: '직책은 10개까지 넣을 수 있어요.'};
  return {body: {name: n, aliases: list, roles: kept}};
}
