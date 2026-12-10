// 同じ商品の分類をそろえる: 商品の分類を直したとき、自分の過去のレシートで、同じ・似た商品が、違う分類になっていたら知らせる
//  ・「同じ」: 印字名をそろえて（normalizeItemName。全角半角・空白・記号・カッコ・税・容量・カナの違いを除く）完全に同じ。最初からチェックを付ける
//  ・「似ている」: そろえた印字名の、片方がもう片方を含む（短いほうが 3 文字以上）か、2 文字ずつの重なりが大きい（0.6 以上）。
//    店ごとの書き方の違い（例: 「天然水」と「サントリー天然水」）を拾う。別の商品のこともあるので、チェックは付けない（ユーザーが選ぶ）
//  ・直し先が「その他」のとき（見切り品など、印字名だけでは何か分からないもの）: 印字名が完全に一致（全角半角・空白の違いだけは同じとみなす）するものだけ。
//    似ている・容量違いは出さない。今、商品名まで分類してある明細は、チェックを付けない（別の物のこともあるので）。直し先にするのは、自分で選んだ「その他」だけ
//  ・自分のレシートだけ。書き換えるのは、ユーザーが「直す」を押したときだけ
//  ・「そのままでいい」を押したもの（明細 × 直し先の分類）は、もう出さない。別の分類を直し先にしたときは、また出る
import { normalizeItemName } from './itemNameGroup';
import { isValidProductPath, isOtherPath, productKey } from './categoryUtils';
import { fetchMyItemsForFix } from './receiptDb';
import { loadSkipIds, addSkipIds, removeSkipIds } from './reassignOther';

const SIMILAR_MIN_CONTAIN = 3; // 含む、とみなす短いほうの文字数
const SIMILAR_DICE = 0.6; // 2 文字ずつの重なり（Dice 係数）

const bigrams = (text) => {
  const list = [];
  for (let i = 0; i < text.length - 1; i += 1) list.push(text.slice(i, i + 2));
  return list;
};

const dice = (a, b) => {
  const x = bigrams(a);
  const y = bigrams(b);
  if (x.length === 0 || y.length === 0) return 0;
  const rest = [...y];
  let hit = 0;
  x.forEach((g) => {
    const i = rest.indexOf(g);
    if (i >= 0) {
      hit += 1;
      rest.splice(i, 1);
    }
  });
  return (2 * hit) / (x.length + y.length);
};

/**
 * 2 つの印字名（そろえた形）の近さ
 * @returns {'same' | 'similar' | null}
 */
export const nameMatch = (keyA, keyB) => {
  if (!keyA || !keyB) return null;
  if (keyA === keyB) return 'same';
  const [short, long] = keyA.length <= keyB.length ? [keyA, keyB] : [keyB, keyA];
  if (short.length >= SIMILAR_MIN_CONTAIN && long.includes(short)) return 'similar';
  if (short.length >= SIMILAR_MIN_CONTAIN && dice(keyA, keyB) >= SIMILAR_DICE) return 'similar';
  return null;
};

/** 「そのままでいい」を覚える形（「その他」の見直しと同じ一覧に入れるので、明細の id だけの形と区別する） */
const keepKey = (itemId, path) => `fix:${itemId}>${productKey(path)}`;

/** 一覧に出ている明細を、全部「そのままでいい」にする。返り値は、元に戻す関数 */
export const keepSameItems = (userId, groups) => {
  const keys = groups.flatMap((g) => g.items.map((i) => keepKey(i.id, g.source.path)));
  addSkipIds(userId, keys);
  return () => removeSkipIds(userId, keys);
};

/** 表の商品（商品名まで決まっていて、「その他」でなく、今の表にある） */
export const isFixTarget = (path) => !!path && !!path.product && !isOtherPath(path) && isValidProductPath(path);

/** 完全一致を見るための形（全角半角と空白の違いだけを除く） */
const exactName = (text) => String(text || '').normalize('NFKC').replace(/\s+/g, '');

