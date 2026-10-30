import { Component, type ReactNode } from 'react';
import { exportAll } from '../lib/store.ts';
import { localDay } from '@cc/core';
import { Coach } from './Character.tsx';

/**
 * 화면 하나에서 그리기 오류가 나도 앱 전체가 비지 않게 받아 준다.
 * App이 화면마다 key를 바꿔 다시 만들기 때문에 다른 화면으로 가면 오류 상태도 풀린다.
 */
export class RouteBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('화면을 그리다 멈췄어요', error);
  }

  private goToday = () => {
    if (location.hash === '#/today' || location.hash === '' || location.hash === '#/') this.setState({ failed: false });
    else location.hash = '#/today';
  };

  private download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([exportAll()], { type: 'application/json' }));
    a.download = `career-center-${localDay()}.json`;
    a.click();
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page narrow">
        <div className="empty card" role="alert">
          <Coach pose="think" size={100} />
          <h2>이 화면을 열지 못했어요</h2>
          <p className="muted">기록은 기기에 그대로 있어요. 오늘 화면으로 가거나, 혹시 모르니 기록을 파일로 받아 둘 수 있어요.</p>
          <div className="row center">
            <button className="btn btn--primary" onClick={this.goToday}>
              오늘로 가기
            </button>
            <button className="btn" onClick={this.download}>
              데이터 내보내기
            </button>
          </div>
        </div>
      </div>
    );
  }
}
