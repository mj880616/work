// 생활 › 옷장의 입은 모양(요청 4756번, 설계 docs/design/wardrobe-outfit.md 2절): 중립 윤곽 위에 옷 그림을 겹쳐 그리는 한 곳(코디 목록의 작은 그림·코디 판·새 코디 미리보기가 같이 쓴다).
// 자리 계산은 wardrobe-outfit-model.mjs placeGarment. 그림은 시트 그림(투명 PNG)·Claude 그림(SVG)·없으면 종류·색 아이콘. 앱은 그림을 만들거나 고치지 않는다.
// 그림마다 크기가 조금씩 달라, 받은 뒤 투명하지 않은 자리를 재어(기기 안 계산, 저장 없음) 목선·허리선에 맞춘다. 다 잰 뒤 한 번에 보인다(자리 튐 없음).
import {drawingOf, drawingSrc, shapeOf, SHAPE_PATHS} from './note-wardrobe-model.mjs';
import {sheetFile} from './wardrobe-sheet-model.mjs';
import {BODY, STAGE, accSpot, boxRuns, drawOrder, fitInside, iconBox, opaqueBox, placeGarment, rowRuns} from './wardrobe-outfit-model.mjs';
import {diaryPhotoUrl, forgetDiaryPhoto} from './diary-data.js';
import {esc} from './list-edit.mjs';

const GRID = 96, SVG_NS = 'xmlns="http://www.w3.org/2000/svg"';
const bodySvg = `<svg class="lo-body" viewBox="0 0 ${STAGE.w} ${STAGE.h}" aria-hidden="true" focusable="false" ${SVG_NS}><circle cx="${BODY.head.x}" cy="${BODY.head.y}" r="${BODY.head.r}"/><rect x="${BODY.neck.x}" y="${BODY.neck.y}" width="${BODY.neck.w}" height="${BODY.neck.h}"/><path class="lo-torso" d="${BODY.torso}"/><path class="lo-legs" d="${BODY.legs}"/></svg>`;
function iconSvg(shape, css) {
  const path = `<path vector-effect="non-scaling-stroke" d="${SHAPE_PATHS[shape]}"/>`;
  return `<svg class="lo-ico" viewBox="0 0 ${shape === 'shoes' ? 48 : 24} 24" preserveAspectRatio="none" aria-hidden="true" focusable="false"${css ? ` style="--nw-fill:${esc(css)}"` : ''}>${shape === 'shoes' ? `<g transform="translate(24 0) scale(-1 1)">${path}</g><g transform="translate(24 0)">${path}</g>` : path}</svg>`;
}

