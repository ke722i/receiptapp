import { useCallback, useEffect, useState } from 'react';
import { syncNoticeStates } from '../utils/noticeSync';
import { syncUserPrefs } from '../utils/userPrefs';

/**
 * DB の記録（既読・閉じた・OK と、お気に入り・検索履歴・「その他」の自動移動の記録など）を、端末にそろえる
 *  ログインしたとき、ホーム・通知の画面を開いたとき、アプリに戻ったとき
 * @param {() => void} onNoticesChanged 既読などが変わったとき
 * @param {() => void} onPrefsChanged お気に入りなどが変わったとき
 * @returns {{ syncStates: () => Promise, prefsVersion: number }} prefsVersion は、検索履歴などを読み直すための番号
 */
export function useStateSync({ userId, loggedIn, currentScreen, onNoticesChanged, onPrefsChanged }) {
  const [prefsVersion, setPrefsVersion] = useState(0);
  const syncStates = useCallback(() => {
    const notices = syncNoticeStates(userId).then((changed) => {
      if (changed) onNoticesChanged();
    });
    const prefs = syncUserPrefs(userId).then((changed) => {
      if (!changed) return;
      setPrefsVersion((v) => v + 1);
      onPrefsChanged();
    });
    return Promise.all([notices, prefs]);
  }, [userId, onNoticesChanged, onPrefsChanged]);

  useEffect(() => {
    if (loggedIn && (currentScreen === 'home' || currentScreen === 'notices')) syncStates();
  }, [loggedIn, currentScreen, syncStates]);
  useEffect(() => {
    if (!loggedIn) return undefined;
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncStates();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loggedIn, syncStates]);

  return { syncStates, prefsVersion };
}
