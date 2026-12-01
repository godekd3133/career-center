# AI 연결

모든 AI 작업은 `AIProvider.run(task)`를 거쳐 **스키마 검증된 JSON**으로 돌아와요. 응답 스키마는 zod로 쓰고, 대부분 `packages/core/src`(`schemas.ts`와 `retro.ts`, `tailor.ts` 같은 기능별 파일)에 있어요. 어느 제공자로 돌든 같은 스키마로 검사해요.

## 제공자

| id | 화면 이름 | 쓰는 곳 | 방식 | 웹 조사 |
|---|---|---|---|---|
| `anthropic-api` | 커리어센터 AI | 웹, 모바일 배포의 기본 | 서버 키로 OpenRouter, DeepSeek, Claude API 중 하나를 불러요 (아래 참고) | 백엔드마다 달라요 |
| `claude-subscription` | 내 Claude 구독 | 개인 PC, 데스크톱 앱 | 로그인된 `claude -p --json-schema` 비대화 실행 | WebSearch, WebFetch |
| `chatgpt-subscription` | 내 ChatGPT 구독 | 개인 PC, 데스크톱 앱, 테스트 서버 (아래 참고) | 로그인된 `codex exec --output-schema` 비대화 실행 (읽기 전용 샌드박스) | `--search` |
| `demo` | AI 없이 쓰기 | AI를 고르지 않은 상태 | AI를 부르지 않음 (아래 참고) | 없음 |

- 앱은 비밀번호나 토큰을 받지 않아요. 구독 로그인은 각 CLI의 공식 로그인 화면에서 직접 해요.
- CLI는 빈 임시 폴더에서 실행해 사용자 프로젝트 설정을 읽지 않아요.
- 구독 CLI는 로컬 서버에서 써요.
- 꼬리질문, 롤플레이 고객 대사처럼 짧고 빨리 끝나야 하는 일은 `task.fast`로 보내요. Claude 구독은 이때 `--json-schema`와 Claude Code 기본 지시, MCP 서버, 사용자 설정을 싣지 않고 `haiku`로 생각하기를 끈 채 돌려요(`MAX_THINKING_TOKENS=0`). ChatGPT 구독은 `model_reasoning_effort="low"`로 돌려요.
- AI를 아직 고르지 않았으면 앱을 열 때 쓸 수 있는 것을 대신 골라요(`apps/web/src/lib/ai.ts`의 `autoPickProvider`). 커리어센터 AI, 내 Claude 구독 순서이고, ChatGPT 구독은 개발 빌드에서만 후보에 넣어요. 시작 흐름에서는 AI를 묻지 않아요. 나 › AI와 구독(`#/me/plan`)에서 직접 고른 뒤(`providerChosen`)에는 건드리지 않아요.
- **약관 주의**: 개인 구독을 제3자 앱에서 쓰는 건 개인 용도로 한정될 수 있어요. 정식 배포는 커리어센터 AI(서버 키 + 앱 내 결제)를 기본으로, 내 구독은 데스크톱 고급 옵션으로 둘 계획이에요.

## 커리어센터 AI

서버가 키를 보고 하나를 골라요 (`apps/server/src/index.ts`의 `providers`). 화면과 저장값이 바뀌지 않게 제공자 id는 셋 다 `anthropic-api`예요.

| 순서 | 키 | 파일 (`apps/server/src/providers/`) | 기본 모델 | 답 받는 법 | 회사 알아보기 웹 검색 |
|---|---|---|---|---|---|
| 1 | `OPENROUTER_API_KEY` | `openrouter-api.ts` | `deepseek/deepseek-v4.1-flash` | JSON 스키마(`response_format`)로 받고 zod로 다시 검사 | OpenRouter 웹 검색 |
| 2 | `DEEPSEEK_API_KEY` | `deepseek-api.ts` | `deepseek-flash` | JSON 모드로 받고 zod로 검사 | DeepSeek Search API |
| 3 | `ANTHROPIC_API_KEY` | `anthropic-api.ts` | `claude-opus-5-5` | `@anthropic-ai/sdk` 구조화 출력 | `web_search`로 모은 메모를 다음 단계에서 정리 |

