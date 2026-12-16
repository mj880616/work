# TG-수집함찾기 ② L1: 요청 전 허용 목록에 텔레그램 찾기 도구 2개 더하기 (SQL Editor 전용)

📱 폰 경로 C — 승인형 DB workflow로는 돌릴 수 없다(아래 "왜 workflow가 아닌가").

## 일상어 3줄
- 무엇이 바뀌나: Claude 연결(위임 열쇠)이 부를 수 있는 서버 도구 목록에 '텔레그램 수집함 찾기'·'한 건 읽기' 둘을 더합니다. 텔레그램 표를 직접 읽는 길은 여전히 막혀 있고, 운영자 기능 허용 표('telegram')를 통과한 작업공간에서만 서버 함수가 답합니다.
- 잘못되면: 요청 전 함수가 오류를 내면 Web2·읽생기의 서버 요청 전체가 멈춥니다. 적용 직후 두 화면을 한 번씩 엽니다.
- 되돌리는 법: 짝 `mcp-claude-tg-guard.rollback.sql`(목록을 앞 판 20개로)을 SQL Editor 새 창에서 실행합니다. 화면이 멈춘 급한 때는 `mcp-claude-read-guard.rollback.sql` 1단계(요청 전 설정 해제)를 먼저 실행합니다.

## 짝 파일 (모두 `docs/ops/`)
| 파일 | 하는 일 |
| --- | --- |
| `mcp-claude-tg-guard.precheck.sql` | 사전 확인(SELECT만). 모든 `ok_*`가 true여야 진행 |
| `mcp-claude-tg-guard.apply.sql` | 적용(`begin;`…`commit;`). 앞 판 모양이 아니면 스스로 멈춤 |
| `mcp-claude-tg-guard.postcheck.sql` | 사후 확인(SELECT만). 모든 `ok_*`가 true면 끝 |
| `mcp-claude-tg-guard.rollback.sql` | 되돌리기(앞 판 20개 목록) |
| 이 파일 | 순서·이유 |

snapshot은 따로 두지 않는다: 바뀌는 것은 함수 본문 하나이고, 앞 판 본문 전체가 rollback 파일에 들어 있다(카탈로그만, 자료 없음).

## 순서 (CC, SQL Editor 새 창 +)
1. precheck 실행 → 모든 `ok_*` true 확인(`ok_old_list`가 false면 이미 넓혔거나 다른 판 → 멈춤, 그때는 postcheck만 돌려 끝났는지 본다).
2. apply 붙여 넣기 → 첫 줄 `begin;`·마지막 줄 `commit;`·대상 프로젝트 확인 → 실행 → Success.
3. postcheck 실행 → 모든 `ok_*` true.
4. Web2 첫 화면·읽생기 첫 화면을 한 번씩 연다(서버 요청이 되는지).
5. Claude 연결에서 텔레그램 찾기 한 번(설정 '텔레그램 수집함' 스위치가 켜진 작업공간) → 결과 또는 '없음'이 오면 끝. `NOT_ALLOWED`면 2단계가 적용되지 않은 것.

`supabase_migrations.schema_migrations` 기록은 넣지 않는다(앞 판 `mcp-claude-*-guard`들과 같은 운영 설정 파일, migration 아님).

## 왜 승인형 DB workflow가 아닌가
요청 전 함수 `public.app_mcp_pre_request()`는 PostgREST가 **모든** 요청마다 그 요청의 역할(anon 포함)로 부른다. 그래서 anon 실행권이 있어야 하고, 빠지면 Web2·읽생기의 비로그인 요청까지 전부 오류가 난다.
workflow 확장 규칙은 교체 함수에 "PUBLIC·anon 실행권 회수"를 요구하고(`function-revoke-missing`·`function-grant-order`) anon에 실행권을 다시 주는 것을 거절한다(`grant-anon-public`). 또 `notify`도 차단 명령이다. 규칙을 이 함수만 위해 넓히는 것은 보호 장치를 낮추는 일이라 하지 않는다.
시험 `tests/security/mcp-claude-tg-guard-sql.test.mjs`가 이 이유(같은 본문을 migration 모양으로 바꾸면 workflow가 거절함)를 지킨다 — 규칙이 바뀌어 통과하게 되면 시험이 알려 준다.

## 권한·보안
- 넓히는 것은 RPC 이름 2개(`app_mcp_tg_search`·`app_mcp_tg_get`)뿐. 두 함수는 `20261201153000_tg_archive`에서 만든 것으로, 안에서 위임 열쇠 문지기(`private.app_mcp_gate`)와 운영자 기능 허용 표(`private.app_workspace_has_feature(…,'telegram')`)를 본다.
- 텔레그램 표(`app_tg_archive_*`)·도우미 함수는 목록에 없다(시험으로 지킴).
- 허용 표(`app_operator_features`)에 행을 더하지 않는다: 'telegram' 기능은 이미 운영자 작업공간에만 있다(작업공간 id·메일은 이 파일들에 없음).
- 함수의 INVOKER·`search_path=''`·실행권(anon·authenticated·service_role)은 그대로(postcheck가 확인).
