import { useEffect, useRef } from 'react';
import { runAutoReassign } from '../utils/reassignRun';
import { showUndoToast } from '../utils/undoToast';

/**
 * ホームを開いたとき（アカウントごとに 1 回）、登録済みの商品を、自動で直す
 *  1. カテゴリ表の商品が増えていれば、「その他」の商品を、確実なものだけ移す（utils/reassignRun.js）
 *  2. 印字名の辞書が増えていれば、「未選択・商品名なし」を直す（utils/dictionaryFix.js）。「元に戻す」を出す
 *     辞書は大きいので、ここで初めて読む（最初の表示を遅くしない）
 *  先に、DB の記録（印・移さない明細）を端末にそろえる（別の端末で、もう移した分を、重ねて移さない）
 */
export function useAutoFixes({ userId, currentScreen, syncStates, onRunsChanged }) {
  const checked = useRef('');
  useEffect(() => {
    if (currentScreen !== 'home' || !userId || checked.current === userId) return;
    checked.current = userId;
    syncStates()
      .catch(() => {})
      .then(() => runAutoReassign(userId))
      .then((result) => {
        if (result.run) onRunsChanged();
      })
      .catch(() => {})
      .then(() => import('../utils/dictionaryFix'))
      .then(async ({ runDictionaryFix, undoDictionaryFix }) => {
        const result = await runDictionaryFix(userId);
        if (!result?.moves?.length) return;
        const moves = result.moves;
        showUndoToast({
          message: `分類できていなかった商品 ${moves.length} 件を、辞書で分類しました`,
          ms: 10000,
          onUndo: async () => {
            const undo = await undoDictionaryFix(moves);
            showUndoToast({ message: undo.success ? '元に戻しました' : '一部を元に戻せませんでした' });
          },
        });
      })
      .catch(() => {});
  }, [currentScreen, userId, syncStates, onRunsChanged]);
}
