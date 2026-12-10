import { useState } from 'react';
import './sameItemFix.css';
import { useScrollLock } from '../../utils/useScrollLock';
import ConfirmDialog from '../confirmDialog/confirmDialog';
import { applyItemCategories } from '../../utils/receiptDb';
import { formatPath, pathTitle } from '../../utils/categoryUtils';
import { formatPurchaseDate } from '../../utils/purchaseDate';
import { showUndoToast } from '../../utils/undoToast';
import { countAllItems } from '../../utils/sameItemFix';
import { unitPriceText } from '../../utils/volume';

/** 一覧を読み込んでいる間の画面（ぐるぐる）。「やめる」・枠の外を押すと閉じる */
export function SameItemFixLoading({ title, onCancel }) {
  useScrollLock();
  return (
    <div className="same-fix-overlay" onClick={onCancel}>
      <div className="same-fix-card" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2 className="same-fix-title">{title}</h2>
        <div className="same-fix-loading" role="status">
          <span className="same-fix-spinner" aria-hidden="true" />
          <span>商品を読み込んでいます…</span>
        </div>
        <button type="button" className="same-fix-button same-fix-keep" onClick={onCancel}>
          やめる
        </button>
      </div>
    </div>
  );
}

/**
 * 同じ商品の分類をそろえる（utils/sameItemFix.js の結果を見せて、選んだものだけ直す）
 *  ・「同じ」商品は、最初からチェックが付いている（直し先が「その他」で、今は商品名まで分類してあるものは除く）。「似ている」商品は、付いていない（別の商品のこともあるので、ユーザーが選ぶ）
 *  ・直したら、数秒「元に戻す」を出す（押すと、直す前の分類に戻す）
 *  ・チェックを入れていない商品があるまま「直す」を押すと、その商品を次も聞くかを確かめる（枠の外を押すと、一覧に戻る）
 * @param {{ source, items }[]} groups findSameItemFixes の結果
 * @param {() => void} onClose 閉じたとき（直した・あとで、どちらも）
 * @param {(count: number) => void} [onFixed] 直したとき（件数）
 * @param {string} [title]
 * @param {string} [lead] 上の説明（無ければ、同じ商品をそろえるときの文）
 * @param {boolean} [showSource] 直す先の下に「「印字名」で選んだ分類」を出すか
 * @param {{ same: string, similar: string }} [badges] 印の文字
 * @param {(groups) => () => void} onKeepAll もう聞かない商品を覚える（「そのままでいい」は一覧の全部、直すときの「もう聞かない」はチェックを外した分）。返り値は、元に戻す関数
 */
