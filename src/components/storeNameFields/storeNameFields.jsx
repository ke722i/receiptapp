import { useId, useState, useRef, useEffect } from 'react';
import './storeNameFields.css';
import { canonicalChainName } from '../../utils/storeNameNormalizer';
import { getStoreNotice } from '../../utils/storeNotice';

// 候補の絞り込み用に、全角半角・大文字小文字・ひらがなカタカナ・空白や記号の違いをなくす
const foldForSuggest = (text) =>
  String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/[\s.\-_・]/g, '');

/**
 * 店名（チェーン）と店舗名（支店）の入力欄。同じ行に、別の枠で並べる。
 *  ・店名は、辞書の店名を、枠の下の一覧に候補として出す（iPhone では、ブラウザ標準の datalist が出ないため、自前の一覧）（「AEON」などの表記は、枠から出るときに辞書の名前にそろえる）
 *  ・初めて入力された名前のときは、枠の横に赤い「!」を出す。押すと、小さな吹き出しで注意が出る（もう一度押す・外側を押すと閉じる。2 回目からは「!」も出ない）
 *    吹き出しは、枠の上に重ねて出す（画面の中身は動かさない。レシート画像を隠さない）
 * レシートの確認・登録画面と、レシート詳細の編集で、同じものを使う。
 *
 * @param {{ loaded: boolean, chains: Set<string>, stores: Set<string> }} known useKnownStores の結果
 */
export default function StoreNameFields({ chain, branch, onChainChange, onBranchChange, known }) {
  const listId = useId();
  const notice = getStoreNotice(chain, branch, known);
  // 候補の一覧。枠を押したときは全部、文字を入れたら絞り込む（「aeon」などの別の表記でも出す）
  const [isListOpen, setIsListOpen] = useState(false);
  const [query, setQuery] = useState('');
  const folded = foldForSuggest(query);
  const suggestions = Array.from(known?.chains || []).filter(
    (name) => !folded || foldForSuggest(name).includes(folded) || canonicalChainName(query) === name
  );
  const isListShown = isListOpen && suggestions.length > 0;

  // 「!」を押して、注意を開いているか。別の名前の注意に変わったら、閉じた状態に戻る（開いているのは、押した時の文面）
  const [openText, setOpenText] = useState(null);
  const isNoticeOpen = Boolean(notice) && openText === notice.text;
  const fieldsRef = useRef(null);

  // 開いている間、外側を押したら閉じる
  useEffect(() => {
    if (!isNoticeOpen) return undefined;
    const closeIfOutside = (e) => {
      if (fieldsRef.current && !fieldsRef.current.contains(e.target)) setOpenText(null);
    };
    document.addEventListener('pointerdown', closeIfOutside);
    return () => document.removeEventListener('pointerdown', closeIfOutside);
  }, [isNoticeOpen]);

  // 店名の枠から出るとき、辞書の表記にそろえる（例: AEON → イオン）
  const handleChainBlur = () => {
    setIsListOpen(false);
    const canonical = canonicalChainName(chain);
    if (canonical !== chain) onChainChange(canonical);
  };

  const openList = () => {
    setQuery('');
    setIsListOpen(true);
  };

  const pickChain = (name) => {
    onChainChange(name);
    setIsListOpen(false);
  };

  return (
    <div className="store-fields" ref={fieldsRef}>
      <div className="store-fields-row">
        <label className="store-field">
          <span className="info-label">店名</span>
          <input
            type="text"
            className="info-input"
            placeholder="例: ディオ"
            value={chain}
            autoComplete="off"
            role="combobox"
            aria-expanded={isListShown}
            aria-controls={listId}
            onFocus={openList}
            onClick={() => !isListOpen && openList()}
            onChange={(e) => {
              setQuery(e.target.value);
              setIsListOpen(true);
              onChainChange(e.target.value);
            }}
            onBlur={handleChainBlur}
          />
        </label>
        <label className="store-field">
          <span className="info-label">店舗名</span>
          <input
            type="text"
            className="info-input"
            placeholder="例: 和泉店"
            value={branch}
            autoComplete="off"
            onChange={(e) => onBranchChange(e.target.value)}
          />
        </label>
        {/* 初めて入力された名前: 枠の横の、赤い「!」。押すと、注意が出る */}
        {notice && (
          <button
            type="button"
            className={`store-notice-button ${isNoticeOpen ? 'is-open' : ''}`}
            aria-label="初めて入力された名前です。押すと、注意が出ます"
            aria-expanded={isNoticeOpen}
            onClick={() => setOpenText(isNoticeOpen ? null : notice.text)}
          >
            !
          </button>
        )}
      </div>

      {/* 店名の候補。押してもカーソルが外れないように、mousedown を止める */}
      {isListShown && (
        <ul className="store-suggest" id={listId} role="listbox" onMouseDown={(e) => e.preventDefault()}>
          {suggestions.map((name) => (
            <li key={name}>
              <button type="button" role="option" aria-selected={name === chain} onClick={() => pickChain(name)}>
                {name}
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* 注意の吹き出し（「!」を押したときだけ。入力欄の下に重ねて出し、画面の中身は動かさない） */}
      {isNoticeOpen && (
        <div className="store-notice" role="note">
          <span className="store-notice-text">{notice.text}</span>
        </div>
      )}
    </div>
  );
}
