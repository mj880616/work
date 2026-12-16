# 음식 영양 참고 표 크게 한 번 넣기 — 넣는 길 설계 (FOODREF, 요청 #4424 5번)

- 상태: **설계·제안만**(코드·workflow·DB 변경 없음). 사용자 결정 뒤 구현 PR을 따로 줄 세운다.
- 바탕: `docs/design/repeat-tracks.md` 12절(식사 숫자 계산)·8절 17번 결정(영양 자료표는 DB 참고 표, 공개 저장소에 원본을 두지 않음), `docs/ops-db-workflow.md`(승인형 DB workflow).
- 요청 요약(일상어): 음식 목록을 공개 영양 자료에서 크게 한 번 받아 넣어 두기.

## 0. 한눈에

1. 빈 표 만들기 migration `20261212160000_food_ref`는 **지금 main 그대로 workflow가 받는다**(새 번호로 다시 만들 필요 없음, 1절).
2. 자료 출처는 식약처 식품영양성분 DB(공공데이터포털)이고, 확인된 이용허락은 **'이용허락범위 제한 없음'**(2절). 단 음식 표준데이터 쪽 페이지에서는 문구를 직접 확인하지 못했다.
3. 지금 workflow로 수만 줄을 넣는 길은 **없다**: migration 파일 한 개 256 KiB 상한(약 2천 줄)·공개 저장소에 자료가 남음(17번 결정과 충돌)(3절).
4. 추천: workflow에 **'참고 자료 넣기' 모드 하나**를 더한다 — 저장소에는 자료 대신 *내려받기 주소 + SHA-256 + 줄 수 범위*만 두고, 승인 뒤 실행이 그 파일을 받아 해시가 맞을 때만 `app_food_ref` 한 표에 고정 SQL 틀로 넣는다(4절). 권한·정책·표 모양은 바꾸지 않는다.
5. 이 작업 세션(클라우드)에서는 공개 사이트 내려받기가 막혀 있다(5절). 사용자 할 일은 PR 댓글에 한 단계씩 적었다.

## 1. 빈 표 migration은 지금 main 그대로 받는가 [사실]

- 저장소 `scripts/ops/db-migration-plan.mjs`의 `prepareMigration`을 최신 main(aad5993)에서 그대로 돌려 봄: `dry-run`·`apply` 모두 **통과**(확장 규칙, 흐름 `full`, 새 표 `app_food_ref`, 기존 표 대상 0개).
- 번호 순서: plan·run(`scripts/ops/db-migration-run.mjs`)은 **같은 version 기록이 이미 있는지**만 본다(있으면 멈춤). 뒤 번호 migration이 먼저 적용돼 있어도 앞 번호를 거절하는 검사는 없다. 그래서 새 번호로 다시 만드는 PR은 필요 없다.
- 뒤에 들어간 migration 중 `app_food_ref`를 언급하는 것은 없다(겹침 없음).
- 운영에 표가 있는지는 CC가 dry-run으로 본다(precheck가 표가 없어야 통과, 있으면 `FOOD_REF_PREREQUISITE_CHANGED`로 멈춤).
- 이 세션에서 `tests/auth-handoff/food-ref-db.test.mjs`는 시험 도구 패키지(`embedded-postgres`)가 설치되지 않아 돌리지 못했다(네트워크 꺼짐, 코드 문제 아님). CI에서 돈다.

## 2. 자료 출처와 이용허락 [사실, 2026-12-14 웹 확인]

| 자료 | 제공 | 이용허락(페이지 문구) | 형식 | 수정일(페이지) |
| --- | --- | --- | --- | --- |
| 식품의약품안전처_식품영양성분DB정보(오픈 API, data.go.kr 15127578) | 식약처 | **이용허락범위 제한 없음**, 무료 | JSON+XML, 개발 자동승인·운영 심의승인 | 2026-09-16 |
| 식품의약품안전처_식품영양성분DB 통합 자료집(파일, 15047698) | 식약처 | **이용허락범위 제한 없음** | XLSX, 기관 사이트에서 내려받기 | 2025-08-25 |
| 전국통합식품영양성분정보(음식) 표준데이터(15100070) | 식약처 | 페이지에 '이용허락범위 안내' 링크만 보이고 **문구를 직접 확인 못 함** | XLS·XML·JSON·RDF·CSV | 2026-12-01, 갱신 수시 |

