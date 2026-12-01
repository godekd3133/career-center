import { Lock } from 'lucide-react';
import { syncState } from '../lib/sync.ts';
import '../aiPrivacy.css';

/**
 * 쓴 글이 어디로 가는지 한 줄 (경험 카드 쓰기, 예전 자소서 넣기, 말로 털어놓기, 공백기 답 만들기).
 * "AI 회사 정책을 따른다"는 "가져갈 수 있다"로 들려서, 실제로 일어나는 일만 쉬운 말로 쓴다.
 * - 기록은 이 기기에만 있고, AI를 쓸 때만 그 내용이 AI 회사로 간다. 서버는 AI 요청 내용을 남기지 않는다 (개인정보처리방침 1조 나항)
 * - AI 회사가 학습에 쓰지 않는다고는 약속하지 않는다. 고른 AI에 따라 다르기 때문 (5조 나항)
 * - 동기화 보관함은 lib/sync.ts 그대로: 이 기기에서 동기화 코드로 잠근 뒤 올리고, 코드는 서버로 보내지 않는다. 180일 쓰지 않으면 지운다
 */
export function AiPrivacyNote({ spoken = false }: { spoken?: boolean }) {
  const synced = !!syncState();
  return (
    <details className="ai-privacy small">
      <summary>
        <Lock size={13} aria-hidden />
        <span>
          {spoken ? '말한 내용은 이 기기에만 있고, 받아 적거나 짚어 볼 때만 AI 회사로 가요.' : '쓴 글은 이 기기에만 있고, AI를 쓸 때만 그 글이 AI 회사로 가요.'} 이름과 회사 이름은 빼고 써도 연습에는 지장 없어요.
        </span>
      </summary>
      <p>저희 서버는 AI에 보낸 글을 저장하지 않고, 저희도 그 글을 AI 학습에 쓰지 않아요. 다만 AI 회사가 받은 글을 어떻게 다루는지는 고른 AI마다 달라서, 저희가 대신 약속할 수는 없어요.</p>
      <p>걱정되면 사람 이름, 회사 이름, 거래처 이름을 "A사", "팀장님"처럼 바꿔 써 주세요. 질문과 짚어 주는 말은 그대로 나와요.</p>
      <p>
        {synced ? '기기 간 동기화를 켜 두어서 기록이 저희 서버(일본 오사카에 있는 Oracle Cloud)에도 올라가요.' : '기기 간 동기화를 켜면 기록이 저희 서버(일본 오사카에 있는 Oracle Cloud)에도 올라가요.'} 이 기기에서 동기화 코드로 잠근 뒤에 올리고, 코드는 서버로 보내지 않아서 저희도 열어 볼 수 없어요. 180일 동안 쓰지 않으면 지워져요.
      </p>
      <a href="#/legal/privacy">개인정보처리방침 보기</a>
    </details>
  );
}
