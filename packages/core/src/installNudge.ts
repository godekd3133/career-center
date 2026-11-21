/**
 * 홈 화면에 추가 안내. 안드로이드 휴대폰(갤럭시 등) 브라우저로 들어온 사람에게만 한 번 보여 준다.
 * - 안드로이드 앱이 아직 없어서, 매번 주소를 치지 않게 웹을 홈 화면에 앱처럼 올려 두게 돕는다
 * - 이미 홈 화면 앱으로 열었거나, 휴대폰 앱이나 데스크톱이면 보이지 않는다
 * - 어떤 브라우저인지에 따라 누를 곳이 달라서 안내 문구를 고른다. 크롬처럼 설치 창을 띄울 수 있으면 버튼 하나로 끝난다
 */

export type InstallBrowser = 'chrome' | 'samsung' | 'in-app' | 'other';

export interface InstallEnv {
  userAgent: string;
  /** 홈 화면 앱(standalone)으로 열렸는지 */
  standalone: boolean;
  /** 휴대폰 앱 래퍼나 데스크톱 앱 안인지 */
  native: boolean;
  /** 이미 한 번 보여 줬는지 */
  seen: boolean;
}

export const isAndroid = (ua: string) => /Android/i.test(ua);

/** 안드로이드에서 어떤 브라우저인지 (안내 문구를 고르려고) */
export function installBrowser(ua: string): InstallBrowser {
  // 카카오톡, 네이버, 인스타그램 같은 앱 안 브라우저는 홈 화면에 추가가 없다
  if (/KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|\bLine\/|DaumApps|everytimeApp|; wv\)/i.test(ua)) return 'in-app';
  if (/SamsungBrowser/i.test(ua)) return 'samsung';
  if (/Chrome\/\d+/i.test(ua) && !/EdgA|OPR|Whale|Firefox/i.test(ua)) return 'chrome';
  return 'other';
}

export function installNudgeDue(env: InstallEnv): boolean {
  return !env.seen && !env.native && !env.standalone && isAndroid(env.userAgent);
}

/** 설치 창을 띄울 수 없을 때 보여 줄 누르는 곳 안내 한 줄 */
export function installSteps(browser: InstallBrowser): string {
  switch (browser) {
    case 'chrome':
      return '오른쪽 위 점 세 개를 누르고 "홈 화면에 추가"나 "앱 설치"를 눌러 주세요.';
    case 'samsung':
      return '아래쪽 줄 세 개 메뉴를 누르고 "현재 페이지 추가", "홈 화면"을 차례로 눌러 주세요.';
    case 'in-app':
      return '지금은 다른 앱 안에서 열려 있어서 홈 화면에 추가할 수 없어요. 메뉴에서 "다른 브라우저로 열기"를 눌러 크롬이나 삼성 인터넷에서 열어 주세요.';
    default:
      return '브라우저 메뉴에서 "홈 화면에 추가"를 찾아 눌러 주세요.';
  }
}
