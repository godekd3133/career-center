/**
 * 만든 파일을 사용자에게 넘긴다. 휴대폰처럼 파일 공유가 되면 공유 창(캘린더, 파일, 메일로 보내기)을 열고,
 * 안 되면 내려받는다. 사용자가 공유 창을 닫으면 false.
 */
export async function saveFile(blob: Blob, name: string): Promise<boolean> {
  const file = new File([blob], name, { type: blob.type });
  const touch = matchMedia?.('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return true;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
      // 공유가 막히면 내려받기로 넘어간다
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return true;
}
