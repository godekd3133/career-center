import type { ComponentType } from 'react';

/**
 * 체험판(apps/web/vite.demo.config.ts)만 채우는 자리. 일반 빌드에서는 모두 null이라 아무것도 그리지 않는다.
 * 체험 빌드는 이 파일을 src/demo/slots.tsx로 바꿔 끼운다.
 */
export const DemoStartSkip: ComponentType | null = null;
export const DemoAnswerFill: ComponentType<{ question?: string; retry?: boolean; onFill: (text: string) => void }> | null = null;
export const DemoQuestFill: ComponentType<{ onFill: (text: string) => void }> | null = null;
export const DemoDebriefFill: ComponentType<{ onFill: (text: string) => void }> | null = null;
export const DemoSpeechExample: ComponentType | null = null;
