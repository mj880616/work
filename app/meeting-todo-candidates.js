// MTG-후속할일후보: 사업 보고 상세 창 '후속 할 일' 칸 안의 이 보고 후보 줄(잊지 말기와 같은 후보 표).
// RADAR-AI없앰(2026-12-12 사용자 결정): 서버 찾기(ai-assist 챙길 것 찾기, 회의 하나)를 부르던 [할 일 후보 찾기]는 화면째 없앴다.
// 이미 올라온 후보 줄(지난 찾기·녹음 요약이 올린 것)은 그대로 보이고 처리한다: 후보 줄은 inbox-todos.js 부품이다 — [할 일로]는 기존
// Google 할 일 만들기 경로, [무시]는 같은 처리. 브라우저 저장소를 쓰지 않는다.
import {mountInboxTodos} from './inbox-todos.js';
import {readMeetingCandidates} from './todo-radar-data.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));

// host: 후보 줄 자리. meetingId(): 지금 열린 사업 보고 ID(없으면 ''),
// onTasksChanged(): [할 일로]로 Google 할 일이 생기면 창의 후속 할 일 목록을 다시 읽는다.
export function mountMeetingTodos({host, rt = window.KPTURuntime, meetingId, onTasksChanged = () => {}}) {
  const list = mountInboxTodos(host, {
    rt, esc, quietEmpty: true, hideSource: true, withPromises: false,
    read: () => readMeetingCandidates(meetingId(), rt),
  });
  window.addEventListener('kptu:google-tasks-changed', () => { if (meetingId()) onTasksChanged(); });

  return {
    // 사업 보고를 열 때 부른다: 이 회의의 후보 줄을 읽는다.
    open() { list.show(true); },
    // 창을 닫을 때: 줄을 비우고 숨긴다.
    close() { list.show(false); host.replaceChildren(); },
  };
}
