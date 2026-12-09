// BOARD-파일바로: 노트 › 보드에 사진 아닌 파일 넣기 — 끌어 놓기·붙여넣기·[파일] › [기기에서 업로드]. 계산은 note-board-file-model.mjs,
// 판 그리기(파일 칸·올리는 중 칸)는 note-board.js, 보드 자리 저장은 note-boards.js. 이 파일은 넣기 흐름 하나(사진 넣기 note-board-image.js와 같은 길):
//   ① 놓은 자리에 올리는 중 칸(진행 막대)을 먼저 잡는다(창 없음).
//   ② 파일 하나뿐인 노트 만들기: 제목만 있는 노트(createNoteDoc) → 그 노트 첨부로 올리기(기존 basket-files 길, place=board_file —
//      서버가 'WORK ON+ › 보드에서 올린 파일'을 찾거나 만들어 넣는다. 화면은 폴더 id를 보내지 않는다). 올리기가 실패하면 방금 만든 빈 노트는 지운다.
//   ③ 그 노트를 지금 보드의 그 자리에 파일 칸 크기로 붙이고 올리는 중 칸을 없앤다. 실패하면 그 칸에 한 줄 + [다시 올리기].
//   [파일] 고르기 창에서 이미 있는 파일 칸 노트를 고르면 올리지 않고 그 노트를 이 보드에 놓기만 한다(파일·노트 하나 그대로).
// 되돌리기(Ctrl+Z·알림 [되돌리기]) = 이번에 넣은 칸을 보드에서 빼고 새로 만든 노트는 휴지통(파일은 드라이브에 그대로 — 지우지 않음). 다시 실행 = 휴지통에서 되살려 그 자리로.
// 새 저장소·새 표·새 권한·새 업로드 길 없음. 기기 저장 없음.
import {checkFiles, fileTitle, fileSpot, FILE_BOX} from './note-board-file-model.mjs';
import {boardPlaceOf} from './note-boards-model.mjs';

const wsOf = rt => encodeURIComponent(rt.context.read()?.workspace?.id || '');

