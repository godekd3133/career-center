# 커리어센터 설계

AI 모의면접(음성) + 인적성 연습 + 지원 서류 정리를 하나의 흐름으로 제공하는 앱. 웹·PC·모바일을 하나의 코드베이스로 지원한다.

## 1. 핵심 사용자 흐름

```
(선택) 시작 흐름, 질문에 답하며 이력서 초안, 경험 카드(STAR), 이력서와 자소서 파일
        │  ← 없어도 목표를 만들 수 있다
        ▼
채용공고 고르기 ── 고르면 바로 목표가 된다 (찾는 공고가 없으면 회사와 직무를 직접 적는다)
        ▼
① 회사 알아보기 ── 인재상, 공고 요건, 기출(출처가 있는 것만), 최근 소식
        ▼
② 나와 비교하기 ── 내 경험으로 채운 곳과 빈 곳
        ▼
③ 준비하기 ── 빈 곳을 채울 과제, 남은 날짜에 맞춘 과제 계획
        ▼
④ 면접 연습 ── 질문 읽어주기(TTS) → 녹음 → 받아쓰기 → 꼬리질문 → 보고서 → 같은 질문 다시 답하기
        ▼
⑤ 면접 보기 ── 전날 30분 연습, 받은 질문 적어 두기와 복기, 결과가 나오면 이번 지원 돌아보기
```

- 목표 단계는 `apps/web/src/lib/journey.ts`의 `STAGES`에 있다. ①과 ②는 목표를 만들면 화면과 따로 이어서 돈다(`apps/web/src/lib/goalPrep.ts`).
- 이 회사에 낼 서류(양식에 맞춰 쓰기, 공고에 맞춰 고치기, 회사용 이력서)는 목표 화면의 서류 카드와 목표 메뉴에서 연다.
- 오늘 할 일과 알림 예약은 `packages/core/src/journey.ts`가, 남은 날짜에 맞춘 과제 계획은 `questPlan.ts`가 AI 없이 계산한다. 과제 자체는 ② 나와 비교하기에서 AI가 내놓는다.
- 인적성(인성검사, 적성검사), 오늘의 3분 면접, 직무별 연습은 목표와 따로 하는 연습으로 연습 탭(`#/practice`)에서 연다. 연습 탭에서 본 면접은 `kind: 'drill'`로 저장해 목표 기록과 섞지 않는다.

## 2. 구조

```
career-center/
├─ packages/core     순수 TypeScript. 플랫폼 공용 로직 (웹, 데스크톱, 모바일, 서버가 같이 씀)
│   ├─ schemas.ts    AI 응답 스키마(zod) — 모든 AI 제공자가 같은 JSON Schema로 구조화 출력
│   ├─ types.ts      Profile, InterviewSession, AnswerRecord 등
│   ├─ journey.ts    목표(Goal)와 여정, 과제, 오늘 할 일, 알림 예약, 성장 능력치
│   ├─ jobs.ts       공고 정리, 맞춤 점수, 중복 제거
│   ├─ speech.ts     말하기 분석: 말버릇, 되풀이와 말 고침, 끊김, 말속도, 시간, 전달력 점수
│   ├─ prosody.ts    말투: 목소리 높낮이 폭, 말끝 흐림
│   ├─ language.ts   문장 습관: 형태소로 센 흐린 말끝, 길게 이은 문장, 접속부사
│   ├─ review.ts     오늘의 3분 면접 다시 묻기 (FSRS)
│   ├─ retry.ts      다시 답할 질문 고르기와 전후 비교
│   ├─ questPlan.ts  남은 날짜에 맞춘 과제 계획
│   ├─ sync.ts       기기 간 동기화 묶음 합치기 (backup.ts는 내보내기 파일 형식)
│   ├─ aptitude.ts   인성검사(일관성 쌍, 과장응답 문항) / 적성검사(시드 기반 문제 생성)
│   ├─ onboarding.ts 객관식 온보딩 문항, STAR 가이드, 프로필 완성도
│   └─ 그 밖         기능 하나에 딸린 규칙 (pt.ts, roleplay.ts, codeAsk.ts, retro.ts 등)
├─ apps/server       Express API. AI 호출 중계와 공고 읽기. 프로필과 면접 기록은 보관하지 않음
│   ├─ index.ts      경로, CORS, AI 요청 관문(route), 빌드된 웹 제공
│   ├─ providers/    AIProvider 구현 (아래)
│   ├─ prompts.ts    조사, 질문, 평가, 요약 프롬프트 (연습별 프롬프트는 tough.ts, roleplay.ts 같은 파일에 따로)
│   ├─ postprocess.ts  AI 답 다듬기 (5절)
│   ├─ plan.ts       커리어센터 구독: 이용권, 주간 사용량, 무료 몫
│   ├─ security.ts   공개 모드, Host 확인, 경로별 속도 제한
│   ├─ voice.ts      읽어주기와 받아쓰기 (local-speech.ts는 서버 안 받아쓰기와 형태소 분석)
│   ├─ yio.ts        채용공고 읽기 (YIO, 회사 채용 사이트, 공고 원문)
│   ├─ company/      공고 회사 정보와 AI 회사 보고서
│   ├─ warm/         회사 정보와 로고 미리 받아 두기
│   ├─ sync.ts       기기 간 동기화 보관함 (암호문만)
│   └─ push.ts       웹 푸시 구독과 예약 알림
├─ apps/web          React + Vite PWA. 해시 라우팅으로 WebView/정적 호스팅 호환
│   ├─ lib/api.ts    서버 호출 (커리어센터 AI면 이용권 헤더를 붙임)
│   ├─ lib/kv.ts, store.ts            기록 저장소 (IndexedDB)
│   ├─ lib/recorder.ts, vad.ts, measure.ts  녹음, 목소리 감지, 답변 재기
│   └─ lib/notify.ts 알림 예약 (웹 푸시, 휴대폰 기기 알림, 데스크톱 알림)
├─ platforms/desktop Electron 래퍼 (워크스페이스 밖)
└─ platforms/mobile  Capacitor iOS, Android 앱과 홈 화면 위젯 (워크스페이스 밖)
```

