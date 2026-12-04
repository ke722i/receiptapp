/*
 * 商品詳細の「いちばん安かった」「最安値の購入」を、どの期間の購入から出すか
 *  ・初期は 3 か月。選んだ期間は、端末に覚える
 *  ・購入履歴の一覧には、効かせない（過去の値段も見られるように）
 */
export const BEST_PERIODS = [
  { days: 30, label: '1か月' },
  { days: 90, label: '3か月' },
  { days: 183, label: '半年' },
  { days: 365, label: '1年' },
  { days: 0, label: '全期間' }, // 0 = 絞らない
];

const DEFAULT_DAYS = 90;
const KEY = 'receipt_app_best_period';

export const loadBestPeriod = () => {
  try {
    const saved = localStorage.getItem(KEY);
    const days = Number(saved);
    return saved !== null && BEST_PERIODS.some((p) => p.days === days) ? days : DEFAULT_DAYS;
  } catch {
    return DEFAULT_DAYS;
  }
};

export const saveBestPeriod = (days) => {
  try {
    localStorage.setItem(KEY, String(days));
  } catch {
    // 覚えられなくても、次は初期の期間になるだけ
  }
};

/** 期間の中の購入だけにする（日本時間の今日から数える。購入日が無い明細は、期間を絞ると入らない） */
export const withinPeriod = (items, days, now = new Date()) => {
  if (!days) return items;
  const from = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  from.setUTCDate(from.getUTCDate() - days);
  const start = from.toISOString().slice(0, 10);
  return items.filter((item) => String(item.dateValue || '').slice(0, 10) >= start);
};
