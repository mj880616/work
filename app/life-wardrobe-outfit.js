// 생활 › 옷장의 코디(요청 4756번, 설계 docs/design/wardrobe.md 4-1~4-3·docs/design/wardrobe-outfit.md): 코디 목록의 작은 그림, 코디 판(입은 모양·층 칩 한 줄·자리 맞추기), [＋ 새 코디]·[옷 넣기]·[바꾸기] 판.
// 화면 상태(S)와 목록·한 벌 틀은 life-wardrobe.js가 주인이다. 여기는 코디만 그리고, 저장은 화면부터·서버는 뒤에서(quick-act). 앱 안 AI·날씨 추천 없음. 기기 저장 없음.
// - 층 칩: 한 번 = 빼 보기 ↔ 다시 입기, ⇅ = 입는 순서, [넣어 입기], 꾹 누르기·우클릭·Shift+F10 = [바꾸기]·[빼기]·[옷 열기]·[자리 맞추기].
// - 자리 맞추기: 그림의 옷을 누르면 그 옷만 끌어 옮기고 크기를 조금 바꾼다. 값은 옷 노트 하나에 적혀 모든 코디가 같이 쓴다.
import {colorOfItem, kindFolders, propNamed, wardrobeItems} from './note-wardrobe-model.mjs';
import {PLACE, STAGE, addCloth, chipRows, cleanPlace, dropCloth, layerName, outfitOf, pickCloth, sameGroup, swapCloth, swapOrder, toggleHidden, toggleTuck} from './wardrobe-outfit-model.mjs';
import {createOutfit} from './life-wardrobe-data.js';
import {createStages} from './life-wardrobe-stage.js';
import {saveWardrobeNote} from './basket-data.js';
import {readNoteFolders} from './note-folders-data.js';
import {noteLineTitle} from './note-tree.mjs';
import {ownerScope} from './diary-data.js';
import {quickAct, isPending} from './quick-act.js';
import {claimGesture} from './gesture-claim.js';
import {openBottomSheet} from './bottom-sheet.js';
import {openRowMenu, bindRowMenuInput} from './row-menu.js';
import {emptyHtml} from './wait-state.js';
import {notify} from './small-notice.js';
import {esc} from './list-edit.mjs';