파일별 설명과 API 경로 목록은 위키 [구조](wiki/구조.md)에 있다.

### AI 요청 흐름

```
화면 ── lib/api.ts ── POST /api/<작업> { provider, ... }   (커리어센터 AI면 x-cc-pass 헤더로 이용권도 보냄)
                         ▼
apps/server route() ── provider가 'demo'면 403, 커리어센터 AI면 plan.ts admit으로 이번 주 몫 확인
                         ▼
providers/<제공자>.run(task) ── 같은 zod 스키마로 검사한 JSON
                         ▼
postprocess.ts 등으로 다듬기 ──▶ 화면이 받아 기기 저장소(IndexedDB)에 기록
```

### 채용공고 흐름

- 목록과 추천: YIO 공고 API를 읽기만 한다 (`apps/server/src/yio.ts`). 같은 공고가 여러 사이트에 있으면 하나만 남긴다. 맞춤 공고(`POST /api/jobs/recommend`)는 프로필에서 뽑은 관심 직무, 기술, 경력 단계로 고른다.
- 회사 채용 사이트: `posting-reader`가 대기업, 공공기관, 외국계, 스타트업 채용 사이트에 열린 공고를 읽고(`src/careers/`), API 서버가 `GET /api/jobs/careers`로 묶음별로 내준다. 이 공고의 id는 `career-`로 시작한다.
- 원문: 국내 사이트 공고는 목록에 본문이 없어서, 사용자가 공고를 열거나 고를 때 `posting-reader`가 그 한 건의 원문을 읽어 주요 업무, 자격요건, 우대사항으로 나눠 준다. robots.txt를 따르고 사이트마다 2초 간격을 둔다. 잡플래닛은 자동 읽기를 막아서, 같은 공고가 올라온 다른 사이트의 원문을 대신 읽는다.
- 목표에 담은 공고는 앱 안 원문 화면(`#/goal/<id>/posting`)에서 `GET /api/jobs/original`로 다시 읽고, 읽지 못하면 원문을 붙여 넣도록 안내한다. 공고 상세에서 본문이 그림뿐이면 AI가 그림을 글로 옮긴다(`POST /api/posting-image`).
- 회사 정보: 공고 상세의 회사 카드는 `GET /api/company`가 국민연금(`DATA_GO_KR_KEY`)과 전자공시(`DART_API_KEY`)에서, 둘 다 없으면 `posting-reader`의 채용 사이트 회사 소개(`/v1/company`)에서 모은다. 바깥 답은 서버에 30일 저장한다. 공개 서버에서는 공고 목록에 나온 회사를 한가할 때 미리 받아 둔다(`warm/`, `CC_WARM`).

자세한 흐름은 위키 [채용공고 흐름](wiki/채용공고-흐름.md)에 있다.

### AI 제공자 (`AIProvider.run(task) → 스키마 검증된 JSON`)

