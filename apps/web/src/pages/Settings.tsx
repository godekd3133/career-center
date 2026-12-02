import { readTheme, setTheme, type Theme } from '../lib/theme.ts';
import { deleteEverything, joinSync, startSync, stopSync, syncNow, syncStalled, syncState } from '../lib/sync.ts';
import { reloadAfterSave } from '../lib/chunkReload.ts';
import { toast } from '../lib/celebrate.ts';
import { Bell, Database, Mic, RefreshCw, Sprout, Users, Zap } from 'lucide-react';
import { exportAll, importAll, readSessions, useGoals, useProfile, useSettings } from '../lib/store.ts';
import { ANSWER_KIND, localDay, parseBackup, QUIET_EVENING_DEFAULT, QUIET_WORK_DEFAULT, voiceCsv, voiceRows, type AnswerKind } from '@cc/core';
import { speechRecognitionSupported } from '../lib/recorder.ts';
import { prefersTyped, setPrefersTyped } from '../lib/answerMode.ts';
import { AnswerModePick } from '../components/AnswerModePick.tsx';
import { useEffect, useRef, useState } from 'react';
import { SYNC_FOCUS_KEY } from '../components/SyncNudge.tsx';
import { PeerShareSettings } from '../components/PeerShare.tsx';
import { WorkingSetting } from '../components/GrowthCard.tsx';
import { RecallSeenStats } from '../components/RecallChip.tsx';
import { forgetPeer, hasPeerShared, usePeerConsent } from '../lib/peer.ts';
import { MenuList, SubHead } from '../components/MenuList.tsx';
import { InfoSheet } from '../components/unfold/InfoSheet.tsx';
import { apiBase, speak, voiceStatus, type VoiceStatus } from '../lib/voice.ts';
import { clearModel, deviceEnv, downloadAsk, downloadModel, KIWI_APPROX_BYTES, modelState, onModelState, readMorphPref, writeMorphPref, type ModelState, type MorphPref } from '../lib/morph.ts';
import { isNativeApp } from '../lib/download.ts';
import { disableNotifications, enableNotifications, notifyEnabled, notifySupported, syncReminders, testNotification } from '../lib/notify.ts';
import { AnswerTimeOptions } from '../components/AnswerTimeOptions.tsx';

const SAMPLE_LINE = '안녕하세요. 오늘 면접에 와 주셔서 감사합니다. 먼저 간단히 자기소개 부탁드릴게요.';

/** 면접관마다 목소리가 달라요. 하나씩 눌러 들어 본다 */
const INTERVIEWERS: { label: string; style: 'warm' | 'deep' | 'poker' | 'pressure'; voice: number; line: string }[] = [
  { label: '다정한 면접관', style: 'warm', voice: 0, line: SAMPLE_LINE },
  { label: '꼬리를 무는 면접관', style: 'deep', voice: 0, line: '방금 말씀하신 부분에서 직접 하신 일은 정확히 어디까지인가요?' },
  { label: '무표정한 면접관', style: 'poker', voice: 0, line: '네. 다음 질문입니다. 본인의 약점을 하나만 말씀해 주세요.' },
  { label: '압박 면접관', style: 'pressure', voice: 0, line: '그건 팀 성과 아닌가요? 본인이 직접 줄인 시간은 몇 분이었죠?' },
  { label: '다대일 면접 두 번째 면접관', style: 'warm', voice: 1, line: '저도 하나 여쭤볼게요. 팀에서 의견이 갈렸을 때 어떻게 정리하셨나요?' },
  { label: '다대일 면접 세 번째 면접관', style: 'warm', voice: 2, line: '마지막으로, 입사하면 처음 석 달 동안 무엇을 해 보고 싶으세요?' },
];

