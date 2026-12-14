# 앱 래퍼

웹 앱(`apps/web`)을 그대로 감싸서 PC와 휴대폰 앱으로 만든다. 워크스페이스 밖에 두어 웹 개발 때 무거운 의존성을 설치하지 않는다.

## 데스크톱 (Electron)

```bash
cd platforms/desktop
npm install
npm start        # 웹을 빌드하고 서버를 묶은 뒤(build:server), API 서버를 함께 띄워 앱을 연다
npm run build:server   # 서버만 다시 묶는다 (server-dist/index.mjs)
npm run dev      # 저장소 맨 위에서 npm run dev로 띄운 웹(4410번 포트)에 창만 붙인다
```

- 앱이 API 서버(`apps/server`)를 이 컴퓨터의 `127.0.0.1:4412`에 띄우고(`CC_API_PORT`로 바꿀 수 있다) 그 주소로 창을 연다. 루프백에서만 들으니 공개 모드로 돌지 않는다.
- 서버는 `build-server.mjs`가 esbuild로 묶은 `server-dist/index.mjs`를 Electron 안의 Node(`ELECTRON_RUN_AS_NODE`)로 돌린다. 그래서 이 컴퓨터에 Node가 없어도 된다. 묶음이 없으면 저장소 소스를 `npx tsx`로 띄운다(개발용). 네이티브 모듈(sharp, kiwi-nlp, sherpa-onnx-node)은 묶지 않고 저장소 맨 위 `node_modules`에서 읽어서, 설치 파일을 만들 때는 이 모듈들을 함께 실어야 한다.
- 이 컴퓨터에 로그인된 Claude Code(`claude`)나 Codex(`codex login`)로 "내 구독"을 쓸 수 있다.
- 서버가 쓰는 데이터(`CC_DATA_HOME`)는 운영체제의 앱 데이터 폴더 아래 `data`에 둔다.
- 저장소 맨 위에서 `npm run models`로 모델을 받아 두면 서버 안 받아쓰기(sherpa-onnx)와 형태소 분석(Kiwi)도 이 컴퓨터 안에서 돈다. 자세한 건 [음성과 말하기 분석](../docs/wiki/음성과-말하기-분석.md)에 있다.
- 알림은 앱이 켜져 있는 동안만 컴퓨터 알림으로 온다. 창을 닫으면 앱이 끝나서 알림도 멈춘다.
- 남은 일: 트레이 상주(창을 닫아도 알림), 설치 파일 만들기(electron-builder), 자동 업데이트.

## 모바일 (Capacitor)

```bash
cd platforms/mobile
npm install
npm run ios          # 웹을 빌드해 넣고 Xcode를 연다
npm run android      # 웹을 빌드해 넣고 Android Studio를 연다
```

`ios/`와 `android/`는 이미 추가되어 있다. 홈 화면 위젯과 로컬 플러그인이 붙어 있어서 `npx cap add`로 다시 만들면 그 설정이 사라지니 지우지 않는다.

**플러그인**

| 플러그인 | 하는 일 |
| --- | --- |
| `@capacitor/local-notifications` | 기기 알림 예약 (`apps/web/src/lib/notify.ts`) |
| `@capacitor/push-notifications` | iOS 서버 푸시(APNs). 앱이 닫혀 있어도 새 공고 알림을 받는다 (`notify.ts`의 `registerApns`, 서버 `apps/server/src/apns.ts`). 안드로이드는 Firebase 설정이 없어 부르지 않는다 |
| `@capacitor/filesystem`, `@capacitor/share` | 만든 파일(리포트 PDF, Word, 캘린더 .ics)을 캐시 폴더에 쓰고 공유 창으로 넘긴다 (`apps/web/src/lib/download.ts`의 `saveFile`) |
| `@capacitor/haptics` | 누를 때 가벼운 떨림 (`apps/web/src/lib/motion.ts`) |
| 로컬 `CareerWidget` (iOS, Android) | 홈 화면 위젯에 요약을 쓰고, 위젯을 눌러 연 화면을 웹에 알린다 |
| 로컬 `DriveMode` (iOS만) | 운전 모드. 화면 꺼짐 막기, 차 블루투스로 듣고 말하는 오디오 세션, 전화나 시리로 끊기면 알리기, 화면이 잠겨도 질문 읽기와 녹음을 앱이 이어 가기(`DriveRunner`). 그래서 `Info.plist`의 `UIBackgroundModes`에 `audio`가 있다 |

웹은 `@capacitor/core`를 쓰지 않고, 앱이 넣어 주는 `window.Capacitor`로 플러그인을 부른다. 플러그인을 더하거나 뺀 뒤에는 `npx cap sync`로 iOS(`ios/App/CapApp-SPM/Package.swift`)와 Android(`android/capacitor.settings.gradle`, `android/app/capacitor.build.gradle`)에 반영한다. 이 파일들은 Capacitor가 만들어서 손으로 고치지 않는다.

