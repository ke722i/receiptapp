import { useRef, useState } from 'react';
import { showUndoToast } from '../utils/undoToast';

/**
 * 押したら、読み込んでから一覧のポップアップを出すもの（「ほかの分類で登録した商品を見直す」「同じ商品の分類をそろえる」）
 *  ・読み込み中は loading（ぐるぐるの画面を出す）。cancel で「やめる」（あとから一覧を出さない）
 *  ・読めなかったとき・0 件のときは、下に知らせて、一覧は出さない
 * @param {() => Promise<object[] | null>} load 一覧を読む（読めないときは null）
 * @param {string} emptyMessage 0 件のときの文
 */
export function useLoadingPopup(load, emptyMessage) {
  const [groups, setGroups] = useState(null);
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const cancel = () => {
    request.current += 1;
    setLoading(false);
  };
  const open = async () => {
    if (loading) return;
    const requestId = ++request.current;
    setLoading(true);
    const result = await load();
    if (requestId !== request.current) return; // 「やめる」を押した
    setLoading(false);
    if (!result) showUndoToast({ message: '商品を読み込めませんでした。通信の状態を確かめてください' });
    else if (result.length === 0) showUndoToast({ message: emptyMessage });
    else setGroups(result);
  };
  const close = () => setGroups(null);
  return { groups, loading, open, cancel, close };
}