| 제공자 (id) | 사용처 | 방식 | 웹 조사 |
|---|---|---|---|
| 커리어센터 AI (`anthropic-api`) | 웹, 모바일 배포 기본 | 서버 키로 돈다. `OPENROUTER_API_KEY`가 있으면 OpenRouter, 없으면 DeepSeek 직접(`DEEPSEEK_API_KEY`), 그다음 Claude API(`ANTHROPIC_API_KEY`). id는 저장값과 맞추려고 그대로 둔다 | OpenRouter 웹 검색 / DeepSeek Search API / Claude `web_search` 2단계 |
| 내 Claude 구독 (`claude-subscription`) | 개인 PC, 데스크톱 앱 | 로그인된 `claude -p --json-schema` 비대화 실행 | WebSearch/WebFetch |
| 내 ChatGPT 구독 (`chatgpt-subscription`) | 개인 PC, 데스크톱 앱 | 로그인된 `codex exec --output-schema` 비대화 실행 | `--search` |

- AI를 고르기 전 값은 `demo`다. 이 값으로 온 AI 요청은 서버가 403으로 막고, 예시 응답을 만들어 보여 주지 않는다. 사용자가 직접 고르지 않았으면 앱이 쓸 수 있는 AI를 대신 고른다(`apps/web/src/lib/ai.ts`의 `autoPickProvider`, 커리어센터 AI 먼저).
- 짧고 빨리 끝나야 하는 일(꼬리질문 등)은 `task.fast`로 받아 제공자가 더 빠른 모델이나 설정으로 돌린다.
- 앱은 비밀번호·토큰을 받지 않는다. 구독 로그인은 각 CLI의 공식 로그인 화면에서 사용자가 직접 한다.
- CLI는 빈 임시 폴더에서 실행해 사용자 프로젝트 설정을 읽지 않는다.
- 공개 모드(`apps/server/src/security.ts`의 `isPublic`: `CC_API_HOST`가 루프백이 아니거나 `CC_PUBLIC=1`)에서는 구독 CLI를 끄고 경로별 속도 제한을 건다. 운영자 구독을 남에게 쓰게 하는 것이라 출시 배포에는 쓰지 않는다(OpenAI 규정 위반).
- **약관 주의**: 개인 구독을 제3자 앱에서 쓰는 방식은 개인 용도로 한정될 수 있다. 정식 배포에서는 커리어센터 AI(서버 키와 커리어센터 구독)를 기본으로, "내 구독"은 데스크톱 고급 옵션으로 둔다.

### 커리어센터 구독 (`apps/server/src/plan.ts`)

커리어센터 AI는 서버 키로 돌아서 기기마다 사용량을 센다. 기기는 서버가 서명한 이용권(`POST /api/plan/pass`, 기기 localStorage `cc.pass.v1`)을 받아 AI 요청마다 `x-cc-pass` 헤더로 보낸다. 서버는 `admit`으로 이번 주 몫이 남았는지 보고, 실제로 든 값을 사용량에 더한다. 한 주는 한국 시간 월요일 0시에 시작한다.

- 구독하지 않은 기기에도 첫 주와 그 뒤 매주 작은 무료 몫이 있고, 구독하지 않은 기기 전체가 한 주에 쓰는 양에도 상한이 있다.
- 이미 시작한 모의면접과 대화(`index.ts`의 `CONTINUES`)는 몫이 떨어져도 끝까지 마친다.
- 인앱결제를 붙이기 전이라 테스트 결제(`store: 'test'`)만 받는다. 스토어 결제는 `apps/web/src/lib/payments.ts` 자리에 붙인다.

제공자 설정, 무료 몫 금액, 환경 변수, 구독 경로는 위키 [AI 연결](wiki/AI-연결.md)에 있다.

### 음성 분석 파이프라인

