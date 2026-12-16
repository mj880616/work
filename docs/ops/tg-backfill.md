# 텔레그램 과거 백필 — 시험 실행 절차 (TGBACK ②, 요청 #4524)

계획·부담 보고: [docs/design/tg-backfill-plan.md](../design/tg-backfill-plan.md). 스크립트: `scripts/tg-backfill/tg_backfill.py`.

- 누가: 사용자 회사 PC에서(사용자가 직접, 또는 CC가 PC 연결로). 클라우드 세션에서는 못 한다.
- 무엇을: **방 하나 · 한 해 구간**만. 먼저 '세기만'(아무것도 쓰지 않음) → 그다음 실제 저장.
- 남기는 것: 개수·용량·시간 숫자만. 방 이름·방 번호·글·사람·폴더 경로는 PR·이슈·채팅에 쓰지 않는다.
- 미리 할 일(CC): Edge `collector-feed` 새 판 배포 → 앱 스크립트 새 판 붙여 넣기. 이 순서가 끝난 뒤 시험 실행한다(옛 서버는 `backfill` 칸을 모름).

## 0. 준비(처음 한 번)

1. PC에 Python 3.10 이상이 있는지 본다: 명령 창(Windows는 `cmd`)에 `python --version` 입력 → `Python 3.x` 가 보이면 된다.
2. 라이브러리 설치: `python -m pip install telethon cryptg` 입력 → 끝날 때까지 기다린다.
3. 저장소의 `scripts/tg-backfill/tg_backfill.py` 파일 하나를 PC의 작업 폴더(예: `문서\tg-backfill`)에 둔다.
4. 텔레그램 앱 값: 수집기가 쓰는 api_id·api_hash를 **환경 변수로만** 넣는다(파일·채팅에 쓰지 않는다).
   - Windows: 명령 창에서 `set TG_API_ID=숫자` 입력, 이어서 `set TG_API_HASH=글자` 입력(이 창을 닫으면 사라진다).
5. 같은 작업 폴더에 설정 파일 `backfill.local.json`을 만든다(이 이름이면 저장소에 올라가지 않는다):

```json
{
  "out_root": "수집 폴더 안 '원문' 폴더의 PC 경로",
  "month_tz": "kst",
  "pause": 1.0,
  "max_file_mb": 200,
  "rooms": [
    { "id": 1단계 방 목록 첫 방의 방 번호(숫자), "from": "2019-01-01", "to": "2019-12-31" }
  ]
}
```

   - 방 번호는 '원문' 폴더 안 방 폴더 이름의 맨 앞 숫자(`<방 번호>_<방 이름>`)다. 폴더가 하나로 찾아지지 않으면 `"folder": "방 폴더 이름 그대로"`를 더한다.
   - `month_tz` 확인: 그 방 폴더 `messages` 안의 달 폴더 하나를 열어, 달 첫날 0~9시(한국) 메시지 파일이 그 달 폴더에 있으면 `kst`, 지난 달 폴더에 있으면 `utc`.
   - 시험 구간은 수집기가 생기기 **전**의 한 해를 고른다.

## 1. 세기만(아무것도 쓰지 않음)

1. 명령 창에서 작업 폴더로 간다: `cd 문서\tg-backfill`
2. `python tg_backfill.py --config backfill.local.json --measure` 입력
3. 처음이면 텔레그램 로그인을 묻는다: 전화번호 → 텔레그램 앱으로 온 숫자 → (있으면) 2단계 비밀번호. 이것은 **새 기기 로그인**이라 텔레그램 앱에 알림이 온다(정상). 수집기가 쓰는 세션 파일은 쓰지 않는다.
4. 끝나면 `방 1 끝: 메시지 N개 · 문서 N개 · 문서 용량 NB · N초 · 기다림 N번`이 나온다.

## 2. 실제 저장

1. 수집기가 돌지 않는 시간(밤 0~7시 또는 수집기를 잠시 멈춘 때)에 한다.
2. `python tg_backfill.py --config backfill.local.json` 입력
3. 중간에 멈춰도(창 닫힘·컴퓨터 꺼짐) 같은 명령을 다시 입력하면 이어서 한다. 이미 있는 파일은 건너뛴다.
4. 상태만 보기: `python tg_backfill.py --config backfill.local.json --status` → `{"구간": 1, "끝남": 1}`
5. 끝나면 Drive 동기화가 끝날 때까지 기다린다(동기화 아이콘이 멈출 때까지). **동기화에 걸린 시간도 적는다.**

## 3. 기록할 숫자(측정 파일 `tg_backfill_report.local.json`에서 옮겨 적기)

이슈 #4524에 아래 표만 붙인다(방 이름·번호 없이).

| 칸 | 세기만 | 실제 저장 |
| --- | --- | --- |
| 구간(해) | | |
| 걸린 시간 `seconds` | | |
| 메시지 수 `messages_seen` | | |
| 새로 쓴 메시지 `messages_written` / 이미 있음 `skipped_existing` | — | |
| 문서 수 `docs` / 받은 문서 `docs_downloaded` / 너무 큼 `docs_too_big` | | |
| 문서 용량 `doc_bytes` | (예상) | (실제) |
| 메시지 기록 용량 `json_bytes` | — | |
| 받지 않은 사진·영상·음성 `media_skipped` | | |
| 전달 메시지 `forwarded` / 내가 보낸 것 `own` | | |
| FLOOD_WAIT 횟수 `flood_waits` / 기다린 초 `flood_wait_seconds` | | |
| Drive 동기화 걸린 시간(손으로 잼) | — | |

## 4. 시험 뒤 확인(CC)

1. Web2 텔레그램 소식·할 일 후보에 그 해 날짜 줄이 **새로 생기지 않았는지**(개수만): 서버 로그 `telegram_backfill_dropped`가 있으면 뺀 것이 정상 동작.
2. 수집함 보관에 넣으려면 앱 스크립트 `tgArchive_installBackfillTrigger`를 다시 켠다(새 옛 달 폴더를 읽음). 하루 URL 호출 몫(`TG_ARCHIVE_FETCH_BUDGET`, 기본 3,000) 때문에 느리다 — 계획 문서 2.3절.
3. 숫자로 계획 문서 2.2~2.4 표를 고쳐 전체 일정을 정한다(③).

## 되돌리기

- 백필이 만든 파일은 모두 `"backfill": true` 칸이 있고, 시험 구간 달 폴더에만 생긴다. 지울 필요가 있으면 사용자가 Drive에서 그 달 폴더의 새 파일을 휴지통으로 옮긴다(스크립트는 지우지 않는다).
- 서버 쪽 되돌리기: Edge `collector-feed`를 배포 전 판(배포 기록의 이전 소스 SHA)으로 다시 배포, 앱 스크립트는 이전 판으로 붙여 넣기.
