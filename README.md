# 커리어센터

AI 모의면접(음성) · 인적성 연습 · 지원 서류 정리 앱. 웹(PWA) 기준으로 시작해 PC·모바일로 확장합니다.

- 회사·직무 인재상과 기출을 **출처와 함께** 조사해 "근거 있는 맞춤" 질문으로 음성 모의면접
- 필러워드·반복·끊김·말속도·시간 초과를 자동 측정하고, AI가 내용·인재상 적합도·서류-답변 일관성·어색한 표현을 짚은 보고서
- 꼬리질문, 같은 질문 다시 답하기(전후 비교), 세션별 추세, 핸즈프리 모드
- 인성검사(일관성·과장응답) / 적성검사(수열·응용수리·자료해석·언어추리 생성형)
- AI: 내 Claude 구독 · 내 ChatGPT 구독(이 PC의 CLI 로그인) · 인앱 구독(Claude API) · 체험 모드

```bash
npm install
npm run dev   # http://127.0.0.1:4410
```

## AI와 목소리 연결 (운영자용)

앱 화면에는 설치 안내를 보여 주지 않는다. 직접 띄워 쓸 때는 아래처럼 준비한다.

- 내 Claude 구독: 서버를 띄우는 PC에 Claude Code를 설치하고 터미널에서 `claude`로 로그인
- 내 ChatGPT 구독: Codex CLI를 설치하고 `codex login`으로 로그인
- 커리어센터 AI(Claude API): `apps/server/.env`에 `ANTHROPIC_API_KEY`
- 사람 같은 목소리와 꼼꼼한 받아쓰기: `ELEVENLABS_API_KEY` 또는 `OPENAI_API_KEY` (없으면 브라우저 기본 음성)

설계: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · 로드맵: [docs/ROADMAP.md](docs/ROADMAP.md) · 경쟁 분석: [docs/competitive-analysis.md](docs/competitive-analysis.md)
