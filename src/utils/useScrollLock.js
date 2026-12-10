import { useEffect } from 'react';

// ポップアップを開いている間は、後ろの画面をスクロールさせない（全部のポップアップで使う）
//  重なって開くことがあるので、数を数えて、最後の 1 つを閉じたときに元に戻す
let locks = 0;
let before = [];

export function useScrollLock(active = true) {
  useEffect(() => {
    if (!active) return undefined;
    const root = document.documentElement;
    if (locks === 0) before = [root.style.overflow, document.body.style.overflow];
    locks += 1;
    root.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      locks -= 1;
      if (locks === 0) [root.style.overflow, document.body.style.overflow] = before;
    };
  }, [active]);
}