// createNoteBoardFiles({rt, notes, boards, board, toast, notice, rerender}) → {add(files, point), place(ids, point), busy()}
// notes: {get, set}(basket-notes.js 노트 배열), boards: createNoteBoards 결과(current·attachSized·detach·restore), board(): 판(pendingFile).
export function createNoteBoardFiles({rt = window.KPTURuntime, notes, boards, board = () => null, toast = () => {}, notice = null, rerender = () => {}, deps = null}) {
  let running = 0;
  const load = async () => deps || {...await import('./basket-data.js'), ...await import('./basket-upload.js'), ...await import('./upload-progress.js')};

  async function dropEmpty(id) {
    // 첨부 없는 빈 노트만 지운다(owner RLS 그대로, 작업공간 조건 포함 — 사진 넣기와 같은 길).
    try { const ws = wsOf(rt); if (ws) await rt.api(`/rest/v1/app_notes?id=eq.${encodeURIComponent(id)}&workspace_id=eq.${ws}&attachments=eq.%5B%5D&select=id`, {method:'DELETE', prefer:'return=representation'}); }
    catch { /* 남으면 노트 목록에서 지울 수 있다 */ }
  }
  async function one(file, at, boardId, pend) {
    const {createNoteDoc, uploadBasketFile, trackUpload} = await load();
    const row = await createNoteDoc({title:fileTitle(file.name), raw_text:''}, rt);
    let result;
    try {
      const fd = new FormData(); fd.append('file', file); fd.append('note_id', row.id); fd.append('place', 'board_file');
      // 진행은 공용 올리기 표시(아래 줄)와 판 위 칸에 함께 보인다.
      const shown = trackUpload({file, name:file.name, size:file.size});
      const job = {signal:shown.signal, progress:v => { shown.progress(v); pend?.progress(v?.total ? (v.loaded / v.total) * 100 : 0); }, done:(...a) => shown.done(...a), fail:m => shown.fail(m)};
      result = await uploadBasketFile(fd, file, rt, null, () => true, {job});
      if (!result?.ok || result.note_id !== row.id || !Array.isArray(result.attachments) || !result.attachments.length) throw new Error('파일을 올리지 못했어요.');
    } catch (e) { await dropEmpty(row.id); throw e; }
    const saved = {...row, attachments:result.attachments};
    notes.set(list => [...list.filter(n => n.id !== saved.id), saved]);
    if (boards.current() === boardId) boards.attachSized(saved.id, at, {...FILE_BOX});
    return saved;
  }
  // 되돌리기 한 쌍: 새로 만든 노트(made)는 빼고 휴지통, 이미 있던 노트(placed)는 보드에서 빼기만. 다시 실행은 되살려(만든 것) 그 자리로.
  function cycle(made, placed, boardId) {
    let kept = [];
    const undo = async () => {
      if (boards.current() !== boardId) return {status:'stale'};
      const all = [...made, ...placed];
      kept = notes.get().filter(n => all.includes(n.id)).map(n => ({row:n, place:boardPlaceOf(n, boardId), made:made.includes(n.id)}));
      boards.detach(all);
      const ws = wsOf(rt); let ok = true;
      for (const id of made) {
        try { if (!ws) throw new Error('no workspace'); await rt.api(`/rest/v1/app_notes?id=eq.${encodeURIComponent(id)}&workspace_id=eq.${ws}&select=id`, {method:'DELETE', prefer:'return=representation'}); }
        catch { ok = false; }
      }
      if (made.length) notes.set(list => list.filter(n => !made.includes(n.id)));
      rerender();
      return ok ? true : {status:'failed', message:'일부 파일 칸은 되돌리지 못했어요.'};
    };
    const redo = async () => {
      if (boards.current() !== boardId) return {status:'stale'};
      const back = kept.filter(k => !k.made);
      if (kept.some(k => k.made)) {
        const {restoreFromTrashKind} = await import('./trash-rpc.js');
        for (const k of kept.filter(x => x.made)) { const r = await restoreFromTrashKind('note', k.row.id, rt).catch(() => ({ok:false})); if (r?.ok) back.push(k); }
        notes.set(list => [...list.filter(n => !back.some(k => k.row.id === n.id)), ...back.filter(k => k.made).map(k => k.row)]);
      }
      if (!back.length) return {status:'failed', message:'다시 하지 못했어요.'};
      const placedOk = boards.restore(boardId, back.filter(k => k.place).map(k => [k.row.id, k.place]));
      rerender();
      return placedOk && back.length === kept.length ? true : {status:'failed', message:'일부 파일 칸은 다시 넣지 못했어요.'};
    };
    return {undo, redo};
  }
  function tell(text, made, placed, boardId) {
    if ((made.length || placed.length) && notice) notice(text, {label:'파일 넣기', ...cycle(made, placed, boardId)});
    else toast(text);
  }

  // 기기 파일 넣기(끌어 놓기·붙여넣기·[기기에서 업로드]). point = 판 좌표(첫 칸 자리), 나머지는 옆으로 나란히.
  async function add(files, point) {
    const boardId = boards.current(); if (!boardId) return 0;
    const {ok, skipped} = checkFiles(files);
    if (!ok.length) { toast(skipped.length ? `넣지 못했어요: ${skipped[0].name} (${skipped[0].why})` : '넣을 파일이 없어요.'); return 0; }
    const view = board();
    const spots = ok.map((f, i) => ({file:f, at:fileSpot(point, i), pend:view?.pendingFile?.(fileSpot(point, i), f) || null}));
    running++;
    const made = [];
    let fail = '';
    try {
      // 한 개씩 차례로(공용 올리기 예산과 같은 순서). 실패한 칸은 그 자리에 남아 [다시 올리기]를 기다린다.
      for (const s of spots) {
        const tryOne = async () => {
          try { const saved = await one(s.file, s.at, boardId, s.pend); s.pend?.remove(); return saved; }
          catch (e) { const m = e?.message || '파일을 올리지 못했어요.'; s.pend?.fail(m, () => void retry(s)); throw e; }
        };
        s.run = tryOne;
        try { made.push((await tryOne()).id); } catch (e) { fail ||= e?.message || '파일을 올리지 못했어요.'; }
      }
    } finally { running--; rerender(); }
    const n = made.length;
    const extra = skipped.length ? ` ${skipped.length}개는 넣지 못했어요(${skipped[0].why}).` : '';
    tell(fail ? (n ? `파일 ${n}개를 넣었어요. 나머지는 칸에서 [다시 올리기]를 눌러 주세요.${extra}` : `${fail}${extra}`) : `파일 ${n}개를 넣었어요.${extra}`, made, [], boardId);
    return n;
  }
  async function retry(s) {
    const boardId = boards.current();
    running++;
    try { const saved = await s.run(); tell('파일을 넣었어요.', [saved.id], [], boardId); }
    catch { /* 칸에 까닭이 남아 있다 */ }
    finally { running--; rerender(); }
  }
  // [파일] 고르기 창에서 고른 이미 있는 파일 칸 노트: 다시 올리거나 복사하지 않고 그 노트를 이 보드에 놓기만(파일·노트 하나 그대로).
  function place(ids, point) {
    const boardId = boards.current(); if (!boardId) return 0;
    const list = (ids || []).filter(id => notes.get().some(n => n.id === id));
    list.forEach((id, i) => boards.attachSized(id, fileSpot(point, i), {...FILE_BOX}));
    rerender();
    if (list.length) tell(`파일 ${list.length}개를 놓았어요.`, [], list, boardId);
    return list.length;
  }
  return {add, place, busy:() => running > 0};
}
