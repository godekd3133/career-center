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
npm run ios          # 웹을 빌드해 넣고 Xcode를 연다
npm run android      # 웹을 빌드해 넣고 Android Studio를 연다
```

`ios/`와 `android/`는 이미 추가되어 있다. 홈 화면 위젯이 붙어 있어서 `npx cap add`로 다시 만들면 위젯 설정이 사라지니 지우지 않는다.

- 휴대폰에서는 CLI 로그인을 쓸 수 없어서 AI는 인앱 구독 서버(API 키를 가진 서버)를 쓴다. 웹 빌드 시 `VITE_API_BASE`로 서버 주소를 지정한다.
- 알림은 `@capacitor/local-notifications`로 기기 알림을 예약한다 (`planReminders` 결과를 그대로 넘김).
- 남은 일: API 주소 설정 연결, 마이크 권한 문구(Info.plist), 스토어 심사, 인앱 결제.

## 홈 화면 위젯

휴대폰 홈 화면에 오늘 할 일 하나, 가장 가까운 면접 D-day, 나와 맞는 새 공고 수(알림함의 안 읽은 공고), 내 햄스터와 레벨을 보여 준다. 작은 크기와 중간 크기가 있다.

**흐름**

1. 웹(`apps/web/src/lib/widget.ts`)이 요약 JSON을 만든다. `App.tsx`의 `useHomeWidget()`가 데이터가 바뀔 때마다(`cc-store`) 다시 계산하고, 바뀐 게 있을 때만 넘긴다.
2. 로컬 플러그인 `CareerWidget.update({ summary })`가 네이티브 공유 저장소에 쓴다. 일반 브라우저와 데스크톱 앱에서는 부르지 않는다.
   - iOS: App Group `group.app.careercenter.mobile`의 UserDefaults, 다 쓰면 `WidgetCenter.shared.reloadAllTimelines()`
   - Android: SharedPreferences `career_widget`, 다 쓰면 위젯 갱신 브로드캐스트
3. 위젯이 그 값을 읽어 그린다. 면접 D-day는 날짜를 받아 위젯이 직접 세서 자정이 지나도 맞는다.
4. 위젯을 누르면 `careercenter://widget/<화면>`으로 앱이 열리고, 플러그인이 `widgetOpen` 이벤트로 웹에 알려 그 화면(`#/today`, `#/inbox`, 면접 목표)으로 옮긴다.

**햄스터 그림**: 따로 복사하지 않는다. 웹 그림(`apps/web/public/assets/avatar/{look}-{stage}.png`)이 `cap sync`로 앱에 들어가므로,
iOS는 플러그인이 앱 안의 그림을 작게 줄여 App Group 폴더(`widget-avatar.png`)에 두고, Android는 위젯이 앱 assets(`public/assets/avatar/`)에서 바로 읽는다.

**파일**

| 위치 | 내용 |
| --- | --- |
| `mobile/ios/App/App/CareerWidgetPlugin.swift` | iOS 로컬 플러그인 |
| `mobile/ios/App/App/MainViewController.swift` | 플러그인 등록 (`SceneDelegate`와 `Main.storyboard`가 이 화면을 쓴다) |
| `mobile/ios/App/CareerWidget/` | WidgetKit 확장 (타깃 `CareerWidget`, iOS 15 이상) |
| `mobile/ios/App/App/App.entitlements`, `CareerWidget/CareerWidget.entitlements` | App Group |
| `mobile/android/app/src/main/java/app/careercenter/mobile/` | `CareerWidgetPlugin.kt`, `CareerWidgetProvider.kt`(작은 위젯, 중간 위젯), `MainActivity.kt` |
| `mobile/android/app/src/main/res/` | `layout/widget_*.xml`, `xml/career_widget_*.xml`, `values*/widget_*.xml` |

**확인하기 (iOS 시뮬레이터)**

```bash
cd platforms/mobile
npm run build:web && npx cap copy ios
cd ios/App
xcodebuild -project App.xcodeproj -scheme App -destination 'platform=iOS Simulator,name=iPhone 17' -derivedDataPath build/dd build
xcrun simctl install booted build/dd/Build/Products/Debug-iphonesimulator/App.app
xcrun simctl launch booted app.careercenter.mobile
```

앱을 한 번 연 뒤 홈 화면을 길게 눌러 편집, 위젯 추가에서 "커리어센터"를 고른다. `xcrun simctl openurl booted careercenter://widget/inbox`로 위젯을 누른 것과 같은 이동을 해 볼 수 있다.

**확인하기 (Android 에뮬레이터)**

```bash
cd platforms/mobile
npm run build:web && npx cap copy android
cd android && ./gradlew :app:installDebug
```

앱을 한 번 연 뒤 홈 화면을 길게 눌러 위젯에서 "커리어센터"를 고른다.

**실기기와 배포 전에 할 일**

- Apple Developer 계정에서 App Group `group.app.careercenter.mobile`을 만들고, 앱(`app.careercenter.mobile`)과 위젯(`app.careercenter.mobile.CareerWidget`) 두 App ID에 켠다. Xcode의 Signing에서 팀을 고르면 된다.
- 시뮬레이터는 서명 없이 App Group이 동작하지만, 실기기는 위 설정이 없으면 위젯이 빈 화면으로 보인다.

## 아직 만들지 않은 것

- 인앱 결제와 계정: 결제 수단, 가격, 환불 정책 같은 사업 결정이 먼저 필요하다.
- 기기 간 동기화: 계정이 생긴 뒤, 경험 카드와 기록을 암호화해서 서버에 저장하는 방식으로 붙인다.