function InterviewerVoices() {
  const [playing, setPlaying] = useState<number | null>(null);
  const play = async (i: number) => {
    setPlaying(i);
    const v = INTERVIEWERS[i];
    await speak(v.line, v.style, v.voice);
    setPlaying((p) => (p === i ? null : p));
  };
  // 여섯 줄을 설정 화면에 늘어놓지 않고, 한 줄을 누르면 아래에서 올라오는 창에서 골라 듣는다
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="voice-row voice-open" onClick={() => setOpen(true)}>
        <span>면접관 목소리 들어 보기</span>
        <span className="small muted">{INTERVIEWERS.length}가지</span>
      </button>
      {open && (
        <InfoSheet title="면접관 목소리" sub="면접관마다 목소리가 달라요. 처음 들을 때는 목소리를 만드느라 몇 초 걸려요." onClose={() => setOpen(false)}>
          <div className="voice-list">
            {INTERVIEWERS.map((v, i) => (
              <button key={v.label} className="voice-row" onClick={() => void play(i)} aria-pressed={playing === i}>
                <span>
                  {v.label}
                  <span className="small muted voice-line">"{v.line}"</span>
                </span>
                <span className="small muted">{playing === i ? '듣는 중' : '들어 보기'}</span>
              </button>
            ))}
          </div>
        </InfoSheet>
      )}
    </>
  );
}

/** 설정 하위 화면. 한 화면에 모두 늘어놓지 않고 주제마다 따로 연다 (#/me/settings/<key>) */
export type SettingsSection = 'interview' | 'notify' | 'growth' | 'sync' | 'peer' | 'data';

const SECTION_TITLE: Record<SettingsSection, string> = {
  interview: '면접 진행',
  notify: '알림',
  growth: '나의 성장',
  sync: '기기 간 동기화',
  peer: '다른 지원자와 나누기',
  data: '내 데이터',
};

export function SettingsPage({ section }: { section?: string }) {
  const key = section && section in SECTION_TITLE ? (section as SettingsSection) : null;
  if (!key) return <SettingsHub />;
  return (
    <div className="page">
      <SubHead back="#/me/settings" backLabel="설정" title={SECTION_TITLE[key]} />
      {key === 'interview' && <InterviewSettings />}
      {key === 'notify' && <NotifySettings />}
      {key === 'growth' && (
        <div className="set-block">
          <div className="card">
            <WorkingSetting />
          </div>
        </div>
      )}
      {key === 'sync' && <SyncSection />}
      {key === 'peer' && <PeerShareSettings bare />}
      {key === 'data' && <DataSettings />}
    </div>
  );
}

const TONE_LABEL = { cheer: '응원형', plain: '담백형', direct: '직설형' } as const;

/** 설정 첫 화면: 자주 바꾸는 화면 밝기만 바로 두고, 나머지는 주제별 줄로 모은다 */
function SettingsHub() {
  const [settings] = useSettings();
  const [theme, setThemeState] = useState<Theme>(readTheme());
  const consent = usePeerConsent();
  const [sync, setSync] = useState(syncState());
  useEffect(() => {
    const on = () => setSync(syncState());
    window.addEventListener('cc-sync', on);
    return () => window.removeEventListener('cc-sync', on);
  }, []);
  const notifyOn = notifyEnabled();
  return (
    <div className="page">
      <SubHead back="#/me" backLabel="나" title="설정" />
      <MenuList
        rows={[
          {
            key: 'ai',
            title: 'AI와 구독',
            sub: settings.provider === 'demo' ? '지금은 AI 없이 쓰고 있어요' : '쓸 AI 고르기, 햄스터 힘, 플랜',
            icon: <Zap size={20} strokeWidth={2.4} />,
            href: '#/me/plan',
            accent: true,
          },
        ]}
      />
      <div className="set-block">
        <h2>화면</h2>
        <div className="card">
          <div className="chips">
            {(
              [
                ['light', '밝게'],
                ['dark', '어둡게'],
                ['auto', '기기 설정 따르기'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} className={`chip ${theme === k ? 'selected' : ''}`} onClick={() => { setTheme(k); setThemeState(k); }}>
                {l}
              </button>
            ))}
          </div>
        </div>
      </div>
      <MenuList
        title="연습과 알림"
        rows={[
          { key: 'interview', title: '면접 진행', sub: `${TONE_LABEL[settings.coachTone ?? 'cheer']} 코치, ${prefersTyped() ? '글로 답하기' : '말로 답하기'}`, icon: <Mic size={19} />, href: '#/me/settings/interview' },
          { key: 'notify', title: '알림', sub: notifyOn ? (settings.dailyTime ? `매일 ${settings.dailyTime}에 3분 면접` : '면접 전후와 새 공고') : '앱을 닫아 둬도 받으려면 켜 주세요', value: notifyOn ? '켜짐' : '꺼짐', icon: <Bell size={19} />, href: '#/me/settings/notify' },
          { key: 'growth', title: '나의 성장', sub: '한 주에 한 번 알림, 일하는 중인지', icon: <Sprout size={19} />, href: '#/me/settings/growth' },
        ]}
      />
      <MenuList
        title="내 기록"
        rows={[
          { key: 'sync', title: '기기 간 동기화', sub: '휴대폰과 컴퓨터에서 같은 기록 쓰기', value: sync ? (syncStalled(sync) ? '멈춤' : '켜짐') : '꺼짐', icon: <RefreshCw size={19} />, href: '#/me/settings/sync' },
          { key: 'peer', title: '다른 지원자와 나누기', sub: '받은 질문을 이름 없이 나누고 견주기', value: consent ? '나누는 중' : '꺼짐', icon: <Users size={19} />, href: '#/me/settings/peer' },
          { key: 'data', title: '내 데이터', sub: '문서와 백업 파일로 받기, 모두 지우기', icon: <Database size={19} />, href: '#/me/settings/data' },
        ]}
      />
      <nav className="set-legal" aria-label="약관과 정책">
        <a href="#/legal/privacy">개인정보처리방침</a>
        <a href="#/legal/terms">이용약관</a>
      </nav>
      {/* 개발 서버에서만: 내 기록 인용 칩이 보인 횟수 */}
      {import.meta.env.DEV && <RecallSeenStats />}
    </div>
  );
}

