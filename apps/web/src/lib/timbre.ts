import type MeydaDefault from 'meyda';

/**
 * 음색: 목소리가 밝은지, 숨소리가 섞였는지. Meyda 5.6.3(MIT)로 녹음기 표본(0.1초마다 2048칸)에서 뽑는다.
 * Meyda는 녹음을 시작할 때만 불러온다 (loadMeyda, 동적 import). 첫 화면 묶음에는 들어가지 않는다.
 *
 * 값과 단위 (openSMILE ComParE 묶음의 같은 이름 특징을 참고했다. eGeMAPS에는 loudness만 있다):
 * - centroidHz: 스펙트럼 중심(spectralCentroid). 소리 에너지가 몰린 주파수의 무게중심(Hz). 높을수록 밝고 날카롭게 들린다.
 *   Meyda는 칸 번호로 주므로 sampleRate / bufferSize를 곱해 Hz로 바꾼다.
 * - flatness: 스펙트럼 평탄도(spectralFlatness). 기하평균 ÷ 산술평균(0~1). 0에 가까우면 또렷한 배음, 1에 가까우면 잡음.
 *   숨소리가 많이 섞이면 커진다.
 * - zcr: 영교차율(zcr). 파형이 0을 지난 횟수 ÷ 표본 수(0~1). 숨소리, 'ㅅ' 같은 마찰음이 많으면 커진다.
 * - loudness: 귀로 느끼는 크기(loudness의 total, 24개 바크 대역 합, sone에 가까운 상대값). 마이크마다 달라 한 답 안의 변화만 본다.
 */

export type Meyda = typeof MeydaDefault;

export interface TimbreFrame {
  centroidHz: number;
  flatness: number;
  zcr: number;
  loudness: number;
}

let loading: Promise<Meyda | null> | null = null;

/** Meyda를 한 번만 불러온다. 불러오지 못하면 null (음색 없이 녹음은 이어 간다) */
export function loadMeyda(): Promise<Meyda | null> {
  return (loading ??= import('meyda')
    .then((m) => ((m as { default?: Meyda }).default ?? (m as unknown as Meyda)) || null)
    .catch((err) => {
      console.warn('음색 분석을 불러오지 못해 건너뜁니다', err);
      loading = null;
      return null;
    }));
}

/** 한 표본(길이는 2의 거듭제곱)의 음색. 값이 하나라도 숫자가 아니면 null (완전히 조용한 칸 등) */
export function timbreOf(meyda: Meyda, buf: Float32Array, sampleRate: number): TimbreFrame | null {
  meyda.bufferSize = buf.length;
  meyda.sampleRate = sampleRate;
  const f = meyda.extract(['spectralCentroid', 'spectralFlatness', 'zcr', 'loudness'], buf) as Partial<{
    spectralCentroid: number;
    spectralFlatness: number;
    zcr: number;
    loudness: { total: number };
  }> | null;
  if (!f) return null;
  const centroidHz = ((f.spectralCentroid ?? NaN) * sampleRate) / buf.length;
  const flatness = f.spectralFlatness ?? NaN;
  const zcr = (f.zcr ?? NaN) / Math.max(1, buf.length - 1);
  const loudness = f.loudness?.total ?? NaN;
  if (![centroidHz, flatness, zcr, loudness].every(Number.isFinite)) return null;
  return {
    centroidHz: Math.round(centroidHz),
    flatness: Math.round(flatness * 10000) / 10000,
    zcr: Math.round(zcr * 10000) / 10000,
    loudness: Math.round(loudness * 100) / 100,
  };
}
