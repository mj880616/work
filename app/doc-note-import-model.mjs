// NOTE-파일로노트 2단계(요청 #4019, 설계 docs/design/doc-to-note.md 6·8·9절): 흐름(doc-note-import.js)이 쓰는 순수 계산. DOM·서버 없음(node --test).
// 사용자 결정(2026-12-10, #4019 댓글): 넣는 곳 = 새 노트 창 [파일](폰·PC) + PC 노트 목록 끌어 놓기, 진행 = 목록 맨 위 줄 안 '만드는 중 n/m쪽' 작은 막대,
// 그림 = 본문 폭 사진 + 아래 '그림 n. 설명', 만든 노트는 AI 읽기 켬(일반 노트와 같음), 노트 하나 상한 100,000자.
import {cleanDoc, DOC_VERSION, DEFAULT_BODY} from './ed-schema.mjs';
import {docOf, plainOf, NOTE_COUNT_MAX} from './doc-note-model.mjs';

// 상한(설계 9절). 쪽·그림 상한은 읽는 쪽(pdf-note-read.mjs)이 지킨다.
export const FILE_MAX_BYTES = 50 * 1024 * 1024;
export {NOTE_COUNT_MAX};

// 파일 종류: 이름 끝으로 본다(종류 글자는 기기마다 달라 믿지 않는다). 읽기는 내용으로 다시 확인한다(PDF 머리 '%PDF-', HWPX zip 'PK').
export function docKind(name) {
  const ext = String(name || '').toLowerCase().match(/\.([a-z0-9]{1,5})$/)?.[1] || '';
  return ext === 'pdf' ? 'pdf' : ext === 'hwpx' ? 'hwpx' : ext === 'hwp' ? 'hwp' : '';
}
export const isDocFile = file => !!docKind(file?.name);
export function sniffKind(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'pdf';
  if (b[0] === 0x50 && b[1] === 0x4b) return 'hwpx';
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'hwp';
  return '';
}

// 시작 전 검사: 맞으면 null, 아니면 화면 글자.
export function fileProblem(file) {
  const kind = docKind(file?.name);
  if (!kind) return 'PDF·한글(HWP·HWPX) 파일만 노트로 만들 수 있어요.';
  if (!file.size) return '빈 파일이에요.';
  if (file.size > FILE_MAX_BYTES) return '50MB까지의 파일만 노트로 만들 수 있어요.';
  return null;
}

// 노트 제목: 파일 이름에서 확장자를 뺀 것(한 줄, 200자).
export const fileBaseName = name => [...String(name || '').replace(/[\r\n\t]+/g, ' ').trim().replace(/\.[A-Za-z0-9]{1,5}$/, '').trim()].slice(0, 200).join('') || '제목 없음';

// 노트 행 metadata.source(주소로 가져오기와 같은 칸, 새 칸·DB 변경 없음). 파일 이름·쪽 수·상태만 둔다(내용은 적지 않음).
// kind 'file' = 파일로 만든 맨 위 노트, 'file-part' = 그 일로 만든 하위 노트(job으로 묶임 — 실패하면 그 노트들만 휴지통으로).
export const FILE_STATES = ['reading', 'saving', 'ok', 'failed', 'stopped'];
const JOB = /^[a-z0-9]{6,40}$/;
export function newJobId(rand = Math.random) { return 'f' + Date.now().toString(36) + Math.floor(rand() * 1e9).toString(36); }
export function fileSource({name, pages, state, step, job, reason, notes} = {}) {
  if (!FILE_STATES.includes(state) || !JOB.test(String(job || ''))) return null;
  const out = {kind:'file', name:fileBaseName(name) === '제목 없음' ? '' : [...String(name || '').replace(/[\r\n\t]+/g, ' ').trim()].slice(0, 200).join(''), state, job};
  if (Number.isInteger(pages) && pages > 0) out.pages = Math.min(pages, 100000);
  if (Number.isInteger(step) && step >= 0) out.step = Math.min(step, out.pages || step);
  if (Number.isInteger(notes) && notes > 0) out.notes = notes;
  if (typeof reason === 'string' && /^[a-z_]{1,40}$/.test(reason)) out.reason = reason;
  return out;
}
export const partSource = job => (JOB.test(String(job || '')) ? {kind:'file-part', job} : null);
export function readFileSource(note) {
  const s = note?.metadata?.source;
  if (!s || typeof s !== 'object' || s.kind !== 'file' || !FILE_STATES.includes(s.state) || !JOB.test(String(s.job || ''))) return null;
  return s;
}
export const isFilePart = (note, job) => note?.metadata?.source?.kind === 'file-part' && (!job || note.metadata.source.job === job);

// 진행 글자(시안 나 A): '만드는 중 12/50쪽', 저장 단계는 '저장하는 중 3/12'.
export function progressText(p) {
  if (!p) return '';
  // DOCIMP4: 노트 하나에 그림이 많으면 그 노트를 올리는 동안 '3/9'가 그대로라 멈춘 것처럼 보였다 — 그림 차례를 함께 보인다.
  if (p.phase === 'saving') return `저장하는 중 ${p.done || 0}/${p.total || 0}` + (p.photos > 1 ? ` · 사진 ${Math.min(p.photo || 0, p.photos)}/${p.photos}` : '');
  if (p.phase === 'reading') return p.pages ? `만드는 중 ${p.step || 0}/${p.pages}쪽` : '만드는 중';
  return '';
}
// 막대 값(0~100): 읽기 70%, 저장 30%로 나눠 본다.
export function progressValue(p) {
  if (!p) return 0;
  if (p.phase === 'reading') return p.pages ? Math.round(70 * Math.min(1, (p.step || 0) / p.pages)) : 0;
  if (p.phase === 'saving') return 70 + (p.total ? Math.round(30 * Math.min(1, (p.done || 0) / p.total)) : 0);
  return 100;
}

