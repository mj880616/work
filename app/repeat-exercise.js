// HAB-운동(요청 4184, 설계 docs/design/repeat-tracks.md 5-3·5-4절, 시안 docs/design/mockups/repeat-tracks.html ⑤⑥):
// '꾸준히' 줄 아래 빠른 입력 칸 — 웨이트(세트 모양)·달리기·수영(거리·시간 모양) — 과 시트의 종목별 추이·이번 주 합.
// home-repeat.js가 줄·시트의 주인이고, 이 파일은 두 모양의 칸 글(HTML)과 그 안 누름·입력 처리만 맡는다(그리기는 ctx.redraw로 주인에게).
// - 세트: 맨 위 최근 종목 칩(최근 순 6개) — 누르면 그날 그 종목 줄이 지난번 세트 그대로 생김(이미 있으면 그 줄로).
//   줄마다 무게 ‒＋(2.5kg)·횟수 ‒＋(1회)와 숫자 칸, [+세트] = 윗줄 복사 한 번, 볼륨은 바로 글자로. ‒＋를 빠르게 여러 번 눌러도 마지막 값 하나만 저장(0.5초 묶음).
// - 거리·시간: 종류(달리기·수영) · 거리(km / 수영 m) · 시간(분:초) 칸, 페이스는 계산 글자. 두 칸이 다 맞으면 저장(그날 줄 하나 더하기).
// - 지우기는 휴지통만(줄 [삭제] → deleted_at, 알림 [되돌리기]). 기기 저장 없음.
import {KG_STEP, REPS_STEP, SPORTS, exerciseName, sameExercise, setsSummary, volumeText, stepSet, addSet, removeSet, roundKg, roundReps,
  recentExercises, lastSets, exerciseTrend, weekSets, fmtNum, parseDuration, fmtDuration, parseDistance, distanceInput, distanceText, paceText,
  weekDistance, chipExtra} from './repeat-exercise-model.mjs';
import {addEntry, updateEntry, trashEntry, restoreEntry} from './repeat-data.js';
import {notify} from './small-notice.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
export const EXERCISE_SHAPES = new Set(['sets', 'distance']);
const SAVE_MS = 500;