// {rt, S, detail(한 벌 칸), root, folderOf, kindFolderOf, propsOf, noteOf, hidden, inLine, patchNote, merge, takeFolders, openCloth(id), picHtml(옷), fillPhotos(칸), onMade(노트)}
export function createOutfits({rt, S, detail, root, folderOf, kindFolderOf, propsOf, noteOf, hidden, inLine, patchNote, merge, takeFolders, openCloth, picHtml, fillPhotos, onMade}) {
  const nameOf = note => noteLineTitle(note), seen = id => { const n = noteOf(id); return n && !hidden(n) ? n : null; };
  const about = note => {
    const p = propNamed(propsOf(note), '총장', 'number'), v = p && note.props?.[p.id];
    return {name: nameOf(note), kind: kindFolderOf(note)?.name || '', css: colorOfItem(note, folderOf(note), S.folders)?.css || null, length: typeof v === 'number' ? v : null};
  };
  const stages = createStages({rt, about});
  const labelOf = rows => { const on = rows.filter(r => !r.hidden).map(r => seen(r.note_id)).filter(Boolean).map(nameOf); return on.length ? `입은 모양: ${on.join(', ')}` : '입은 옷 없음'; };
  const stage = (slot, rows) => stages.stage(slot, rows, seen, labelOf(rows));

  // ---------- 코디 저장 ----------
  // 여러 번 이어 누르면 마지막 모양만 간다. 서버의 코디가 이 화면이 알던 모양이 아니면(다른 기기가 바꿈) 덮지 않고 그 모양을 보인다.
  const base = new Map(), era = new Map();
  function setOutfit(id, next, said = '') {
    const note = noteOf(id), before = outfitOf(note), key = `outfit:${id}`, text = JSON.stringify; if (!note || text(next) === text(before)) return;
    const mine = era.get(id) || 0, put = rows => patchNote(id, n => ({...n, metadata: {...(n.metadata || {}), wardrobe: {...(n.metadata?.wardrobe || {}), outfit: rows}}}));
    if (!isPending(key)) base.set(id, text(before));
    void quickAct({key, apply: () => put(next), revert: () => put(before), send: () => inLine(id, async () => {
      if ((era.get(id) || 0) !== mine) return null;
      let other = null;
      const row = await saveWardrobeNote(id, fresh => { const now = text(outfitOf(fresh)); other = now === base.get(id) || now === text(next) ? null : fresh; return other ? null : {wardrobe: {outfit: next}}; }, rt);
      if (!row) throw new Error('missing');
      if (other) { era.set(id, mine + 1); put(outfitOf(other)); notify('다른 기기에서 바꾼 코디예요. 그 모양으로 다시 불러왔어요', {error: true, record: false}); }
      else base.set(id, text(next));
      merge(id, row); return row;
    })});
    if (said) notify(said, {undo: async () => { setOutfit(id, before); return true; }});
  }
  function setPlace(id, place) {
    const note = noteOf(id), before = note?.metadata?.wardrobe?.place ?? null, value = cleanPlace(place); if (!note) return;
    const put = v => patchNote(id, n => ({...n, metadata: {...(n.metadata || {}), wardrobe: {...(n.metadata?.wardrobe || {}), place: v}}}));
    void quickAct({key: `cloth:${id}:place`, apply: () => put(value), revert: () => put(before), send: () => inLine(id, async () => { const row = await saveWardrobeNote(id, () => ({wardrobe: {place: value}}), rt); if (!row) throw new Error('missing'); merge(id, row); return row; })});
  }

  // ---------- 코디 판 ----------
  let tuning = null; // 자리를 맞추는 옷 id
  const boardHtml = '<div class="lo-board" data-lo-board></div><div class="lw-chips lo-layers" role="group" aria-label="입은 옷" data-lo-chips></div><div data-lo-tune hidden></div>';
  const chip = (attrs, text, cls = '') => `<button type="button" class="ds-chip${cls}" ${attrs}>${text}</button>`;
  function chipsHtml(rows) {
    const tops = rows.some(r => /^top_/.test(r.layer)), tuck = rows.some(r => r.tuck);
    let tucked = false;
    return chipRows(rows).map(r => {
      const note = noteOf(r.note_id), name = !note ? '빈 옷' : hidden(note) ? '잠김' : nameOf(note), layer = layerName(r.layer, rows), id = esc(r.note_id);
      const more = r.swap ? chip(`data-lo-swap="${id},${esc(r.swap)}" aria-label="입는 순서 바꾸기"`, '⇅') : r.layer === 'bottom' && tops && !tucked ? (tucked = true, chip(`data-lo-tuck aria-pressed="${tuck}"`, '넣어 입기')) : '';
      return chip(`data-lo-layer="${id}" aria-pressed="${!!note && !r.hidden}" aria-label="${esc(`${layer} ${name}`)}"`, `<span class="lo-lay">${esc(layer)}</span><span class="lo-name">${esc(name)}</span>`) + more;
    }).join('') + chip('data-lo-add', '＋ 옷 넣기');
  }
  function tuneHtml(id) {
    const name = nameOf(noteOf(id)), k = cleanPlace(noteOf(id).metadata?.wardrobe?.place)?.k || 1;
    return `<div class="lo-tune" role="group" aria-label="${esc(name)} 자리 맞추기"><span class="lw-t">${esc(name)}</span><button type="button" class="icon-btn" data-lo-size="-1" aria-label="작게"${k <= PLACE.min ? ' disabled' : ''}>－</button><button type="button" class="icon-btn" data-lo-size="1" aria-label="크게"${k >= PLACE.max ? ' disabled' : ''}>＋</button>`
      + `<button type="button" class="row-act" data-lo-first${cleanPlace(noteOf(id).metadata?.wardrobe?.place) ? '' : ' disabled'}>처음대로</button><button type="button" class="row-act" data-lo-done>마침</button></div>`;
  }
  const stageNow = () => detail.querySelector('[data-lo-board] > .lo-stage');
  function sync(note) {
    const rows = outfitOf(note), board = detail.querySelector('[data-lo-board]'), chips = detail.querySelector('[data-lo-chips]'), bar = detail.querySelector('[data-lo-tune]'), el = stage('board', rows);
    if (tuning && (!seen(tuning) || !rows.some(r => r.note_id === tuning && !r.hidden))) tuning = null;
    const at = document.activeElement, held = bar.contains(at) ? at.outerHTML.match(/data-lo-[a-z]+(="[^"]*")?/)?.[0] : null, onStage = at === stageNow();
    if (board.firstChild !== el) { board.querySelector('.lo-stage')?.remove(); board.prepend(el); }
    el.tabIndex = tuning ? 0 : -1; el.toggleAttribute('data-no-tab-swipe', !!tuning); el.classList.toggle('is-tuning', !!tuning);
    for (const g of el.querySelectorAll('.lo-g')) g.classList.toggle('is-on', g.dataset.loG === tuning);
    // 맞추는 동안 단추 줄은 층 칩 줄 자리에(같은 높이 — 그림을 가리거나 밀지 않음).
    chips.hidden = !!tuning; bar.hidden = !tuning; bar.innerHTML = tuning ? tuneHtml(tuning) : '';
    if (held && tuning) (bar.querySelector(`[${held}]:not(:disabled)`) || bar.querySelector('[data-lo-done]'))?.focus({preventScroll: true}); else if (onStage && tuning) el.focus({preventScroll: true});
    const html = chipsHtml(rows);
    if (chips.dataset.now !== html) {
      const key = chips.contains(at) ? at.outerHTML.match(/data-lo-[a-z]+(="[^"]*")?/)?.[0] : '', x = chips.scrollLeft;
      chips.innerHTML = html; chips.dataset.now = html; chips.scrollLeft = x; if (key) chips.querySelector(`[${key}]`)?.focus({preventScroll: true});
    }
  }
  function tune(id) { tuning = id; const note = noteOf(S.open); if (note) sync(note); }
  // 그림을 다 받은 뒤 만든 옷에도 표시를 붙인다.
  detail.addEventListener('lo-ready', () => tuning && tune(tuning), true);
  function layerMenu(trigger, id, at = null) {
    const note = noteOf(id), open = note && !hidden(note), rows = outfitOf(noteOf(S.open)), worn = rows.some(r => r.note_id === id && !r.hidden);
    openRowMenu(trigger, {key: `layer:${id}`, label: note ? (open ? nameOf(note) : '잠김') : '빈 옷', at, row: trigger, items: [{id: 'swap', label: '바꾸기'}, {id: 'drop', label: '빼기'}, ...(open ? [{id: 'cloth', label: '옷 열기'}] : []), ...(open && worn ? [{id: 'place', label: '자리 맞추기'}] : [])],
      run: act => {
        const now = outfitOf(noteOf(S.open)), name = open ? nameOf(note) : '빈 옷';
        if (act === 'swap') openCloset(trigger, {outfit: S.open, from: id}); else if (act === 'drop') setOutfit(S.open, dropCloth(now, id), `코디에서 뺐어요 · ${name}`); else if (act === 'cloth') openCloth(id); else tune(id);
      }});
  }
  const boardOpen = () => !!detail.querySelector('[data-lo-board]');
  // 판 안 단추. 받았으면 true.
  function click(b) {
    const id = S.open, rows = outfitOf(noteOf(id)), d = b.dataset;
    if (d.loLayer) { if (noteOf(d.loLayer)) setOutfit(id, toggleHidden(rows, d.loLayer)); else layerMenu(b, d.loLayer); }
    else if (d.loSwap) { const [x, y] = d.loSwap.split(','); setOutfit(id, swapOrder(rows, x, y)); }
    else if ('loTuck' in d) setOutfit(id, toggleTuck(rows));
    else if ('loAdd' in d) openCloset(b, {outfit: id});
    else if (d.loSize) { const p = cleanPlace(noteOf(tuning)?.metadata?.wardrobe?.place) || {x: 0, y: 0, k: 1}; setPlace(tuning, {...p, k: p.k + +d.loSize * PLACE.step}); }
    else if ('loFirst' in d) { const cloth = tuning, was = noteOf(cloth).metadata.wardrobe.place; setPlace(cloth, null); notify(`처음 자리로 · ${nameOf(noteOf(cloth))}`, {undo: async () => { setPlace(cloth, was); return true; }}); }
    else if ('loDone' in d) tune(null);
    else return false;
    return true;
  }
  bindRowMenuInput(detail, {item: '[data-lo-layer]', open: (el, at) => layerMenu(el, el.dataset.loLayer, at)});

  // ---------- 자리 맞추기: 끌기 ----------
  // 마우스는 옷을 눌러 바로 끈다. 손가락은 한 번 눌러 고른 뒤 끈다(고르기 전에는 화면 굴리기 그대로).
  let drag = null, dragged = false; // dragged = 방금 끌었음(따라오는 누름은 고르기가 아님)
  const shift = (g, dx, dy) => { g.style.transform = dx || dy ? `translate(${dx}px,${dy}px)` : ''; };
  detail.addEventListener('pointerdown', e => {
    const el = e.target.closest?.('.lo-stage'); if (!el || !boardOpen() || e.button !== 0 || !e.isPrimary) return;
    dragged = false;
    const top = stages.hit(el, e.clientX, e.clientY), touch = e.pointerType === 'touch', own = tuning && el.querySelector(`.lo-g[data-lo-g="${CSS.escape(tuning)}"]`);
    drag = {id: e.pointerId, x: e.clientX, y: e.clientY, el, g: touch ? own : top, moved: false, unit: el.getBoundingClientRect().width / STAGE.w};
  });
  window.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (!drag.moved) { drag.moved = true; if (drag.g) { if (tuning !== drag.g.dataset.loG) tune(drag.g.dataset.loG); try { drag.el.setPointerCapture(e.pointerId); } catch { /* 이미 뗌 */ } } }
    if (drag.g) { claimGesture(); shift(drag.g, dx, dy); }
  });
  const end = e => {
    const d = drag; if (!d || (e && e.pointerId !== d.id)) return; drag = null;
    if (!d.moved) return;
    dragged = true; if (!d.g) return;
    if (e?.type !== 'pointerup') { shift(d.g, 0, 0); return; }
    const id = d.g.dataset.loG, p = cleanPlace(noteOf(id)?.metadata?.wardrobe?.place) || {x: 0, y: 0, k: 1};
    setPlace(id, {...p, x: p.x + (e.clientX - d.x) / d.unit, y: p.y + (e.clientY - d.y) / d.unit}); shift(d.g, 0, 0);
  };
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, end);
  // 옷을 한 번 누르면 그 옷의 자리 맞추기, 빈 곳이나 같은 옷을 다시 누르면 끝.
  detail.addEventListener('click', e => {
    const el = e.target.closest?.('.lo-stage'); if (!el || !boardOpen() || dragged) { dragged = false; return; }
    const id = stages.hit(el, e.clientX, e.clientY)?.dataset.loG || null; if (id || tuning) tune(id === tuning ? null : id);
  });
  detail.addEventListener('keydown', e => {
    if (!tuning || e.target !== stageNow() || e.ctrlKey || e.metaKey || e.altKey) return;
    const step = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[e.key]; if (!step) return;
    e.preventDefault(); const p = cleanPlace(noteOf(tuning)?.metadata?.wardrobe?.place) || {x: 0, y: 0, k: 1}; setPlace(tuning, {...p, x: p.x + step[0], y: p.y + step[1]});
  });

  // ---------- 옷 고르는 판: 새 코디 · 옷 넣기 · 바꾸기 ----------
  // {outfit: 코디 id(없으면 새 코디), from: 바꿀 옷 id}. 종류 칩 한 줄 + 그 종류 옷을 그림으로 좌우로 넘김. 종류를 바꿔도 판 높이는 그대로.
  function openCloset(trigger, {outfit = null, from = null} = {}) {
    const r = root(); if (!r) return;
    const isNew = !outfit, all = wardrobeItems({rootId: r.id, folders: S.folders, notes: S.notes, folderOf, title: nameOf}).filter(x => !hidden(x.note));
    const now = () => isNew ? F.rows : outfitOf(noteOf(outfit)), kindName = x => S.folders.find(f => f.id === x.kind)?.name || '';
    let pool = all;
    if (from) { const layer = now().find(x => x.note_id === from)?.layer, own = kindFolderOf(noteOf(from) || {})?.id; pool = all.filter(x => sameGroup(layer, kindName(x)) || (own && x.kind === own)); }
    const kinds = [...kindFolders(r.id, S.folders).map(f => ({id: f.id, name: f.name})), {id: null, name: '종류 없음'}].filter(k => pool.some(x => x.kind === k.id));
    const count = wardrobeItems({rootId: r.id, folders: S.folders, notes: S.notes, folderOf, outfit: true}).length + 1;
    const F = {rows: [], busy: false, kind: null}, rows0 = isNew ? [] : now();
    F.kind = (kinds.find(k => /하의|바지|팬츠|치마/.test(k.name) && isNew) || kinds.find(k => !rows0.some(x => sameGroup(x.layer, k.name))) || kinds[0])?.id ?? null;
    const title = isNew ? '새 코디' : from ? '바꾸기' : '옷 넣기', fallback = `코디 ${count}`;
    const html = `<form class="lw-form" data-lc-form><div class="bottom-sheet-head lw-form-head"><b>${title}</b><button type="button" class="icon-btn" data-lc-close aria-label="닫기">✕</button>${isNew ? '<button type="submit" class="primary" data-lc-save disabled>저장</button>' : ''}</div>`
      + (isNew ? `<div class="lo-new"><div class="lo-new-stage" data-lc-stage></div><label class="lw-field"><span class="lw-label">이름</span><input type="text" data-lc-name maxlength="60" placeholder="${esc(fallback)}" autocomplete="off" enterkeyhint="done"></label></div>` : '')
      + (kinds.length > 1 ? '<div class="lw-chips" role="group" aria-label="종류" data-lc-kinds></div>' : '') + `<div class="lo-strip" role="group" aria-label="옷" data-lc-strip></div>${isNew ? '<p class="lw-form-say" data-lc-say role="status"></p>' : ''}</form>`;
    const sheet = openBottomSheet({id: 'lifeOutfitSheet', className: 'lw-sheet', label: title, html, trigger, host: document.querySelector('#appView') || document.body, onClick: b => tap(b), onClose: () => stages.drop('new')}), p = sheet.panel, q = s => p.querySelector(s);
    const drawKinds = () => { const box = q('[data-lc-kinds]'); if (!box) return; const x = box.scrollLeft; box.innerHTML = kinds.map(k => { const n = isNew ? F.rows.filter(row => pool.some(y => y.note.id === row.note_id && y.kind === k.id)).length : 0; return chip(`data-lc-kind="${esc(k.id ?? '')}" aria-pressed="${k.id === F.kind}"`, esc(k.name) + (n ? ` ${n}` : '')); }).join(''); box.scrollLeft = x; };
    const marks = () => { const on = new Set(now().map(x => x.note_id)); for (const b of p.querySelectorAll('[data-lc-pick]')) { const has = on.has(b.dataset.lcPick); b.setAttribute('aria-pressed', String(has)); if (!isNew) b.disabled = has; } };
    const drawStrip = () => {
      const strip = q('[data-lc-strip]'); strip.scrollLeft = 0;
      strip.innerHTML = pool.filter(x => x.kind === F.kind || kinds.length < 2).map(({note}) => `<button type="button" class="row-act lo-pick" data-lc-pick="${esc(note.id)}"><span class="lw-pic">${picHtml(note)}</span><span class="lw-name"><span class="lw-t">${esc(nameOf(note))}</span></span></button>`).join('') || emptyHtml('없음');
      fillPhotos(strip); marks();
    };
    const preview = () => { const box = q('[data-lc-stage]'); if (box) box.replaceChildren(stage('new', F.rows)); const save = q('[data-lc-save]'); if (save) save.disabled = F.busy || !F.rows.length; };
    function tap(b) {
      const d = b.dataset;
      if ('lcClose' in d) { void sheet.close(); return; }
      if ('lcKind' in d) { F.kind = d.lcKind || null; drawKinds(); drawStrip(); b = q(`[data-lc-kind="${CSS.escape(d.lcKind)}"]`); b?.focus({preventScroll: true}); b?.scrollIntoView({block: 'nearest', inline: 'nearest'}); return; }
      const id = d.lcPick, item = id && pool.find(x => x.note.id === id); if (!item) return;
      if (isNew) { F.rows = pickCloth(F.rows, id, kindName(item)); drawKinds(); marks(); preview(); return; }
      const before = now(), next = from ? swapCloth(before, from, id) : addCloth(before, id, kindName(item));
      if (next === before) { notify('한 코디에는 12벌까지 넣을 수 있어요', {error: true, record: false}); return; }
      void sheet.close().then(() => setOutfit(outfit, next, `${from ? '바꿨어요' : '코디에 넣었어요'} · ${nameOf(item.note)}`));
    }
    q('[data-lc-form]').addEventListener('submit', async e => {
      e.preventDefault(); if (!isNew || F.busy || !F.rows.length) return;
      F.busy = true; preview(); q('[data-lc-say]').textContent = '';
      const scope = ownerScope(rt);
      try {
        const got = await createOutfit(S.folders, {name: q('[data-lc-name]').value.replace(/\s+/g, ' ').trim() || fallback, outfit: F.rows}, rt); if (scope !== ownerScope(rt)) return;
        takeFolders(got.folders); await sheet.close({focus: false}); onMade(got.note);
      } catch {
        F.busy = false; preview(); q('[data-lc-say]').textContent = '저장하지 못했어요. 다시 눌러 주세요.';
        // 폴더까지만 만들어지고 멈췄을 수 있다 — 다시 누를 때 '코디' 폴더를 또 만들지 않게 폴더 목록을 다시 읽는다.
        const again = await readNoteFolders(rt).catch(() => null); if (again?.ready && scope === ownerScope(rt)) takeFolders(again.folders);
      }
    });
    drawKinds(); drawStrip(); preview();
  }

  return {
    boardHtml, sync, click, openNew: trigger => openCloset(trigger),
    card: note => stage(`card:${note.id}`, outfitOf(note)),
    stop: () => { const on = !!tuning; tuning = null; drag = null; return on; }, tuning: () => !!tuning, tuneOff: () => tune(null),
    cancelDrag: () => { if (!drag?.moved) return false; const d = drag; drag = null; if (d.g) shift(d.g, 0, 0); return true; },
    reset: () => { tuning = null; drag = null; stages.reset(); base.clear(); era.clear(); },
  };
}