1. **녹음** (`apps/web/src/lib/recorder.ts`): 브라우저 Web Speech API(ko-KR, 중간 결과 포함)로 받아 적으면서 녹음한다. 최종 결과에서 "음/어"가 지워지는 경향이 있어 중간 결과의 가장 긴 버전을 `rawTranscript`로 보관한다.
2. **말소리 감지**: 100ms마다 Silero VAD v5(`lib/vad.ts`, 모델은 `/vad/` 아래에 앱과 함께 실림)로 말하는 중인지 기록해 끊김과 답변 시작 지연을 잰다. 모델을 불러오지 못하면 RMS 음량을 처음 0.6초로 추정한 배경소음과 비교한다. 같은 100ms마다 pitchy로 목소리 높이를 잡는다.
3. **받아쓰기** (`lib/measure.ts`의 `measureAnswer`): 서버에 받아쓰기 엔진이 있으면 녹음을 보내 말버릇까지 그대로 받아 적은 글을 받는다(ElevenLabs와 서버 안 모델은 단어 시간도 함께). 순서는 ElevenLabs Scribe → OpenAI → 서버 안 한국어 모델(sherpa-onnx, `CC_STT_PREFER=local`이면 먼저)이고, 없으면 브라우저 받아쓰기 결과를 쓴다. 서버 안 모델에는 16kHz WAV로 바꿔 보낸다. 받아쓰기가 아예 없는 브라우저에서는 말한 내용을 직접 적게 하고 시간과 끊김은 그대로 잰다.
4. **지표 계산** (`core/speech.ts`, `prosody.ts`, `language.ts`): 말버릇(단독 어절 + 구 단위, 지시어 오탐 방지), 되풀이와 말 고침, 2.5초 이상 끊김, 불확실 표현("~것 같습니다"), 분당 음절 수(끊김 제외), 권장 시간 대비 초과/부족 → 전달력 점수와 코칭 문장. 브라우저 받아쓰기는 말버릇을 지우고 더듬은 말을 합쳐 버려서, 그때는 말버릇과 되풀이를 세지 않는다(`wordsMeasured: false`). 말투(높낮이 폭, 말끝 흐림)는 안내 문장에만 쓰고 점수에는 넣지 않는다. 서버에 Kiwi가 있으면 형태소로 문장 습관을 센다(`POST /api/speech/morphs`).
5. **AI 내용 평가**: 위 지표를 함께 넘겨 STAR 구조, 인재상 적합/충돌, 어색한 표현 → 고친 문장, 서류 일관성, 외운 글 같은 말투, 개선 답변을 받는다. 꼬리질문은 답을 마치면 빠른 설정으로 먼저 받고(`POST /api/follow-up`), 답변 평가는 뒤에서 돈다.
6. 녹음 오디오는 저장하지 않는다.

질문 읽어주기는 ElevenLabs → OpenAI → OpenRouter 순으로 쓰고(`TTS_ENGINE`으로 고를 수 있음), 키가 없으면 기기 기본 목소리로 읽는다. 지표 하나하나는 위키 [음성과 말하기 분석](wiki/음성과-말하기-분석.md)에 있다.

## 3. 플랫폼 전략

| 플랫폼 | 방식 | AI 경로 | 비고 |
|---|---|---|---|
| 웹 | PWA. 서비스 워커(`public/sw.js`)가 앱 화면을 저장해 오프라인에서도 열린다 | 커리어센터 AI | 앱 밖 알림은 웹 푸시 (서버가 예약한 시간에 보냄) |
| PC | Electron 래퍼(`platforms/desktop`). 켜질 때 API 서버를 기기 안에서 함께 띄운다 | 내 구독(CLI) + 커리어센터 AI | 서버 쪽 파일(`CC_DATA_HOME`)은 앱 데이터 폴더에 둔다. 모델 파일이 있으면 서버 안 받아쓰기도 기기 안에서 돈다. 알림은 앱이 켜진 동안만 |
| 모바일 | Capacitor로 같은 웹 앱 래핑 (`platforms/mobile`, iOS와 Android) | 커리어센터 AI (`VITE_API_BASE`로 서버 주소를 붙임) | 기기 예약 알림(`@capacitor/local-notifications`), 홈 화면 위젯, PDF 공유(`@capacitor/filesystem`, `@capacitor/share`), iOS 운전 모드 플러그인(`DriveMode`) |

`packages/core`는 DOM과 Node 의존이 없어 세 플랫폼에서 그대로 재사용된다. 알림은 세 플랫폼 모두 같은 예약 계산(`apps/web/src/lib/notify.ts`의 `plannedReminders`)을 거쳐 기기 알림이나 웹 푸시로 넘긴다. 래퍼 실행법과 위젯은 [platforms/README.md](../platforms/README.md)에 있다.

### 배포

- 공고 원문 읽기 서버: 운영에서는 `READER_TOKEN` 없이 시작하지 않고, API 서버가 같은 VM 안의 `READER_ORIGIN=http://127.0.0.1:8081`과 `READER_TOKEN`으로 부른다. API 서버는 지금도 켜질 때와 10분마다 `/health`를 불러 깨운다(예전 Azure 무료 요금제가 잠들던 때의 동작).
- API 서버와 웹 화면: 스크립트가 웹을 빌드해 서버 번들과 함께 올린다. 서버 안 받아쓰기와 형태소 분석(`sherpa-onnx-node`, `kiwi-nlp`)은 메모리가 커서 빼고 올린다.
- 휴대폰 앱은 화면 주소와 서버 주소가 달라서, 서버가 `CC_CORS_ORIGINS`에 적은 주소(`capacitor://localhost` 등)만 받는다.


