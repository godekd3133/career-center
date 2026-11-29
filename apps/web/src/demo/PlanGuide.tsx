import { Coach } from '../components/Character.tsx';

/** 체험판의 "AI와 구독" 자리. 연결하거나 결제하지 않고 안내만 한다 */
export function PlanPage() {
  return (
    <div className="page narrow">
      <h1>AI와 구독</h1>
      <Coach pose="wave" size={96} />
      <p className="lead">체험판은 미리 쓴 AI 응답 예시를 재생해요. 어떤 AI에도 연결하지 않고, 결제도 없어요.</p>
      <div className="card">
        <h3>실제 앱에서는</h3>
        <ul className="list small">
          <li>커리어센터 AI를 설정 없이 바로 쓸 수 있어요.</li>
          <li>쓰고 있는 Claude나 ChatGPT 구독을 연결해 쓸 수도 있어요.</li>
          <li>공고와 내 답을 실제로 읽고 평가해요.</li>
        </ul>
      </div>
      <a className="btn btn--primary" href="#/goals">
        체험 이어 가기
      </a>
    </div>
  );
}