/** 直し先に使える分類（表の商品か、「その他」） */
const isSourcePath = (path) => isFixTarget(path) || isOtherPath(path);

/**
 * 直した商品（sources）と、同じ・似た過去の明細を探す
 * @param {{ printName: string, path: { main, category, sub, product } }[]} sources 直した商品と、直した後の分類
 * @param {{ id, receiptId, itemName, path, purchaseDate, storeName }[]} pastRows 自分の明細（fetchMyItemsForFix）
 * @param {{ excludeReceiptId?: any, excludeItemIds?: any[], skipKeys?: string[] }} [options] 今のレシート・今の明細と、「そのままでいい」にしたものは除く
 * @returns {{ source: { printName, path }, items: { id, receiptId, itemName, path, purchaseDate, storeName, match: 'same'|'similar' }[] }[]}
 *   直す先ごと（同じ印字名・同じ分類の sources は 1 つにまとめる）。直す先は、「同じ」がある先が上・「似ている」だけの先が下。明細は、同じ → 似ている、購入日の新しい順。1 つの明細は 1 か所にだけ入る（同じが優先）
 */
export const findSameItemFixes = (sources, pastRows, { excludeReceiptId = null, excludeItemIds = [], skipKeys = [] } = {}) => {
  const groups = [];
  const seenGroup = new Map(); // 印字名（そろえた形）+ 分類 → group
  (sources || []).forEach((src) => {
    if (!isSourcePath(src.path)) return;
    const other = isOtherPath(src.path);
    const key = other ? exactName(src.printName) : normalizeItemName(src.printName);
    if (!key) return;
    const id = `${key}\u0000${productKey(src.path)}`;
    if (seenGroup.has(id)) return;
    const group = { source: { printName: src.printName, path: src.path }, key, other, items: [] };
    seenGroup.set(id, group);
    groups.push(group);
  });
  if (groups.length === 0) return [];

  const excluded = new Set((excludeItemIds || []).map(String));
  const skipped = new Set((skipKeys || []).map(String));
  (pastRows || []).forEach((row) => {
    if (excluded.has(String(row.id))) return;
    if (excludeReceiptId !== null && excludeReceiptId !== undefined && String(row.receiptId) === String(excludeReceiptId)) return;
    const rowKey = normalizeItemName(row.itemName);
    if (!rowKey) return;
    // いちばん近い直し先（同じ → 似ている。同じ近さなら、先に直したもの）
    let best = null;
    groups.forEach((group) => {
      // 「その他」は、印字名が完全に一致するものだけ
      const match = group.other ? (exactName(row.itemName) === group.key ? 'same' : null) : nameMatch(group.key, rowKey);
      if (!match) return;
      if (!best || (best.match === 'similar' && match === 'same')) best = { group, match };
    });
    if (!best) return;
    if (productKey(row.path) === productKey(best.group.source.path)) return; // すでに同じ分類
    if (skipped.has(keepKey(row.id, best.group.source.path))) return; // 「そのままでいい」にした
    // 直し先が「その他」で、今は商品名まで分類してある明細は、最初はチェックしない
    const unchecked = best.group.other && isFixTarget(row.path);
    best.group.items.push({ ...row, match: best.match, ...(unchecked ? { unchecked } : {}) });
  });

  // 「同じ商品」がある直す先を上に、「似ている」だけの直す先を下に（同じ順位の中は、直した順のまま）
  const hasSame = (g) => g.items.some((i) => i.match === 'same');
  return groups
    .filter((group) => group.items.length > 0)
    .map(({ source, items }) => ({
      source,
      items: items.sort(
        (a, b) =>
          (a.match === 'same' ? 0 : 1) - (b.match === 'same' ? 0 : 1) ||
          String(b.purchaseDate).localeCompare(String(a.purchaseDate))
      ),
    }))
    .sort((a, b) => (hasSame(a) ? 0 : 1) - (hasSame(b) ? 0 : 1));
};

