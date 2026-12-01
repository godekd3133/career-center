import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config.ts';

/**
 * E2E(playwright.config.ts)가 띄우는 개발 서버. 일반 개발 서버와 같고 HMR만 끈다.
 * 테스트가 연결을 끊으면(context.setOffline) HMR 연결도 끊겨 vite가 페이지를 다시 여는데, 그러면 끊긴 동안의 화면을 볼 수 없다
 */
export default mergeConfig(base, defineConfig({ server: { hmr: false } }));
