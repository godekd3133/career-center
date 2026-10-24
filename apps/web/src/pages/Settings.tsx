import { ArrowLeft } from 'lucide-react';
import { exportAll, deleteAll, useGoals, useProfile, useSettings } from '../lib/store.ts';
import { ANSWER_KIND, type AnswerKind } from '@cc/core';
import { ProviderPicker } from '../components/ProviderPicker.tsx';
import { speechRecognitionSupported } from '../lib/recorder.ts';
import { useEffect, useState } from 'react';
import { speak, voiceStatus, type VoiceStatus } from '../lib/voice.ts';

export function SettingsPage() {
  const [settings, setSettings] = useSettings();
  const [profile] = useProfile();
  const [goals] = useGoals();
  const downloadText = (name: string, text: string, type: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
  };
  const exportDoc = () => {
    const lines: string[] = ['# 내 경험 카드와 답변', ''];
    if (profile.certifications?.length) lines.push('## 자격증', ...profile.certifications.map((c) => `- ${c.name}${c.date ? ` (${c.date})` : ''}`), '');
    lines.push('## 경험 카드');
    for (const c of profile.experiences) {
      lines.push(`### ${c.title}`, [c.org, c.period].filter(Boolean).join(', '), `- 상황: ${c.situation}`, `- 한 일: ${c.action}`, `- 결과: ${c.result}`);
      if (c.evidenceUrl) lines.push(`- 결과물: ${c.evidenceUrl}`);
      lines.push('');
    }
    for (const g of goals) {
      const answers = Object.entries(g.answers ?? {});
      if (!answers.length) continue;
      lines.push(`## ${g.company} ${g.role} 답변`);
      for (const [k, v] of answers) lines.push(`### ${ANSWER_KIND[k as AnswerKind].label}`, v!.text, '');
    }
    downloadText(`내-경험-카드-${new Date().toISOString().slice(0, 10)}.md`, lines.join('\n'), 'text/markdown');
  };
  const [voice, setVoice] = useState<VoiceStatus | null>(null);
  useEffect(() => {
    voiceStatus().then(setVoice);
  }, []);
  const ENGINE = { elevenlabs: 'ElevenLabs', openai: 'OpenAI', browser: '브라우저 기본' } as const;
  const download = () => {
    const blob = new Blob([exportAll()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `career-center-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  return (
    <div className="page">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <h1>설정</h1>
      <section className="stack">
        <h2>AI 연결</h2>
        <p className="muted">
          <b>내 구독</b>은 이 PC에 로그인된 Claude Code(<code>claude</code>) 또는 Codex(<code>codex login</code>)를 써요. 앱은 비밀번호나 토큰을 받지 않아요. 휴대폰이나 웹에서는 <b>인앱 구독</b>을 써요.
        </p>
        <ProviderPicker value={settings.provider} onChange={(provider) => setSettings({ ...settings, provider })} />
      </section>
      <section className="card stack">
        <h2>면접 진행</h2>
        <div>
          <strong>코치 말투</strong>
          <p className="muted small">고칠 점은 똑같고, 말하는 방식만 달라져요.</p>
          <div className="chips">
            {(
              [
                ['cheer', '응원형'],
                ['plain', '담백형'],
                ['direct', '직설형'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} className={`chip ${(settings.coachTone ?? 'cheer') === k ? 'selected' : ''}`} onClick={() => setSettings({ ...settings, coachTone: k })}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <label className="toggle">
          <input type="checkbox" checked={settings.speakQuestions} onChange={(e) => setSettings({ ...settings, speakQuestions: e.target.checked })} /> 면접관이 질문을 소리로 읽어주기
        </label>
        <label className="toggle">
          <input type="checkbox" checked={settings.handsFree} onChange={(e) => setSettings({ ...settings, handsFree: e.target.checked })} /> 핸즈프리 모드: 질문 후 자동 녹음, 5초 침묵 시 다음 질문 (이어폰 연습용)
        </label>
        <div className="voice-box">
          <div>
            <strong>목소리와 받아쓰기</strong>
            <p className="small">
              질문 읽기: {voice ? ENGINE[voice.tts] : '확인하고 있어요'}, 받아쓰기: {voice ? ENGINE[voice.stt] : '확인하고 있어요'}
            </p>
            {voice?.stt === 'browser' && (
              <p className="muted small">
                지금은 브라우저 기본 음성을 써요. 서버 설정에 ElevenLabs나 OpenAI 키를 넣으면 사람 같은 목소리로 읽고, "음", "어"까지 정확하게 받아 적어요.
                {!speechRecognitionSupported() && ' 이 브라우저는 받아쓰기도 안 돼요. Chrome, Edge, Safari에서 열어 주세요.'}
              </p>
            )}
          </div>
          <button className="btn btn--sm" onClick={() => speak('안녕하세요. 오늘 면접에 와 주셔서 감사합니다. 먼저 간단히 자기소개 부탁드릴게요.')}>
            목소리 들어 보기
          </button>
        </div>
      </section>
      <section className="card stack">
        <h2>내 데이터</h2>
        <p className="muted small">내 정보와 면접 기록, 검사 결과는 이 기기의 브라우저에만 저장돼요. 녹음은 저장하지 않아요. 질문을 만들거나 답변을 평가할 때만 필요한 글을 고른 AI에 보내요.</p>
        <div className="row">
          <button className="btn" onClick={exportDoc}>
            경험 카드와 답변 문서로 받기
          </button>
          <button className="btn btn--ghost" onClick={download}>
            전체 백업 파일 받기
          </button>
          <button
            className="btn btn--danger"
            onClick={() => {
              if (confirm('이 기기에 저장된 내 정보와 기록을 모두 지울까요? 되돌릴 수 없어요.')) deleteAll();
            }}
          >
            모두 삭제
          </button>
        </div>
      </section>
    </div>
  );
}