/**
 * 自分の明細の全体から、同じ印字名なのに分類が分かれている商品を探す（設定の「同じ商品の分類をそろえる」。SameItemFix の形）
 *  ・「同じ」だけ（似ている名前は混ぜない）。直し先は、表の商品の中から、自分で選んだ分類を優先して、件数の多いもの（同数なら新しいもの）
 *  ・最初は、どれもチェックしない（件数が多いので、直すものを選んでもらう）
 * @param {object[]} rows fetchMyItemsForFix の結果（新しい順）
 * @param {string[]} [skipKeys] 「もう聞かない」にしたもの
 */
export const findNameConflicts = (rows, skipKeys = []) => {
  const byName = new Map();
  (rows || []).forEach((row) => {
    const key = normalizeItemName(row.itemName);
    if (!key) return;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(row);
  });
  const skipped = new Set((skipKeys || []).map(String));
  const groups = [];
  byName.forEach((list) => {
    const targets = list.filter((row) => isFixTarget(row.path));
    if (targets.length === 0) return;
    const chosen = targets.filter((row) => row.byUser);
    const count = new Map(); // 分類 → { n, row }（row はいちばん新しい明細）
    (chosen.length > 0 ? chosen : targets).forEach((row) => {
      const k = productKey(row.path);
      if (!count.has(k)) count.set(k, { n: 0, row });
      count.get(k).n += 1;
    });
    const best = [...count.values()].sort((a, b) => b.n - a.n)[0].row; // 同数なら、先に出た（新しい）もの
    const items = list
      .filter((row) => productKey(row.path) !== productKey(best.path) && !skipped.has(keepKey(row.id, best.path)))
      .map((row) => ({ ...row, match: 'same', unchecked: true })) // 最初は、どれもチェックしない
      .sort((a, b) => String(b.purchaseDate).localeCompare(String(a.purchaseDate)));
    if (items.length > 0) groups.push({ source: { printName: best.itemName, path: best.path }, items });
  });
  return groups.sort((a, b) => b.items.length - a.items.length);
};

/** 自分の明細を読んで、分類が分かれている商品を探す（読めないときは、null） */
export const prepareNameConflicts = async (userId) => {
  const result = await fetchMyItemsForFix();
  if (!result.success) return null;
  return findNameConflicts(result.data, loadSkipIds(userId));
};

/** 「同じ」の明細の数（似ているものは数えない） */
export const countSameItems = (groups) => (groups || []).reduce((n, g) => n + g.items.filter((i) => i.match === 'same').length, 0);
/** 明細の数（同じ・似ている） */
export const countAllItems = (groups) => (groups || []).reduce((n, g) => n + g.items.length, 0);

/** 画面の商品（camelCase）の分類 */
export const itemPath = (item) => ({
  main: item?.mainCategory || '',
  category: item?.category || '未選択',
  sub: item?.subCategory || null,
  product: item?.productName || null,
});

const TIMEOUT_MS = 8000; // 読み込みが遅いときは、知らせずに進む（登録・保存の流れを止めない）

/**
 * 直した商品について、自分の過去のレシートを読み、同じ・似た商品を探す（読めないときは、空）
 * @param {{ printName, path }[]} sources
 * @param {object} [options] findSameItemFixes の options と userId（「そのままでいい」を読む）
 */
export const prepareSameItemFix = async (sources, { userId, ...options } = {}) => {
  if (!(sources || []).some((s) => isSourcePath(s.path))) return [];
  const result = await Promise.race([
    fetchMyItemsForFix(),
    new Promise((resolve) => setTimeout(() => resolve({ success: false }), TIMEOUT_MS)),
  ]);
  if (!result.success) return [];
  return findSameItemFixes(sources, result.data, { ...options, skipKeys: loadSkipIds(userId) });
};
