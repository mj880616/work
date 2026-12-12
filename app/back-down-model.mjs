// APP-뒤에서받기 ①(요청 4226): [파일] 클라우드(원드라이브·구글 드라이브) → 이 폰 받기(복사·옮기기)를 폰 앱 '뒤에서 올리기' 작업에 맡길 때의 계산.
// 화면은 '무엇을 어디로'(클라우드 id·이름·크기·받을 폰 폴더)만 앱에 넘기고(app-upload.js down), 받기는 앱이 WorkManager 앞쪽 작업으로 한다 —
// 앱을 나가도·화면을 꺼도 이어 받고, 앱으로 돌아오면 이 화면 전송 줄이 앱이 알려 준 묶음 상태(up:djob)를 이어 보인다.
// 받는 바이트·로그인 정보는 화면에 오지 않는다. 묶음 상태에는 개수·바이트·폴더 경로만 있다(파일 이름·id 없음). 기기 저장 없음.

// 앱 BackDownRules.MAX_ITEMS와 같다(한 묶음 파일 수).
export const DOWN_MAX = 500;
const SOURCES = new Set(['od', 'gd']);

// 고른 클라우드 줄 → 앱에 넘길 칸. dirOf(row) = 받을 폰 폴더(상대 경로, 맨 위는 ''). 모양이 틀린 줄은 null(부른 곳이 지금 길로).
export function downItems(rows, dirOf) {
  const out = [];
  for (const r of rows || []) {
    const size = Number(r?.size_bytes);
    const dir = dirOf(r);
    if (!r || r.size_bytes == null || r.size_bytes === '' || !SOURCES.has(r.source) || typeof r.item_id !== 'string' || !r.item_id || typeof r.name !== 'string' || !r.name
      || !Number.isInteger(size) || size < 0 || typeof dir !== 'string') return null;
    out.push({source: r.source, id: r.item_id, size, dir, name: r.name});
  }
  return out.length ? out : null;
}

// 앱에 넘길 묶음들. whole(폴더째 옮기기 — 하나라도 못 받으면 원본을 모두 둠)은 나누면 뜻이 깨지므로 한 묶음에 안 들어가면 null(지금 길).
export function downChunks(items, {whole = false, max = DOWN_MAX} = {}) {
  if (!items?.length) return [];
  if (whole && items.length > max) return null;
  const out = [];
  for (let i = 0; i < items.length; i += max) out.push(items.slice(i, i + max));
  return out;
}

const run = j => j && j.state !== 'done' && j.state !== 'stopped';

// 전송 줄 한 줄(돌고 있는 묶음을 모두 더해): '파일 3/12 폰으로 복사 중'(옮기기면 '옮기는 중'), 막대 % = 받은 바이트/전체. 도는 것이 없으면 null.
export function downStrip(jobs) {
  const live = (jobs || []).filter(run);
  if (!live.length) return null;
  const total = live.reduce((n, j) => n + j.total, 0), ended = live.reduce((n, j) => n + j.done + j.failed, 0);
  const size = live.reduce((n, j) => n + j.size, 0), got = live.reduce((n, j) => n + Math.min(j.got, j.size), 0);
  const percent = size > 0 ? Math.max(0, Math.min(100, Math.floor(got / size * 100))) : Math.round(ended / Math.max(1, total) * 100);
  const verb = live.every(j => j.mode === 'move') ? '옮기는 중' : '복사 중';
  return {text: `파일 ${Math.min(ended + 1, total)}/${total} 폰으로 ${verb}`, percent, note: '앱을 나가도 이어서 해요'};
}

// 까닭 코드(앱 BackDownRules와 같음) → 한 줄. 인터넷 탓이 아닐 때 '인터넷' 문구를 쓰지 않는다.
export function downReasonText(code) {
  switch (String(code || '')) {
    case 'network': return '인터넷이 끊겨 있어요';
    case 'server': return '클라우드가 잠시 답하지 않아요';
    case 'signed_out': return '앱 로그인을 확인하지 못했어요';
    case 'forbidden': return '받을 권한을 확인하지 못했어요';
    case 'gone': return '클라우드에서 파일을 찾지 못했어요';
    case 'space': return '폰 저장 공간이 모자라요';
    case 'write': return '폰 폴더에 쓰지 못했어요';
    case 'changed': return '그사이 클라우드 파일이 바뀌었어요';
    case 'no_folder': return '받을 폰 폴더가 없어요';
    case 'permission': return '파일 접근 허용이 꺼져 있어요';
    case 'internal': return '앱이 받기를 잇지 못했어요';
    default: return '클라우드가 보내 주지 않았어요';
  }
}

// 끝난(또는 멈춘) 묶음 한 줄 알림: {text, note, error}.
export function downDoneText(j) {
  if (j.state === 'stopped') {
    const tail = j.reason === 'signed_out' ? '앱 로그인을 확인하면 이어 받아요' : '앱을 다시 열면 남은 것부터 이어 받아요';
    return {text: `폰으로 받기가 멈췄어요(${j.left}개 남음)`, note: `${downReasonText(j.reason)} · ${tail}`, error: true};
  }
  const verb = j.mode === 'move' ? '옮겼어요' : '받았어요';
  const text = j.failed <= 0 ? `폰으로 파일 ${j.done}개를 ${verb}`
    : j.done <= 0 ? `폰으로 파일 ${j.total}개를 받지 못했어요` : `폰으로 파일 ${j.total}개 중 ${j.failed}개를 받지 못했어요`;
  const notes = [j.failed > 0 ? downReasonText(j.first) : '', j.mode === 'move' && j.kept > 0 ? `원본 ${j.kept}개는 그대로 두었어요` : ''].filter(Boolean);
  return {text, note: notes.join(' · '), error: j.failed > 0 || (j.mode === 'move' && j.kept > 0)};
}
