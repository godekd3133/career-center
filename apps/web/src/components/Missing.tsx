import { Coach } from './Character.tsx';

/** 없는 주소나 지워진 기록으로 들어왔을 때. 돌아갈 곳을 함께 보여 준다 */
export function Missing({ title, detail, href = '#/today', label = '오늘 화면으로 가기' }: { title: string; detail: string; href?: string; label?: string }) {
  return (
    <div className="page">
      <div className="empty-card">
        <Coach pose="think" size={88} />
        <p>
          <strong>{title}</strong>
        </p>
        <p className="muted">{detail}</p>
        <a className="btn btn--primary" href={href}>
          {label}
        </a>
      </div>
    </div>
  );
}
