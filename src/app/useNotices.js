import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { decidedNotices, buildNoticeItems, loadReadIds, saveReadIds, unreadIds, sortUnreadFirst } from '../utils/notices';
import { fetchMyProposals } from '../utils/categoryProposalDb';
import { pushNoticeStates } from '../utils/noticeSync';
import { loadRuns } from '../utils/reassignOther';
import { undoAutoReassign } from '../utils/reassignRun';

/**
 * 通知の画面（結果が出たカテゴリの提案 + お知らせの小・中 + 「その他」の自動移動の記録）。ホームを開くたびに、自分の提案を 1 回読む
 *  ・「読んだ」は DB（アカウントごと）に覚え、端末に控えを置く（utils/noticeSync.js）。別の端末でも、既読のまま
 *  ・通知の画面を開いただけでは、既読にならない（通知ごとの「既読にする」か、「すべて既読にする」）
 *  ・中のお知らせは、ホームに出るので、未読に数えない（通知の画面では、履歴として出す）
 *  reloadRead / reloadRuns: 端末の控えから読み直す（DB とそろえたあと・自動で移したあと）
 */
export function useNotices({ userId, currentScreen, announcements }) {
  const [proposals, setProposals] = useState({ status: 'loading', list: [] });
  const request = useRef(0);
  useEffect(() => {
    if (currentScreen !== 'home') return;
    const requestId = ++request.current;
    fetchMyProposals().then((result) => {
      if (requestId !== request.current) return; // 古い問い合わせの結果は使わない
      setProposals(result.success ? { status: 'ready', list: decidedNotices(result.data) } : { status: 'error', list: [] });
    });
  }, [currentScreen]);

  const [readVersion, setReadVersion] = useState(0);
  const readIds = useMemo(() => loadReadIds(userId), [userId, readVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  // 「その他」の商品を、増えたカテゴリへ自動で移した記録（通知の画面に出す）
  const [runsVersion, setRunsVersion] = useState(0);
  const runs = useMemo(() => loadRuns(userId), [userId, runsVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = buildNoticeItems(proposals.list, announcements, runs);
  const unreadList = unreadIds(items, readIds);
  const sortedItems = sortUnreadFirst(items, readIds); // 未読が上、既読は日付順
  const status = items.length > 0 ? 'ready' : proposals.status;

  // 通知を、読んだことにする（端末の控えと、DB）。keys は、既読にする通知の key
  const markRead = (keys) => {
    saveReadIds(userId, [...new Set([...loadReadIds(userId).map(String), ...keys.map(String)])]);
    setReadVersion((v) => v + 1);
    pushNoticeStates('read', keys, true);
  };
  // 通知を、未読に戻す
  const markUnread = (keys) => {
    const remove = keys.map(String);
    saveReadIds(userId, loadReadIds(userId).filter((key) => !remove.includes(String(key))));
    setReadVersion((v) => v + 1);
    pushNoticeStates('read', keys, false);
  };
  // 自動で移したものを、元に戻す
  const undoReassign = async (run) => {
    const result = await undoAutoReassign(userId, run);
    setRunsVersion((v) => v + 1);
    return result;
  };

  const reloadRead = useCallback(() => setReadVersion((v) => v + 1), []);
  const reloadRuns = useCallback(() => setRunsVersion((v) => v + 1), []);

  return { sortedItems, unreadList, status, markRead, markUnread, undoReassign, reloadRead, reloadRuns };
}