- OpenRouter와 DeepSeek는 답이 스키마에 맞지 않으면 틀린 곳을 알려 주고 한 번 더 물어요.
- OpenRouter는 `OPENROUTER_HOSTS`(기본 together, fireworks, nebius, crusoe, coreweave) 순서로 먼저 쓰고 막히면 다른 호스트로 넘어가요. 이력서와 면접 답이 중국 서버로 가지 않게 `OPENROUTER_BLOCKED_HOSTS`(기본 deepseek, baidu, alibaba, siliconflow, streamlake)는 쓰지 않고, 데이터를 모으는 호스트와 fp4처럼 크게 줄여 돌리는 호스트도 빼요.
- OpenRouter 회사 알아보기는 프롬프트 전체 대신 짧은 검색어 둘(`<회사> 공식 채용 홈페이지 인재상 핵심가치`, `<회사> <직무> 면접 후기 질문`)로 따로 찾아요. 엔진은 `OPENROUTER_SEARCH_ENGINES`(기본 exa, perplexity, parallel) 순서이고, 출처를 하나도 못 찾으면 다음 엔진으로 한 번 더 찾아요(검색어 하나에 엔진 2개까지). 엔진과 검색어 방식을 견줘 본 실험은 `apps/server/scripts/search-trial.ts`예요.
- DeepSeek 회사 알아보기는 빠른 모델로 검색어를 4개까지 만들어 찾고, 제목과 요약, 출처 주소를 메모로 붙여요.
- OpenRouter와 DeepSeek는 검색이 안 되면 메모 없이 그대로 정리해요.
- 빠른 일에는 `OPENROUTER_FAST_MODEL`(기본은 `OPENROUTER_MODEL`과 같고 생각하기를 꺼요), `DEEPSEEK_FAST_MODEL`(기본 `deepseek-flash`, 생각하기 끔), `CLAUDE_FAST_MODEL`(기본 `claude-haiku-5-5`, effort `low`)을 써요. DeepSeek는 그림이 있으면 `DEEPSEEK_VISION_MODEL`(기본 `deepseek-flash`)로 읽어요.
- 같은 예시로 제공자끼리 견주려면 `apps/server`에서 `npx tsx scripts/compare-ai.ts anthropic-api`(또는 `claude-subscription`, `chatgpt-subscription`)을 돌려요. 실제 AI를 불러서 비용이 들어요.
- 음성 키가 없어도 `OPENROUTER_API_KEY`가 있으면 질문 읽어 주기를 OpenRouter로 해요. 자세한 건 [음성과 말하기 분석](음성과-말하기-분석.md)에 있어요.

## 무료 몫과 구독 한도

커리어센터 AI는 서버 키로 돌아서 기기마다 한 주에 쓴 양을 세요 (`apps/server/src/plan.ts`). 화면은 나 › AI와 구독(`#/me/plan`)이에요.

1. 기기는 서버가 서명한 이용권으로 구분해요. 웹은 이용권이 없으면 `POST /api/plan/pass`로 받아 `localStorage`의 `cc.pass.v1`에 두고, 커리어센터 AI 요청마다 `x-cc-pass` 헤더로 보내요.
2. 서버는 `route(...)`에서 `admit`으로 받을지 정해요. 이용권이 없거나 한도가 0이면 403 `need-plan`, 이번 주 몫을 다 썼으면 402 `tired`로 돌려주고, 웹은 이때 `TiredSheet`를 띄워요. 로컬 서버에서도 똑같이 검사해요.
3. 쓴 양은 모델 가격표(`PRICES`)로 바꿔 세요. OpenRouter는 응답에 실제 청구 값이 오면 그 값을 더하고, 웹 검색 값도 함께 들어가요. 안에서 쓰는 단위 "토큰"은 $4 / 100만이고, 화면에는 토큰 대신 "모의면접 약 N번"으로 보여 줘요. 모의면접 한 번 값은 `INTERVIEW_USAGE`(입력 12.6만, 출력 4만)를 지금 모델 가격으로 셈한 값이에요.
4. 한 주는 한국 시간 월요일 0시에 시작하고, 그때 쓴 양이 0으로 돌아가요.
5. 이미 시작한 모의면접과 대화는 몫을 다 써도 모의면접 1.5번 값까지 넘겨 끝까지 마쳐요. 어떤 요청이 이어 하기인지는 `index.ts`의 `CONTINUES`에 적어요 (답변 평가, 꼬리질문, 마무리 정리, 두 번째 말부터의 경험 찾기, 토론, PT, 롤플레이 등). 넘긴 양도 쓴 양에 들어가요.

