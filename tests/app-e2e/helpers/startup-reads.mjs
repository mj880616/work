// 앱을 연 뒤 앱이 스스로 늦게(몇 초 뒤) 보내는 '읽기' 요청들 — 시험 동작과 상관없이 시작 뒤에 온다. POST여도 서버에 아무것도 쓰지 않는다.
// - meeting-transcribe ?action=join_list: 앱을 연 뒤 2.5초 뒤 한 번, 잇기 줄 이어 그리기(app/meeting-join.js loadJoins)
// - meeting-transcribe ?action=job_list: 녹음 정리 확인
// - onedrive-photos: 원드라이브 연결 상태 읽기(늦게 준비되면 늦게 감)
// - app_diary_stars 읽기: [+] 창 '그 시각 사진' 줄의 그달 별표
// 시험이 '이 동작이 보낸 요청'·'쓰기 요청'을 셀 때 이것들은 여기 한 곳의 판정으로 뺀다. 시험마다 따로 빼면 한 곳이 빠져,
// 시험이 2.5초를 넘길 만큼 느린 실행에서만 끼어들어 흔들린다(main 깨짐 #4301 meeting-entry, STAB110a #4274 library-auto-tidy).
export const STARTUP_READS = /\/functions\/v1\/(onedrive-photos|meeting-transcribe\?action=(job_list|join_list))|\/rest\/v1\/app_diary_stars\?/;
export const isStartupRead = url => STARTUP_READS.test(String(url || ''));