/** 면접 진행: 말투와 답하는 방법, 질문 듣기와 시간, 목소리 */
function InterviewSettings() {
  const [settings, setSettings] = useSettings();
  const [voice, setVoice] = useState<VoiceStatus | null>(null);
  useEffect(() => {
    voiceStatus().then(setVoice);
  }, []);
  const READ_LABEL = (e: VoiceStatus['tts']) => (e === 'browser' ? '기기 기본 목소리' : '사람 같은 목소리');
  const HEAR_LABEL = (e: VoiceStatus['stt']) => (e === 'browser' ? '기기 기본 받아쓰기' : e === 'local' ? '이 컴퓨터 안의 꼼꼼한 받아쓰기' : '꼼꼼한 받아쓰기');
  return (
    <>
      <section className="set-block">
        <h2>말투와 답하는 방법</h2>
        <div className="card">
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
          <AnswerModeSetting />
        </div>
      </section>
      <section className="set-block">
        <h2>질문 듣기와 시간</h2>
        <div className="card">
          <label className="toggle">
            <input type="checkbox" checked={settings.speakQuestions} onChange={(e) => setSettings({ ...settings, speakQuestions: e.target.checked })} /> 면접관이 질문을 소리 내어 읽어 주기
          </label>
          <label className="toggle">
            <input type="checkbox" checked={settings.handsFree} onChange={(e) => setSettings({ ...settings, handsFree: e.target.checked })} />
            <span className="toggle-text">
              손 대지 않고 연습하기
              <span className="muted small">질문이 끝나면 바로 녹음하고, 말을 마친 뒤 3초쯤 조용하면 다음 질문으로 넘어가요. 이어폰을 끼고 연습할 때 좋아요.</span>
            </span>
          </label>
          {/* 질문 듣기만 하기, 답 시간, 생각할 시간, 말 막힘과 되풀이 빼기 (이 기기에만) */}
          <AnswerTimeOptions speakQuestions={settings.speakQuestions} />
        </div>
      </section>
      <section className="set-block">
        <h2>목소리와 받아쓰기</h2>
        <div className="card">
          <div className="voice-box">
            <p className="small">{voice ? `질문은 ${READ_LABEL(voice.tts)}로 읽고, 답변은 ${HEAR_LABEL(voice.stt)}로 받아 적어요.` : '목소리를 확인하고 있어요.'}</p>
            {voice?.stt === 'browser' && !speechRecognitionSupported() && <p className="muted small">이 브라우저는 받아쓰기가 안 돼요. Chrome, Edge, Safari에서 열어 주세요.</p>}
            {(!voice || voice.tts === 'browser') && (
              <button className="btn btn--sm" onClick={() => speak(SAMPLE_LINE)}>
                목소리 들어 보기
              </button>
            )}
          </div>
          {voice && voice.tts !== 'browser' && <InterviewerVoices />}
          {voice && !voice.morph && !!voice.morphDownload && <DeviceMorphSetting bytes={voice.morphDownload} />}
        </div>
      </section>
    </>
  );
}