| 플랜 | 한 달 값 | 한 주 한도 |
|---|---|---|
| 구독 안 함 | 0원 | 이용권을 받은 주 $0.8, 그 뒤 매주 $0.2 |
| 라이트 | 4,900원 | $1 |
| 플러스 | 19,800원 | $3.2 |
| 프로 | 49,800원 | $10 |

- 이용권은 누구나 새로 받을 수 있어서, 구독하지 않은 기기 전체가 한 주에 쓰는 양도 $20까지로 막아요. 이 중 95%를 쓰면 새로 시작하는 일은 받지 않고 이어 하는 대화만 받아요.
- 구독은 30일이에요. 같은 플랜을 다시 사면 한 달이 늘고, 다른 플랜으로 바꾸면 바로 바뀌어 그날부터 30일이에요. 해지(`POST /api/plan/cancel`)해도 만료일까지 쓰고, 만료 전이면 결제 없이 다시 켜요(`POST /api/plan/resume`).
- 주간 한도 리셋권은 990원이고 구독 중에만 사고(`POST /api/plan/buy`) 써요(`POST /api/plan/reset`). 쓰면 이번 주 쓴 양이 0으로 돌아가요.
- 결제는 아직 테스트 결제(`store: 'test'`)만 받아요(`POST /api/plan/buy`). 로컬 서버에서는 열려 있고 공개 서버에서는 `CC_TEST_PURCHASE=1`일 때만 열려요. 인앱결제(StoreKit, Google Play)는 `apps/web/src/lib/payments.ts` 자리에 붙일 거예요.
- 서버는 `CC_DATA_HOME/plan/passes.json`(`CC_DATA_HOME`이 없으면 서버를 띄운 폴더의 `.cache`)에 이용권 id, 플랜과 만료일, 해지 여부, 이번 주 쓴 양, 남은 리셋권, 처리한 영수증, 구독하지 않은 기기 전체의 이번 주 사용량을 저장해요.
- 화면에서는 위쪽 바 햄스터 힘 칩(`EnergyChip`, 구독 중일 때만), AI와 구독 화면의 게이지(`EnergyGauge`), 시작 흐름 끝의 무료 몫 안내(`FreeTrialNote`)가 남은 몫을 보여 줘요. 면접이 오늘이나 내일인데 남은 몫이 모의면접 2번보다 적으면 오늘 화면에서 미리 알려요(`EveNotice`). 모두 `apps/web/src/components/Energy.tsx`에 있어요.

## ChatGPT 구독은 개발과 테스트에서만

운영자가 로그인해 둔 ChatGPT 구독을 남에게 쓰게 하면 OpenAI 규정 위반이에요. 그래서 서버의 ChatGPT 구독은 테스트용으로만 켜고, 출시 배포에는 넣지 않아요.

- 켜져 있어도 이용권이 있는 기기만 써요. 이용권이 없거나 그 이용권의 주간 한도가 0이면 403 `need-plan`이에요. ChatGPT 구독으로 쓴 양은 세지 않아요.
- 공개 서버에서는 Codex에 `PATH`, `HOME`, `CODEX_HOME`, `LANG`, `TMPDIR`, `SSL_CERT_FILE`, `SSL_CERT_DIR`만 넘겨요. 공고 글에 심은 지시로 서버 비밀값을 읽어 가지 못하게 하려는 거예요.
- ChatGPT 구독을 개발 빌드로 한정하는 건 앱이 대신 고를 때(`autoPickProvider`)뿐이에요. AI와 구독 화면은 서버가 알려 주는 목록에서 고르게 해서, 이 설정을 켠 서버에 붙으면 개발 빌드가 아니어도 ChatGPT 구독을 고를 수 있어요.
- 이번 지원 돌아보기(`/api/retro/questions`, `/api/retro/report`)와 떨어진 서류 돌아보기(`/api/doc-review`)는 ChatGPT 구독으로 만들지 않아요.

