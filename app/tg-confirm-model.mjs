// TGSEND2 PR4(요청 4636, 설계 docs/design/tg-send-2.md 2.5절): '보낼 글 확인' 칸의 글자·판단(화면 없이 시험).
// 등급·만료·한 번만·내용 해시는 모두 서버가 정하고 지킨다. 여기서는 서버가 준 값을 사람이 읽는 줄로 바꾸기만 한다.
import {resultLabel} from './tg-send-model.mjs';

// 이름·파일 이름에 섞인 보이지 않는 글자(글자 차례를 뒤집는 글자 포함)는 지운다 — 다른 사람·다른 파일처럼 보이지 않게.
const HIDDEN = /[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
export const cleanName = v => String(v ?? '').replace(HIDDEN, '');

export function fileSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`;
}

/** 받는 사람 줄. 알아볼 표시(직책·조직·텔레그램 이름·아이디 끝 네 자리·주소록 여부)는 서버가 만든 미리 보기 글의 그 사람 줄에서 가져온다. */
export function peopleOf(draft) {
  const going = (Array.isArray(draft?.recipients) ? draft.recipients : []).filter(r => r?.status === 'draft');
  const lines = String(draft?.preview_text || '').split('\n').slice(2, 2 + going.length);
  return going.map((r, i) => {
    const name = cleanName(r.name), line = cleanName(lines[i]).replace(/^- /, ''), head = line.startsWith('[단체방] ') ? '[단체방] ' : '';
    const own = line.slice(head.length);
    const rest = own.startsWith(name) ? own.slice(name.length).replace(/^ · /, '').trim() : `…${cleanName(r.id_tail)}`;
    return {name: head + name, desc: rest, isNew: !r.contact_id || / — 주소록(에 없음| 새 줄\(24시간 안\))$/.test(rest)};
  });
}

/** 서버 초안 + 첨부 → 화면 한 칸. ready=false면 첨부 확인이 아직 안 끝난 초안(보낼 수 없음). */
export function draftView(draft, files) {
  const list = Array.isArray(files) ? files : [];
  const people = peopleOf(draft);
  return {
    id: String(draft.draft_id), hash: String(draft.content_hash), until: String(draft.expires_at || ''), text: String(draft.text || ''), people,
    left: (Array.isArray(draft.recipients) ? draft.recipients : []).length - people.length, // 10분 안에 같은 글을 받아 빠진 사람
    isNew: draft.confirm_level === 'strict' && people.some(p => p.isNew),
    ready: !list.some(f => f?.pending),
    files: list.map((f, index) => ({index, name: cleanName(f?.name) || '파일', size: fileSize(f?.size), photo: f?.as === 'photo', image: /^image\/(jpeg|png|webp|gif)$/.test(String(f?.mime || ''))})),
  };
}

const ERRORS = Object.freeze({
  DRAFT_EXPIRED: '10분이 지나 보내지 않았어요. Claude에게 다시 보내 달라고 하세요.',
  DRAFT_CANCELLED: '이 글은 보내지 않기로 했거나 새 글로 바뀌었어요.',
  CHANGED: '보낼 글이 그사이 바뀌었어요. 다시 보고 눌러 주세요.',
  BUSY: '앞 글을 보내는 중이에요. 끝난 뒤 다시 눌러 주세요.',
  DUPLICATE: '같은 글을 10분 안에 이미 보냈어요.',
  DAILY_LIMIT: '오늘 보낼 수 있는 50통을 다 썼어요.',
  TG_NOT_CONNECTED: '텔레그램 연결이 끊겨 보내지 못했어요. 다시 연결해 주세요.',
  TG_NOT_READY: '서버 준비가 아직 안 됐어요(관리자 설정 필요).',
  NOT_ALLOWED: '이 계정에서는 쓸 수 없어요.',
});
export const confirmError = err => ERRORS[String(err?.serverCode || '')] || '보내지 못했어요. 다시 눌러 주세요.';

/** 보낸 일의 지금 상태(서버 기록) → 한 줄 + 못 간 사람. 아직 확인 전이면 null. going=true면 아직 보내는 중. */
export function outcome(job, items, now = Date.now()) {
  if (!job) return null;
  const mine = (Array.isArray(items) ? items : []).filter(i => i.job_id === job.id).sort((a, b) => a.position - b.position);
  const total = mine.length || Number(job.recipient_count) || 0, sent = mine.filter(i => i.status === 'sent');
  if (job.status === 'draft') return Date.parse(job.draft_expires_at) > now ? null : {text: ERRORS.DRAFT_EXPIRED, going: false, rest: []};
  if (job.status === 'cancelled') return {text: '보내지 않았어요.', going: false, rest: []};
  if (job.status === 'expired' && !job.confirmed_at) return {text: ERRORS.DRAFT_EXPIRED, going: false, rest: []};
  const going = job.status === 'queued' || job.status === 'sending';
  const rest = mine.filter(i => i.status !== 'sent' && i.status !== 'queued').map(i => ({name: cleanName(i.name), result: resultLabel(i.status, i.reason, i.reason_detail)}));
  if (going) return {text: sent.length ? `보내는 중 · ${sent.length}/${total}명 보냄` : '보내는 중', going, rest};
  if (!sent.length) return {text: '보내지 못했어요.', going, rest};
  return {text: sent.length < total ? `${total}명 중 ${sent.length}명에게 보냈어요.` : `보냈어요 · ${total === 1 ? cleanName(sent[0].name) : `${total}명`}`, going, rest};
}