/** 알림: 켜기, 받을 알림 고르기, 조용히 받기 */
function NotifySettings() {
  const [settings, setSettings] = useSettings();
  const [goals] = useGoals();
  const [notifyOn, setNotifyOn] = useState(notifyEnabled());
  const [notifyMsg, setNotifyMsg] = useState('');
  const support = notifySupported();
  const toggleNotify = async () => {
    setNotifyMsg('');
    try {
      if (notifyOn) {
        await disableNotifications();
        setNotifyOn(false);
      } else {
        await enableNotifications();
        setNotifyOn(true);
        if (settings.dailyTime === undefined) setSettings({ ...settings, dailyTime: '20:00' });
        // 연습 시간이 이미 있으면 설정이 바뀌지 않아 App이 다시 맞추지 않으니 바로 예약한다
        await syncReminders(goals, settings.dailyTime ?? '20:00');
      }
    } catch (e) {
      setNotifyMsg((e as Error).message);
    }
  };
  return (
    <>
      <p className="lead sub-lead">면접 전날 밤, 면접 직전, 면접 끝난 뒤, 매일 3분 면접, 나와 맞는 새 공고를 알려 드려요.</p>
      <section className="set-block">
        <h2>앱 밖 알림</h2>
        <div className="card">
          {!support.ok ? (
            <p className="small">{support.reason}</p>
          ) : (
            <>
              <p className="muted small">켜 두면 앱을 닫아 둬도 받을 수 있어요.</p>
              <div className="row">
                <button className={`btn ${notifyOn ? 'btn--ghost' : 'btn--primary'}`} onClick={toggleNotify}>
                  {notifyOn ? '알림 끄기' : '알림 켜기'}
                </button>
                {notifyOn && (
                  <button className="btn btn--ghost btn--sm" onClick={() => testNotification().catch((e) => setNotifyMsg(e.message))}>
                    시험 알림 받기
                  </button>
                )}
              </div>
              {notifyOn && (
                <label className="toggle">
                  <input type="checkbox" checked={!!settings.dailyTime} onChange={(e) => setSettings({ ...settings, dailyTime: e.target.checked ? '20:00' : null })} />
                  매일 3분 면접 알림
                  {settings.dailyTime && <input type="time" className="time-inline" value={settings.dailyTime} onChange={(e) => setSettings({ ...settings, dailyTime: e.target.value })} />}
                </label>
              )}
              {notifyMsg && <div className="alert">{notifyMsg}</div>}
            </>
          )}
        </div>
      </section>
      <section className="set-block">
        <h2>공고 알림</h2>
        <div className="card">
          <label className="toggle">
            <input type="checkbox" checked={settings.jobAlerts !== false} onChange={(e) => setSettings({ ...settings, jobAlerts: e.target.checked })} />
            나와 맞는 새 공고 알림
          </label>
          <label className="toggle">
            <input type="checkbox" checked={settings.savedDeadlineAlerts !== false} onChange={(e) => setSettings({ ...settings, savedDeadlineAlerts: e.target.checked })} />
            저장한 공고 마감 알림 (하루 한 번까지)
          </label>
        </div>
      </section>
      <section className="set-block">
        <h2>조용히 받기</h2>
        <div className="card">
          <QuietNotifySettings />
        </div>
      </section>
      {support.ok && <p className="muted small set-note">알림을 보내려고 알림 시간과 짧은 문구, 새 공고를 찾을 희망 직무와 기술만 저장해요. 알림을 끄면 바로 지워요.</p>}
    </>
  );
}