## AI 없이 쓰기

`demo`는 AI 제공자가 아니라 **AI를 아직 고르지 않은 상태**예요. AI와 구독 화면에서는 "AI 없이 쓰기"로 보여요.

1. 웹은 `provider`가 `demo`면 서버에 묻지 않고 "AI 구독을 먼저 골라 주세요"로 멈춰요 (`apps/web/src/lib/api.ts`의 `post`). 서버도 `demo` 요청은 403으로 받지 않아요.
2. AI 없이 되는 것: 공고 보기와 추천, 공고로 목표 만들기, 말하기 훈련과 말하기 지표, 인성과 적성검사, 햄스터 꾸미기.
3. AI가 있어야 되는 것: 대화로 경험 찾기, 회사 알아보기와 나와 비교하기, 모의면접, 면접 정리.
4. 화면에서는 `DemoNote`가 커리어센터 구독을 시작하거나 쓰고 있는 AI를 고르면 무엇을 할 수 있는지 알리고 AI와 구독 화면(`#/me/plan`)으로 이끌어요. 시작 흐름 마지막 화면에도 나와요.

## 서버 환경 변수

AI에 쓰는 것만 모았어요. 나머지는 [시작하기](시작하기.md)와 [.env.example](../../.env.example)에 있어요.

| 변수 | 기본값 | 용도 |
|---|---|---|
| `OPENROUTER_API_KEY` | 없음 | 있으면 커리어센터 AI를 OpenRouter로 돌려요 |
| `OPENROUTER_MODEL`, `OPENROUTER_FAST_MODEL` | `deepseek/deepseek-v4.1-flash`, `OPENROUTER_MODEL`과 같음 | OpenRouter 모델 |
| `OPENROUTER_HOSTS`, `OPENROUTER_BLOCKED_HOSTS` | 위 참고 | 먼저 쓸 호스트, 쓰지 않을 호스트 (쉼표로) |
| `OPENROUTER_SEARCH_ENGINES` | `exa,perplexity,parallel` | 회사 알아보기 검색 엔진 순서 |
| `DEEPSEEK_API_KEY` | 없음 | OpenRouter 키가 없을 때 DeepSeek를 직접 불러요 |
| `DEEPSEEK_MODEL`, `DEEPSEEK_FAST_MODEL`, `DEEPSEEK_VISION_MODEL` | `deepseek-flash` | DeepSeek 모델 |
| `ANTHROPIC_API_KEY` | 없음 | 위 두 키가 없을 때 Claude API를 불러요 |
| `CLAUDE_MODEL`, `CLAUDE_FAST_MODEL` | `claude-opus-5-5`, `claude-haiku-5-5` | Claude API 모델 |
| `CLAUDE_CLI_PATH`, `CODEX_CLI_PATH` | PATH에서 찾음 | 구독 CLI 경로 |
| `CLAUDE_SUBSCRIPTION_MODEL`, `CLAUDE_SUBSCRIPTION_FAST_MODEL` | CLI 기본값, `haiku` | Claude 구독 모델 |
| `CODEX_MODEL` | CLI 기본값 | ChatGPT 구독 모델 |
| `CC_FREE_FIRST_WEEK_USD`, `CC_FREE_WEEKLY_USD`, `CC_FREE_POOL_WEEKLY_USD` | `0.8`, `0.2`, `20` | 무료 몫 (달러). 0이면 무료 없음 |
| `CC_TEST_PURCHASE` | 로컬에서만 열림 | `1`이면 공개 서버에서도 테스트 결제를 받고, `0`이면 로컬에서도 닫아요 |
| `CC_PASS_SECRET` | `CC_DATA_HOME/plan/secret`에 한 번 만들어 씀 | 이용권 서명 비밀값. 서버를 여러 대 띄우면 같은 값을 줘요 |
| `CC_MAX_PASSES` | `50000` | 저장할 이용권 수. 다 차면 구독도 리셋권도 없는 이용권을 버려요 |