- 칸: 식품코드·식품명·영양성분 함량 기준량·에너지(kcal)·탄수화물·단백질·지방·1회 섭취 참고량·식품중량 등 → 표 `app_food_ref`(code·name·base_g·serving_g·kcal·carb_g·protein_g·fat_g)에 그대로 대응.
- 판단: 같은 기관의 같은 DB가 '제한 없음'으로 공개돼 있으므로 **넣어 쓰는 데 걸리는 것은 없다**고 본다[추정]. 음식 표준데이터를 쓸 때는 구현 PR에서 그 페이지 문구를 다시 확인해 manifest에 적는다. 공개 저장소에 자료 원본을 두지 않는다는 17번 결정은 그대로 따른다(아래 3절).
- 출처: [식품영양성분DB정보](https://www.data.go.kr/data/15127578/openapi.do) · [식품영양성분DB 통합 자료집](https://www.data.go.kr/data/15047698/fileData.do) · [음식 표준데이터](https://www.data.go.kr/data/15100070/standard.do) · [식약처 소개](https://www.mfds.go.kr/brd/m_580/view.do?seq=69)

## 3. 지금 workflow로 넣을 수 있는가 [사실]

| 길 | 되나 | 걸림 |
| --- | --- | --- |
| 자료 넣기 migration(`insert into public.app_food_ref …`, 짝 파일 5개) | 문법상 확장 규칙이 받음(INSERT는 허용) | ① migration 파일 상한 **256 KiB**(`safeFile`) → 한 줄 약 110바이트로 **약 2천 줄**, 수만 줄이면 migration 10~30개·짝 파일 50~150개 ② 자료가 공개 저장소에 남음(17번 결정과 충돌) ③ 분기마다 갱신 때 또 그만큼 |
| 사용자 드라이브 파일을 workflow가 읽기 | 안 됨 | workflow에 드라이브 열쇠가 없음 → 새 비밀값 필요(금지 범위) |
| workflow 입력 칸에 자료 붙여 넣기 | 안 됨 | 입력 크기 한도, 임의 SQL 입력은 설계상 없음 |
| 새 Edge 함수로 넣기 | 권하지 않음 | 쓰기 권한 있는 새 길이 앱 쪽에 생김(보호 장치를 넓힘) |

→ **지금 workflow로는 안 된다.** 지시대로 workflow 바꾸기 설계까지만 하고 멈춘다.

## 4. 추천 — workflow '참고 자료 넣기' 모드 (설계만)

### 4-1. 저장소에 두는 것(자료 없음)

- `supabase/ref-data/food-ref.manifest.json` 한 개: 출처 이름·이용허락 문구·확인한 날, **내려받기 주소**(허용 호스트 `www.data.go.kr`·`various.foodsafetykorea.go.kr`만), **SHA-256**, 파일 형식, 칸 이름 대응(원본 칸 → code·name·base_g·serving_g·kcal·carb_g·protein_g·fat_g), 기대 줄 수 범위(예: `8000~60000`), source 값(`mfds`).
- 넣는 스크립트 `scripts/ops/food-ref-load.mjs`: 파일 해석·줄 검사·SQL 만들기. SQL 틀은 고정이고 바뀌는 것은 자료 값뿐.

### 4-2. 흐름(같은 `db-migration-apply.yml`, 새 mode `ref-load`, version 칸 대신 manifest 고정)

1. plan(비밀값 없음): manifest 모양·허용 호스트 검사 → 파일 받기 → **SHA-256 비교, 다르면 멈춤** → 줄마다 표 제약과 같은 검사(코드 `^[A-Za-z0-9_-]{1,30}$`, 이름 1~40자·제어 문자 없음, kcal 0~1000, 탄단지 0~1000, 기준량 0~1000, 1인분 0~3000). 어긋난 줄은 **빼고 센다**(고치거나 자르지 않음) → 줄 수가 기대 범위 밖이면 멈춤 → summary에는 **개수·해시만**(받은 줄·뺀 줄·이유별 수).
2. `production-edge` 승인(지금과 같은 한 번).
3. run: 다시 받아 같은 해시인지 확인(plan과 run 사이 파일 바뀜 막기, 자료를 artifact로 넘기지 않음) → 사전 확인(읽기 전용): 표 있음·RLS 켜짐·정책 1개(로그인 읽기만)·anon·service_role 권한 없음·authenticated는 select만 — 빈 표 migration의 사후 확인과 같은 조건.
4. 시험 적용: 첫 묶음을 `begin … rollback`으로 한 번(제약 위반·시간 확인).
5. 적용: 2천 줄씩 묶어 묶음마다 `begin; insert into public.app_food_ref (code,name,base_g,serving_g,kcal,carb_g,protein_g,fat_g,source,updated_at) select … from jsonb_to_recordset($자료$…$자료$::jsonb) … on conflict (code) do update set … ; commit;` — 같은 코드는 새 값으로 덮어 쓰므로 **중간에 멈춰도 다시 돌리면 같은 결과**(멱등). 지우기는 하지 않는다(자료에서 빠진 음식은 남음, 지난 식사 기록은 숫자를 복사해 두어 영향 없음).
6. 사후 확인(읽기 전용): 줄 수 = plan이 센 수 이상, 3단계 권한 조건 그대로.
7. summary: 넣은·고친 줄 수, 해시, 되돌리기 안내.

### 4-3. 지키는 것

- 대상 표는 **`public.app_food_ref` 하나로 고정**(스크립트 상수, 입력으로 못 바꿈). DDL·GRANT·정책·함수 없음 → 권한을 넓히는 변경 없음. 새 비밀값·새 environment 없음.
- 자료 값은 `jsonb_to_recordset`의 JSON 글자 하나로만 들어가고, 달러 따옴표 꼬리표는 실행마다 자료 안에 없는 것을 고른다(값이 SQL로 새어 나가지 않음). 자료 원문·SQL은 로그·summary·artifact에 남기지 않는다.
- 되돌리기: `docs/food-ref-load.rollback.sql`(SQL Editor 전용) = `delete from public.app_food_ref where source = 'mfds';` — 표는 남고 빈 표로 돌아간다. 자동 실행 없음.
- 시험(구현 PR): 해시 다름·허용 밖 호스트·줄 수 범위 밖·제약 위반 줄 빼기·대상 표 바꾸기 시도·달러 꼬리표 충돌·묶음 멱등을 `tests/security/food-ref-load.test.mjs`로.

### 4-4. 막힐 수 있는 점

- 공공데이터포털 파일 내려받기 주소가 로그인·세션을 요구하거나 매번 바뀌면 고정 주소+해시가 안 된다. 그때는 오픈 API(인증키 필요 → **새 비밀값이라 사용자 결정**) 또는 아래 4-5.
- 받는 파일이 갱신(수시)되면 해시가 바뀌어 멈춘다 — 의도된 동작. 갱신은 manifest 해시를 고치는 PR로.

### 4-5. 대체 — 사용자 파일 + 대시보드 CSV 가져오기

- 사용자가 PC에서 파일을 받아 CC 방에 올림 → CC가 표 칸 모양의 깨끗한 CSV로 바꿔 돌려 줌 → 사용자가 Supabase 대시보드 Table Editor에서 `app_food_ref`에 CSV 가져오기.
- 장점: workflow 변경 없음. 단점: 사용자 손이 많고(PC 필요), 시험 적용·사전 확인 같은 보호 단계가 없다. **추천하지 않음**(한 번 쓰고 끝낼 때만).

### 4-6. 넣을 범위(추천)

- **음식 + 원재료성**만 먼저(사진 AI가 고르는 이름은 '김치찌개' 같은 음식 이름). 가공식품은 상표 이름·줄 수가 매우 많아 찾기 결과만 어지럽힌다 → 원하면 다음 단계.

## 5. 이 세션의 내려받기 [사실]

- 클라우드 작업 세션에서 `www.data.go.kr`·`various.foodsafetykorea.go.kr` 연결은 네트워크 허용 목록에 막혀(HTTP 403) 받지 못했다. 그래서 해시·줄 수·칸 이름 실제 값은 아직 없다 — 구현 PR 때 GitHub Actions(또는 사용자가 받은 파일)로 잰다.

## 6. 넣은 뒤 — 앱·AI가 이 표를 쓰는지 [사실]

- 앱 '음식 찾기': `app/repeat-data.js` `searchFood` → `/rest/v1/app_food_ref?name=ilike.*낱말*&order=name.asc&limit=8`(로그인 열쇠). 표가 없으면 빈 목록.
- 서버 AI: `supabase/functions/ai-assist/handler.ts`의 `meal_photo` → `meal-photo.ts` `refQuery` = `name=in.("이름",…)`(**이름이 정확히 같을 때만**) → 사용자 로그인 열쇠로 읽음(`rest`, service_role 아님 — 표가 service_role 권한을 주지 않으므로 맞는 길). 찾으면 표 값 × 양, 없으면 AI 추정.
- 둘 다 코드 변경 없이 자료가 들어가면 바로 쓴다.

### 6-1. 수만 줄에서 찾기 속도 [추정]

- 앱 찾기는 `*낱말*`(가운데 포함)이라 지금 `name` btree 색인을 못 쓰고 표 전체를 훑는다. 음식+원재료성 수만 줄·이름 40자 이하면 한 번에 수~수십 ms 수준이라 **확장(pg_trgm) 없이 그대로 충분**하다고 본다. 가공식품까지 수십만 줄이 되면 느려질 수 있다.
- 그때의 확장 없는 방법: ① 앞글자 찾기(`ilike.낱말*`)를 먼저 하고 모자라면 포함 찾기, ② `create index … (name text_pattern_ops)` 색인 하나(확장 없음, 승인형 migration). 지금은 하지 않는다.
- 서버 AI의 `in.(…)`는 이미 btree 색인을 쓴다.

### 6-2. 넣은 뒤 남는 문제(범위 밖, 보고만)

- 서버 AI는 이름이 **정확히 같아야** 표 값을 쓴다. 식약처 음식 이름은 '찌개_김치찌개'·'김치찌개(돼지고기)' 같은 모양일 수 있어[추정] 실제 맞는 비율이 낮을 수 있다 → 자료가 들어간 뒤 `meal_photo_done`의 `matched` 수로 재고, 낮으면 AI에 표 이름 후보를 주는 등 별도 작업으로.
- 이름 40자 제약을 넘는 줄은 4-2에서 빼고 센다(몇 줄인지 plan summary로 본다).

## 7. 사용자 결정 질문

| 번호 | 질문 | 후보 | 추천(★) |
| --- | --- | --- | --- |
| 1 | 넣는 길 | 가. workflow '참고 자료 넣기' 모드(4-2) / 나. 사용자 파일 + 대시보드 가져오기(4-5) / 다. 17번 결정을 바꿔 자료 넣기 migration 여러 개(공개 저장소에 자료가 남음) | **가** |
| 2 | 넣을 범위 | 가. 음식+원재료성 / 나. 가공식품까지 전부 | **가** |
| 3 | 내려받기 주소가 고정되지 않을 때 | 가. 오픈 API 인증키를 `production-edge`에 새 비밀값으로(사용자 설정) / 나. 4-5 대체 길 | 그때 다시 묻기 |

## 8. 순서(결정 뒤)

1. CC: 빈 표 migration `20261212160000_food_ref` dry-run → apply(이 PR과 무관하게 지금 가능).
2. 구현 PR(OPS): `food-ref-load.mjs`·workflow `ref-load` 모드·시험·manifest(주소·해시는 Actions에서 잰 값).
3. CC: ref-load 실행 → 사후 확인 → 앱 찾기·AI `matched` 수 확인.

## 재발 방지 점검 (docs/design/regression-checklist.md)

| 묶음 | 해당 항목 | 이 기능의 대응 | 지키는 시험(없으면 새로 넣을 시험) |
| --- | --- | --- | --- |
| 1 메뉴·우클릭·꾹 누르기 | 해당 없음(화면 변경 없음) | | |
| 2 고르기·끌기 | 해당 없음 | | |
| 3 뒤로가기·스와이프·탭 | 해당 없음 | | |
| 4 팝업·하단바 겹침 | 해당 없음 | | |
| 5 깜박임·처음 그리기 | 해당 없음 | | |
| 6 글자 크기·버튼·콤팩트·안내문·색 | 해당 없음 | | |
| 7 저장 | 지난 기록 숫자 보존 | 기록 줄은 숫자를 복사해 두고 `ref`에 코드만 → 표 갱신이 지난 기록을 바꾸지 않음 | 기존 HAB-식사음주 시험 |
| 8 휴지통·지우기 | 해당 없음(넣기는 지우지 않음, 되돌리기는 SQL Editor 전용) | | |
| 9 폰 앱·키보드·폴드 | 해당 없음 | | |
| 10 날짜 입력·파일 끌어 놓기 | 해당 없음 | | |
| 11 글자 잘림·꺾임·넘침·스크롤 | 찾기 결과 이름 길이 | 이름 40자 제약 그대로, 넘는 줄은 넣지 않음 | `tests/security/food-ref-load.test.mjs`(새로) |
| 12 화면 말 | 해당 없음 | | |
| 13 확인 공백(실기기 등) | 자료 넣은 뒤 실제 찾기 | CC가 넣은 뒤 앱 찾기·AI `matched` 수 확인 | 수동(넣은 뒤 한 번) |