// 실패 이유 → 화면 글자(설계 6절). 이유 코드는 기록에 남겨도 되는 짧은 영문(파일 내용·제목 없음).
const FAIL = {
  not_doc:'PDF·한글(HWP·HWPX) 파일이 아니에요.',
  encrypted:'암호가 걸린 파일이라 열 수 없어요.',
  too_big:'파일이 너무 커요(50MB·200쪽까지).',
  too_many:`노트가 ${NOTE_COUNT_MAX}개를 넘게 생겨서 멈췄어요.`,
  empty:'읽을 수 있는 글이나 그림을 찾지 못했어요.',
  read:'파일을 읽지 못했어요.',
  upload:'사진이나 원본 파일을 올리지 못했어요.',
  save:'노트를 저장하지 못했어요.',
  login:'로그인이 바뀌어 멈췄어요.',
  stopped:'중간에 멈췄어요.',
};
export const failText = reason => FAIL[reason] || FAIL.read;
export function failReason(error) {
  const code = String(error?.code || '');
  if (['not-zip', 'bad-zip', 'no-section', 'zip-method', 'not_doc'].includes(code)) return 'not_doc';
  if (code === 'encrypted' || /password/i.test(String(error?.name || '') + String(error?.message || ''))) return 'encrypted';
  if (['too-big', 'too-many-entries', 'too_big'].includes(code)) return 'too_big';
  if (['too_many', 'empty', 'upload', 'save', 'login', 'stopped'].includes(code)) return code;
  return 'read';
}
// lost = 그리지도 쪽 그림으로 바꾸지도 못한 그림 수(DOCIMP3) — 자리('올리지 못한 사진')만 남은 그림이 있으면 함께 알린다.
export const doneText = (n, lost = 0) => (lost > 0 ? `노트 ${n}개를 만들었어요 · 못 넣은 그림 ${lost}개` : `노트 ${n}개를 만들었어요.`);

// 맨 위 노트 본문(설계 7절 2): 원문 정보 한 줄 + 원본 파일 + 첫 장 앞 글. file = {src:'drive:<id>', name, size}(올린 원본).
// 하위 노트 목록은 노트 화면의 '하위 노트' 칸(노트 나무, NTR1)이 보이므로 본문에 연결 줄을 다시 넣지 않는다(같은 목록 두 번 없음).
export function topDoc(tree, {fileName, pages, made, file} = {}) {
  const info = [fileName, pages ? `${pages}쪽` : '', made].filter(Boolean).join(' · ');
  const head = [{type:'paragraph', attrs:{style:'body3'}, content:info ? [{type:'text', text:info}] : []}];
  if (file?.src) head.push({type:'file', attrs:{src:file.src, name:file.name || fileName || '', ...(file.size ? {size:file.size} : {})}});
  const body = tree.blocks?.length ? docOf(tree).doc.content.filter(n => !(n.type === 'paragraph' && !n.content?.length)) : [];
  return cleanDoc({v:DOC_VERSION, doc:{type:'doc', content:[...head, ...body]}});
}
// 하위 노트 본문: 원문 쪽 줄('원문 12~19쪽', 밑줄 그으며 읽다 원문과 맞춰 보기용) + 블록.
export function partDoc(note) {
  const pages = note.pages ? (note.pages[0] === note.pages[1] ? `원문 ${note.pages[0]}쪽` : `원문 ${note.pages[0]}~${note.pages[1]}쪽`) : '';
  const body = docOf(note).doc.content.filter(n => !(n.type === 'paragraph' && !n.content?.length));
  const head = pages ? [{type:'paragraph', attrs:{style:'body3'}, content:[{type:'text', text:pages}]}] : [];
  const content = [...head, ...body];
  return cleanDoc({v:DOC_VERSION, doc:{type:'doc', content:content.length ? content : [{type:'paragraph', attrs:{style:DEFAULT_BODY}}]}});
}
// 본문 글(raw_text, 검색·AI 읽기용). 빈 노트는 제목(노트 본문 칸은 한 글자 이상).
export function partText(note) { return plainOf(note) || note.title || '노트'; }

// 사진 채우기: 본문의 그림 자리(wait = imageWaitId)를 올린 사진 주소로 바꾼다. 못 올린 그림은 자리 그대로(올리지 못한 사진 표시).
export function fillImages(value, srcByWait) {
  const walk = n => {
    if (!n || typeof n !== 'object') return n;
    if (n.type === 'image' && n.attrs?.wait && srcByWait[n.attrs.wait]) { const {wait, ...rest} = n.attrs; return {...n, attrs:{...rest, src:srcByWait[n.attrs.wait]}}; }
    return Array.isArray(n.content) ? {...n, content:n.content.map(walk)} : n;
  };
  return cleanDoc({...value, doc:walk(value.doc)});
}
// 본문에 든 그림 자리 열쇠(wait)들, 차례대로.
export function waitKeys(value) {
  const out = [];
  const walk = n => { if (!n || typeof n !== 'object') return; if (n.type === 'image' && n.attrs?.wait) out.push(n.attrs.wait); (n.content || []).forEach(walk); };
  walk(value?.doc);
  return out;
}
