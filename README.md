# 커리어센터

**쓸수록 나를 알고, 지원하려는 회사에 맞춰 나를 키워 주는 취업 준비 앱.**
공고 고르기부터 회사 알아보기, 부족한 점 채우기, 음성 모의면접, 실제 면접 복기까지 하나의 흐름으로 이어지고, 내가 고른 햄스터가 준비를 해낼 때마다 눈에 보이게 자라요.

웹(PWA)을 기본으로, 같은 코드를 데스크톱(Electron)과 iOS(Capacitor) 앱으로 감싸 씁니다.

- 위키: [docs/wiki](docs/wiki/README.md) (시작하기, 구조, AI 연결, 채용공고 흐름, 플랫폼, 배포 등)
- 변경 기록: [CHANGELOG.md](CHANGELOG.md)
- 오픈소스 고지: [docs/wiki/오픈소스.md](docs/wiki/오픈소스.md) (쓰는 라이브러리와 모델, 라이선스, 쓰는 곳)
- 설계: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · 로드맵: [docs/ROADMAP.md](docs/ROADMAP.md) · 화면 규칙: [docs/UX.md](docs/UX.md) · 경쟁 분석: [docs/competitive-analysis.md](docs/competitive-analysis.md)

---

## 주요 기능

### 목표와 성장 여정
- **첫 실행**: 토스처럼 한 화면에 질문 하나씩 물어요. 햄스터 고르기 → 이름 → 경력 단계 → 지금 상황 → 관심 분야 → 맞춤 공고. AI는 묻지 않고, 서버에 커리어센터 AI가 있으면 앱이 대신 골라요. 내 Claude나 ChatGPT 구독 연결은 나 › AI와 구독에서 해요. 위에 진행 표시가 있고 뒤로 갈 수 있어요.
- **공고에서 목표 만들기**: 새 목표를 누르면 채용공고 목록부터 보여 줘요. 찾는 공고가 없을 때만 회사와 직무를 직접 적어요. 채용공고 목록에서 고르면 원문(주요 업무, 자격요건, 우대사항)을 읽어 와 목표로 만들어요. 경험 카드와 이어지는 공고는 "○○ 경험을 살릴 수 있어요"를 먼저 보여 줘요.
- **목표 여정 5단계**: 회사 알아보기 → 나와 비교하기 → 준비하기 → 면접 연습 → 면접 보기
- **공고 해독과 갭 진단**: 요구 사항과 내 경험 카드를 비교해 필수/권장 퀘스트를 제안해요. 필수는 공고 원문에 실제로 적힌 요건에서만 만들어요.
- **경험 카드**: 대화로 경험을 찾아 STAR 카드로 정리하고, 퀘스트 결과물(자격증, 포트폴리오, 공부, 연습)도 카드로 쌓여요.
- **햄스터 캐릭터**: 6가지 색 × 5단계 성장, 꾸미기 아이템과 배경. 성장은 측정 가능한 일(퀘스트 완료, 말하기 지표 개선 등)에서만 일어나요. 오늘 화면에서 다음 모습까지 모은 점수를 EXP 게이지로 보여 줘요.
- **회사 로고**: 목표와 공고 목록에 회사 홈페이지 로고를 보여 주고, 모르는 회사는 이름 첫 글자로 보여 줘요.

