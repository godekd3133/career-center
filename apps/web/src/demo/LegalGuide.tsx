/** 체험판의 약관 자리. 실제 문서를 싣지 않고, 체험판이 데이터를 어떻게 다루는지만 알린다 */
export function LegalPage(_: { doc?: string }) {
  return (
    <div className="page narrow">
      <h1>체험판 안내</h1>
      <p className="lead">체험판은 예시 데이터로만 돌아가요.</p>
      <div className="card">
        <ul className="list small">
          <li>입력한 내용은 이 브라우저 안에만 저장되고 어디로도 보내지 않아요.</li>
          <li>회사, 공고, 지원자, AI 응답은 모두 지어낸 예시예요.</li>
          <li>맨 위 "처음부터 다시 하기"를 누르면 기록이 지워져요.</li>
        </ul>
      </div>
    </div>
  );
}
