# AI 연결

모든 AI 작업은 `AIProvider.run(task)`를 거쳐 **스키마 검증된 JSON**으로 돌아와요. 스키마는 `packages/core/src/schemas.ts` 하나를 모든 제공자가 같이 써요.

## 제공자 4종

| id | 화면 이름 | 쓰는 곳 | 방식 | 웹 조사 |
|---|---|---|---|---|
| `claude-subscription` | 내 Claude 구독 | 개인 PC, 데스크톱 앱 | 로그인된 `claude -p --json-schema` 비대화 실행 | WebSearch, WebFetch |
| `chatgpt-subscription` | 내 ChatGPT 구독 | 개인 PC, 데스크톱 앱 | 로그인된 `codex exec --output-schema` 비대화 실행 | `--search` |
| `anthropic-api` | 커리어센터 AI | 웹, 모바일 배포 | `@anthropic-ai/sdk` 구조화 출력, 조사 때 `web_search` 2단계 | 서버 도구 |
| `demo` | 체험 | 로그인 없이 둘러보기 | 아래 참고 | 없음 |

- 앱은 비밀번호나 토큰을 받지 않아요. 구독 로그인은 각 CLI의 공식 로그인 화면에서 직접 해요.
- CLI는 빈 임시 폴더에서 실행해 사용자 프로젝트 설정을 읽지 않아요.
- 연결된 AI가 있으면 앱이 대신 골라요(`autoPickProvider`). 처음 쓰는 사람이 체험에 머물지 않게 하기 위해서예요.
- **약관 주의**: 개인 구독을 제3자 앱에서 쓰는 건 개인 용도로 한정될 수 있어요. 정식 배포는 커리어센터 AI(서버 키 + 앱 내 결제)를 기본으로, 내 구독은 데스크톱 고급 옵션으로 둘 계획이에요.

## 체험 모드

`apps/server/src/trial.ts`

1. 서버에 커리어센터 AI(`ANTHROPIC_API_KEY`)가 있으면, 기기마다 한 달에 `TRIAL_LIMIT`(기본 10)번까지 실제 AI로 처리해요.
2. 횟수는 **큰 일 단위**로만 세요 (`countsAsUse`): `/api/research`, `/api/roadmap`, `/api/questions`, `/api/quest-card`, `/api/reverse-questions`, `/api/answer-version`, `/api/doc-followups`, `/api/debate/setup`, 그리고 새로 시작하는 `/api/discovery`.
   이미 시작한 일에 딸린 호출(답변 평가, 결과 정리, 대화 이어 가기)은 세지 않고, 이번 달에 한 번이라도 썼으면 AI로 처리해요.
   기기 id(`x-cc-device`)가 없으면 체험 AI를 쓰지 않아요.
3. 다 쓰거나 서버 키가 없으면 미리 정해 둔 예시로 보여 줘요. 말하기 지표는 그래도 실제로 재요.
4. 서버에는 기기 id와 이번 달 쓴 횟수만 저장해요 (`CC_DATA_HOME/trial/usage.json`).

주고받는 헤더

| 헤더 | 방향 | 내용 |
|---|---|---|
| `x-cc-device` | 요청 | 기기 id |
| `x-cc-trial` | 응답 | `{ engine: 'ai' \| 'sample', inApp, limit, used, left }` |

`GET /api/trial`로 남은 횟수를 물을 수 있고, `GET /api/providers`의 체험 설명도 남은 횟수에 맞춰 바뀌어요.

## 새 AI 작업 추가하기
1. `packages/core/src/schemas.ts`에 응답 스키마 추가
2. `apps/server/src/prompts.ts`에 프롬프트 추가
3. `apps/server/src/index.ts`에 `route(...)`로 등록. 체험 횟수를 셀 일이면 `countsAsUse`에 경로 추가
4. 체험 예시는 `providers/demo.ts`에 추가
5. `apps/web/src/lib/ai.ts`에서 호출
