import { CalendarClock, ChevronRight, FileText, Mic } from 'lucide-react';
import { prepPillars, type PillarKey } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import './myPrep.css';

const ICON: Record<PillarKey, typeof FileText> = { resume: FileText, interview: Mic, schedule: CalendarClock };

/** 오늘 화면 "내 준비": 이력서 준비, 면접 준비, 모든 과정을 내 데이터 한 줄씩으로 보여 주고 그 자리로 보낸다 */
export function MyPrep() {
  const j = useJourney();
  const rows = prepPillars({ goals: j.goals, cards: j.cards, sessions: j.sessions, quests: j.quests });
  const name = j.profile.name.trim();
  return (
    <section className="card my-prep" aria-label="내 준비">
      <strong className="my-prep-head">{name ? `${name}님을 위해 챙기고 있어요` : '나를 위해 챙기고 있어요'}</strong>
      <ul>
        {rows.map((r) => {
          const Icon = ICON[r.key];
          return (
            <li key={r.key}>
              <a href={r.href}>
                <span className={`my-prep-icon my-prep-icon--${r.key}`} aria-hidden>
                  <Icon size={18} />
                </span>
                <span className="my-prep-text">
                  <span className="small muted">{r.label}</span>
                  <span>{r.line}</span>
                </span>
                <ChevronRight size={18} className="my-prep-go" aria-hidden />
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
