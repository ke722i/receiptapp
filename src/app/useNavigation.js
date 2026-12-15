import { useState } from 'react';

// 画面ごとの「戻る」の行き先の初期値（開いた元を覚えていないとき）
const DEFAULT_BACK = {
  receiptHistoryDetail: 'receiptHistoryList',
  myStores: 'home',
  categoryProposal: 'settings',
  reassignOther: 'settings',
  cropImage: 'receiptScanner',
};

/**
 * 今の画面と、画面ごとの「戻る」の行き先
 *  ・goTo(screen, from): screen を開く。from を渡すと、screen の「戻る」で from に帰る
 *  ・backOf(screen): screen の「戻る」の行き先
 *  'boot' = 開いた直後（保存されたログイン状態を確かめている間）
 */
export function useNavigation() {
  const [currentScreen, setCurrentScreen] = useState('boot');
  const [backTo, setBackTo] = useState({});
  const goTo = (screen, from) => {
    if (from) setBackTo((prev) => ({ ...prev, [screen]: from }));
    setCurrentScreen(screen);
  };
  const backOf = (screen) => backTo[screen] || DEFAULT_BACK[screen] || 'home';
  return { currentScreen, setCurrentScreen, goTo, backOf };
}