// ctx: {rt, day(), entries() → 배열(이 화면 메모리), setEntries(fn), markDone(trackId, day), redraw(), saveFail(text, retry)}
export function createExercise(ctx) {
  const ui = new Map(); // trackId → {pick: 종목 이름, adding: bool, draft: {sport, dist, time}, more: bool}
  const timers = new Map(); // entryId → {timer, data}
  const st = id => { if (!ui.has(id)) ui.set(id, {pick: '', adding: false, draft: null, more: false}); return ui.get(id); };
  const of = (trackId, day) => ctx.entries().filter(e => e.track_id === trackId && e.day === day);
  const hist = trackId => ctx.entries().filter(e => e.track_id === trackId);

  // ---- 칸 글 ---- (close = 주인이 준 ✕ 단추 글, 칸 첫 줄 끝에 둔다)
  function setsHtml(t, day, close) {
    const s = st(t.id), today = of(t.id, day), all = hist(t.id);
    const names = [...new Set([...today.map(e => exerciseName(e.data?.exercise)), ...recentExercises(all)])].slice(0, 8);
    if (!s.pick || !today.some(e => sameExercise(e.data?.exercise, s.pick))) s.pick = today.at(-1) ? exerciseName(today.at(-1).data.exercise) : '';
    const chips = names.map(n => `<button type="button" class="ds-chip" data-ex-pick="${esc(n)}" aria-pressed="${today.some(e => sameExercise(e.data?.exercise, n))}"${sameExercise(n, s.pick) ? ' aria-current="true"' : ''}>${esc(n)}</button>`).join('');
    const add = s.adding
      ? `<input type="text" class="hrp-ex-new" data-ex-new maxlength="30" list="hrpExNames-${esc(t.id)}" placeholder="종목 이름" aria-label="새 종목 이름"><datalist id="hrpExNames-${esc(t.id)}">${recentExercises(all, 40).map(n => `<option value="${esc(n)}"></option>`).join('')}</datalist>`
      : `<button type="button" class="row-act" data-ex-adding>+종목</button>`;
    const e = today.find(x => sameExercise(x.data?.exercise, s.pick));
    let body = '';
    if (e) {
      const sets = pendingData(e).sets, prev = all.some(x => x.day < day && sameExercise(x.data?.exercise, e.data.exercise));
      body = `<div class="hrp-ex-head"><b>${esc(e.data.exercise)}</b>${prev ? '<span class="hrp-mini">지난번에서 이어서</span>' : ''}<span class="hrp-ex-vol" data-ex-vol>${esc(volumeText(sets))}</span><button type="button" class="row-act" data-ex-trash="${esc(e.id)}">삭제</button></div>`
        + `<div class="hrp-sets" data-ex-entry="${esc(e.id)}">${sets.map((x, i) => setRow(x, i)).join('')}</div>`
        + `<div class="hrp-ex-foot"><button type="button" class="row-act" data-ex-add-set>+세트</button><span class="hrp-mini" data-ex-sum>${esc(setsSummary(sets))}</span></div>`;
    }
    return `<div class="hrp-ex-row"><div class="hrp-ex-chips" role="group" aria-label="종목">${chips}${add}</div>${close}</div>${body}`;
  }
  const setRow = (x, i) => `<div class="hrp-set" data-ex-set="${i}"><span class="hrp-set-k">${i + 1}</span>`
    + `<span class="hrp-stp"><button type="button" class="icon-btn" data-ex-step="kg" data-ex-d="${-KG_STEP}" aria-label="${i + 1}세트 무게 빼기">‒</button><input type="number" inputmode="decimal" step="0.5" min="0" max="500" data-ex-kg value="${x.kg}" aria-label="${i + 1}세트 무게(kg)"><span>kg</span><button type="button" class="icon-btn" data-ex-step="kg" data-ex-d="${KG_STEP}" aria-label="${i + 1}세트 무게 더하기">＋</button></span>`
    + `<span class="hrp-stp"><button type="button" class="icon-btn" data-ex-step="reps" data-ex-d="${-REPS_STEP}" aria-label="${i + 1}세트 횟수 빼기">‒</button><input type="number" inputmode="numeric" step="1" min="1" max="100" data-ex-reps value="${x.reps}" aria-label="${i + 1}세트 횟수"><span>회</span><button type="button" class="icon-btn" data-ex-step="reps" data-ex-d="${REPS_STEP}" aria-label="${i + 1}세트 횟수 더하기">＋</button></span>`
    + `<button type="button" class="icon-btn hrp-set-x" data-ex-del-set aria-label="${i + 1}세트 빼기">✕</button></div>`;

  function defaultSport(t) {
    const last = hist(t.id).at(-1)?.data?.sport;
    return last || (/수영|swim/i.test(t.name) ? 'swim' : 'run');
  }
  function runRow({id = '', sport, dist = '', time = '', meters = 0, seconds = 0}) {
    const pace = paceText(sport, meters, seconds);
    const seg = `<span class="ds-seg ds-seg-sm" role="group" aria-label="종류">${SPORTS.map(s => `<button type="button" class="ds-seg-btn" data-ex-sport="${s.id}" aria-pressed="${sport === s.id}">${s.name}</button>`).join('')}</span>`;
    return `<div class="hrp-run" ${id ? `data-ex-run="${esc(id)}"` : 'data-ex-run-draft'}>${seg}`
      + `<label class="hrp-f"><input type="number" inputmode="decimal" step="any" min="0" data-ex-dist value="${esc(dist)}" aria-label="거리(${sport === 'swim' ? 'm' : 'km'})"><span>${sport === 'swim' ? 'm' : 'km'}</span></label>`
      + `<label class="hrp-f"><input type="text" inputmode="numeric" class="hrp-time" data-ex-time value="${esc(time)}" placeholder="분:초" aria-label="시간(분:초)"></label>`
      + `<span class="hrp-pace" data-ex-pace>${esc(pace)}</span>${id ? `<button type="button" class="row-act" data-ex-trash="${esc(id)}">삭제</button>` : ''}</div>`;
  }
  function distanceHtml(t, day, close) {
    const s = st(t.id), today = of(t.id, day);
    const rows = today.map(e => runRow({id: e.id, sport: e.data.sport, dist: distanceInput(e.data.sport, e.data.meters), time: fmtDuration(e.data.seconds), meters: e.data.meters, seconds: e.data.seconds}));
    if (!today.length || s.more) { s.draft ||= {sport: defaultSport(t), dist: '', time: ''}; const d = s.draft; rows.push(runRow({sport: d.sport, dist: d.dist, time: d.time, meters: parseDistance(d.sport, d.dist) || 0, seconds: parseDuration(d.time) || 0})); }
    const more = today.length && !s.more ? '<button type="button" class="row-act" data-ex-more>+ 한 번 더</button>' : '';
    return rows.join('') + `<div class="hrp-ex-foot">${more}<span class="hrp-form-gap"></span>${close}</div>`;
  }
  // 줄 아래 칸 안쪽(✕ 닫기는 주인이 붙인다).
  function panelHtml(t, day, close = '') {
    return `<div class="hrp-ex" data-ex-shape="${t.shape}" data-ex-track="${esc(t.id)}">${t.shape === 'sets' ? setsHtml(t, day, close) : distanceHtml(t, day, close)}</div>`;
  }
  const chipText = (t, day) => chipExtra(t.shape, of(t.id, day));

  // ---- 시트 줄(5-4) ----
  function sheetHtml(t, today) {
    const all = hist(t.id);
    if (t.shape === 'sets') {
      const w = weekSets(all, today);
      const week = w.days ? `이번 주 ${w.days}회 · ${w.items.slice(0, 3).map(i => `${i.name} ${i.volume ? fmtNum(i.volume) + 'kg' : i.reps + '회'}`).join(' · ')}` : '이번 주 아직 없음';
      const trends = recentExercises(all, 3).map(name => {
        const tr = exerciseTrend(all, name), top = Math.max(1, ...tr.points.map(p => p.volume || p.reps));
        const bars = tr.points.length < 2 ? '' : tr.points.map((p, i) => `<i style="height:${Math.max(12, Math.round(((p.volume || p.reps) / top) * 100))}%"${i === tr.points.length - 1 ? ' class="hrp-spark-now"' : ''}></i>`).join('');
        return `<div class="hrp-trend" data-ex-trend="${esc(name)}"><span class="hrp-trend-name">${esc(name)}</span><span class="hrp-mini">${tr.bestKg ? `최고 ${fmtNum(tr.bestKg)}kg · 최고 볼륨 ${fmtNum(tr.bestVolume)}kg` : `${tr.points.length}번`}</span>${bars ? `<span class="hrp-spark" aria-label="최근 ${tr.points.length}번 추이">${bars}</span>` : ''}</div>`;
      }).join('');
      return `<div class="hrp-ex-sum"><p class="hrp-mini" data-ex-week>${esc(week)}</p>${trends}</div>`;
    }
    if (t.shape === 'distance') {
      const w = weekDistance(all, today);
      const lines = w.length ? w.map(x => `${SPORTS.find(s => s.id === x.sport)?.name || ''} ${x.count}회 · ${distanceText(x.sport, x.meters)} · ${fmtDuration(x.seconds)}${x.pace ? ` · 평균 ${x.pace}` : ''} · 가장 긴 ${distanceText(x.sport, x.longest)}`) : ['이번 주 아직 없음'];
      return `<div class="hrp-ex-sum">${lines.map(l => `<p class="hrp-mini" data-ex-week>${esc(l)}</p>`).join('')}</div>`;
    }
    return '';
  }

  // ---- 저장 ----
  const pendingData = e => timers.get(e.id)?.data || e.data;
  function queueSave(e, data) {
    const cur = timers.get(e.id); if (cur) clearTimeout(cur.timer);
    const before = e.data;
    timers.set(e.id, {data, before: cur?.before || before, timer: setTimeout(() => void flush(e.id), SAVE_MS)});
  }
  async function flush(id) {
    const cur = timers.get(id); if (!cur) return;
    clearTimeout(cur.timer); timers.delete(id);
    ctx.setEntries(list => list.map(x => (x.id === id ? {...x, data: cur.data} : x)));
    try {
      const row = await updateEntry(id, {data: cur.data}, ctx.rt);
      ctx.setEntries(list => list.map(x => (x.id === id ? {...x, ...row} : x)));
    } catch {
      ctx.setEntries(list => list.map(x => (x.id === id ? {...x, data: cur.before} : x)));
      ctx.redraw();
      ctx.saveFail('운동 기록을', () => { const e = ctx.entries().find(x => x.id === id); if (e) { queueSave(e, cur.data); void flush(id); } });
    }
  }
  const flushAll = () => Promise.all([...timers.keys()].map(flush));
  async function create(t, day, kind, data) {
    const temp = {id: `tmp-${Date.now()}`, track_id: t.id, day, kind, data, created_at: new Date().toISOString(), tmp: true};
    ctx.setEntries(list => [...list, temp]); ctx.markDone(t.id, day); ctx.redraw();
    try {
      const row = await addEntry({trackId: t.id, day, kind, data}, ctx.rt);
      ctx.setEntries(list => list.map(x => (x.id === temp.id ? row : x)));
      ctx.redraw();
      return row;
    } catch {
      ctx.setEntries(list => list.filter(x => x.id !== temp.id)); ctx.redraw();
      ctx.saveFail('운동 기록을', () => void create(t, day, kind, data));
      return null;
    }
  }
  async function trash(id) {
    const e = ctx.entries().find(x => x.id === id); if (!e || e.tmp) return;
    timers.delete(id);
    ctx.setEntries(list => list.filter(x => x.id !== id)); ctx.redraw();
    const label = e.kind === 'sets' ? `'${e.data.exercise}' 기록 삭제` : '거리 기록 삭제';
    try {
      await trashEntry(id, ctx.rt);
      notify('휴지통으로 옮겼어요.', {label, undo: async () => { const row = await restoreEntry(id, ctx.rt); ctx.setEntries(list => [...list, row]); ctx.redraw(); return true; }});
    } catch {
      ctx.setEntries(list => [...list, e]); ctx.redraw();
      notify('삭제하지 못했어요.', {error: true});
    }
  }

  // ---- 누름·입력 ----
  function onClick(b, t, day) {
    const s = st(t.id), today = of(t.id, day);
    if (b.matches('[data-ex-trash]')) { void trash(b.dataset.exTrash); return true; }
    if (t.shape === 'sets') {
      if (b.matches('[data-ex-pick]')) {
        const name = b.dataset.exPick; s.pick = name; s.adding = false;
        if (!today.some(e => sameExercise(e.data?.exercise, name))) void create(t, day, 'sets', {exercise: exerciseName(name), sets: lastSets(hist(t.id), name, day)});
        else ctx.redraw();
        return true;
      }
      if (b.matches('[data-ex-adding]')) { s.adding = true; ctx.redraw(); ctx.focus('[data-ex-new]'); return true; }
      const e = today.find(x => sameExercise(x.data?.exercise, s.pick)); if (!e || e.tmp) return false;
      const sets = pendingData(e).sets;
      if (b.matches('[data-ex-add-set]')) { const next = {...e.data, sets: addSet(sets)}; queueSave(e, next); void flush(e.id); ctx.redraw(); return true; }
      const row = b.closest('[data-ex-set]'), i = row ? +row.dataset.exSet : -1;
      if (b.matches('[data-ex-del-set]') && i >= 0) { queueSave(e, {...e.data, sets: removeSet(sets, i)}); void flush(e.id); ctx.redraw(); return true; }
      if (b.matches('[data-ex-step]') && i >= 0) {
        const next = {...e.data, sets: stepSet(sets, i, b.dataset.exStep, +b.dataset.exD)};
        queueSave(e, next); paintSets(b.closest('.hrp-ex'), next.sets, i); return true;
      }
      return false;
    }
    if (b.matches('[data-ex-more]')) { s.more = true; s.draft = {sport: defaultSport(t), dist: '', time: ''}; ctx.redraw(); return true; }
    if (b.matches('[data-ex-sport]')) {
      const box = b.closest('[data-ex-run],[data-ex-run-draft]'), sport = b.dataset.exSport;
      if (box?.hasAttribute('data-ex-run-draft')) { s.draft = {...readRow(box), sport}; ctx.redraw(); return true; }
      const e = today.find(x => x.id === box?.dataset.exRun); if (!e || e.tmp || e.data.sport === sport) return true;
      const meters = parseDistance(sport, box.querySelector('[data-ex-dist]').value);
      if (meters) { queueSave(e, {...e.data, sport, meters}); void flush(e.id); ctx.redraw(); }
      return true;
    }
    return false;
  }
  // ‒＋는 줄 전체를 다시 그리지 않고 그 세트 칸·볼륨 글자만(초점 지킴).
  function paintSets(box, sets, i) {
    const row = box?.querySelector(`[data-ex-set="${i}"]`);
    if (row) { row.querySelector('[data-ex-kg]').value = sets[i].kg; row.querySelector('[data-ex-reps]').value = sets[i].reps; }
    const vol = box?.querySelector('[data-ex-vol]'), sum = box?.querySelector('[data-ex-sum]');
    if (vol) vol.textContent = volumeText(sets); if (sum) sum.textContent = setsSummary(sets);
  }
  const readRow = box => ({sport: box.querySelector('[data-ex-sport][aria-pressed="true"]')?.dataset.exSport || 'run', dist: box.querySelector('[data-ex-dist]')?.value || '', time: box.querySelector('[data-ex-time]')?.value || ''});
  function onChange(el, t, day) {
    const s = st(t.id), today = of(t.id, day);
    if (el.matches('[data-ex-new]')) {
      const name = exerciseName(el.value); s.adding = false;
      if (!name) { ctx.redraw(); return true; }
      s.pick = name;
      if (!today.some(e => sameExercise(e.data?.exercise, name))) void create(t, day, 'sets', {exercise: name, sets: lastSets(hist(t.id), name, day)});
      else ctx.redraw();
      return true;
    }
    if (el.matches('[data-ex-kg],[data-ex-reps]')) {
      const e = today.find(x => sameExercise(x.data?.exercise, s.pick)), i = +el.closest('[data-ex-set]')?.dataset.exSet;
      if (!e || e.tmp || !(i >= 0)) return true;
      const sets = pendingData(e).sets.map((x, k) => (k !== i ? x : el.matches('[data-ex-kg]') ? {...x, kg: roundKg(el.value || 0)} : {...x, reps: roundReps(el.value || 1)}));
      queueSave(e, {...e.data, sets}); paintSets(el.closest('.hrp-ex'), sets, i); return true;
    }
    if (el.matches('[data-ex-dist],[data-ex-time]')) {
      const box = el.closest('[data-ex-run],[data-ex-run-draft]'), r = readRow(box);
      const meters = parseDistance(r.sport, r.dist), seconds = parseDuration(r.time);
      const pace = box.querySelector('[data-ex-pace]'); if (pace) pace.textContent = paceText(r.sport, meters || 0, seconds || 0);
      if (box.hasAttribute('data-ex-run-draft')) {
        s.draft = r;
        if (meters && seconds) { s.draft = null; s.more = false; void create(t, day, 'distance', {sport: r.sport, meters, seconds}); }
        return true;
      }
      const e = today.find(x => x.id === box.dataset.exRun);
      if (e && !e.tmp && meters && seconds && (meters !== e.data.meters || seconds !== e.data.seconds)) { queueSave(e, {...e.data, meters, seconds}); void flush(e.id); }
      return true;
    }
    return false;
  }

  return {panelHtml, chipText, sheetHtml, onClick, onChange, flushAll, hasEntries: (id, day) => of(id, day).length > 0};
}