/** 내 데이터: 받기, 되돌리기, 지우기 */
function DataSettings() {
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
    downloadText(`내-경험-카드-${localDay()}.md`, lines.join('\n'), 'text/markdown');
  };
  // 말로 답한 답마다 잰 목소리 높낮이, 크기, 쉼을 표(CSV)로 받는다. 엑셀이나 분석 도구에서 여러 답을 견줄 때 쓴다
  const exportVoice = () => {
    const rows = voiceRows(readSessions());
    if (!rows.length) return toast('아직 목소리 데이터가 없어요', '모의면접에서 말로 답하면 쌓여요');
    downloadText(`목소리-데이터-${localDay()}.csv`, voiceCsv(rows), 'text/csv;charset=utf-8');
    toast('목소리 데이터를 받았어요', `말로 답한 답 ${rows.length}개`);
  };
  const download = () => {
    const blob = new Blob([exportAll()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `career-center-${localDay()}.json`;
    a.click();
  };
  const [restoreMsg, setRestoreMsg] = useState('');
  const restore = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setRestoreMsg('');
    try {
      const text = await file.text();
      parseBackup(text);
      const ask = syncState()
        ? '백업 파일의 내용으로 바꿀까요? 지금 기록은 백업 내용으로 바뀌고, 동기화한 다른 기기에도 그대로 퍼져요.'
        : '백업 파일의 내용으로 바꿀까요? 지금 이 기기의 기록은 백업 내용으로 바뀌어요.';
      if (!confirm(ask)) return;
      const { labels } = await importAll(text);
      toast('백업 파일로 되돌렸어요', labels.join(', '));
    } catch (e) {
      setRestoreMsg((e as Error).message);
    }
  };
  // 브라우저가 저장 공간을 정리할 때 이 앱의 기록을 지우지 않게 요청한다 (사용자가 눌렀을 때만 묻는다)
  const [persist, setPersist] = useState<'unknown' | 'ask' | 'kept'>('unknown');
  useEffect(() => {
    void navigator.storage?.persisted?.().then((p) => setPersist(p ? 'kept' : 'ask'));
  }, []);
  const askPersist = async () => {
    const ok = await navigator.storage.persist().catch(() => false);
    setPersist(ok ? 'kept' : 'ask');
    if (!ok) toast('브라우저가 허락하지 않았어요', '홈 화면에 추가하면 허락받기 쉬워요');
  };
  const removeAll = async () => {
    const synced = !!syncState();
    const ask = synced
      ? '내 정보와 기록을 모두 지울까요? 동기화한 다른 기기와 금고에서도 지워져요. 되돌릴 수 없어요.'
      : '이 기기에 저장된 내 정보와 기록을 모두 지울까요? 되돌릴 수 없어요.';
    if (!confirm(ask)) return;
    // 다른 지원자와 나눈 것도 서버에서 지운다. 이용권이 지워지면 다시는 지울 수 없어서, 실패하면 여기서 멈추고 묻는다
    while (hasPeerShared()) {
      const ok = await forgetPeer().then(
        () => true,
        () => false,
      );
      if (ok) break;
      if (confirm('다른 지원자와 나눈 내용을 서버에서 지우지 못했어요. 다시 해 볼까요?')) continue;
      if (!confirm('이대로 지우면 나눈 받은 질문은 서버에 남고, 나중에 이 앱에서 지울 수 없어요. 그래도 이 기기의 기록을 모두 지울까요?')) return;
      break;
    }
    const { vaultCleared } = await deleteEverything();
    if (synced && !vaultCleared) alert('이 기기의 기록은 지웠어요. 금고는 서버에 연결하지 못해 지우지 못했어요. 다른 기기에서 동기화를 끄고 모두 삭제해 주세요.');
    location.hash = '#/';
    // 지우기를 디스크에 다 쓴 뒤에 새로 불러온다 (먼저 불러오면 지운 기록이 되살아난다)
    reloadAfterSave();
  };
  return (
    <>
      <p className="lead sub-lead">
        {syncState() ? '내 기록은 이 기기의 브라우저에 저장되고, 동기화를 켜 두어서 잠근 채로 저희 서버에도 올라가요.' : '내 기록은 이 기기의 브라우저에 저장돼요.'}
      </p>
      <section className="set-block">
        <h2>파일로 받기</h2>
        <div className="card">
          <div className="row">
            <button className="btn" onClick={exportDoc}>
              경험 카드와 답변 문서로 받기
            </button>
            <button className="btn btn--ghost" onClick={exportVoice}>
              목소리 데이터 표로 받기
            </button>
          </div>
        </div>
      </section>
      <section className="set-block">
        <h2>백업</h2>
        <div className="card">
          <div className="row">
            <button className="btn btn--ghost" onClick={download}>
              전체 백업 파일 받기
            </button>
            <label className="btn btn--ghost">
              백업 파일로 되돌리기
              <input type="file" accept="application/json,.json" hidden onChange={(e) => void restore(e.currentTarget)} />
            </label>
          </div>
          {restoreMsg && <div className="alert" role="alert">{restoreMsg}</div>}
          {persist === 'ask' && (
            <p className="muted small">
              브라우저는 저장 공간이 모자라거나 오래 쓰지 않으면 기록을 지울 수 있어요.{' '}
              <button className="link-btn" onClick={() => void askPersist()}>
                이 기기에서 지우지 않게 하기
              </button>
            </p>
          )}
          {persist === 'kept' && <p className="muted small">이 브라우저가 기록을 함부로 지우지 않게 해 뒀어요.</p>}
        </div>
      </section>
      <section className="set-block">
        <h2>모두 지우기</h2>
        <div className="card">
          <p className="muted small">내 정보와 면접 기록, 검사 결과를 모두 지워요. 되돌릴 수 없어요.</p>
          <div className="row">
            <button className="btn btn--danger" onClick={() => void removeAll()}>
              모두 삭제
            </button>
          </div>
        </div>
      </section>
      <p className="muted small set-note">답 녹음은 다시 듣기용으로 이 기기에만 최근 30개까지 남고 서버로 보내지 않아요. 질문을 만들거나 답변을 평가할 때만 필요한 글을 고른 AI에 보내요.</p>
    </>
  );
}

