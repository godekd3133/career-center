import { useState } from 'react';
import { Copy, Mail, MessageSquareText } from 'lucide-react';
import { INQUIRY_TOPICS, inquiryMessage, vagueConditions, type Goal, type InquiryChannel, type InquiryTopic } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { toast } from '../lib/celebrate.ts';
import '../inquiry.css';

/**
 * 조건 문의 문장: 공고에 근무 시간이 "협의"로 적혀 있어도 전화하기 어려울 때, 문자나 이메일로 보낼 문장을 만든다.
 * 고른 것만 넣고 AI는 쓰지 않는다. 공고에 흐리게 적힌 조건은 미리 골라 둔다.
 */
export function InquiryCard({ goal, postingText }: { goal: Goal; postingText: string }) {
  const j = useJourney();
  const vague = vagueConditions(postingText);
  const [topics, setTopics] = useState<InquiryTopic[]>(vague.length ? vague : ['hours']);
  const [channel, setChannel] = useState<InquiryChannel>('sms');
  const msg = inquiryMessage({ company: goal.company, role: goal.posting?.role ?? goal.role, topics, channel, name: j.profile.name, vague });
  const full = channel === 'email' ? `제목: ${msg.subject}\n\n${msg.body}` : msg.body;
  const toggle = (t: InquiryTopic) => setTopics((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(full);
      toast('문의 문장을 복사했어요', channel === 'sms' ? '문자 앱에 붙여 넣어 보내면 돼요' : '메일에 붙여 넣어 보내면 돼요');
    } catch {
      toast('복사하지 못했어요', '글을 길게 눌러 직접 복사해 주세요');
    }
  };

  return (
    <section className="card inquiry" aria-label="근무 조건 문의 문장">
      <div className="inquiry-head">
        <MessageSquareText size={20} aria-hidden />
        <div>
          <strong>전화 말고 글로 근무 조건 묻기</strong>
          <p className="small muted">
            {vague.length ? '공고에 협의로 적힌 조건이 있어요. ' : ''}궁금한 것만 고르면 문자나 메일로 보낼 문장을 만들어 드려요.
          </p>
        </div>
      </div>
      <div className="chips" role="group" aria-label="물어볼 것">
        {INQUIRY_TOPICS.map((t) => (
          <button key={t.id} className={`chip ${topics.includes(t.id) ? 'selected' : ''}`} aria-pressed={topics.includes(t.id)} onClick={() => toggle(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="inquiry-channel" role="group" aria-label="보내는 방법">
        <button className={`chip ${channel === 'sms' ? 'selected' : ''}`} aria-pressed={channel === 'sms'} onClick={() => setChannel('sms')}>
          <MessageSquareText size={14} /> 문자
        </button>
        <button className={`chip ${channel === 'email' ? 'selected' : ''}`} aria-pressed={channel === 'email'} onClick={() => setChannel('email')}>
          <Mail size={14} /> 이메일
        </button>
      </div>
      {topics.length > 0 ? (
        <>
          <pre className="inquiry-text">{full}</pre>
          {!j.profile.name.trim() && <p className="small muted">(이름)은 내 이름으로 바꿔서 보내 주세요.</p>}
          <button className="btn btn--primary btn--sm" onClick={() => void copy()}>
            <Copy size={14} /> 복사하기
          </button>
        </>
      ) : (
        <p className="small muted">물어볼 것을 하나 이상 골라 주세요.</p>
      )}
    </section>
  );
}
