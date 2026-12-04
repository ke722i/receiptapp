import { useSyncExternalStore } from 'react';
import './errorBanner.css';
import Icon from '../icon/icon';
import { subscribeErrorBanner, peekErrorBanner, closeErrorBanner } from '../../utils/errorBanner';

/** エラーのとき、画面の上に出る、赤いお知らせ（utils/errorBanner.js の showErrorBanner で出す） */
export default function ErrorBanner() {
  const error = useSyncExternalStore(subscribeErrorBanner, peekErrorBanner);
  if (!error) return null;
  return (
    <div key={error.id} className="error-banner" role="alert">
      <Icon name="alert" size={18} />
      <span className="error-banner-text">{error.message}</span>
      <button type="button" className="error-banner-button" onClick={closeErrorBanner}>
        閉じる
      </button>
    </div>
  );
}