/** 기기 간 동기화: 계정 없이 코드 하나로 잇는다 */
function SyncSection() {
  const [state, setState] = useState(syncState());
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [reveal, setReveal] = useState(false);
  // 끄기 전에 코드를 보여 주고 한 번 더 묻는다 (코드를 잃으면 다시 이을 수 없다)
  const [askOff, setAskOff] = useState(false);
  useEffect(() => {
    const on = () => setState(syncState());
    window.addEventListener('cc-sync', on);
    return () => window.removeEventListener('cc-sync', on);
  }, []);
  // 보관함 안내에서 켜고 넘어왔으면 코드를 보여 주며 이 칸으로 내려온다
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    try {
      if (!sessionStorage.getItem(SYNC_FOCUS_KEY)) return;
      sessionStorage.removeItem(SYNC_FOCUS_KEY);
    } catch {
      return;
    }
    setReveal(true);
    const t = window.setTimeout(() => sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
    return () => window.clearTimeout(t);
  }, []);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setMsg('');
    try {
      await fn();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section ref={sectionRef} id="sync" className="card stack set-sync">
      <p className="muted small">휴대폰과 컴퓨터에서 같은 기록을 이어서 써요. 켜면 기록을 이 기기에서 동기화 코드로 잠근 뒤 저희 서버(일본 오사카에 있는 Oracle Cloud)에 올려요. 코드는 서버로 보내지 않아서 저희도 열어 볼 수 없어요. 180일 동안 쓰지 않으면 지워져요.</p>
      {state ? (
        <>
          <div className="sync-code">
            <span className="small muted">내 동기화 코드</span>
            <code>{reveal ? state.code : state.code.replace(/[A-Z0-9]/g, '•')}</code>
            <div className="row">
              <button className="btn btn--sm" onClick={() => setReveal(!reveal)}>
                {reveal ? '가리기' : '코드 보기'}
              </button>
              <button
                className="btn btn--sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(state.code);
                  toast('코드를 복사했어요', '다른 기기에 붙여 넣어 주세요');
                }}
              >
                복사하기
              </button>
            </div>
          </div>
          {syncStalled(state) && (
            <div className="alert" role="alert">
              <strong>동기화가 멈췄어요</strong>
              <br />
              {state.tooLarge ? `${state.lastError} 기록을 지우면 저절로 다시 맞춰요.` : `${state.failures}번 연속으로 맞추지 못했어요. ${state.lastError ?? ''} 지금 맞추기로 다시 해 볼 수 있어요.`}
            </div>
          )}
          <p className="small">{state.lastSyncedAt ? `마지막으로 ${new Date(state.lastSyncedAt).toLocaleString('ko-KR')}에 맞췄어요.` : '아직 맞추지 않았어요.'}</p>
          <div className="row">
            <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => run(async () => { const n = await syncNow(); toast('기기를 맞췄어요', n ? `${n}개 항목을 가져왔어요` : '이미 최신이에요'); })}>
              {busy ? '맞추고 있어요…' : '지금 맞추기'}
            </button>
            {!askOff && (
              <button className="btn btn--ghost btn--sm" onClick={() => { setReveal(true); setAskOff(true); }}>
                이 기기에서 끄기
              </button>
            )}
          </div>
          {askOff && (
            <div className="alert stack" role="alert">
              <p className="small">끄기 전에 위 코드를 적어 두세요. 끈 뒤에 이 기기를 다시 이으려면 이 코드가 필요해요. 다른 기기와 서버에 있는 기록은 그대로 남아요.</p>
              <div className="row">
                <button className="btn btn--danger btn--sm" onClick={() => { stopSync(); setAskOff(false); setReveal(false); toast('이 기기의 동기화를 껐어요'); }}>
                  동기화 끄기
                </button>
                <button className="btn btn--ghost btn--sm" onClick={() => setAskOff(false)}>
                  그대로 두기
                </button>
              </div>
            </div>
          )}
          <p className="muted small">코드는 비밀번호처럼 다뤄 주세요. 코드를 잃어버리면 다른 기기에서 기록을 다시 열 수 없어요.</p>
        </>
      ) : (
        <>
          <button className="btn" disabled={busy} onClick={() => run(async () => { await startSync(); setReveal(true); toast('동기화를 켰어요', '코드를 다른 기기에 넣으면 이어져요'); })}>
            이 기기에서 동기화 켜기
          </button>
          <div className="row">
            <input value={input} aria-label="다른 기기의 동기화 코드" placeholder="다른 기기의 코드 (XXXX-XXXX-...)" onChange={(e) => setInput(e.target.value)} />
            <button className="btn btn--sm" disabled={busy || !input.trim()} onClick={() => run(async () => { const n = await joinSync(input); toast('다른 기기와 이었어요', `${n}개 항목을 가져왔어요`); })}>
              코드로 잇기
            </button>
          </div>
        </>
      )}
      {msg && !(state && syncStalled(state) && state.lastError === msg) && <div className="alert">{msg}</div>}
    </section>
  );
}

