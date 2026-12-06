import { useEffect, useRef } from 'react';
import { questionsWaitText, recommendMock } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { useSettings } from '../lib/store.ts';
import { useBusy } from '../lib/useBusy.ts';
import { go } from '../lib/router.ts';
import { createMockSession, plannedMockTarget } from '../lib/mockStart.ts';
import { Coach } from '../components/Character.tsx';
import '../interviewEntrance.css';

const STYLE_LABEL = { warm: '다정한 면접관', deep: '꼬리를 무는 면접관', poker: '무표정한 면접관', pressure: '압박 면접관' } as const;

/**
 * 모의면접 입구(#/mock/<목표 id>). 앱 곳곳의 "면접장 들어가기"가 여기로 온다.
 * 추천대로 질문을 받아 바로 면접장 앞으로 보낸다. 설정 화면을 거치지 않는다.
 * 기다리는 동안에도 면접장 앞과 같은 어두운 무대를 보여 줘서, 들어가는 길이 한 번에 이어진다
 */
export function MockGatePage({ goalId }: { goalId: string }) {
  const j = useJourney();
  const [settings] = useSettings();
  const goal = j.goals.find((g) => g.id === goalId);
  const { error, run } = useBusy();
  const started = useRef(false);

  useEffect(() => {
    if (!goal || started.current) return;
    // 회사를 아직 안 알아봤으면 목표 화면이 알아보기부터 안내한다
    if (!goal.research) return void window.location.replace(`#/goal/${goal.id}`);
    const target = plannedMockTarget(goal, j.sessions);
    if (!target) return void window.location.replace(`#/debate/${goal.id}`);
    started.current = true;
    void run(async (signal) => {
      const id = await createMockSession(goal, target, settings.provider, signal);
      // 뒤로 가기를 누르면 이 대기 화면이 아니라 원래 있던 화면으로 가게 주소를 바꿔 끼운다
      if (id) window.location.replace(`#/interview/${id}`);
    });
  }, [goal?.id]);

  if (!goal)
    return (
      <div className="page">
        <p className="muted">이 목표를 찾지 못했어요.</p>
        <button className="btn" onClick={() => go('goals')}>
          목표 보기
        </button>
      </div>
    );

  const plan = recommendMock(goal, j.sessions);
  const back = () => (history.length > 1 ? history.back() : go('today'));
  return (
    <div className="room room--lobby">
      <div className="iv-lobby iv-gate" role="status" aria-live="polite">
        <div className="iv-lobby-stage">
          <div className="iv-door" aria-hidden />
          <div className="iv-lobby-coach">
            <Coach pose="think" size={170} />
          </div>
        </div>
        <span className="iv-lobby-tag">모의면접</span>
        <h1 className="iv-lobby-title">
          {goal.company} {goal.role}
        </h1>
        {error ? (
          <>
            <div className="alert iv-mic-alert">{error}</div>
            <div className="iv-gate-actions">
              <button
                className="btn btn--primary btn--lg"
                onClick={() => {
                  started.current = false;
                  window.location.reload();
                }}
              >
                다시 해 보기
              </button>
              <button className="btn btn--ghost" onClick={() => go(`goal/${goal.id}/practice`)}>
                방식 바꿔서 하기
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="iv-lobby-sub">{STYLE_LABEL[plan.style]}이 내 서류를 읽고 물어볼 질문을 고르고 있어요</p>
            <span className="iv-gate-dots" aria-hidden>
              <i />
              <i />
              <i />
            </span>
            <p className="iv-gate-wait small">{questionsWaitText(settings.provider)}</p>
            <button className="iv-gate-cancel" onClick={back}>
              다음에 할게요
            </button>
          </>
        )}
      </div>
    </div>
  );
}
