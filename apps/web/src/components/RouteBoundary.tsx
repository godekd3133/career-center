import { Component, type ReactNode } from 'react';
import { exportAll } from '../lib/store.ts';
import { localDay } from '@cc/core';
import { Coach } from './Character.tsx';
import { isChunkLoadError, reloadNow } from '../lib/chunkReload.ts';

/**
 * 화면 하나에서 그리기 오류가 나도 앱 전체가 비지 않게 받아 준다.
 * App이 화면마다 key를 바꿔 다시 만들기 때문에 다른 화면으로 가면 오류 상태도 풀린다.
 */
export class RouteBoundary extends Component<{ children: ReactNode }, { failed: boolean; chunk: boolean }> {
  state = { failed: false, chunk: false };

  static getDerivedStateFromError(error: unknown) {
    return { failed: true, chunk: isChunkLoadError(error) };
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
          <p className="muted">
            {this.state.chunk ? '화면을 받아 오지 못했어요. 연결을 확인하고 다시 불러와 주세요. 기록은 기기에 그대로 있어요.' : '기록은 기기에 그대로 있어요. 다시 불러오거나 오늘 화면으로 갈 수 있어요. 혹시 모르니 기록을 파일로 받아 둘 수도 있어요.'}
          </p>
          <div className="row center">
            <button className="btn btn--primary" onClick={reloadNow}>
              다시 불러오기
            </button>
            <button className="btn" onClick={this.goToday}>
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