type Span = { start: string; end: string };

/** 티 안 나게 알리기와 알림이 오지 않는 시간대. 회사에서나 저녁 자리에서 잠금 화면에 면접 이야기가 뜨지 않게 */
function QuietNotifySettings() {
  const [settings, setSettings] = useSettings();
  const span = (key: 'quietWork' | 'quietEvening', label: string, fallback: Span) => {
    const v = settings[key];
    const set = (next: Span | null) => setSettings({ ...settings, [key]: next });
    return (
      <label className="toggle">
        <input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked ? { ...fallback } : null)} />
        {label}
        {v && (
          <>
            <input type="time" className="time-inline" aria-label={`${label} 시작`} value={v.start} onChange={(e) => set({ ...v, start: e.target.value })} />
            <span>~</span>
            <input type="time" className="time-inline" aria-label={`${label} 끝`} value={v.end} onChange={(e) => set({ ...v, end: e.target.value })} />
          </>
        )}
      </label>
    );
  };
  const anyQuiet = !!settings.quietWork || !!settings.quietEvening;
  return (
    <>
      <label className="toggle">
        <input type="checkbox" checked={!!settings.notifyDiscreet} onChange={(e) => setSettings({ ...settings, notifyDiscreet: e.target.checked })} />
        티 안 나게 알리기
      </label>
      {settings.notifyDiscreet && <p className="muted small">잠금 화면에는 "오늘 메모"처럼만 보여요. 누르면 원래 보려던 화면이 열려요. 홈 화면 위젯에서도 회사 이름과 면접 날짜를 숨겨요.</p>}
      {span('quietWork', '근무 시간엔 알림 받지 않기', QUIET_WORK_DEFAULT)}
      {span('quietEvening', '저녁 약속 시간도 막기', QUIET_EVENING_DEFAULT)}
      {anyQuiet && (
        <>
          <label className="toggle">
            <input type="checkbox" checked={!!settings.quietWeekends} onChange={(e) => setSettings({ ...settings, quietWeekends: e.target.checked })} />
            주말에도 막기
          </label>
          <p className="muted small">막은 시간에 올 알림은 끝나자마자 보내요. 밤 11시가 넘으면 다음 날 아침 8시에 보내요. 면접 직전 알림처럼 미루면 늦는 건 막은 시간이 시작되기 전에 보내요.</p>
        </>
      )}
      <p className="muted small">잠금 화면에 내용을 아예 안 보이게 하려면 휴대폰 설정에서 알림 미리보기를 "잠금 해제 시"로 바꿔 주세요.</p>
    </>
  );
}

