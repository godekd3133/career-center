# AI 연결

모든 AI 작업은 `AIProvider.run(task)`를 거쳐 **스키마 검증된 JSON**으로 돌아와요. 스키마는 `packages/core/src/schemas.ts` 하나를 모든 제공자가 같이 써요.

## 제공자

| id | 화면 이름 | 쓰는 곳 | 방식 | 웹 조사 |
|---|---|---|---|---|
| `claude-subscription` | 내 Claude 구독 | 개인 PC, 데스크톱 앱 | 로그인된 `claude -p --json-schema` 비대화 실행 | WebSearch, WebFetch |
| `chatgpt-subscription` | 내 ChatGPT 구독 | 개인 PC, 데스크톱 앱 | 로그인된 `codex exec --output-schema` 비대화 실행 | `--search` |
| `anthropic-api` | 커리어센터 AI | 웹, 모바일 배포 | `@anthropic-ai/sdk` 구조화 출력, 조사 때 `web_search` 2단계 | 서버 도구 |
| `demo` | 체험 | AI를 고르기 전 상태 | AI를 부르지 않음 (아래 참고) | 없음 |

- 앱은 비밀번호나 토큰을 받지 않아요. 구독 로그인은 각 CLI의 공식 로그인 화면에서 직접 해요.
- CLI는 빈 임시 폴더에서 실행해 사용자 프로젝트 설정을 읽지 않아요.
- 연결된 AI가 있으면 앱이 대신 골라요(`autoPickProvider`). 처음 쓰는 사람이 체험에 머물지 않게 하기 위해서예요.
- **약관 주의**: 개인 구독을 제3자 앱에서 쓰는 건 개인 용도로 한정될 수 있어요. 정식 배포는 커리어센터 AI(서버 키 + 앱 내 결제)를 기본으로, 내 구독은 데스크톱 고급 옵션으로 둘 계획이에요.

## 체험 모드

체험(`demo`)은 AI 제공자가 아니라 **AI를 아직 고르지 않은 상태**예요. AI 없이 둘러보기만 해요.

1. 웹은 `provider`가 `demo`면 서버에 묻지 않고 "AI 구독을 먼저 골라 주세요"로 멈춰요 (`apps/web/src/lib/api.ts`의 `post`). 서버도 `demo` 요청은 403으로 받지 않아요.
2. AI 없이 되는 것: 공고 보기와 추천, 공고로 목표 만들기, 말하기 훈련과 말하기 지표, 인성과 적성검사, 햄스터 꾸미기.
3. AI가 있어야 되는 것: 대화로 경험 찾기, 회사 알아보기와 나와 비교하기, 모의면접, 면접 정리.
4. 화면에서는 `DemoNote`가 커리어센터 구독을 시작하거나 쓰고 있는 AI를 고르면 무엇을 할 수 있는지 알리고 구독 화면(`#/me/plan`)으로 이끌어요. 시작 흐름 마지막 화면에도 나와요.
5. 체험 횟수나 기기별 사용량은 세지 않아요. 서버에도 남기지 않아요.

## 새 AI 작업 추가하기
1. `packages/core/src/schemas.ts`에 응답 스키마 추가
2. `apps/server/src/prompts.ts`에 프롬프트 추가
3. `apps/server/src/index.ts`에 `route(...)`로 등록
4. 체험 모드에서 그 화면이 어떻게 보일지 정하기 (AI 없이 할 수 있는 일을 먼저 보여 주고, 필요하면 `DemoNote`)
5. `apps/web/src/lib/ai.ts`에서 호출