### 면접 연습
- **음성 모의면접**: 질문 읽어 주기, 실시간 자막, 꼬리질문, 핸즈프리 모드
- **면접 형식**: 1:1, PT, 다대일, 토론 면접(여러 참가자 목소리), 면접관 스타일 선택
- **모의면접 방식 추천**: 공고와 전형 일정에서 면접 형식(토론, PT, 다대일)을 읽고, 이 회사로 연습한 횟수와 면접까지 남은 날로 면접관과 질문 수를 골라 둬요. 바꾸고 싶을 때만 펼쳐서 고쳐요.
- **서류 완성도**: 자소서에서 나올 질문을 뽑을 때 서류가 면접 준비에 쓸 만큼 채워졌는지도 봐요. 덜 채워졌으면 빈 내용을 알려 주고, 대화로 답하면 문단으로 정리해 서류에 넣어 줘요.
- **말하기 분석**: 필러워드, 반복과 말 고침, 끊김, 말속도, 시간 초과를 자동으로 재요. 말하는 중인지는 목소리 감지 모델(Silero VAD)로 재서 주변이 시끄러워도 사람 목소리만 말로 쳐요.
- **보고서**: 내용, 인재상 적합도, 서류와 답변의 일관성, 어색한 표현 고치기, 면접관 메모, "다음 한 가지"
- **연습 탭**: 오늘의 3분 면접(간격 반복, 다시 물을 질문이 없으면 실제 면접에서 받은 질문과 내 자소서에서 나올 질문부터), 모르는 질문 받아치기, 말속도 훈련, 같은 질문 다시 답하기(전후 비교)
- **이번 주 연습한 날**: 오늘 화면에 월요일부터 일요일까지 연습한 날을 보여 주고 지난주와 비교해요. 연속 기록이 아니라 하루 쉬어도 잃는 게 없어요. 3분 면접을 마치면 내일 같은 시간에 알림을 받을지 한 번만 물어요.
- **실전**: 전날 핵심 카드, 역질문, 실제 면접 복기와 결과, 불합격 후 다음 행동

### 인적성
- 인성검사(일관성 쌍, 과장응답 문항)
- 적성검사(수열, 응용수리, 자료해석, 언어추리를 시드 기반으로 생성)

### 기기와 알림
- 기기 간 동기화(암호화 보관함), 웹 푸시 알림
- iOS 홈 화면 위젯: 오늘 할 일, 다가오는 면접 D-day, 새 공고 수, 햄스터 모습

---

## AI 연결 방식

| 방식 | 쓰는 곳 | 준비 |
|---|---|---|
| 내 Claude 구독 | 개인 PC, 데스크톱 앱 | 서버를 띄우는 PC에서 Claude Code 설치 후 `claude` 로그인 |
| 내 ChatGPT 구독 | 개인 PC, 데스크톱 앱 | Codex CLI 설치 후 `codex login` |
| 커리어센터 AI (OpenRouter, DeepSeek, Claude API 중 하나) | 웹, 모바일 배포 | `apps/server/.env`에 `OPENROUTER_API_KEY`(먼저 씀), `DEEPSEEK_API_KEY`, `ANTHROPIC_API_KEY` 중 하나. OpenRouter는 DeepSeek V4.1 Flash를 미국과 유럽 호스트로만 돌리고, 회사 조사는 OpenRouter 웹 검색으로 찾아요. 구독하지 않아도 무료 몫이 있어요: 처음 일주일은 $0.8(20만 토큰), 그 뒤로 매주 $0.2(5만 토큰). 구독하지 않은 기기 전체가 한 주에 쓰는 양은 $20까지예요. 구독(라이트, 플러스, 프로)하면 주간 한도가 커져요. 화면에는 토큰 대신 "모의면접 약 N번"으로 보여요(DeepSeek V4.1 Flash면 모의면접 한 번에 약 $0.086, 첫 주 약 9번, 그 뒤 매주 약 2번. 계산은 `plan.ts`의 `INTERVIEW_USAGE`). 이미 시작한 모의면접, 경험 찾기 대화, 토론은 몫이 떨어져도 모의면접 1.5번 값까지 넘겨 끝까지 마쳐요. 무료 몫 전체 상한은 넘기지 않고, 상한의 95%부터 새 시작만 막아요. |
| 체험 | AI를 고르기 전 상태 | 없음. 공고 보기, 공고로 목표 만들기, 말하기 훈련, 인성과 적성검사는 AI 없이 돼요. 서버에 커리어센터 AI가 있으면 앱이 대신 골라 무료 몫으로 바로 쓰고, 없으면 경험 찾기와 모의면접처럼 AI가 필요한 기능은 위 방식 중 하나를 연결한 뒤에 써요. |

앱은 비밀번호나 토큰을 받지 않아요. 구독 로그인은 각 CLI의 공식 로그인 화면에서 직접 해요.

목소리는 `ELEVENLABS_API_KEY`나 `OPENAI_API_KEY`가 있으면 자연스러운 한국어 음성과 꼼꼼한 받아쓰기를 쓰고, 없으면 브라우저 기본 음성을 써요.

---

## 시작하기

Node 22 이상이 필요해요.