## 모의면접 질문 만들기를 빠르게

질문 만들기(`/api/questions`)는 AI를 최대 네 번 불러요: 처음 만들기, 최근에 물은 질문과 겹친 질문 바꾸기, 말투 다시 쓰기, 내 서류를 짚는 질문 채우기. 예전에는 이 넷을 차례로 불렀어요. 2026-12-01부터 이렇게 해요 (`apps/server/src/questionParts.ts`).

- **앞머리 캐시**: 회사, 공고, 조사 결과, 서류 요약을 앞머리(`questionsPrefix`)로 따로 보내요. 네 호출이 모두 같은 앞머리, 같은 시스템 프롬프트, 같은 모델로 가서 Claude API는 `cache_control`로, OpenRouter와 DeepSeek는 앞부분 자동 캐시로 다시 읽지 않아요. 본문은 `questionsPrompt(..., { shared: true })`로 앞머리 내용을 빼요. 답 평가(`evaluateParts`)와 같은 방식이에요.
- **뒤 호출은 동시에**: 처음 받은 질문으로 겹침, 말투, 서류 질문 부족을 한꺼번에 재고 필요한 호출만 함께 보내요 (`polishQuestions`). 겹친 질문의 새 질문이 다시 말투 검사에 걸리거나, 합친 뒤에도 서류 질문이 모자랄 때만 한 번 더 불러요. 고칠 것이 없으면 AI를 부르지 않아요.
- 품질 검사(겹침, 말투, 서류 질문)는 그대로예요.
- 2026-12-01 커리어센터 AI(OpenRouter, DeepSeek V4.1 Flash)로 질문 6개를 재 보면 처음 만들기가 9~14초, 고쳐 묻기가 한 번에 2~7초라 모두 9~18초였어요. 시간은 처음 만들기가 거의 다라 화면 대기 문구는 커리어센터 AI면 "20초쯤", 내 구독이면 "1분쯤"이에요 (core `questionsWaitText`).

### 다음 모의면접 질문 미리 만들기
기다리지 않게, 다음 모의면접 질문 한 벌을 뒤에서 만들어 목표에 둬요 (core `mockPrefetch.ts`, 웹 `apps/web/src/lib/mockPrefetch.ts`).

- 언제: 회사 알아보기나 나와 비교하기가 끝난 직후(`goalPrep.ts`), 앞으로 면접 날짜가 있는 목표가 있을 때 앱을 열면(`App.tsx`, 5초 뒤 가까운 면접부터 하나씩).
- 어떤 설정: 모의면접 화면이 추천하는 설정(`recommendMock`)이에요. 목표의 `mockPrefetch.ready`에 만든 시각, 설정, 설정 열쇠(`mockPrefetchKey`: 형식, 면접관, 질문 종류와 수, 말, 그리고 공고와 회사 조사와 내 서류의 해시)와 질문을 함께 둬요.
- 시작할 때 열쇠가 같고 7일 안이면 기다리지 않고 바로 써요. 쓴 질문은 지워요. 설정을 바꿨거나 회사를 다시 알아봤거나 서류를 고쳤으면 지금처럼 새로 만들어요.
- AI 사용 한도를 쓰는 일이라 한 목표에 하루 한 번만 해 봐요(`triedOn`, 실패해도 그날은 다시 하지 않아요). AI 없이 쓰기면 하지 않고, 커리어센터 AI는 남은 몫이 모의면접 한 번 값보다 적으면 하지 않아요(`roomForPrefetch`, 한도에 막혀 안내 창이 뜨지 않게). 영어로 답하기와 토론은 미리 만들지 않아요.

