import { Sparkles } from 'lucide-react';
import { go } from '../lib/router.ts';
import { readSettings, updateProfile, useAvatar, writeSettings } from '../lib/store.ts';
import { DEBRIEF_SAMPLE, demoProfile, QUEST_SAMPLE, sampleAnswer } from './script.ts';

/** 체험 빌드에서 lib/demoSlots.ts 자리에 들어가는 화면 조각 */

export function DemoStartSkip() {
  const [, setAvatar] = useAvatar();
  const skip = () => {
    updateProfile(() => demoProfile());
    setAvatar({ look: 'a' });
    writeSettings({ ...readSettings(), onboarded: true });
    go('goal/new');
  };
  return (
    <button className="btn btn--ghost btn--block demo-skip" onClick={skip}>
      <Sparkles size={16} /> 예시 프로필로 바로 체험하기
    </button>
  );
}

export function DemoAnswerFill({ question, retry = false, onFill }: { question?: string; retry?: boolean; onFill: (text: string) => void }) {
  return (
    <div className="demo-fill">
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => onFill(sampleAnswer(question, retry))}>
        <Sparkles size={14} /> {retry ? '나아진 답 예시 넣기' : '예시 답 넣기'}
      </button>
      <span className="muted small">직접 써도 돼요. 체험판은 마이크를 쓰지 않아요.</span>
    </div>
  );
}

export function DemoQuestFill({ onFill }: { onFill: (text: string) => void }) {
  return (
    <button type="button" className="btn btn--ghost btn--sm demo-fill-one" onClick={() => onFill(QUEST_SAMPLE)}>
      <Sparkles size={14} /> 예시 결과물 넣기
    </button>
  );
}

export function DemoDebriefFill({ onFill }: { onFill: (text: string) => void }) {
  return (
    <button type="button" className="btn btn--ghost btn--sm demo-fill-one" onClick={() => onFill(DEBRIEF_SAMPLE)}>
      <Sparkles size={14} /> 예시 질문 넣기
    </button>
  );
}

/** 말하기 분석은 마이크 없이 잴 수 없어서 예시 결과만 보여 준다 */
export function DemoSpeechExample() {
  return (
    <section className="card demo-speech">
      <span className="demo-tag">말하기 분석 예시</span>
      <h3>소리 내어 답하면 이런 것도 재요</h3>
      <p className="small muted">아래 숫자는 지어낸 예시예요. 실제 앱은 내 목소리에서 직접 재요.</p>
      <div className="chips">
        <span className="chip static">1분 12초 / 1분 30초</span>
        <span className="chip static warn">말버릇 "음" 4번</span>
        <span className="chip static">끊김 2번</span>
        <span className="chip static">속도 312음절/분</span>
        <span className="chip static">전달력 74</span>
      </div>
      <p className="small">다시 답하면 "말버릇 4번에서 1번으로 줄었어요"처럼 첫 시도와 나란히 보여 드려요.</p>
    </section>
  );
}