## 4. 데이터와 개인정보

- 기기: 프로필, 면접 기록, 목표, 과제, 검사 결과 같은 기록은 IndexedDB `career-center` 데이터베이스의 `kv` 테이블에 둔다(Dexie, `apps/web/src/lib/kv.ts`). 화면이 바로 읽도록 메모리에 한 벌 들고 있고, 쓰기는 뒤에서 순서대로 저장하며 실패하면 마지막으로 저장된 값으로 되돌린다. IndexedDB를 못 쓰는 곳에서는 localStorage에 두고, 처음 열 때 localStorage에 있던 기록을 옮긴다. 이용권(`cc.pass.v1`)이나 동기화 코드(`cc.sync.v1`), 쓰던 초안처럼 작은 값은 localStorage에 둔다. 내보내기, 가져오기, 전체 삭제를 제공한다.
- 기기 간 동기화(선택): 계정 없이 동기화 코드 하나로 잇는다. 코드에서 AES-GCM 키와 보관함 id를 만들고, 서버에는 기기에서 암호화한 덩어리만 올린다(`/api/sync/:id`). 코드는 서버로 보내지 않는다.
- 서버: AI 요청은 그 순간 필요한 글만 고른 AI로 넘기고 남기지 않는다. 녹음은 받아쓰기에만 쓰고 저장하지 않는다. 서버에 남는 것은 `CC_DATA_HOME`(없으면 `.cache`) 아래 폴더뿐이다. 이용권 사용량(`plan/`), 동기화 암호문(`sync/`), 웹 푸시 구독과 예약 알림(`push/`), 회사 정보와 로고(`company/`, `logos/`, `warm/`), 읽어주기 소리 캐시(`tts/`)를 둔다.
- 이력서, 포트폴리오, 예전 자소서 파일(PDF, 워드, 한글)은 기기에서 글만 꺼내고 파일을 올리지 않는다.

폴더마다 남는 내용, 키 이름, 지우는 방법은 위키 [데이터와 개인정보](wiki/데이터와-개인정보.md)에 있다.

## 5. 신뢰 원칙

- 사용자가 말하지 않은 경력·수치를 만들어내지 않는다 (개선 답변 포함).
- AI가 돌려준 글은 서버가 한 번 더 다듬는다(`apps/server/src/postprocess.ts`). 답변에 없는 인용, 공고에 없는 인용, 자료에 없는 숫자와 수상 이력은 지운다.
- 인재상은 회사나 공고의 공식 자료로 확인한 것(`verified`)만 그 회사만의 인재상으로 다루고, 그 인재상에서 나온 질문에만 어디서 나온 질문인지 한 줄을 붙인다. 확인하지 못한 인재상은 직무 공통 질문으로 바꾸고 화면에 "추정" 같은 말을 쓰지 않는다.
- 기출은 사람이 알아볼 수 있는 후기 출처가 있을 때만 남긴다(`hasRealSource`). 판매용 예상 질문 자료와 면접에서 물어서는 안 되는 질문은 빼고, 사용자가 직접 적은 질문은 "사용자 입력"으로 따로 둔다. 기출을 지어내지 않는다.
- AI를 고르지 않은 상태에서는 AI 결과를 흉내 낸 예시를 보여 주지 않는다.
- 음성 인식 오류로 보이는 표현은 "어색한 표현"에서 제외한다.

## 6. 로드맵

제품 방향 확정에 따라 [ROADMAP.md](ROADMAP.md)로 옮겼습니다.

## 7. 실행

```bash
npm install
cp .env.example apps/server/.env   # 필요한 키만 채우기
npm run dev        # 웹 http://127.0.0.1:4410 + API http://127.0.0.1:4411
npm test           # core, API 서버, 공고 원문 읽기 서버 단위 테스트
npm run typecheck
npm run build && npm start   # 빌드된 웹을 API 서버가 함께 제공
npm run models     # (선택) 서버 안 받아쓰기와 형태소 분석 모델 받기
```

환경 변수는 `.env.example` 참고. `OPENROUTER_API_KEY`, `DEEPSEEK_API_KEY`, `ANTHROPIC_API_KEY`가 모두 없으면 커리어센터 AI는 쓸 수 없다고 표시되고 "내 구독"만 쓸 수 있다.
