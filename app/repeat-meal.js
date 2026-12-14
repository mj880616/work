// HAB-식사음주(요청 4184, 설계 docs/design/repeat-tracks.md 5-3·5-4·12·13·15-2 E·F절, 사용자 결정 12/12 18:31 "앱에 사진 올리면 알아서"):
// '습관' 줄 아래 식사·음주 빠른 입력 칸과 시트의 주간 합. home-repeat.js가 줄·시트의 주인이고, 이 파일은 두 모양의 칸 글(HTML)과
// 그 안 누름·입력 처리만 맡는다(그리기는 ctx.redraw로 주인에게). 기기 저장 없음 — 모든 값·지난번 값은 서버 기록 줄에서.
// - 식사: 끼니(지금 시각으로 미리 고름) · [사진](폰·PC 기본 사진 고르기 창 = 내 사진에서 고르기·새로 찍기) → 바로 '계산 중' 자리를
//   미리 잡고(깜박임 없음) 서버 AI(ai-assist meal_photo)가 음식·양을 추정, 숫자는 공용 영양 참고 표로 다시 계산 → 그 자리에 '추정' 꼬리표 줄.
//   사람이 칸을 고치면 꼬리표가 사라진다(estimated=false). 음식 찾기(참고 표)·최근 음식 칩·양 고르기로 직접 넣기도 된다. 맨 아래 하루 합계 한 줄.
//   요청 issue 4344: 줄은 ✕ 하나(글 [삭제] 없음, 마지막 줄 ✕ = 묶음 휴지통+되돌리기), 끼니마다 [+ 항목] 빈 줄(손 입력, AI 없음). 요청 4323: 줄마다 [저장](지금 바로 서버 저장 + 알림, 자동 저장은 그대로). 참고 표에 없는 이름+양은 같은 meal_photo 길의 글 입력으로 서버 AI가 추정(실패하면 '직접 넣기').
//   AI에는 줄인 사진을 그 한 번의 계산에만 보낸다(서버에 남기지 않음). 실패하면 칸은 그대로 두고 일상어 한 줄.
//   MEALPHOTO(요청 4344): 음식 줄이 생기면 그 사진도 기록 줄에 남긴다(repeat-meal-photos.js — 폰 사진은 번호만 가리키고, 그 밖은 하루 기록 사진 길).
//   기록 줄 아래 작은 사진 칸 → 누르면 공용 크게 보기. 하루 목표(식사 습관 설정 fields.goal)가 있으면 '오늘' 줄이 목표 대비(글 + 작은 막대, 넘김 경고색).
// - 음주: 칩 한 번 = 종류·단위 칸 열기·닫기(다른 칩과 같은 규칙, ▾ 단추 없음). 칸 안 종류 칩 한 번 = 1잔 더하기 + 알림 [되돌리기](plusOne). 주간 합만(목표·연속·경고 없음).
// - 저장은 챙길 것마다 한 줄로 차례대로(연타해도 누른 수만큼, 순서 그대로). 지우기는 휴지통만.
import {SLOTS, DRINK_TYPES, DRINK_UNITS, MEAL_ITEMS_MAX, MEAL_PHOTOS_MAX, slotByHour, slotName, foodName, itemFromRef, cleanItems, editItem,
  amountOptions, parseAmount, amountText, AMOUNT_N_MAX, dedupeItems, slotTotalText, drinkRetag, nextDrinkUnit,
  mealTotals, totalText, recentFoods, weekMeal, fmtInt, fmtCount, drinkTypeName, drinkUnitName, drinkText, lastDrink, unitFor, drinkAdd,
  weekDrink, weekDrinkText, chipExtraMd, goalProgress, hasGoal, goalPartText, goalBar, weekMealText, photoRefs, photoWithout, photoValue} from './repeat-meal-model.mjs';
import {mealGoalOf} from './repeat-model.mjs';
import {picsHtml, keepEach, phoneIds, openPics, mountPics} from './repeat-meal-photos.js'; // MEALPHOTO(요청 4344): 식사 사진 남기기·그리기·크게 보기
import {addEntry, updateEntry, trashEntry, restoreEntry, searchFood, mealPhoto, mealText, setEntryPhoto} from './repeat-data.js';
import {notify} from './small-notice.js';
import {iconSvg} from './tree-icons.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
export const MD_SHAPES = new Set(['meal', 'drink']);
const PHOTO_EDGE = 1024, PHOTO_CHARS = 590 * 1024, FIND_MS = 250;
const MULTI_EDGE = 800, MULTI_CHARS = 290 * 1024; // 여러 장은 장당 더 작게(서버 합계 상한 안, meal-photo.ts MEAL_IMAGES_TOTAL_CHARS)
const PHOTO_FAIL = '사진으로 계산하지 못했어요. 직접 넣어 주세요.';
const MEAL_BLANK_NAME = '새 음식';
const PHOTO_NONE = '사진에서 음식을 찾지 못했어요. 직접 넣어 주세요.';

// 사진을 긴 변 1024px JPEG로 줄인다(서버 몸통 상한 안). 방향은 브라우저가 사진 정보대로 세운다.
export async function shrinkPhoto(file, edge = PHOTO_EDGE, maxChars = PHOTO_CHARS) {
  const bmp = await createImageBitmap(file, {imageOrientation: 'from-image'});
  try {
    const k = Math.min(1, edge / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    let url = c.toDataURL('image/jpeg', 0.8);
    if (url.length > maxChars) url = c.toDataURL('image/jpeg', 0.55);
    if (url.length > maxChars) throw new Error('photo_too_big');
    return url;
  } finally { bmp.close?.(); }
}

// PHOTOSPEED(요청 4379 ③⑤): 고른 사진마다 작은 사본 하나(하루 기록 길과 같은 1280px JPEG, diary-data.js shrinkPhoto)를 한 번만 만든다.
// AI에는 그 사본을 그대로 보내고(서버 상한을 넘으면 그 사본에서 더 줄인다 — 원본을 다시 풀지 않음), 하루 기록 길에도 같은 사본을 올린다.
// 못 줄이면(사진이 아님 등) null → AI 계산은 실패 안내.
const copyOf = file => import('./diary-data.js').then(m => m.shrinkPhoto(file)).catch(() => null);
const dataUrlOf = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result || '')); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
export async function aiImageOf(copy, many = false) {
  const max = many ? MULTI_CHARS : PHOTO_CHARS;
  if (copy.type === 'image/jpeg') { const url = await dataUrlOf(copy); if (url.length <= max) return url; }
  return shrinkPhoto(copy, many ? MULTI_EDGE : PHOTO_EDGE, max);
}
const isPhoneApp = () => /KPTUAndroid/i.test(globalThis.navigator?.userAgent || '');

