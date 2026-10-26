# 앱 래퍼

웹 앱(`apps/web`)을 그대로 감싸서 PC와 휴대폰 앱으로 만든다. 워크스페이스 밖에 두어 웹 개발 때 무거운 의존성을 설치하지 않는다.

## 데스크톱 (Electron)

```bash
cd platforms/desktop
npm install
npm start        # 웹을 빌드하고, API 서버를 함께 띄워 앱을 연다
```

- 이 컴퓨터에 로그인된 Claude Code(`claude`)나 Codex(`codex login`)로 "내 구독"을 쓸 수 있다.
- 데이터는 운영체제의 앱 데이터 폴더에 저장한다.
- 남은 일: 기기 알림 연결, 설치 파일 만들기(electron-builder), 자동 업데이트, 로컬 받아쓰기 모델(whisper.cpp) 연결.

## 모바일 (Capacitor)

```bash
cd platforms/mobile
npm install
npx cap add ios      # 처음 한 번 (Xcode 필요)
npx cap add android  # 처음 한 번 (Android Studio 필요)
npm run ios
```

- 휴대폰에서는 CLI 로그인을 쓸 수 없어서 AI는 인앱 구독 서버(API 키를 가진 서버)를 쓴다. 웹 빌드 시 `VITE_API_BASE`로 서버 주소를 지정한다.
- 알림은 `@capacitor/local-notifications`로 기기 알림을 예약한다 (`planReminders` 결과를 그대로 넘김).
- 남은 일: API 주소 설정 연결, 마이크 권한 문구(Info.plist), 스토어 심사, 인앱 결제.

## 아직 만들지 않은 것

- 인앱 결제와 계정: 결제 수단, 가격, 환불 정책 같은 사업 결정이 먼저 필요하다.
- 기기 간 동기화: 계정이 생긴 뒤, 경험 카드와 기록을 암호화해서 서버에 저장하는 방식으로 붙인다.
