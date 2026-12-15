import { Component } from 'react';
import { reloadToLatest } from '../utils/appUpdate';

/**
 * 画面のファイル（src/app/lazyScreens.js）を読めなかったときの表示
 *  通信が切れているとき・開いたままのタブで新しい版が公開されたあと（古いファイルが無くなっている）に起きる。
 *  白い画面のままにせず、「再読み込み」で新しい版を読み直せるようにする
 */
export default class ScreenErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="boot-screen" role="alert">
        <p style={{ margin: '0 0 12px', textAlign: 'center', lineHeight: 1.6 }}>
          画面を読み込めませんでした。
          <br />
          通信を確かめてから、再読み込みしてください。
        </p>
        <button type="button" className="update-banner-button" onClick={reloadToLatest}>
          再読み込み
        </button>
      </div>
    );
  }
}
