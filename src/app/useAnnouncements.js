import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchAnnouncements,
  announcementKey,
  loadClosedAnnouncements,
  saveClosedAnnouncements,
  loadConfirmedAnnouncements,
  saveConfirmedAnnouncements,
} from '../utils/announcements';
import { pushNoticeStates } from '../utils/noticeSync';

const POLL_MS = 30000; // お知らせを読み直す間隔（ログインしている間）

/**
 * 管理者が配信したお知らせ（小・中・高）。ログインしている間は、30 秒ごと・アプリに戻ったとき・ホームを開いたときに読む（軽い問い合わせ）
 *  小 = 通知の画面 / 中 = ホームのスライド（「✕」で閉じても、通知の画面に残る） / 高 = ポップアップ（「OK」を押すまで）
 *  reloadStates: 閉じた・OK の記録を、端末の控えから読み直す（DB とそろえたあと）
 */
export function useAnnouncements({ userId, loggedIn, currentScreen }) {
  const [announcements, setAnnouncements] = useState([]);
  const request = useRef(0);
  const refresh = useCallback(() => {
    const requestId = ++request.current;
    fetchAnnouncements().then((list) => {
      if (requestId === request.current) setAnnouncements(list); // 古い問い合わせの結果は使わない
    });
  }, []);
  useEffect(() => {
    if (!loggedIn) return undefined;
    refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loggedIn, refresh]);
  useEffect(() => {
    if (currentScreen === 'home') refresh();
  }, [currentScreen, refresh]);

  // 中: 「✕」で閉じたものは、ホームに出さない
  const [closedVersion, setClosedVersion] = useState(0);
  const closed = useMemo(() => loadClosedAnnouncements(userId), [userId, closedVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const homeAnnouncements = announcements.filter((a) => a.level === 'mid' && !closed.includes(announcementKey(a)));
  const closeAnnouncement = (a) => {
    saveClosedAnnouncements(userId, [...closed, announcementKey(a)]);
    setClosedVersion((v) => v + 1);
    pushNoticeStates('closed', [announcementKey(a)], true);
  };

  // 高: 「OK」を押していない、いちばん新しいものを、ポップアップで出す
  const [confirmedVersion, setConfirmedVersion] = useState(0);
  const confirmed = useMemo(() => loadConfirmedAnnouncements(userId), [userId, confirmedVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const popupAnnouncement = loggedIn
    ? announcements.find((a) => a.level === 'high' && !confirmed.includes(announcementKey(a)))
    : null;
  const confirmAnnouncement = (a) => {
    saveConfirmedAnnouncements(userId, [...confirmed, announcementKey(a)]);
    setConfirmedVersion((v) => v + 1);
    pushNoticeStates('confirmed', [announcementKey(a)], true);
  };

  const reloadStates = useCallback(() => {
    setClosedVersion((v) => v + 1);
    setConfirmedVersion((v) => v + 1);
  }, []);

  return { announcements, homeAnnouncements, closeAnnouncement, popupAnnouncement, confirmAnnouncement, reloadStates };
}
