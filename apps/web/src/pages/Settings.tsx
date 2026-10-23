import { exportAll, deleteAll, useSettings } from '../lib/store.ts';
import { ProviderPicker } from '../components/ProviderPicker.tsx';
import { speechRecognitionSupported } from '../lib/recorder.ts';

export function SettingsPage() {
  const [settings, setSettings] = useSettings();
  const download = () => {
    const blob = new Blob([exportAll()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `career-center-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  return (
    <div className="page">
      <h1>설정</h1>
      <section className="stack">
        <h2>AI 연결</h2>
        <p className="muted">
          <b>내 구독</b>은 이 PC에 로그인된 Claude Code(<code>claude</code>) 또는 Codex(<code>codex login</code>)를 사용합니다. 앱은 비밀번호나 토큰을 받지 않아요. 모바일·웹 배포에서는 <b>인앱 구독</b>을 사용합니다.
        </p>
        <ProviderPicker value={settings.provider} onChange={(provider) => setSettings({ ...settings, provider })} />
      </section>
      <section className="card stack">
        <h2>면접 진행</h2>
        <label className="toggle">
          <input type="checkbox" checked={settings.speakQuestions} onChange={(e) => setSettings({ ...settings, speakQuestions: e.target.checked })} /> 면접관이 질문을 소리로 읽어주기
        </label>
        <label className="toggle">
          <input type="checkbox" checked={settings.handsFree} onChange={(e) => setSettings({ ...settings, handsFree: e.target.checked })} /> 핸즈프리 모드 — 질문 후 자동 녹음, 5초 침묵 시 다음 질문 (이어폰 연습용)
        </label>
        <p className="muted small">음성 인식: {speechRecognitionSupported() ? '이 브라우저에서 사용 가능' : '이 브라우저는 지원하지 않습니다 (Chrome·Edge·Safari 권장)'}</p>
      </section>
      <section className="card stack">
        <h2>내 데이터</h2>
        <p className="muted small">프로필·면접 기록·검사 결과는 이 기기의 브라우저에만 저장됩니다. 녹음 파일은 저장하지 않습니다. AI 연결을 쓰면 질문 생성·평가 시점에 필요한 텍스트만 선택한 AI로 전달됩니다.</p>
        <div className="row">
          <button className="btn" onClick={download}>
            전체 내보내기 (JSON)
          </button>
          <button
            className="btn btn--danger"
            onClick={() => {
              if (confirm('이 기기에 저장된 프로필·면접 기록·검사 결과를 모두 지울까요? 되돌릴 수 없습니다.')) deleteAll();
            }}
          >
            모두 삭제
          </button>
        </div>
      </section>
    </div>
  );
}