```bash
npm install
cp .env.example apps/server/.env   # 필요한 키만 채우기
npm run dev                        # 웹 http://127.0.0.1:4410, API http://127.0.0.1:4411
```

### 명령어

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | API 서버와 웹을 함께 실행 |
| `npm run dev:server` / `npm run dev:web` | 하나씩 실행 |
| `npm run build` | 웹 빌드 |
| `npm start` | API 서버 실행 (빌드한 웹 포함) |
| `npm run typecheck` | core, server, web 타입 검사 |
| `npm test` | core와 posting-reader 테스트 |

### 환경 변수

전체 목록과 설명은 [.env.example](.env.example)에 있어요. 자주 쓰는 것만 추리면:

| 변수 | 용도 |
|---|---|
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | 커리어센터 AI(서버 키). 있으면 OpenRouter를 가장 먼저 써요 |
| `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL` | 커리어센터 AI(서버 키). OpenRouter 키가 없을 때 |
| `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` | 커리어센터 AI(서버 키). DeepSeek 키가 없을 때 |
| `CLAUDE_CLI_PATH`, `CODEX_CLI_PATH` | CLI가 PATH에 없을 때 경로 |
| `ELEVENLABS_API_KEY`, `OPENAI_API_KEY` | 읽어 주기와 받아쓰기 |
| `CC_FREE_FIRST_WEEK_USD`, `CC_FREE_WEEKLY_USD`, `CC_FREE_POOL_WEEKLY_USD` | 구독하지 않은 기기의 무료 몫 (첫 주, 매주, 전체 주간 상한. 달러) |
| `CC_CORS_ORIGINS` | 모바일 앱처럼 다른 주소에서 서버를 부를 때 허용 주소 |
| `YIO_API_ORIGIN`, `YIO_API_AUTH` | 채용공고 목록 (읽기 전용) |
| `READER_ORIGIN`, `READER_TOKEN` | 공고 원문 읽기 서버 |

---

## 구조

```
career-center/
├─ packages/core              플랫폼 공용 로직 (순수 TypeScript, DOM·Node 의존 없음)
│   ├─ schemas.ts             AI 응답 스키마(zod)
│   ├─ speech.ts              한국어 말하기 분석
│   ├─ aptitude.ts            인성·적성검사
│   ├─ journey.ts             목표 여정, 퀘스트, 성장 능력치
│   ├─ jobs.ts                공고 정리, 추천 점수, 중복 제거
│   └─ wardrobe.ts            캐릭터 꾸미기
├─ apps/server                Express API. AI 호출 중계, 음성, 동기화, 푸시, 구독과 무료 사용량
│   └─ providers/             AI 제공자 (Claude/ChatGPT 구독 CLI, 커리어센터 AI: DeepSeek 또는 Claude API)
├─ apps/web                   React + Vite PWA (해시 라우팅, 탭 4개: 오늘·목표·연습·나)
├─ services/posting-reader    공고 원문 읽기 서버 (독립 배포, 의존 패키지 없음)
├─ platforms/desktop          Electron 래퍼
├─ platforms/mobile           Capacitor iOS 앱 + 홈 화면 위젯(WidgetKit)
├─ scripts                    개발 실행, 그림 생성 스크립트
└─ docs                       설계, 로드맵, UX 규칙, 경쟁 분석, 수업 워크시트
```

플랫폼별 실행 방법은 [platforms/README.md](platforms/README.md), 공고 원문 읽기 서버는 [services/posting-reader/README.md](services/posting-reader/README.md)를 봐 주세요.

---

## 데이터와 개인정보

- 프로필, 면접 기록, 검사 결과는 기본적으로 기기 안에 저장해요. 내보내기와 전체 삭제를 제공해요.
- 서버는 AI 호출을 중계할 뿐 사용자 데이터를 보관하지 않아요. 동기화를 켜면 암호화한 보관함만 저장해요.
- 커리어센터 AI는 기기 이용권 id, 구독 만료일, 이번 주 쓴 양만 서버에 남겨요.
- 이력서 PDF와 예전 자소서 파일(워드, 한글)은 기기에서 글자만 뽑고 파일은 올리지 않아요. 녹음 오디오도 저장하지 않아요.
- 채용공고는 읽기만 하고, 원문 읽기 서버는 `robots.txt`를 따르며 사이트마다 간격을 둬요.