**서버 주소**

휴대폰 앱의 화면은 앱 안 주소(iOS `capacitor://localhost`, Android `https://localhost`)에서 열려서 API 서버와 주소가 다르다. 그래서 웹을 빌드할 때 `VITE_API_BASE`에 서버 주소를 넣는다.

- 값은 빌드 결과에 굳는다. 앱 안에서 서버 주소를 바꾸는 설정은 없으니, 주소가 바뀌면 다시 빌드한다. 이 주소를 `/api` 요청 앞에 붙이는 일은 `apps/web/src/main.tsx`와 `apps/web/src/lib/api.ts`의 `apiUrl()`이 맡는다.
- 다른 주소에서 부르는 요청이라 서버의 `CC_CORS_ORIGINS`에 앱 주소가 있어야 한다.
- 휴대폰에서는 CLI 로그인을 쓸 수 없어서 AI는 서버 키로 쓰는 커리어센터 AI를 쓴다. 자세한 건 [AI 연결](../docs/wiki/AI-연결.md)에 있다.

알림은 `@capacitor/local-notifications`로 기기에 예약해서 앱을 열지 않아도 온다. 얼마나 미리 거는지, 아침 추천 공고 알림, 알림을 눌렀을 때 가는 화면은 [플랫폼](../docs/wiki/플랫폼.md#알림)에 있다.

남은 일: App Store 심사, 인앱 결제, Android 출시 준비(릴리스 서명, `versionCode`는 아직 1, `AndroidManifest.xml`에 마이크 권한 `RECORD_AUDIO`가 아직 없다).

**새 공고 서버 푸시 (APNs)**

예약 알림은 기기에 직접 잡지만, 새 공고는 서버가 한 시간마다 찾아서 APNs로 보낸다. 알림을 켜면 앱이 APNs 토큰을 `/api/push/apns`로 등록하고, 관심 직무를 `/api/push/interest`로 맞춘다. 서버에 키가 없으면 등록이 503으로 끝나고 앱은 열 때 확인하는 알림함만 쓴다.

1. Apple Developer → Certificates, Identifiers & Profiles → Keys에서 Apple Push Notifications service(APNs)를 켠 키를 만들고 `.p8` 파일을 받는다 (한 번만 받을 수 있다). Key ID와 Team ID를 적어 둔다.
2. 앱 id `app.careercenter.mobile`에 Push Notifications 기능이 켜져 있어야 한다. Xcode 자동 서명이면 `App.entitlements`의 `aps-environment`를 보고 켜 준다.
3. 서버 환경 변수: `APNS_KEY_PATH`(.p8 경로, 주인만 읽게 `chmod 600`), `APNS_KEY_ID`, `APNS_TEAM_ID`, 필요하면 `APNS_TOPIC`(기본 `app.careercenter.mobile`).
4. TestFlight 앱은 출시용 APNs, Xcode로 바로 깐 앱은 개발용 APNs 토큰을 받는다. 서버는 출시용으로 먼저 보내고 `BadDeviceToken`이면 개발용으로 다시 보내서 기기마다 기억한다.
5. 설정 → 알림 → 시험 알림을 누르면 APNs로 보내 본다. 앱을 닫고 받아지면 된 것이다.

## iOS TestFlight 올리기

**빌드 번호**: `mobile/ios/App/App.xcodeproj/project.pbxproj`의 `CURRENT_PROJECT_VERSION`이 빌드 번호다(지금 17). 올릴 때마다 하나씩 올리고, 앱(`App`)과 위젯(`CareerWidget`) 타깃의 Debug, Release 네 곳을 같은 숫자로 바꾼다. 앱 버전은 `MARKETING_VERSION`(지금 1.0)이다. 두 타깃의 `Info.plist`가 이 두 값을 그대로 읽는다.

**올리는 순서**

```bash
cd platforms/mobile
VITE_API_BASE=<API 서버 주소> npm run build:web            # 서버 주소를 넣어 웹을 빌드
npx cap sync ios                                          # 웹과 플러그인을 iOS 프로젝트에 넣기
cd ios/App
xcodebuild -project App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -archivePath build/App.xcarchive \
  -allowProvisioningUpdates DEVELOPMENT_TEAM=<팀 ID> archive
xcodebuild -exportArchive -archivePath build/App.xcarchive \
  -exportOptionsPlist build/export.plist -exportPath build/output -allowProvisioningUpdates
xcrun altool --upload-app -t ios -f build/output/App.ipa --apiKey <키 ID> --apiIssuer <발급자 ID>
```

- `project.pbxproj`에는 팀이 적혀 있지 않아서 archive 때 `DEVELOPMENT_TEAM`을 함께 넘긴다. 서명은 자동 서명이다.
- `mobile/ios/App/build/`는 git에 올라가지 않으니(`mobile/ios/.gitignore`) `build/export.plist`는 처음 한 번 만든다. `method`는 `app-store-connect`, `signingStyle`은 `automatic`, `destination`은 `export`, `teamID`는 팀 ID로 둔다.
- 업로드에 쓰는 App Store Connect API 키 파일(.p8)과 키 ID, 발급자 ID는 저장소에 넣지 않는다.
- 암호화 수출 규정 답은 `Info.plist`의 `ITSAppUsesNonExemptEncryption`을 `false`로 넣어 미리 해 두었다.
- 실기기에서 위젯이 보이려면 아래 "실기기와 배포 전에 할 일"의 App Group 설정이 먼저 있어야 한다.

## 홈 화면 위젯

휴대폰 홈 화면에 오늘 할 일 하나, 가장 가까운 면접 D-day, 나와 맞는 새 공고 수(알림함의 안 읽은 공고), 내 햄스터와 레벨을 보여 준다.

iOS는 "오늘의 커리어센터"와 "오늘의 추천 공고" 두 위젯이 있고 iOS 16부터는 잠금 화면에도 놓을 수 있다. Android는 작은 위젯(2x2)과 중간 위젯(4x2)만 있다. 위젯마다 보여 주는 내용은 [플랫폼](../docs/wiki/플랫폼.md#홈-화면-위젯)에 있다.

**흐름**

1. 웹(`apps/web/src/lib/widget.ts`)이 요약 JSON을 만든다. `App.tsx`에서 부르는 `useHomeWidget()`가 데이터가 바뀔 때마다(`cc-store`) 다시 계산하고, 바뀐 게 있을 때만 넘긴다.
2. 로컬 플러그인 `CareerWidget.update({ summary })`가 네이티브 공유 저장소에 쓴다. 일반 브라우저와 데스크톱 앱에서는 부르지 않는다.
   - iOS: App Group `group.app.careercenter.mobile`의 UserDefaults, 다 쓰면 `WidgetCenter.shared.reloadAllTimelines()`
   - Android: SharedPreferences `career_widget`, 다 쓰면 위젯 갱신 브로드캐스트
3. 위젯이 그 값을 읽어 그린다. 면접 D-day와 공고 마감은 날짜를 받아 위젯이 직접 세서 자정이 지나도 맞는다.
4. 위젯을 누르면 `careercenter://widget/<화면>`으로 앱이 열리고, 플러그인이 `widgetOpen` 이벤트로 웹에 알려 그 화면(`#/today`, `#/inbox`, `#/jobs/<공고 id>`, 면접 목표 등)으로 옮긴다.

**햄스터 그림**: 따로 복사하지 않는다. 웹 그림(`apps/web/public/assets/avatar/{look}-{stage}.webp`)이 `cap sync`로 앱에 들어가므로,
iOS는 플러그인이 앱 안의 그림을 작게 줄여 App Group 폴더(`widget-avatar.png`)에 두고, Android는 위젯이 앱 assets(`public/assets/avatar/`)에서 바로 읽는다. 다만 지금 `CareerWidgetProvider.kt`는 그림을 `.png` 이름으로 찾아서, Android 위젯에는 내 햄스터 대신 기본 그림(`widget_preview_hamster`)이 보인다.

**파일**

| 위치 | 내용 |
| --- | --- |
| `mobile/ios/App/App/CareerWidgetPlugin.swift` | iOS 로컬 플러그인 |
| `mobile/ios/App/App/MainViewController.swift` | 플러그인 등록 (`SceneDelegate`와 `Main.storyboard`가 이 화면을 쓴다), 운전 모드 플러그인 `DriveMode` |
| `mobile/ios/App/CareerWidget/` | WidgetKit 확장 (타깃 `CareerWidget`, iOS 15 이상). `CareerWidget.swift`에 두 위젯이 함께 있다 |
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

앱을 한 번 연 뒤 홈 화면을 길게 눌러 편집, 위젯 추가에서 "커리어센터"를 고른다. `xcrun simctl openurl booted careercenter://widget/inbox`로 위젯을 누른 것과 같은 이동을 해 볼 수 있다. 서버를 부르는 화면까지 보려면 TestFlight 순서처럼 `VITE_API_BASE`를 주고 웹을 빌드한다.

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

- 인앱 결제: 플랜과 서버의 사용량 계산은 있지만 결제는 아직 테스트 결제(`store: 'test'`)만 받는다. App Store(StoreKit)와 Google Play 결제는 `apps/web/src/lib/payments.ts` 자리에 붙이고, 서버 `/api/plan/buy`가 그 영수증을 확인하게 한다.
- 계정: 아직 없다. 기기 간 동기화는 계정 없이 동기화 코드 하나로 잇는다(`apps/web/src/lib/sync.ts`).
