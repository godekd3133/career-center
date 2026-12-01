import { KiwiBuilder, type Kiwi } from 'kiwi-nlp';
import wasmUrl from 'kiwi-nlp/dist/kiwi-wasm.wasm?url';
import { KIWI_BUILD_ARGS, readModelFiles, toMorphs } from './morph.ts';

/**
 * 기기 안 형태소 분석 Worker (morph.ts가 띄운다).
 * IndexedDB에 받아 둔 모델로 Kiwi를 한 번 만들고, 들어오는 글을 차례로 나눈다.
 * Kiwi(wasm)는 SharedArrayBuffer와 스레드를 쓰지 않아 COOP/COEP 없이도 돈다
 */

let kiwi: Promise<Kiwi> | null = null;

function load(): Promise<Kiwi> {
  kiwi ??= (async () => {
    const modelFiles = await readModelFiles();
    if (!modelFiles) throw new Error('받아 둔 모델이 없어요');
    const builder = await KiwiBuilder.create(wasmUrl);
    return builder.build({ modelFiles, ...KIWI_BUILD_ARGS });
  })().catch((err) => {
    kiwi = null;
    throw err;
  });
  return kiwi;
}

self.onmessage = async (e: MessageEvent<{ id: number; text: string }>) => {
  const { id, text } = e.data;
  try {
    const k = await load();
    self.postMessage({ id, morphs: toMorphs(k.analyze(text).tokens) });
  } catch (err) {
    self.postMessage({ id, error: String((err as Error)?.message ?? err) });
  }
};