// ctx: {rt, entries(), setEntries(fn), markDone(id, day), undoDone(id, day), redraw(), chip(id), focus(sel), saveFail(what, retry), hour()}
export function createMealDrink(ctx) {
  const ui = new Map(); // trackId → {slot, q, results, unit, findSeq}
  const chains = new Map(); // trackId → 차례 저장 Promise
  const saved = new Map(); // entryId → 마지막으로 서버에 보낸 [data, estimated]
  // 식사 줄 칸(이름·양·숫자) 화면 상태(저장하지 않음): 키 = `서버줄id#몇째 칸`.
  const manual = new Set(); // 사람이 숫자 칸을 직접 고친 칸 — 이름·양을 바꿔도 그 숫자는 그대로
  const hints = new Map(); // 이름을 바꾼 뒤: {none:true}(참고 표에 없음 → 직접 넣기) · {rows}(고를 수 있는 후보)
  const realOf = new Map(); // 임시 id → 서버 id
  let wait = null; // {trackId, day, slot, url} — 사진 계산 중 자리
  let seq = 0, findTimer = 0, phone = null; // phone: 폰 앱 사진 다리(폰 앱에서만 미리 불러 둔다 — [사진]을 누른 그 자리에서 고르기 길을 정하려고)
  const photoSent = new Map(); // 서버 줄 id → 마지막으로 서버에 보낸 photo 값(같은 값을 두 번 보내지 않게)
  const st = id => { if (!ui.has(id)) ui.set(id, {slot: slotByHour(ctx.hour()), q: '', results: null, unit: '', findSeq: 0}); return ui.get(id); };
  const of = (trackId, day) => ctx.entries().filter(e => e.track_id === trackId && e.day === day);
  const hist = trackId => ctx.entries().filter(e => e.track_id === trackId);
  const byId = id => { const list = ctx.entries(); return list.find(x => x.id === id) || list.find(x => x.id === realOf.get(id)) || null; };
  const sig = e => JSON.stringify([e.data, !!e.estimated]);
  const rid = id => realOf.get(id) || id;
  const keyOf = (entryId, i) => `${rid(entryId)}#${i}`;
  const dropKeys = entryId => { const p = `${rid(entryId)}#`; for (const m of [manual, hints]) for (const k of [...(m instanceof Set ? m : m.keys())]) if (k.startsWith(p)) m.delete(k); };
  const moveKeys = (from, to) => { const p = `${from}#`; for (const m of [manual, hints]) for (const k of [...(m instanceof Set ? m : m.keys())]) if (k.startsWith(p)) { const nk = `${to}#${k.slice(p.length)}`; if (m instanceof Set) { m.delete(k); m.add(nk); } else { m.set(nk, m.get(k)); m.delete(k); } } };
  const put = (id, patch) => ctx.setEntries(list => list.map(x => (x.id === id ? {...x, ...patch} : x)));
  const picsWaiting = e => !!e?.pics?.some(p => p.state === 'wait');

  // ---- 저장(챙길 것마다 차례대로) ----
  function persist(trackId, entryId) {
    const job = async () => {
      const cur = byId(entryId); if (!cur) return true;
      const empty = !(cur.data?.items?.length);
      if (cur.kind === 'drink' && empty) { // 되돌리기로 다 빠진 음주 줄: 서버에 있으면 휴지통, 아직 없으면 그냥 뺌
        if (!cur.tmp) await trashEntry(cur.id, ctx.rt);
        ctx.setEntries(list => list.filter(x => x.id !== cur.id));
        return true;
      }
      if (cur.tmp) {
        const row = await addEntry({trackId: cur.track_id, day: cur.day, kind: cur.kind, data: cur.data, estimated: !!cur.estimated}, ctx.rt);
        realOf.set(cur.id, row.id);
        moveKeys(cur.id, row.id); // 임시 id 열쇠로 들어간 '사람 숫자'·참고 표 상태를 서버 id 열쇠로 옮긴다(저장 답이 이름 입력보다 빨라도 표시를 잃지 않게)
        saved.set(row.id, JSON.stringify([cur.data, !!cur.estimated]));
        ctx.setEntries(list => list.map(x => (x.id === cur.id ? {...row, data: x.data, estimated: x.estimated, photo: x.photo ?? row.photo ?? null, ...(x.pics ? {pics: x.pics} : {})} : x)));
        const now = byId(row.id);
        if (now && sig(now) !== saved.get(row.id)) await patch(now);
        if (now?.photo && !picsWaiting(now)) await keepPhotoRef(now); // 남기는 중인 장이 있으면 다 끝난 뒤 한 번(savePhoto)
        return true;
      }
      await patch(cur);
      return true;
    };
    const p = (chains.get(trackId) || Promise.resolve()).then(job).then(() => true).catch(() => {
      ctx.saveFail(byId(entryId)?.kind === 'drink' ? '음주 기록을' : '식사 기록을', () => void persist(trackId, entryId));
      return false;
    });
    chains.set(trackId, p);
    return p;
  }
  // 사진 가리키기는 기록 줄을 만든 뒤 따로 한 번 저장한다(사진 저장이 거절돼도 식사 기록은 남게). 실패하면 알림 한 줄, 화면의 사진 칸은 뺀다.
  async function keepPhotoRef(cur) {
    const val = JSON.stringify(cur.photo ?? null);
    if (photoSent.get(cur.id) === val) return;
    try { await setEntryPhoto(cur.id, cur.photo, ctx.rt); photoSent.set(cur.id, val); }
    catch {
      put(cur.id, {photo: null, pics: null}); ctx.redraw();
      notify('사진은 남기지 못했어요. 식사 기록은 저장했어요.', {error: true});
    }
  }
  // PHOTOSPEED: 뒤에서 남기던 장이 다 끝나면(남기는 중 0) 지금 가리키기를 차례 저장에 한 번 얹는다. 아직 서버에 없는 줄(tmp)은 persist가 만든 뒤 보낸다.
  function savePhoto(t, entryId) {
    const p = (chains.get(t.id) || Promise.resolve()).then(async () => {
      const cur = byId(entryId);
      if (!cur || cur.tmp || picsWaiting(cur)) return;
      if (cur.photo == null && !photoSent.has(cur.id)) return; // 한 장도 못 남김 — 처음부터 없던 값을 보내지 않는다
      await keepPhotoRef(cur);
    }).then(() => true, () => true);
    chains.set(t.id, p);
    return p;
  }
  // MEALFIX4: 저장된 식사 기록의 사진 한 장 빼기(✕). 화면에서 바로 빼고 서버 photo 칸을 그 값으로 바꾼다(가리키기 번호만 — 폰 원본·올린 파일은 그대로,
  // 다시 계산하지 않음: 이름·양 그대로). 아직 서버에 없는 줄(tmp)은 화면 값만 바꾸면 저장 때 그 값이 간다. 서버가 거절하면 되돌리고 알림 한 줄.
  async function dropPhoto(t, entryId, i) {
    const cur = byId(entryId); if (!cur || !photoRefs(cur.photo).length) return;
    const before = cur.photo, next = photoWithout(before, i), pics0 = cur.pics || null;
    let k = -1; // 기기 안 미리보기 칸(pics)이 있으면 그 i번째 '남김' 칸도 같이 뺀다
    const pics = pics0 ? pics0.filter(p => p.state !== 'done' || ++k !== i) : null;
    put(cur.id, {photo: next, ...(pics0 ? {pics: pics.length ? pics : null} : {})}); ctx.redraw();
    if (cur.tmp || picsWaiting(byId(cur.id))) return; // 남기는 중인 장이 끝나면 savePhoto가 그때 값으로
    const p = (chains.get(t.id) || Promise.resolve()).then(() => setEntryPhoto(rid(cur.id), next, ctx.rt)).then(() => { photoSent.set(rid(cur.id), JSON.stringify(next ?? null)); return true; }).catch(() => {
      put(cur.id, {photo: before, ...(pics0 ? {pics: pics0} : {})}); ctx.redraw();
      notify('사진을 빼지 못했어요. 다시 눌러 주세요.', {error: true});
      return false;
    });
    chains.set(t.id, p);
    await p;
  }
  async function patch(cur) {
    const s = sig(cur);
    if (saved.get(cur.id) === s) return;
    await updateEntry(cur.id, {data: cur.data, estimated: !!cur.estimated}, ctx.rt);
    saved.set(cur.id, s);
  }
  function newEntry(t, day, kind, data, estimated = false, photo = null) {
    const e = {id: `tmp-${Date.now()}-${++seq}`, track_id: t.id, day, kind, data, estimated, photo, source: 'app', memo: null, created_at: new Date().toISOString(), tmp: true};
    ctx.setEntries(list => [...list, e]);
    return e;
  }
  async function trash(t, id) {
    const e = byId(id); if (!e) return;
    await chains.get(t.id);
    const cur = byId(id); if (!cur) return;
    ctx.setEntries(list => list.filter(x => x.id !== cur.id)); ctx.redraw();
    if (cur.tmp) return;
    try {
      await trashEntry(cur.id, ctx.rt);
      notify('휴지통으로 옮겼어요.', {label: `${slotName(cur.data?.slot) || '음주'} 기록 삭제`, undo: async () => { const row = await restoreEntry(cur.id, ctx.rt); ctx.setEntries(list => [...list, row]); ctx.redraw(); return true; }});
    } catch {
      ctx.setEntries(list => [...list, cur]); ctx.redraw();
      notify('삭제하지 못했어요.', {error: true});
    }
  }

  // ---- 식사 ----
  const hintHtml = key => {
    const h = hints.get(key); if (!h) return '';
    if (h.busy) return '<div class="hrp-meal-hint" data-meal-hint aria-busy="true"><span class="hrp-mini" data-meal-busy>추정 중…</span></div>';
    if (h.est) return '<div class="hrp-meal-hint" data-meal-hint><span class="hrp-mini">AI가 추정한 값이에요. 맞는지 확인해 주세요.</span></div>';
    if (h.none) return '<div class="hrp-meal-hint" data-meal-hint><span class="hrp-est" data-meal-manual>직접 넣기</span><span class="hrp-mini">표에 없는 음식이에요. 숫자를 넣어 주세요.</span></div>';
    return `<div class="hrp-meal-hint" data-meal-hint><span class="hrp-mini">다른 음식으로 계산</span>${h.rows.map((r, n) => `<button type="button" class="ds-chip" data-meal-swap="${n}">${esc(r.name)}</button>`).join('')}</div>`;
  };
  // 한 칸 = 첫 줄(이름·양·kcal·빼기 ✕ — ✕는 줄바꿈돼도 이름 줄에 붙는다) + 둘째 줄(탄·단·지) + 안내 줄.
  function mealItemHtml(it, i, entryId) {
    const opts = amountOptions(it.amount);
    const n = (k, label, cls = '') => `<input type="number" inputmode="decimal" min="0" step="any" class="${cls}" data-meal-k="${k}" value="${esc(it[k] ?? 0)}" aria-label="${esc(it.name)} ${label}">`;
    return `<div class="hrp-meal-it" data-meal-item="${i}"><div class="hrp-meal-l1">`
      + `<input type="text" class="hrp-meal-name" maxlength="40" data-meal-k="name" value="${esc(it.name)}" aria-label="음식 이름">`
      + `<select class="hrp-meal-amt" data-meal-k="amount" aria-label="${esc(it.name)} 양">${opts.map(a => `<option${a === (it.amount || '1인분') ? ' selected' : ''}>${esc(a)}</option>`).join('')}${parseAmount(it.amount || '1인분') ? '<option value="__own">직접 넣기…</option>' : ''}</select>`
      + `<label class="hrp-f">${n('kcal', '열량(kcal)', 'hrp-meal-kcal')}<span>kcal</span></label>`
      + `<button type="button" class="icon-btn hrp-x hrp-meal-x" data-meal-del aria-label="${esc(it.name)} 빼기">✕</button></div>`
      + `<div class="hrp-meal-l2"><span class="hrp-meal-mac"><label class="hrp-f"><span>탄</span>${n('carb_g', '탄수화물(g)')}</label><label class="hrp-f"><span>단</span>${n('protein_g', '단백질(g)')}</label><label class="hrp-f"><span>지</span>${n('fat_g', '지방(g)')}<span>g</span></label></span></div>`
      + hintHtml(keyOf(entryId, i)) + '</div>';
  }
  // PHOTOSPEED(요청 4379 ①): 이번에 고른 사진의 기기 안 미리보기 칸(pics, 저장하지 않음). 칸 크기는 서버 그림 칸(picsHtml)과 같다.
  // 남김(done) = 크게 보기·✕(서버 그림 칸과 같은 단추, data-pic-i = 가리키기 순서), 남기는 중(wait) = 흐린 그림, 못 남김(fail) = [다시]·✕.
  // 그림은 고른 파일(blob)·폰 사진 주소 그대로 — 저장이 끝나도 서버 그림으로 바꿔 그리지 않는다(깜박임 없음). 새로 열면 서버 그림 칸.
  function localPicsHtml(e) {
    let k = -1;
    const cells = e.pics.map((p, j) => {
      const img = `<span class="diary-photo"><img src="${esc(p.url)}" alt="" decoding="async"></span>`;
      if (p.state === 'done') { k++; return `<span class="hrp-meal-pic-cell"><button type="button" class="icon-btn act-photo-thumb hrp-meal-pic" data-meal-pic="${esc(e.id)}" data-pic-i="${k}" data-pic-on="" data-pic-state="done" aria-label="식사 사진 ${k + 1} 크게 보기">${img}</button><button type="button" class="icon-btn hrp-meal-pic-x" data-meal-pic-x="${esc(e.id)}" data-pic-i="${k}" aria-label="식사 사진 ${k + 1} 빼기" title="사진 빼기">×</button></span>`; }
      if (p.state === 'wait') return `<span class="hrp-meal-pic-cell"><span class="act-photo-thumb hrp-meal-pic" data-meal-pend="${esc(e.id)}" data-pic-state="wait" role="img" aria-busy="true" aria-label="사진 남기는 중" title="사진 남기는 중">${img}</span></span>`;
      return `<span class="hrp-meal-pic-cell"><span class="act-photo-thumb hrp-meal-pic" data-meal-pend="${esc(e.id)}" data-pic-state="fail" role="img" aria-label="남기지 못한 사진" title="남기지 못한 사진">${img}</span><button type="button" class="row-act hrp-meal-pic-retry" data-meal-pic-retry="${esc(e.id)}" data-pend-i="${j}">다시</button><button type="button" class="icon-btn hrp-meal-pic-x" data-meal-pend-x="${esc(e.id)}" data-pend-i="${j}" aria-label="남기지 못한 사진 빼기" title="사진 빼기">×</button></span>`;
    });
    return `<span class="hrp-meal-pics" role="group" aria-label="사진 ${e.pics.length}장">${cells.join('')}</span>`;
  }
  function mealEntryHtml(e) {
    const items = e.data?.items || [];
    return `<div class="hrp-meal-e" data-meal-entry="${esc(e.id)}">${items.map((it, i) => mealItemHtml(it, i, e.id)).join('')}`
      + `<div class="hrp-meal-e-foot">${e.pics?.length ? localPicsHtml(e) : picsHtml(e.id, e.photo)}${e.estimated ? '<span class="hrp-est" data-meal-est title="AI가 추정한 값이에요. 수정하면 사라져요.">추정</span>' : ''}<span class="hrp-form-gap"></span><button type="button" class="row-act" data-meal-save="${esc(e.id)}">저장</button></div></div>`;
  }
  function mealHtml(t, day) {
    const s = st(t.id), today = of(t.id, day), mine = today.filter(e => e.data?.slot === s.slot);
    const seg = `<span class="ds-seg ds-seg-sm" role="group" aria-label="끼니">${SLOTS.map(x => `<button type="button" class="ds-seg-btn" data-meal-slot="${x.id}" aria-pressed="${s.slot === x.id}">${x.name}${today.some(e => e.data?.slot === x.id && e.data.items?.length) ? '<span class="hrp-dot" aria-label="기록 있음"></span>' : ''}</button>`).join('')}</span>`;
    const recent = recentFoods(hist(t.id), day, s.slot);
    const chips = recent.length ? `<div class="hrp-ex-chips" role="group" aria-label="최근 먹은 음식">${recent.map((it, i) => `<button type="button" class="ds-chip" data-meal-recent="${i}">${esc(it.name)}</button>`).join('')}</div>` : '';
    const waiting = wait && wait.trackId === t.id && wait.day === day && wait.slot === s.slot
      ? `<div class="hrp-meal-wait" data-meal-wait aria-busy="true">${wait.urls.map(u => `<img class="hrp-meal-thumb" src="${esc(u)}" alt="">`).join('')}<span>사진으로 계산 중…</span></div>` : '';
    const find = `<div class="hrp-meal-find"><input type="search" class="hrp-meal-q" data-meal-q enterkeyhint="done" maxlength="20" value="${esc(s.q)}" placeholder="음식 찾기" aria-label="음식 찾기" autocomplete="off"><div class="hrp-meal-res" data-meal-results>${resultsHtml(s)}</div></div>`;
    return `<div class="hrp-ex-row">${seg}<button type="button" class="icon-btn" data-meal-photo aria-label="사진" title="사진"${wait ? ' disabled' : ''}>${iconSvg('camera', {size: 16})}</button><input type="file" accept="image/*" multiple hidden data-meal-file></div>`
      + chips + mine.map(mealEntryHtml).join('') + waiting
      + `<div class="hrp-meal-e-foot"><button type="button" class="row-act" data-meal-add>+ 항목</button></div>` + find
      + `<p class="hrp-meal-total" data-meal-slot-total>${esc(slotTotalText(s.slot, today))}</p>`
      + dayTotalHtml(t, today);
  }
  // '오늘' 줄: 목표가 없으면 지금 모양 그대로(글 한 줄), 있으면 칸마다 '현재/목표' + 작은 막대(목표 대비 %), 넘으면 경고색(data-over).
  // 글자(textContent)는 repeat-meal-model.mjs dayGoalText와 같다. 목표가 있는지는 처음 그릴 때 정해져 모양이 바뀌지 않는다.
  function dayTotalInner(t, list) {
    const tot = mealTotals(list), goal = mealGoalOf(t);
    if (!hasGoal(goal)) return esc(`오늘 ${totalText(tot)}`);
    return '오늘 ' + goalProgress(tot, goal).map(p => `<span class="hrp-meal-goal-k" data-goal-k="${p.key}"${p.over ? ' data-over title="목표 넘김"' : ''}>${esc(goalPartText(p))}${p.goal ? `<i class="hrp-meal-goal-bar" style="--hrp-goal:${goalBar(p.pct)}%" aria-hidden="true"></i>` : ''}</span>`).join(' · ');
  }
  function dayTotalHtml(t, list) {
    const goal = hasGoal(mealGoalOf(t));
    return `<p class="hrp-meal-total${goal ? ' hrp-meal-goal' : ''}" data-meal-total${goal ? ' data-goal' : ''}>${dayTotalInner(t, list)}</p>`;
  }
  function resultsHtml(s) {
    if (!s.q) return '';
    const rows = (s.results || []).map((r, i) => `<button type="button" class="row-act hrp-meal-hit" data-meal-ref="${i}">${esc(r.name)}<small class="hrp-mini">${esc(fmtInt(itemFromRef(r).kcal))}kcal/1인분</small></button>`).join('');
    return rows + `<button type="button" class="row-act hrp-meal-hit" data-meal-own>직접 넣기 '${esc(s.q)}'</button>`;
  }
  const NUM_KEYS = ['kcal', 'carb_g', 'protein_g', 'fat_g'];
  // 숫자·안내·합계를 줄을 다시 그리지 않고 바꾼다(입력 중 초점 지킴). 같은 칸이 홈 칸과 시트 칸에 둘 다 열려 있을 수 있어 모두 바꾼다.
  function paintMealNumbers(t, entryId) {
    const e = byId(entryId); if (!e) return;
    const ids = [...new Set([entryId, e.id, rid(entryId), ...[...realOf].filter(([, v]) => v === e.id).map(([k]) => k)])]; // 화면 줄이 아직 임시 id일 수 있다
    for (const box of document.querySelectorAll(`.hrp-md[data-md-track="${CSS.escape(t.id)}"]`)) {
      const eb = ids.map(id => box.querySelector(`[data-meal-entry="${CSS.escape(id)}"]`)).find(Boolean); if (!eb) continue;
      if (!e.estimated) eb.querySelector('[data-meal-est]')?.remove();
      else if (!eb.querySelector('[data-meal-est]')) eb.querySelector('.hrp-meal-e-foot')?.insertAdjacentHTML('afterbegin', '<span class="hrp-est" data-meal-est title="AI가 추정한 값이에요. 수정하면 사라져요.">추정</span>');
      (e.data?.items || []).forEach((it, i) => {
        const row = eb.querySelector(`[data-meal-item="${i}"]`); if (!row) return;
        for (const k of NUM_KEYS) { const el = row.querySelector(`[data-meal-k="${k}"]`); if (el && document.activeElement !== el) el.value = it[k] ?? 0; }
        const tmp = document.createElement('div'); tmp.innerHTML = hintHtml(keyOf(e.id, i));
        const old = row.querySelector('[data-meal-hint]'), next = tmp.firstElementChild;
        if (old && next) old.replaceWith(next); else if (old) old.remove(); else if (next) row.append(next);
      });
      const tot = box.querySelector('[data-meal-total]'); if (tot) tot.innerHTML = dayTotalInner(t, of(t.id, e.day));
      const stot = box.querySelector('[data-meal-slot-total]'); if (stot) stot.textContent = slotTotalText(st(t.id).slot, of(t.id, e.day));
    }
    ctx.chip(t.id);
  }
  // 이름을 바꾸면 공용 영양 참고 표에서 새 이름을 찾아 지금 양 기준으로 숫자를 다시 채운다(음식 찾기와 같은 표·같은 함수 searchFood).
  // 표에 없으면 숫자를 비우고 서버 AI(ai-assist meal_photo 글 입력, 요청 4323)가 이름+양으로 추정한다. 실패하면 '직접 넣기'. 사람이 숫자를 직접 고친 칸은 그대로 둔다.
  async function relookup(t, entryId, i, name) {
    const key = keyOf(entryId, i);
    let rows = [];
    try { rows = await searchFood(name, ctx.rt); } catch { rows = []; }
    const e = byId(entryId), cur = e?.data?.items?.[i];
    if (!cur || cur.name !== name || manual.has(key)) return; // 그 사이 칸이 바뀌었거나 사람이 숫자를 넣었다
    const low = name.toLowerCase(), hit = rows.find(r => foodName(r.name).toLowerCase() === low) || rows[0];
    let next;
    if (hit) {
      next = {...itemFromRef(hit, cur.amount || '1인분'), name};
      if (rows.length > 1) hints.set(key, {rows: [hit, ...rows.filter(r => r !== hit)].slice(0, 4)}); else hints.delete(key);
    } else {
      const {ref, ...rest} = cur; void ref;
      next = {...rest, kcal: 0, carb_g: 0, protein_g: 0, fat_g: 0};
      hints.set(key, {busy: true});
    }
    put(e.id, {data: {...e.data, items: e.data.items.map((x, k) => (k === i ? next : x))}, estimated: false});
    paintMealNumbers(t, e.id);
    void persist(t.id, e.id);
    if (!hit) void aiFill(t, e.id, i, name);
  }
  // 표에 없는 음식: 서버 AI 추정(이름+양). 숫자 칸·안내 자리는 그대로 두고 값만 채운다(깜박임 없음). 실패·못 알아봄 = '직접 넣기'.
  async function aiFill(t, entryId, i, name) {
    const k0 = keyOf(entryId, i), e0 = byId(entryId), amount = e0?.data?.items?.[i]?.amount || '1인분';
    hints.set(k0, {busy: true}); paintMealNumbers(t, entryId);
    let got = null, failMsg = '';
    try {
      const r = await mealText(name, amount, ctx.rt);
      got = r?.food === false ? null : cleanItems(r?.items)[0] || null;
    } catch (error) { failMsg = error?.status === 429 && error.message ? error.message : ''; }
    const e = byId(entryId), cur = e?.data?.items?.[i], key = keyOf(entryId, i); // 그 사이 임시 id가 서버 id가 됐을 수 있다
    if (k0 !== key) hints.delete(k0);
    if (!cur || cur.name !== name || manual.has(key)) return; // 그 사이 칸이 바뀌었거나 사람이 숫자를 넣었다
    if (got && cur.amount !== amount) { void aiFill(t, entryId, i, name); return; } // 양이 바뀌었으면 새 양으로 다시
    if (!got) {
      hints.set(key, {none: true}); paintMealNumbers(t, entryId);
      if (failMsg) notify(failMsg, {error: true});
      return;
    }
    hints.set(key, {est: true});
    const next = {...cur, kcal: got.kcal, carb_g: got.carb_g, protein_g: got.protein_g, fat_g: got.fat_g};
    if (got.ref) next.ref = got.ref;
    put(e.id, {data: {...e.data, items: e.data.items.map((x, k) => (k === i ? next : x))}, estimated: true});
    paintMealNumbers(t, e.id);
    void persist(t.id, e.id);
  }
  // [저장]: 지금 바로 서버에 저장(자동 저장은 그대로). 성공하면 알림, 실패하면 오류 알림 + [다시 시도](persist가 띄움).
  async function save(t, entryId) {
    if (!byId(entryId)) return;
    if (await persist(t.id, entryId)) notify('저장했어요.');
  }
  // 직접 넣기: 그 끼니의 마지막 '추정 아님' 줄에 한 칸 더하기, 없으면 새 줄.
  function addMealItem(t, day, item) {
    const s = st(t.id), target = of(t.id, day).filter(e => e.data?.slot === s.slot && !e.estimated).at(-1);
    if (target && (target.data.items || []).length >= MEAL_ITEMS_MAX) { notify('한 끼에 15가지까지 넣을 수 있어요.'); return null; }
    const e = target || newEntry(t, day, 'meal', {slot: s.slot, items: []});
    put(e.id, {data: {...e.data, items: [...(e.data.items || []), item]}});
    s.q = ''; s.results = null;
    ctx.markDone(t.id, day); ctx.redraw(); void persist(t.id, e.id);
    return {id: e.id, index: (e.data.items || []).length};
  }
  // 표에 없는 이름을 직접 넣을 때도 서버 AI가 1인분 숫자를 채워 준다(요청 4323).
  function ownAdd(t, day, name) {
    const at = addMealItem(t, day, {name, amount: '1인분', kcal: 0, carb_g: 0, protein_g: 0, fat_g: 0});
    if (at) void aiFill(t, at.id, at.index, name);
  }
  // 손으로 적는 빈 줄(요청 issue 4344 F): 숫자 0, AI 추정 없음·'추정' 꼬리표 없음. 서버는 이름 1자 이상을 요구해 처음 이름은 '새 음식'(바로 고쳐 쓰게 이름 칸에 초점·선택).
  // 숫자 칸을 사람 값으로 취급(manual)해 이름·양을 바꿔도 참고 표·AI로 다시 채우지 않는다. 저장 길은 addMealItem 한 곳(persist).
  function blankAdd(t, day, name) {
    const at = addMealItem(t, day, {name, amount: '1인분', kcal: 0, carb_g: 0, protein_g: 0, fat_g: 0});
    if (!at) return;
    manual.add(keyOf(at.id, at.index));
    ctx.focus(`[data-meal-entry="${CSS.escape(at.id)}"] [data-meal-item="${at.index}"] [data-meal-k="name"]`);
    setTimeout(() => document.activeElement?.matches?.('[data-meal-k="name"]') && document.activeElement.select(), 0);
  }
  // 사진 1~4장 → 한 번의 서버 AI 추정(요청 issue 4344). 자리('계산 중')는 고르자마자 한 번에 그리고, 답이 오면 줄 하나(같은 음식은 한 줄)로 채운다.
  // PHOTOSPEED(요청 4379 ①③⑤): 음식 줄이 생기면 그 자리에서 바로 기록 줄 + 고른 사진 미리보기 칸을 그리고, 사진 남기기는 뒤에서 장마다
  // (폰 사진 번호 맞추기는 고르자마자 AI 계산과 함께 시작, 하루 기록 길은 2~3장 함께). 남기는 중인 칸은 흐리게, 못 남긴 칸은 [다시].
  // 음식 줄이 안 생기면(못 찾음·실패) 아무것도 올리지 않는다(빈 하루 기록 사진이 생기지 않게 — 18-1 순서 그대로).
  // srcs: [{url(미리보기), file?(고른 파일), ref?(폰 앱 선택기로 고른 폰 사진 = 바로 가리키기), copy: Promise<작은 사본 File|null>}]
  async function runPhotos(t, day, srcs, match) {
    const s = st(t.id), slot = s.slot, many = srcs.length > 1;
    wait = {trackId: t.id, day, slot, urls: srcs.map(x => x.url)}; ctx.redraw();
    let items = null, message = '';
    try {
      const images = await Promise.all(srcs.map(x => x.copy.then(c => { if (!c) throw new Error('photo_copy'); return aiImageOf(c, many); })));
      const got = await mealPhoto(images, ctx.rt);
      items = got?.food === false ? [] : dedupeItems(cleanItems(got?.items));
      if (!items.length) message = PHOTO_NONE;
    } catch (error) {
      message = error?.status === 429 && error.message ? error.message : PHOTO_FAIL;
    }
    wait = null;
    if (!items?.length) {
      for (const x of srcs) if (x.file) URL.revokeObjectURL(x.url);
      ctx.redraw();
      notify(message, {error: message === PHOTO_FAIL});
      return;
    }
    const pics = srcs.map(x => ({url: x.url, file: x.file || null, copy: x.copy, ref: x.ref || null, state: x.ref ? 'done' : 'wait'}));
    const allKnown = pics.every(p => p.ref);
    const e = newEntry(t, day, 'meal', {slot, items}, true, photoValue(pics.map(p => p.ref).filter(Boolean)));
    if (!allKnown) put(e.id, {pics});
    ctx.markDone(t.id, day); ctx.redraw(); void persist(t.id, e.id);
    if (!allKnown) void keepRest(t, day, e.id, match);
  }
  // 뒤에서 바뀐 사진 칸만 그 자리에서 다시 그린다(칸 전체를 다시 그리지 않는다 — 그사이 사람이 고치던 이름·숫자 칸을 덮지 않게).
  // 화면의 줄 id는 아직 임시 id일 수 있다(paintMealNumbers와 같은 규칙) — 임시·서버 id 둘 다 찾는다.
  function paintPics(entryId) {
    const cur = byId(entryId); if (!cur) return;
    const html = cur.pics?.length ? localPicsHtml(cur) : picsHtml(cur.id, cur.photo);
    const ids = new Set([entryId, cur.id]); for (const [tmp, real] of realOf) if (real === cur.id) ids.add(tmp);
    for (const id of ids) {
      for (const foot of document.querySelectorAll(`[data-meal-entry="${CSS.escape(id)}"] > .hrp-meal-e-foot`)) {
        const tpl = document.createElement('template'); tpl.innerHTML = html;
        const next = tpl.content.firstElementChild, old = foot.querySelector(':scope > .hrp-meal-pics');
        if (old && next) old.replaceWith(next); else if (old) old.remove(); else if (next) foot.prepend(next);
        mountPics(foot);
      }
    }
  }
  // 칸 하나 바꾸기(남김·못 남김). photo = 남긴 칸의 가리키기(칸 차례 그대로).
  function setPic(entryId, j, patch) {
    const cur = byId(entryId); if (!cur?.pics?.[j]) return null;
    const pics = cur.pics.map((p, n) => (n === j ? {...p, ...patch} : p));
    put(cur.id, {pics, photo: photoValue(pics.filter(p => p.state === 'done').map(p => p.ref))});
    return byId(entryId);
  }
  async function keepRest(t, day, entryId, match) {
    const ids = await match.catch(() => []);
    let pics = byId(entryId)?.pics || [];
    pics.forEach((p, j) => { if (p.state === 'wait' && ids[j]) setPic(entryId, j, {state: 'done', ref: {src: 'ph', id: ids[j]}}); });
    pics = byId(entryId)?.pics || [];
    paintPics(entryId);
    if (picsWaiting(byId(entryId))) {
      const files = pics.map(p => (p.state === 'wait' ? p.file : null));
      const copies = new Map(pics.filter(p => p.file).map(p => [p.file, p.copy]));
      await keepEach(files, day, {rt: ctx.rt, shrink: f => copies.get(f).then(c => c || f), onEach: (j, ref) => {
        // 칸 차례는 그사이 ✕로 바뀔 수 있다 — 같은 파일 칸을 찾아 바꾼다
        const at = (byId(entryId)?.pics || []).findIndex(p => p.file === files[j]);
        if (at >= 0) { setPic(entryId, at, ref ? {state: 'done', ref} : {state: 'fail'}); paintPics(entryId); }
      }});
    }
    settle(t, entryId);
  }
  function settle(t, entryId) {
    const cur = byId(entryId); if (!cur) return;
    paintPics(entryId);
    if (picsWaiting(cur)) return;
    const failed = (cur.pics || []).filter(p => p.state === 'fail').length;
    void savePhoto(t, entryId);
    if (failed) notify(`사진 ${failed}장을 남기지 못했어요. 사진 칸의 [다시]를 눌러 주세요.`, {error: true});
  }
  // 못 남긴 칸 [다시]: 같은 작은 사본으로 그 한 장만 다시 하루 기록 길로.
  async function retryPic(t, day, entryId, j) {
    const p = byId(entryId)?.pics?.[j]; if (!p || p.state !== 'fail' || !p.file) return;
    setPic(entryId, j, {state: 'wait'}); paintPics(entryId);
    await keepEach([p.file], day, {rt: ctx.rt, shrink: () => p.copy.then(c => c || p.file), onEach: (_, ref) => {
      const at = (byId(entryId)?.pics || []).findIndex(x => x.file === p.file);
      if (at >= 0) setPic(entryId, at, ref ? {state: 'done', ref} : {state: 'fail'});
    }});
    settle(t, entryId);
  }
  // 못 남긴 칸 ✕: 그 칸만 뺀다(남긴 칸·식사 기록은 그대로).
  function dropPend(t, entryId, j) {
    const cur = byId(entryId); if (!cur?.pics?.[j] || cur.pics[j].state !== 'fail') return;
    const pics = cur.pics.filter((_, n) => n !== j);
    put(cur.id, {pics: pics.length ? pics : null});
    paintPics(entryId);
  }
  // 고른 파일(폰·PC 기본 사진 고르기 창, 옛 판 폰 앱). 폰 앱이면 고른 파일을 폰 사진첩과 맞춰 번호를 찾는다(AI 계산과 함께, 뒤에서).
  async function pickPhotos(t, day, files) {
    const all = [...(files || [])].filter(f => /^image\//.test(f.type || ''));
    if (!all.length || wait) return;
    const list = all.slice(0, MEAL_PHOTOS_MAX);
    if (all.length > list.length) notify(`사진은 한 번에 ${MEAL_PHOTOS_MAX}장까지 계산해요. 앞의 ${MEAL_PHOTOS_MAX}장만 보냈어요.`);
    const srcs = list.map(f => ({url: URL.createObjectURL(f), file: f, copy: copyOf(f)}));
    const match = isPhoneApp() ? phoneIds(list) : Promise.resolve([]);
    await runPhotos(t, day, srcs, match);
  }
  // PHOTOPICK(폰 앱 0.5.53+, 요청 4379 ②①): 폰 앱 사진 선택기로 고르면 폰 사진 번호가 바로 온다 — 사진첩을 훑지 않고 그 번호를 가리킨다.
  // AI에 보낼 작은 사본은 폰 앱 큰 그림(__phone thumb large)에서 만든다(서버로 원본을 올리지 않음).
  async function pickFromPhone(t, day) {
    if (wait) return;
    const r = await phone.pickPhotos({max: MEAL_PHOTOS_MAX});
    if (!r) return;
    const items = (r.items || []).filter(x => !x.video).slice(0, MEAL_PHOTOS_MAX);
    if (!items.length) { if (!r.cancel) notify('사진을 받지 못했어요. 다시 눌러 주세요.', {error: true}); return; }
    if (r.missing) notify(`사진 ${r.missing}장은 폰 사진첩에서 찾지 못해 뺐어요.`);
    const copy = it => phone.blob(it, 'large').then(b => copyOf(new File([b], it.name || 'photo.jpg', {type: b.type || 'image/jpeg'}))).catch(() => null);
    const srcs = items.map(it => ({url: phone.thumbUrl(it, 'small'), ref: {src: 'ph', id: it.phoneId}, copy: copy(it)}));
    await runPhotos(t, day, srcs, Promise.resolve([]));
  }
  function find(t, q) {
    const s = st(t.id), my = ++s.findSeq;
    s.q = q; clearTimeout(findTimer);
    const paint = () => { for (const box of document.querySelectorAll(`.hrp-md[data-md-track="${CSS.escape(t.id)}"] [data-meal-results]`)) box.innerHTML = resultsHtml(s); };
    if (!q.trim()) { s.results = null; paint(); return; }
    paint();
    findTimer = setTimeout(async () => {
      let rows = [];
      try { rows = await searchFood(q, ctx.rt); } catch { rows = []; }
      if (my !== s.findSeq) return;
      s.results = rows; paint();
    }, FIND_MS);
  }

  // ---- 음주 ----
  function drinkHtml(t, day) {
    const s = st(t.id), today = of(t.id, day), last = lastDrink(hist(t.id));
    const items = today.flatMap(e => (e.data?.items || []).map((it, i) => ({it, i, id: e.id})));
    const unit = s.unit || (last ? last.unit : 'glass');
    const types = `<div class="hrp-ex-chips" role="group" aria-label="종류(누르면 1${esc(drinkUnitName(unit))} 더함)">${DRINK_TYPES.map(x => `<button type="button" class="ds-chip" data-drink-type="${x.id}" aria-pressed="${last?.type === x.id}">${x.name}</button>`).join('')}</div>`;
    const units = `<span class="ds-seg ds-seg-sm" role="group" aria-label="단위">${DRINK_UNITS.map(u => `<button type="button" class="ds-seg-btn" data-drink-unit="${u.id}" aria-pressed="${unit === u.id}">${u.name}</button>`).join('')}</span>`;
    const rows = items.map(({it, i, id}) => `<div class="hrp-set" data-drink-row="${esc(id)}" data-drink-i="${i}"><span class="hrp-drink-name">${esc(drinkTypeName(it.type))}</span><span class="hrp-stp"><button type="button" class="icon-btn" data-drink-step="-1" aria-label="${esc(drinkTypeName(it.type))} 빼기">‒</button><b class="hrp-drink-n">${esc(fmtCount(it.n))}</b><button type="button" class="row-act hrp-drink-unit" data-drink-row-unit aria-label="${esc(drinkTypeName(it.type))} 단위 바꾸기(지금 ${esc(drinkUnitName(it.unit))})" title="누르면 ${esc(drinkUnitName(nextDrinkUnit(it.unit)))}으로 바뀌어요">${esc(drinkUnitName(it.unit))}</button><button type="button" class="icon-btn" data-drink-step="1" aria-label="${esc(drinkTypeName(it.type))} 더하기">＋</button></span></div>`).join('');
    return `<div class="hrp-ex-row">${types}${units}</div>${rows}<p class="hrp-mini hrp-drink-week" data-drink-week>${esc(weekDrinkText(weekDrink(hist(t.id), day)))}</p>`;
  }
  // 그날 음주 줄 하나(없으면 새로)에 바꾸기를 적용. 너무 많으면 false.
  function drinkChange(t, day, fn) {
    const e = of(t.id, day).filter(x => Array.isArray(x.data?.items)).at(-1) || newEntry(t, day, 'drink', {items: []});
    const items = fn(e.data.items);
    if (!items) { if (e.tmp && !e.data.items.length) ctx.setEntries(list => list.filter(x => x.id !== e.id)); notify('더 넣을 수 없어요.'); return false; }
    put(e.id, {data: {items}});
    if (items.length) ctx.markDone(t.id, day);
    void persist(t.id, e.id);
    return true;
  }
  // 줄의 단위 바꾸기(요청 issue 4344): 같은 종류·단위 줄이 이미 있으면 합친다. 알림 [되돌리기] = 단위만 되돌림(합쳤을 때는 없음).
  const undoRefs = new Set();
  function retag(t, day, type, from, to) {
    const e = of(t.id, day).filter(x => Array.isArray(x.data?.items)).at(-1), cur = e?.data.items.find(x => x.type === type && x.unit === from);
    if (!cur || from === to) return false;
    const merged = e.data.items.some(x => x.type === type && x.unit === to), n = cur.n;
    if (!drinkChange(t, day, items => drinkRetag(items, items.findIndex(x => x.type === type && x.unit === from), to))) return false;
    for (const r of undoRefs) if (r.type === type && r.unit === from) r.unit = to;
    ctx.redraw();
    const text = `${drinkTypeName(type)} ${fmtCount(n)}${drinkUnitName(to)}으로 바꿨어요`;
    if (merged) notify(text);
    else notify(text, {label: `${drinkTypeName(type)} 단위 되돌리기`, undo: async () => {
      drinkChange(t, day, items => { const i = items.findIndex(x => x.type === type && x.unit === to); return i < 0 ? items : drinkRetag(items, i, from) || items; });
      for (const r of undoRefs) if (r.type === type && r.unit === to) r.unit = from;
      ctx.redraw(); return true;
    }});
    return true;
  }
  // 칸 위쪽 단위를 바꾸면 그날 마지막 줄도 그 단위로.
  function retagLast(t, day, to) {
    const last = of(t.id, day).filter(x => Array.isArray(x.data?.items) && x.data.items.length).at(-1)?.data.items.at(-1);
    if (last && last.unit !== to) retag(t, day, last.type, last.unit, to);
  }
  // 칩 한 번 = 지난번 종류 1잔 더하기(처음이면 종류 칸을 연다 — false). 알림 [되돌리기] = 그 1잔만 빼기.
  function plusOne(t, day, pick = null) {
    const found = pick || lastDrink(hist(t.id));
    if (!found) return false;
    const last = {...found}; undoRefs.add(last); // 더한 뒤 줄의 단위를 바꾸면 되돌리기도 바뀐 단위를 따라간다(retag)
    const fresh = !of(t.id, day).some(e => e.data?.items?.length) && !ctx.isDone(t.id, day);
    if (!drinkChange(t, day, items => drinkAdd(items, last.type, last.unit, 1))) return true;
    ctx.redraw();
    notify(`${drinkTypeName(last.type)} 1${drinkUnitName(last.unit)} 더함`, {label: `${drinkTypeName(last.type)} 1${drinkUnitName(last.unit)} 더하기`, undo: async () => {
      drinkChange(t, day, items => drinkAdd(items, last.type, last.unit, -1) || items);
      ctx.redraw();
      await chains.get(t.id);
      if (fresh && !of(t.id, day).some(e => e.data?.items?.length)) await ctx.undoDone(t.id, day);
      return true;
    }});
    return true;
  }

  // ---- 주인에게 주는 것 ----
  function panelHtml(t, day) {
    return `<div class="hrp-md hrp-${t.shape}" data-md-track="${esc(t.id)}">${t.shape === 'meal' ? mealHtml(t, day) : drinkHtml(t, day)}</div>`;
  }
  const chipText = (t, day) => chipExtraMd(t.shape, of(t.id, day));
  function sheetHtml(t, today) {
    if (t.shape === 'meal') { const w = weekMeal(hist(t.id), today); return `<div class="hrp-ex-sum"><p class="hrp-mini" data-md-week>${esc(weekMealText(w, mealGoalOf(t)))}</p></div>`; }
    if (t.shape === 'drink') return `<div class="hrp-ex-sum"><p class="hrp-mini" data-md-week>${esc(weekDrinkText(weekDrink(hist(t.id), today)))}</p></div>`;
    return '';
  }
  function onClick(b, t, day) {
    const s = st(t.id), box = b.closest('.hrp-md');
    if (t.shape === 'drink') {
      if (b.matches('[data-drink-unit]')) { s.unit = b.dataset.drinkUnit; retagLast(t, day, s.unit); ctx.redraw(); return true; }
      if (b.matches('[data-drink-row-unit]')) {
        const row = b.closest('[data-drink-row]'), it = byId(row?.dataset.drinkRow)?.data?.items?.[+row.dataset.drinkI]; if (!it) return true;
        retag(t, day, it.type, it.unit, nextDrinkUnit(it.unit)); return true;
      }
      if (b.matches('[data-drink-type]')) { const type = b.dataset.drinkType; plusOne(t, day, {type, unit: s.unit || unitFor(hist(t.id), type)}); return true; }
      if (b.matches('[data-drink-step]')) {
        const row = b.closest('[data-drink-row]'), e = byId(row?.dataset.drinkRow), it = e?.data?.items?.[+row.dataset.drinkI]; if (!it) return true;
        drinkChange(t, day, items => drinkAdd(items, it.type, it.unit, +b.dataset.drinkStep) || items); ctx.redraw(); return true;
      }
      return false;
    }
    if (b.matches('[data-meal-slot]')) { s.slot = b.dataset.mealSlot; ctx.redraw(); return true; }
    if (b.matches('[data-meal-pic]')) { const e = byId(b.dataset.mealPic); if (e && photoRefs(e.photo).length) void openPics(e.photo, +b.dataset.picI || 0, b); return true; }
    if (b.matches('[data-meal-pic-x]')) { void dropPhoto(t, b.dataset.mealPicX, +b.dataset.picI); return true; }
    if (b.matches('[data-meal-photo]')) {
      if (phone?.canPick?.()) void pickFromPhone(t, day); // 폰 앱 사진 선택기(0.5.53+)
      else box?.querySelector('[data-meal-file]')?.click(); // 옛 판 앱·폰 밖: 기본 사진 고르기 창(누른 그 자리에서 열어야 해서 기다리지 않는다)
      return true;
    }
    if (b.matches('[data-meal-pic-retry]')) { void retryPic(t, day, b.dataset.mealPicRetry, +b.dataset.pendI); return true; }
    if (b.matches('[data-meal-pend-x]')) { dropPend(t, b.dataset.mealPendX, +b.dataset.pendI); return true; }
    if (b.matches('[data-meal-save]')) { void save(t, b.dataset.mealSave); return true; }
    if (b.matches('[data-meal-add]')) { blankAdd(t, day, MEAL_BLANK_NAME); return true; }
    if (b.matches('[data-meal-recent]')) { const it = recentFoods(hist(t.id), day, st(t.id).slot)[+b.dataset.mealRecent]; if (it) addMealItem(t, day, {...it}); return true; }
    if (b.matches('[data-meal-ref]')) { const r = s.results?.[+b.dataset.mealRef]; if (r) addMealItem(t, day, itemFromRef(r)); return true; }
    if (b.matches('[data-meal-own]')) { const name = foodName(s.q); if (name) blankAdd(t, day, name); return true; }
    if (b.matches('[data-meal-swap]')) {
      const eb = b.closest('[data-meal-entry]'), e = byId(eb?.dataset.mealEntry), i = +b.closest('[data-meal-item]')?.dataset.mealItem;
      const key = e && i >= 0 ? keyOf(e.id, i) : '', r = hints.get(key)?.rows?.[+b.dataset.mealSwap], cur = e?.data?.items?.[i];
      if (!r || !cur) return true;
      manual.delete(key); hints.delete(key);
      put(e.id, {data: {...e.data, items: e.data.items.map((x, k) => (k === i ? itemFromRef(r, cur.amount || '1인분') : x))}, estimated: false});
      ctx.redraw(); void persist(t.id, e.id); return true;
    }
    if (b.matches('[data-meal-del]')) {
      const eb = b.closest('[data-meal-entry]'), e = byId(eb?.dataset.mealEntry), i = +b.closest('[data-meal-item]')?.dataset.mealItem; if (!e || !(i >= 0)) return true;
      const items = e.data.items.filter((_, k) => k !== i);
      dropKeys(e.id);
      if (!items.length) { void trash(t, e.id); return true; }
      put(e.id, {data: {...e.data, items}, estimated: false}); ctx.redraw(); void persist(t.id, e.id); return true;
    }
    return false;
  }
  function onChange(el, t, day) {
    if (el.matches('[data-meal-file]')) { const fs = [...(el.files || [])]; el.value = ''; void pickPhotos(t, day, fs); return true; }
    if (el.matches('[data-meal-k]')) {
      const eb = el.closest('[data-meal-entry]'), e = byId(eb?.dataset.mealEntry), i = +el.closest('[data-meal-item]')?.dataset.mealItem;
      if (!e || !(i >= 0) || !e.data.items[i]) return true;
      const base = e.data.items[i], key = keyOf(e.id, i);
      let k = el.dataset.mealK, val = el.value, ownAmount = false;
      if (k === 'amount' && val === '__own') { ownAmountInput(el, base); return true; }
      if (k === 'amount-n') { // 양 직접 넣기: 숫자 + 그 줄의 단위
        const v = Number(String(val).replace(',', '.')), unit = el.dataset.unit || '', hi = /^(g|ml|kg|l)$/i.test(unit) ? AMOUNT_N_MAX : 99;
        if (!(v > 0) || !unit) { ctx.redraw(); return true; }
        k = 'amount'; val = amountText(Math.min(hi, Math.round(v * 10) / 10), unit); ownAmount = true;
      }
      if (k === 'name' && !foodName(val)) { el.value = base.name; return true; }
      let next = editItem(base, k, val);
      if (k === 'amount' && manual.has(key)) next = {...base, amount: next.amount}; // 직접 넣은 숫자는 양을 바꿔도 그대로
      if (JSON.stringify(next) === JSON.stringify(base)) { if (ownAmount) ctx.redraw(); return true; }
      if (NUM_KEYS.includes(k)) { manual.add(key); hints.delete(key); }
      if (k === 'name') hints.delete(key);
      put(e.id, {data: {...e.data, items: e.data.items.map((x, n) => (n === i ? next : x))}, estimated: false});
      paintMealNumbers(t, eb.dataset.mealEntry); // 화면의 줄 id(아직 임시 id일 수 있음)로 찾는다
      if (ownAmount) ctx.redraw(); // 직접 넣은 값이 목록에 끼워진 고르기 칸으로
      void persist(t.id, e.id);
      if (k === 'name' && !manual.has(key)) void relookup(t, e.id, i, next.name);
      return true;
    }
    return false;
  }
  // [직접 넣기…]를 고르면 그 칸이 숫자 칸으로 바뀐다(단위는 그 줄 그대로). 고치지 않고 나가면 원래 고르기 칸으로 돌려놓는다.
  function ownAmountInput(sel, item) {
    const p = parseAmount(item.amount || '1인분'); if (!p) { sel.value = item.amount; return; }
    const inp = document.createElement('input');
    inp.type = 'number'; inp.inputMode = 'decimal'; inp.min = '0.5'; inp.step = 'any'; inp.className = 'hrp-meal-amt'; inp.value = String(p.n);
    inp.dataset.mealK = 'amount-n'; inp.dataset.unit = p.unit; inp.setAttribute('aria-label', `${item.name} 양 직접 넣기(${p.unit})`);
    sel.value = [...sel.options].some(o => o.value === item.amount || o.text === item.amount) ? item.amount : sel.options[0].value;
    sel.replaceWith(inp); inp.focus(); inp.select();
    inp.addEventListener('blur', () => { if (inp.isConnected) inp.replaceWith(sel); });
  }
  function onInput(el, t) {
    if (el.matches('[data-meal-q]')) { find(t, el.value); return true; }
    return false;
  }
  function onEnter(el, t, day) {
    if (!el.matches('[data-meal-q]')) return false;
    const s = st(t.id), name = foodName(el.value);
    if (!name) return true;
    const hit = (s.results || []).find(r => foodName(r.name).toLowerCase() === name.toLowerCase());
    if (hit) addMealItem(t, day, itemFromRef(hit)); else ownAdd(t, day, name);
    ctx.focus('[data-meal-q]');
    return true;
  }
  const flushAll = () => Promise.all([...chains.values()]);
  // mount: 주인이 칸·시트를 그린 뒤 부른다 — 사진 칸에 그림을 붙인다(MEALPHOTO).
  // 폰 앱이면 사진 다리를 미리 불러 둔다([사진]을 누른 그 자리에서 선택기·파일 고르기 중 하나를 바로 연다).
  let warming = false;
  const warmPhone = () => { if (warming || !isPhoneApp()) return; warming = true; import('./phone-photos.js').then(m => { const p = m.phonePhotos(); return p.hello().then(() => { phone = p; }); }).catch(() => {}); };
  return {panelHtml, chipText, sheetHtml, onClick, onChange, onInput, onEnter, plusOne, flushAll, waiting: () => !!wait, mount: root => { warmPhone(); mountPics(root); }};
}
