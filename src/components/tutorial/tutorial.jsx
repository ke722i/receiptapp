import { useRef, useState } from 'react';
import './tutorial.css';
import Icon from '../icon/icon';
import { useScrollLock } from '../../utils/useScrollLock';

// 絵（画面の写真は使わない。画面を変えても直さずに済み、だれかの購入内容も写らない）
const Flow = ({ steps }) => (
  <div className="tutorial-flow">
    {steps.map((s, i) => (
      <div key={s.label} className="tutorial-flow-item">
        {i > 0 && <Icon name="chevronRight" size={16} className="tutorial-flow-arrow" />}
        <span className="tutorial-flow-step">
          <span className="tutorial-circle"><Icon name={s.icon} size={24} /></span>
          <span className="tutorial-flow-label">{s.label}</span>
        </span>
      </div>
    ))}
  </div>
);

const Rows = ({ rows }) => (
  <div className="tutorial-rows">
    {rows.map((r) => (
      <div key={r.name} className={`tutorial-row ${r.mark ? `is-${r.mark}` : ''}`}>
        <span>{r.name}</span>
        {r.badge && <span className="tutorial-badge">{r.badge}</span>}
        <span className="tutorial-price">{r.price}</span>
      </div>
    ))}
  </div>
);

const SLIDES = [
  {
    title: 'ようこそ！',
    art: <Flow steps={[{ icon: 'receipt', label: 'レシート' }, { icon: 'search', label: '価格を比べる' }]} />,
    text: 'レシートを撮るだけで、商品ごとの購入価格を記録して、比べられます。',
  },
  {
    title: 'レシートを撮る',
    art: <Flow steps={[{ icon: 'camera', label: '撮影' }, { icon: 'scissors', label: '範囲' }, { icon: 'sparkle', label: '読み取り' }]} />,
    text: '下の「撮影」から撮ります。読み取る範囲を決めると、AI が商品と値段を読み取ります。',
  },
  {
    title: '確認して登録する',
    art: (
      <Rows
        rows={[
          { name: '緑茶 500ml', price: '98円' },
          { name: 'ﾌﾟﾚﾐｱﾑｾｯﾄ', price: '298円', mark: 'check', badge: '未選択' },
          { name: '食パン', price: '128円' },
        ]}
      />
    ),
    text: '黄色の行は、分類の確認が必要です。直してから「この内容で登録する」を押します。',
  },
  {
    title: '価格を比べる',
    art: (
      <Rows
        rows={[
          { name: 'A スーパー', price: '98円', mark: 'best', badge: '最安' },
          { name: 'B ストア', price: '118円' },
          { name: 'C マート', price: '128円' },
        ]}
      />
    ),
    text: 'ホームの検索やカテゴリから商品を開くと、買った値段が見られます。「マイ店舗」を登録すると、よく行く店で比べられます。',
  },
  {
    title: 'さあ、はじめましょう',
    art: <Flow steps={[{ icon: 'settings', label: '設定' }, { icon: 'bulb', label: '使い方を見る' }]} />,
    text: 'この説明は、設定の「使い方を見る」から、いつでも開けます。',
  },
];

/** 使い方の紹介（左右にめくる）。最初のログインのときと、設定の「使い方を見る」から開く */
export default function Tutorial({ onClose }) {
  const [page, setPage] = useState(0);
  const trackRef = useRef(null);
  useScrollLock();
  const last = page === SLIDES.length - 1;

  const goTo = (next) => {
    const track = trackRef.current;
    if (track) track.scrollTo({ left: track.clientWidth * next, behavior: 'smooth' });
  };
  // 指でめくったときも、下の点とボタンを合わせる
  const handleScroll = (e) => {
    const { scrollLeft, clientWidth } = e.currentTarget;
    if (clientWidth > 0) setPage(Math.round(scrollLeft / clientWidth));
  };

  return (
    <div className="tutorial-overlay">
      <div className="tutorial-card" role="dialog" aria-modal="true" aria-label="使い方">
        <button type="button" className="tutorial-skip" onClick={onClose}>
          {last ? '閉じる' : 'スキップ'}
        </button>
        <div className="tutorial-track" ref={trackRef} onScroll={handleScroll}>
          {SLIDES.map((s, i) => (
            <section key={s.title} className="tutorial-slide" aria-hidden={i !== page}>
              <div className="tutorial-art" aria-hidden="true">{s.art}</div>
              <h2 className="tutorial-title">{s.title}</h2>
              <p className="tutorial-text">{s.text}</p>
            </section>
          ))}
        </div>
        <div className="tutorial-dots" aria-label={`${page + 1} / ${SLIDES.length}`}>
          {SLIDES.map((s, i) => (
            <span key={s.title} className={`tutorial-dot ${i === page ? 'is-on' : ''}`} />
          ))}
        </div>
        <div className="tutorial-buttons">
          <button type="button" className="tutorial-button tutorial-back" onClick={() => goTo(page - 1)} disabled={page === 0}>
            戻る
          </button>
          <button type="button" className="tutorial-button tutorial-next" onClick={last ? onClose : () => goTo(page + 1)}>
            {last ? 'はじめる' : '次へ'}
          </button>
        </div>
      </div>
    </div>
  );
}
