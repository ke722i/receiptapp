import { useEffect, useState } from 'react';
import { needsTutorial, markTutorialSeen } from '../utils/tutorial';

/** 使い方の紹介: アカウントごとに、最初の 1 回だけ出す。あとは、設定の「使い方を見る」から開く（utils/tutorial.js） */
export function useTutorial({ userId, loggedIn }) {
  const [openFor, setOpenFor] = useState(''); // 開いているときの userId（アカウントが変わったら閉じる）
  useEffect(() => {
    if (!loggedIn || !userId) return undefined;
    let cancelled = false;
    needsTutorial(userId).then((need) => {
      if (need && !cancelled) setOpenFor(userId);
    });
    return () => {
      cancelled = true;
    };
  }, [loggedIn, userId]);
  const show = () => setOpenFor(userId);
  const close = () => {
    setOpenFor('');
    markTutorialSeen(userId);
  };
  return { isOpen: loggedIn && openFor === userId, show, close };
}
