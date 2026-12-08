// V91-BR2 표 칸 서식(이슈 3763): 주간 보고 표 칸을 고칠 때 쓰는 글 칸 = 노트와 같은 편집기(ed-editor.js createDocEditor)의 작은 모양.
// 사업 보고 글 칸(record-text-write.js, PR 3768)과 같은 부품·같은 작은 서식 줄을 쓰고, 표 칸 글자에 남는 단추만 둔다(cell-format.mjs CELL_TOOLS:
// 굵게·기호·되돌리기 — PC는 글을 고르면 뜨는 서식 창의 [B]와 Ctrl+B, 폰은 서식 줄의 [굵게]).
// - Enter = 줄바꿈(두 번 = 빈 줄), Shift+Enter도 줄바꿈. Tab = 칸을 떠남(편집기가 들여쓰기로 쓰지 않음 — tabMoves).
// - 저장·취소는 이 부품이 하지 않는다: 표가 칸을 떠날 때(바깥 누름·Tab) host.value 를 읽어 서버에 저장하고, Esc 면 버린다(표마다 지금 길 그대로).
// - host.value = 지금 칸 글(cell-format.mjs 규칙의 글자: 줄·빈 줄·**굵게**). 편집기가 오기 전에는 처음 글. 넣으면(.value = 글) 편집기에 그 글이 열린다.
// - 편집기가 오기 전에도 칸 자리에 같은 글을 같은 줄 모양으로 먼저 그려 둔다(칸 높이가 뒤늦게 바뀌지 않게). 브라우저 저장소는 쓰지 않는다.
import {CELL_TOOLS, cellDoc, cellLetters, cellLines, cellLineHtml} from './cell-format.mjs';

const fields = new WeakMap();

// host: 비어 있는 칸 자리(div). onInput(letters): 편집기에서 글이 바뀔 때마다. focus: 편집기가 오면 글 끝에 커서.
export function mountCellDoc(host, {value = '', label = '', placeholder = '', onInput = null, focus = true} = {}) {
  if (!host || fields.has(host)) return fields.get(host) || null;
  const field = {host, editor: null, letters: String(value ?? ''), gone: false};
  fields.set(host, field);
  host.classList.add('cell-doc');
  host.tabIndex = -1;
  if (label) host.setAttribute('aria-label', label);
  // 쓰기(.value = 글)도 같은 칸 글 규칙으로 편집기에 연다(화면 코드·시험이 글자를 그대로 넣는 길).
  Object.defineProperty(host, 'value', {configurable: true, get: () => field.letters, set: v => {
    field.letters = String(v ?? '');
    if (field.editor) field.editor.setValue(cellDoc(field.letters));
    onInput?.(field.letters);
  }});
  const lines = cellLines(field.letters);
  host.innerHTML = `<div class="cell-doc-wait" aria-hidden="true">${(lines.length ? lines : ['']).map(l => cellLineHtml(l, 'cell-doc-line')).join('')}</div>`;
  field.ready = (async () => {
    const [{createDocEditor, loadEditorLib}, {ensureEdStyles}] = await Promise.all([import('./ed-editor.js'), import('./ed-window.js')]);
    await ensureEdStyles();
    if (field.gone || !host.isConnected) return null;
    const hadFocus = host.ownerDocument.activeElement === host;
    host.replaceChildren();
    field.editor = await createDocEditor({host, value: cellDoc(field.letters), label: label || '칸 글', placeholder, only: [...CELL_TOOLS], tabMoves: true,
      onChange: v => { field.letters = cellLetters(v); onInput?.(field.letters); }});
    host.dataset.cellDocReady = '1';
    if (focus && (hadFocus || host.ownerDocument.activeElement === host || host.ownerDocument.activeElement === host.ownerDocument.body)) {
      const pm = await loadEditorLib(), view = field.editor.view;
      try { view.dispatch(view.state.tr.setSelection(pm.Selection.atEnd(view.state.doc))); } catch { /* 커서 자리는 처음 그대로 */ }
      view.focus();
    }
    return field.editor;
  })().catch(() => { host.dataset.cellDocFailed = '1'; return null; });
  return field;
}

// 칸을 다시 그리기 전에 편집기를 닫는다(창 밖 듣기·서식 창 정리).
export function dropCellDoc(host) {
  const field = host && fields.get(host);
  if (!field) return;
  field.gone = true; fields.delete(host);
  try { field.editor?.destroy(); } catch { /* 이미 닫힘 */ }
}