export default function SameItemFix({
  groups,
  onClose,
  onFixed,
  title = '同じ商品の分類をそろえますか？',
  lead,
  showSource = true,
  badges = { same: '同じ商品', similar: '似ている' },
  onKeepAll,
}) {
  const [checked, setChecked] = useState(
    () => new Set(groups.flatMap((g) => g.items.filter((i) => i.match === 'same' && !i.unchecked).map((i) => i.id)))
  );
  const [collapsed, setCollapsed] = useState(() => new Set()); // 最小化した直す先
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false); // チェックを入れていない商品があるときの確認
  const [error, setError] = useState('');

  useScrollLock();

  const toggle = (id) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // 直す先の「すべて選択」
  const toggleGroup = (items, on) =>
    setChecked((prev) => {
      const next = new Set(prev);
      items.forEach((i) => (on ? next.add(i.id) : next.delete(i.id)));
      return next;
    });

  const toggleCollapse = (key) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const handleFix = async (forgetRest = false) => {
    const changes = [];
    const before = [];
    groups.forEach((g) =>
      g.items.forEach((item) => {
        if (!checked.has(item.id)) return;
        changes.push({ id: item.id, ...g.source.path });
        before.push({ id: item.id, ...item.path });
      })
    );
    if (changes.length === 0) return;
    setBusy(true);
    setError('');
    const result = await applyItemCategories(changes, { byUser: true }); // 自分で選んだ分類にそろえる（「その他」でも要確認に出さない）
    setBusy(false);
    if (result.doneIds.length === 0) {
      setError('直せませんでした。通信の状態を確かめて、もう一度押してください。');
      return;
    }
    const done = new Set(result.doneIds.map(String));
    const undoList = before.filter((b) => done.has(String(b.id)));
    // 「もう聞かない」を選んだときは、チェックを外した商品を覚える
    const rest = groups
      .map((g) => ({ ...g, items: g.items.filter((i) => !checked.has(i.id)) }))
      .filter((g) => g.items.length > 0);
    const undoKeep = forgetRest && rest.length > 0 ? onKeepAll(rest) : null;
    showUndoToast({
      message: result.failedIds.length > 0
        ? `${result.doneIds.length} 件を直しました（${result.failedIds.length} 件は直せませんでした）`
        : `${result.doneIds.length} 件の分類を直しました`,
      onUndo: async () => {
        if (undoKeep) undoKeep();
        const undo = await applyItemCategories(undoList);
        showUndoToast({ message: undo.success ? '元に戻しました' : '一部を元に戻せませんでした' });
      },
    });
    if (onFixed) onFixed(result.doneIds.length);
    onClose();
  };

  // 一覧の全部を、今の分類のままにする（チェックの有無は関係ない）
  const handleKeepAll = () => {
    const undo = onKeepAll(groups);
    showUndoToast({
      message: 'このままにしました（もう聞きません）',
      onUndo: () => {
        undo();
        showUndoToast({ message: '元に戻しました' });
      },
    });
    onClose();
  };

  const total = countAllItems(groups);
  const uncheckedCount = total - checked.size;

  return (
    <>
      <div className="same-fix-overlay" onClick={busy ? undefined : onClose}>
        <div className="same-fix-card" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
          <h2 className="same-fix-title">{title}</h2>
          <p className="same-fix-lead">
            {lead || `前に登録したレシートで、同じ・似た商品が ${total} 件、違う分類になっています。直すものにチェックを付けてください。`}
          </p>

          <div className="same-fix-body">
            {groups.map((g) => {
              const key = `${g.source.printName}>${formatPath(g.source.path, { withProduct: true })}`;
              const closed = collapsed.has(key);
              return (
                <section key={key} className="same-fix-group">
                  <div className="same-fix-target">
                    <input
                      className="same-fix-all"
                      aria-label={`${pathTitle(g.source.path)}をすべて選択`}
                      type="checkbox"
                      checked={g.items.every((i) => checked.has(i.id))}
                      ref={(el) => {
                        // 一部だけチェックのときは「−」の表示にする
                        if (el) el.indeterminate = g.items.some((i) => checked.has(i.id)) && !g.items.every((i) => checked.has(i.id));
                      }}
                      onChange={(e) => toggleGroup(g.items, e.target.checked)}
                      disabled={busy}
                    />
                    <span className="same-fix-target-label">直す先</span>
                    <span className="same-fix-target-name">{pathTitle(g.source.path)}</span>
                    <button type="button" className="same-fix-collapse" aria-expanded={!closed} aria-label={closed ? '開く' : '最小化'} onClick={() => toggleCollapse(key)}>
                      {closed ? `開く（${g.items.length} 件） ▼` : '▲'}
                    </button>
                    <span className="same-fix-target-path">{formatPath(g.source.path)}</span>
                    {showSource && <span className="same-fix-target-from">「{g.source.printName}」で選んだ分類</span>}
                  </div>
                  {!closed && (
                    <ul className="same-fix-list">
                      {g.items.map((item) => (
                        <li key={item.id}>
                          <label className="same-fix-row">
                            <input type="checkbox" checked={checked.has(item.id)} onChange={() => toggle(item.id)} disabled={busy} />
                            <span className="same-fix-row-text">
                              <span className="same-fix-row-name">
                                {item.itemName}
                                <span className={`same-fix-badge ${item.match === 'same' ? 'is-same' : ''}`}>
                                  {item.match === 'same' ? badges.same : badges.similar}
                                </span>
                              </span>
                              <span className="same-fix-row-meta">
                                {[item.storeName, formatPurchaseDate(item.purchaseDate)].filter(Boolean).join(' ・ ')}
                              </span>
                              <span className="same-fix-row-now">
                                今: {item.path.product || item.path.category || '未選択'}
                                {item.path.main && `（${formatPath(item.path)}）`}
                              </span>
                            </span>
                            {/* 値段（別の商品かどうかを、見分ける手がかり） */}
                            <span className="same-fix-row-price">
                              <span className="same-fix-row-amount">{Number(item.price || 0).toLocaleString()}円</span>
                              {unitPriceText(item.price, item.volume) && (
                                <span className="same-fix-row-sub">{unitPriceText(item.price, item.volume)}</span>
                              )}
                              {item.isDiscount && <span className="same-fix-row-sub is-discount">値引きあり</span>}
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>

          {error && <p className="same-fix-error">{error}</p>}

          <div className="same-fix-buttons">
            <button type="button" className="same-fix-button same-fix-later" onClick={onClose} disabled={busy}>
              あとで
            </button>
            <button type="button" className="same-fix-button same-fix-ok" onClick={uncheckedCount > 0 ? () => setConfirming(true) : () => handleFix()} disabled={busy || checked.size === 0}>
              {busy ? '直しています…' : `選んだ ${checked.size} 件を直す`}
            </button>
          </div>
          <button type="button" className="same-fix-button same-fix-keep" onClick={handleKeepAll} disabled={busy}>
            そのままでいい（もう聞かない）
          </button>
        </div>
      </div>
      {confirming && (
        <ConfirmDialog
          title=""
          message={`選んだ ${checked.size} 件を直します。\nチェックを入れていない商品が ${uncheckedCount} 件あります。\n次はもう聞かなくていいですか？`}
          confirmLabel="もう聞かない"
          cancelLabel="また聞く"
          onDismiss={() => setConfirming(false)}
          onCancel={() => {
            setConfirming(false);
            handleFix();
          }}
          onConfirm={() => {
            setConfirming(false);
            handleFix(true);
          }}
        />
      )}
    </>
  );
}