// {rt, about(옷 노트) → {name, kind, css(아이콘 색), length(총장 cm 또는 null)}}
export function createStages({rt, about}) {
  const ready = new Map(), loading = new Map(), made = new Map(); // 그림 열쇠 → {url, box, alpha} / 아직 오고 있는 그림 / 자리 → {sig, el}(다시 그려도 깜박이지 않게)
  const keyOf = note => { const file = sheetFile(note, 'pic'), svg = file ? null : drawingOf(note); return file ? `${note.id}:${file}` : svg ? `${note.id}:svg:${note.updated_at}` : ''; };
  async function load(note, key, tries = 2) {
    const file = sheetFile(note, 'pic'), url = file ? await diaryPhotoUrl(note.id, file, 'small', {rt, via: 'pic'}) : drawingSrc(drawingOf(note));
    const img = new Image(); img.src = url;
    try { await img.decode(); } catch (error) { if (!file || tries < 2) throw error; await forgetDiaryPhoto(note.id, file, 'small', url); return load(note, key, tries - 1); }
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = GRID;
    const ctx = canvas.getContext('2d', {willReadFrequently: true}); ctx.drawImage(img, 0, 0, GRID, GRID);
    const data = ctx.getImageData(0, 0, GRID, GRID).data, alpha = new Uint8Array(GRID * GRID); for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    return {url, alpha, runs: rowRuns(alpha, GRID), box: opaqueBox(alpha, GRID, img.naturalWidth / img.naturalHeight || 1)};
  }
  // 그림을 재어 둔다. 못 받으면 null(아이콘으로 보임) — 화면을 다시 그릴 때 또 받아 본다.
  function picture(note) {
    const key = keyOf(note); if (!key || ready.has(key)) return Promise.resolve(ready.get(key) || null);
    if (!loading.has(key)) loading.set(key, load(note, key).then(got => { if (loading.has(key)) ready.set(key, got); return got; }, () => null).finally(() => loading.delete(key)));
    return loading.get(key);
  }
  // 안쪽 옷 줄이기·내리기(fitInside)는 자료가 같으면 한 번만 계산한다.
  const fitted = new Map();
  function fitsOf(items) {
    const key = JSON.stringify(items.map(x => [x.id, x.layer, x.key, x.params]));
    if (!fitted.has(key)) { if (fitted.size > 200) fitted.clear(); fitted.set(key, fitInside(items)); }
    return fitted.get(key);
  }
  function fill(el, list) {
    let nth = 0;
    el.querySelectorAll('.lo-g').forEach(x => x.remove());
    const items = list.map(({row, note}) => {
      const a = about(note), pic = ready.get(keyOf(note)) || null, shape = shapeOf(a.kind), box = pic ? pic.box : iconBox(shape), side = row.layer === 'acc' && (!pic || accSpot(a.name) === 'side');
      const params = {layer: row.layer, box, length: a.length, name: a.name, place: note.metadata?.wardrobe?.place, dx: row.dx, dy: row.dy, nth: side ? nth++ : 0, icon: !pic};
      return {row, note, a, pic, shape, box, id: note.id, layer: row.layer, key: keyOf(note), runs: pic?.runs || boxRuns(box, GRID), box, params};
    });
    const fits = fitsOf(items.map(({id, layer, key, runs, box, params}) => ({id, layer, key, runs, box, params})));
    for (const x of items) {
      const {pic, shape, box, a} = x, at = placeGarment({...x.params, fit: fits.get(x.id) || null});
      const g = document.createElement('div'); g.className = 'lo-g'; g.dataset.loG = x.id;
      g.style.cssText = `left:${at.left / STAGE.w * 100}%;top:${at.top / STAGE.h * 100}%;width:${at.width / STAGE.w * 100}%;height:${at.height / STAGE.h * 100}%`;
      if (pic) { const img = document.createElement('img'); img.alt = ''; img.decoding = 'sync'; img.draggable = false; img.src = pic.url; g.append(img); } else g.innerHTML = iconSvg(shape, a.css);
      const mark = document.createElement('i'); mark.style.cssText = `left:${box.x * 100}%;top:${box.y * 100}%;width:${box.w * 100}%;height:${box.h * 100}%`; g.append(mark);
      g.loBox = box; g.loAlpha = pic?.alpha || null;
      el.append(g);
    }
    // 옷이 입혀진 몸은 그리지 않는다(머리·목은 남김). 옷을 빼면 다시 보인다.
    el.classList.toggle('lo-no-legs', items.some(x => x.layer === 'bottom')); el.classList.toggle('lo-no-torso', items.some(x => /^top_|^outer$/.test(x.layer)));
    el.dataset.state = 'ready';
  }
  // rows(코디 줄) → 무대 요소. slot = 이 무대가 놓일 자리 이름(같은 자리·같은 모양이면 만든 것을 다시 쓴다). noteOf = 옷 노트 찾기(없거나 잠겼으면 null).
  function stage(slot, rows, noteOf, label) {
    const list = drawOrder(rows).map(row => ({row, note: noteOf(row.note_id)})).filter(x => x.note);
    const sig = JSON.stringify([label, list.map(({row, note}) => [row, keyOf(note), note.metadata?.wardrobe?.place || 0, about(note)])]), old = made.get(slot);
    if (old?.sig === sig) return old.el;
    const el = document.createElement('div'); el.className = 'lo-stage'; el.setAttribute('role', 'img'); el.setAttribute('aria-label', label); el.innerHTML = bodySvg; made.set(slot, {sig, el});
    if (list.every(x => !keyOf(x.note) || ready.has(keyOf(x.note)))) fill(el, list);
    else { el.dataset.state = 'loading'; void Promise.all(list.map(x => picture(x.note))).then(() => { fill(el, list); el.dispatchEvent(new Event('lo-ready')); }); }
    return el;
  }
  // 누른 자리의 맨 위 옷(투명한 곳은 지나침). 없으면 null.
  function hit(el, x, y) {
    for (const g of [...el.querySelectorAll('.lo-g')].reverse()) {
      const r = g.getBoundingClientRect(), u = (x - r.left) / r.width, v = (y - r.top) / r.height, b = g.loBox;
      if (u < b.x || v < b.y || u > b.x + b.w || v > b.y + b.h) continue;
      if (!g.loAlpha || g.loAlpha[Math.min(GRID - 1, Math.floor(v * GRID)) * GRID + Math.min(GRID - 1, Math.floor(u * GRID))] > 24) return g;
    }
    return null;
  }
  return {stage, hit, drop: slot => made.delete(slot), reset: () => { ready.clear(); loading.clear(); made.clear(); }};
}