/** 모의면접을 말로 시작할지 글로 시작할지. 처음 면접장 앞에서 고른 값을 여기서도 바꾼다 */
function AnswerModeSetting() {
  const [typed, setTyped] = useState(prefersTyped);
  return (
    <div className="answer-mode-setting">
      <strong>모의면접 답하는 방법</strong>
      <p className="muted small">면접을 이 방법으로 시작해요. 면접 중에도 바꿀 수 있어요.</p>
      <AnswerModePick
        compact
        typed={typed}
        onChange={(t) => {
          setTyped(t);
          setPrefersTyped(t);
        }}
      />
    </div>
  );
}

/**
 * 기기 안 문장 분석 (lib/morph.ts). 서버에 형태소 분석기가 없을 때만 보인다.
 * 켜면 모델을 한 번 받아 두고, 끄면 받아 둔 모델을 지운다. 와이파이가 아닌 게 확실하면 받기 전에 묻는다
 */
function DeviceMorphSetting({ bytes }: { bytes: number }) {
  const [pref, setPref] = useState<MorphPref>(readMorphPref);
  const [model, setModel] = useState<ModelState | null>(null);
  useEffect(() => {
    void modelState().then((m) => {
      setModel(m);
      // 켜 두었는데 받다가 끊겼으면(앱을 닫는 등) 이어서 받는다. 휴대폰이면 데이터를 쓸 수 있어 다시 묻고, 싫다고 하면 끈다
      if (readMorphPref() === 'on' && m.phase === 'none') {
        const ask = downloadAsk(deviceEnv(isNativeApp()), Math.round((bytes || KIWI_APPROX_BYTES) / 1_000_000));
        if (!ask || confirm(ask)) void downloadModel(apiBase(), bytes);
        else {
          writeMorphPref('off');
          setPref('off');
        }
      }
    });
    return onModelState(setModel);
  }, [bytes]);
  const mb = Math.round((bytes || KIWI_APPROX_BYTES) / 1_000_000);
  const ready = model?.phase === 'ready';
  const on = model?.phase !== 'failed' && (pref === 'on' || (pref === 'auto' && (ready || model?.phase === 'downloading')));
  const toggle = async (next: boolean) => {
    if (next) {
      const ask = downloadAsk(deviceEnv(isNativeApp()), mb);
      if (ask && !confirm(ask)) return;
      writeMorphPref('on');
      setPref('on');
      if (!ready) void downloadModel(apiBase(), bytes);
    } else {
      writeMorphPref('off');
      setPref('off');
      await clearModel();
    }
  };
  const note =
    model?.phase === 'downloading'
      ? `받고 있어요 ${Math.min(99, Math.floor((model.loaded / Math.max(1, model.total)) * 100))}%`
      : ready
        ? '받아 뒀어요. 답과 글은 이 기기 밖으로 보내지 않고 나눠요.'
        : model?.phase === 'failed'
          ? '받지 못했어요. 연결을 확인하고 다시 켜 주세요.'
          : `처음 한 번 ${mb}MB를 받아요. 와이파이에서 켜 주세요.`;
  return (
    <label className="toggle">
      <input type="checkbox" checked={on} disabled={model?.phase === 'downloading'} onChange={(e) => void toggle(e.target.checked)} />
      <span className="toggle-text">
        이 기기에서 문장 분석하기
        <span className="muted small">말끝을 흐린 곳과 길게 이어 붙인 문장을 더 정확히 세요. {note}</span>
      </span>
    </label>
  );
}