## 새 AI 작업 추가하기
1. `packages/core/src`에 응답 스키마 추가 (`schemas.ts`나 기능별 파일)
2. `apps/server/src/providers/types.ts`의 `StructuredTask.kind`에 이름 추가 (OpenRouter는 이 이름을 JSON 스키마 이름으로 써요)
3. 프롬프트는 `apps/server/src/prompts.ts`나 기능별 파일(`retro.ts`, `tailor.ts`처럼)에 두고, AI 답을 다듬어야 하면 `clean` 함수를 붙이기 (`postprocess.ts`나 기능별 파일)
4. `apps/server/src/index.ts`에 `route(...)`로 등록. 이미 시작한 대화를 이어 가는 요청이면 `CONTINUES`에, 공개 서버 속도 제한 `rateLimit('ai', LIMITS.ai)`도 그 경로에 걸기
5. AI를 고르지 않은 상태(`demo`)에서 그 화면이 어떻게 보일지 정하기 (AI 없이 할 수 있는 일을 먼저 보여 주고, 필요하면 `DemoNote`)
6. 웹은 `apps/web/src/lib/api.ts`의 `api`에 호출 추가 (`post`가 `demo` 막기와 이용권 헤더를 맡아요)

## 음성도 주간 한도에 들어가요

서버 음성(질문 읽어 주기, 답 받아쓰기)도 커리어센터 AI와 같은 이용권의 주간 한도에서 세요. 모의면접 한 번의 음성 값이 글 AI 값보다 커서, 세지 않으면 라이트 플랜이 손해를 봐요.

1. 웹은 `/api/voice/tts`, `/api/voice/stt`에도 `x-cc-pass`를 보내요 (`apps/web/src/lib/voice.ts`의 `voiceHeaders`).
2. 돈이 드는 엔진을 부르기 바로 전에만 `admit`으로 확인해요. 음성은 이미 시작한 면접과 연습 안에서 쓰니까 이어 하는 요청으로 봐요. 그래서 하던 면접은 몫을 다 써도 넘겨 주는 양(모의면접 1.5번 값) 안에서 사람 목소리로 끝까지 마쳐요. 새 면접은 질문 만들기에서 먼저 막혀요.
3. 넘겨 주는 양까지 다 쓰면 402 `tired`, 이용권이 없거나 구독하지 않은 무료 사용자면 403 `need-plan`이에요. 무료 사용자는 돈이 드는 목소리와 받아쓰기를 쓰지 않아서, 무료 한 명의 원가가 AI 값만 남아요. 서버 안 받아쓰기 모델은 돈이 들지 않아 무료 사용자도 그대로 써요. 이때 웹은 안내 창을 띄우지 않고 기기 음성과 기기 받아쓰기로 이어 가요.
4. 쓴 양은 `plan.ts`의 음성 가격표(`TTS_USD_PER_MCHAR`, `STT_USD_PER_MIN`)로 세요. 읽어 주기를 받는 대로 흘려 보낼 때(ElevenLabs, OpenAI)는 소리가 오기 시작할 때(응답 머리) 글자 수로 한 번 세요. 중간에 끊겨도 음성 회사에는 이미 나간 값이에요. ElevenLabs Flash와 Turbo 모델은 글자당 값이 반이라 `elevenlabs-flash`로 세요. OpenRouter가 응답에 실제 청구 값(`usage.cost`)을 주면 그 값을 써요. 읽어 주기는 글자 수, 받아쓰기는 녹음 길이로 세요. 받아쓰기 쪽이 알려 준 길이와 녹음 크기로 어림한 길이(초당 16KB) 중 큰 쪽이에요.
5. 기기 음성, 서버 안 받아쓰기 모델(sherpa-onnx), 캐시에서 꺼낸 읽어 주기는 세지 않아요.
6. "모의면접 약 N번"의 한 번 값에도 지금 서버 엔진으로 셈한 평균 음성 값(읽어 주기 약 800자, 받아쓰기 약 12분, `INTERVIEW_VOICE`)이 들어가요.

| 서버 음성 | 모의면접 한 번 | 라이트 | 플러스 | 프로 |
|---|---|---|---|---|
| 없음 (기기 음성) | $0.086 | 약 11번 | 약 37번 | 약 116번 |
| 구글 목소리만 | $0.222 | 약 4번 | 약 14번 | 약 45번 |
| 구글 목소리와 ElevenLabs 받아쓰기 | $0.302 | 약 3번 | 약 10번 | 약 33번 |

글 AI는 DeepSeek V4.1 Flash 값이에요.
