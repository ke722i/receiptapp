import { CATEGORY_TREE } from '../_shared/categoryData.js';
import { PRINT_NAME_DICTIONARY } from './printNameDictionary.js';

/*
 * 印字名の辞書で、分類を直す（Edge Function・JSON の取り込み・アプリ（ブラウザ）で共通に使う）
 *  ・プロンプト（catalog.js の PROMPT_TEXT）は、ここに置かない。ブラウザに出さないため
 *  ・辞書の引き方（12/02〜）
 *    1. 印字名を foldName（全角半角・空白・大文字小文字を無視）で畳んで、ぴったり同じもの
 *    2. 無ければ、印字名の前の記号・番号（「※」「内*」「240101※」「◆」「1点限り」など）も外して比べる（printKey）
 *       2 つ以上の違う分類に当たるときは、使わない
 */

// 名前の比べ方（全角半角・大文字小文字・空白の違いを無視する）
export const foldName = (text) => String(text ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();

// 印字名の前に付く、店の記号・売り場の番号など（商品名ではないもの）
const PREFIX = new RegExp(
  '^(?:' +
    [
      '[*#!※◆◇●○★☆▲△■□・]+', // 記号
      '#?p?s!(?:ﾋ|ひ)?', // 「#s!」「#ps!ﾋ」
      '#\\d+_', // 「#553_」
      '[a-z]?\\d{4,6}[a-z]?※', // 「240101※」「C063036※」
      '\\d{1,3}[)）]', // 「200）」
      '計?\\d点限り', // 「1点限り」「計2点限り」
      '内(?=[*※#!]|[^\\x00-\\x7f])', // 「内*」「内クリアアサヒ」（店の税の印）
      '外\\d', // 「外8」
      '[a-z](?=[^\\x00-\\x7f])', // 「Aスプーン」「Bタマネギ」（先頭の 1 文字の記号）
    ].join('|') +
    ')+'
);

/** 印字名から、前の記号・番号を外して、畳んだもの（辞書の 2 つ目の引き方に使う） */
export const printKey = (text) => {
  const folded = foldName(text);
  const stripped = folded.replace(PREFIX, '');
  return stripped.length >= 2 ? stripped : folded;
};

const samePlace = (a, b) => a.main === b.main && a.category === b.category && (a.sub || null) === (b.sub || null) && (a.product || null) === (b.product || null);

/** 辞書（畳んだ印字名 → 分類）から、printKey → 分類 の表を作る。違う分類に分かれるものは、入れない */
const buildLooseMap = (entries) => {
  const map = new Map();
  const conflict = new Set();
  entries.forEach(([key, value]) => {
    const k = printKey(key);
    if (conflict.has(k)) return;
    const old = map.get(k);
    if (old && !samePlace(old, value)) {
      map.delete(k);
      conflict.add(k);
    } else if (!old) map.set(k, value);
  });
  return map;
};

const FILE_LOOSE = buildLooseMap(Object.entries(PRINT_NAME_DICTIONARY));

// ---------- カテゴリ表の索引 ----------
const byMid = new Map(); // '大分類>中分類' -> Map(畳んだ商品名 -> { main, category, sub, product })
const byName = new Map(); // 畳んだ商品名 -> [{ main, category, sub, product }]
CATEGORY_TREE.forEach((top) => {
  top.categories.forEach((mid) => {
    const inMid = new Map();
    byMid.set(`${top.name}>${mid.name}`, inMid);
    (mid.subCategories || []).forEach((sub) => {
      (sub.items || []).forEach((product) => {
        const path = { main: top.name, category: mid.name, sub: sub.name, product };
        const key = foldName(product);
        inMid.set(key, path);
        if (!byName.has(key)) byName.set(key, []);
        byName.get(key).push(path);
      });
    });
  });
});

export const toResult = (path) => ({
  main_category: path.main,
  category: path.category,
  sub_category: path.sub,
  product_name: path.product,
});

/**
 * 中分類と商品名（文字）から、表の商品を探す
 *  1. 中分類の中に、その商品名があれば、それ
 *  2. 中分類の中に無くても、表全体で、その商品名が 1 か所だけなら、それ
 *  3. 見つからない・2 か所以上で決められないときは null
 */
export const findProduct = (mid, productName) => {
  const key = foldName(productName);
  if (!key) return null;
  if (mid) {
    const hit = byMid.get(`${mid.main}>${mid.category}`)?.get(key);
    if (hit) return hit;
  }
  const all = byName.get(key) || [];
  return all.length === 1 ? all[0] : null;
};

/** 中分類が、今の表にあるか */
export const hasMid = (mid) => !!mid && byMid.has(`${mid.main}>${mid.category}`);

/**
 * DB の辞書（管理者が承認した、ユーザーの修正。list_print_name_rules）を、引きやすい形にする
 * @param {{ item_name, main_category, category, sub_category, product_name }[]} rows
 * @returns {Map<string, { main, category, sub, product }>}（printKey で引く表も、中に持つ）
 */
export const buildRuleMap = (rows) => {
  const map = new Map();
  (rows || []).forEach((r) => {
    if (!r?.item_name || !r.main_category || !r.category) return;
    map.set(foldName(r.item_name), { main: r.main_category, category: r.category, sub: r.sub_category || null, product: r.product_name || null });
  });
  map.loose = buildLooseMap([...map.entries()]);
  return map;
};

/** 印字名 → 辞書の分類（DB の辞書 → ファイルの辞書の順。ぴったり → 記号を外して の順） */
export const lookupDictionary = (itemName, rules = null) => {
  const key = foldName(itemName);
  if (!key) return null;
  const exact = rules?.get(key) || PRINT_NAME_DICTIONARY[key];
  if (exact) return exact;
  const loose = printKey(itemName);
  return rules?.loose?.get(loose) || FILE_LOOSE.get(loose) || null;
};

/**
 * 印字名の辞書で、分類を直す
 *  ・辞書の分類が、今のカテゴリ表に無くなっていたら（表を変えたとき）、使わない
 *  ・辞書が小分類・中分類までのとき: 今の分類が、その中に入っていれば、今の分類（商品名まで）を使う。外れていれば、辞書の分類（商品名なし）にする
 * @param {string} itemName レシートの印字名
 * @param {{ main_category, category, sub_category, product_name }} result 今の分類（AI の答えなど）
 * @param {Map} [rules] DB の辞書（buildRuleMap）。ファイルの辞書より先に使う
 */
export const applyPrintNameDictionary = (itemName, result, rules = null) => {
  const hit = lookupDictionary(itemName, rules);
  if (!hit || !hasMid(hit)) return result;
  if (hit.product) {
    const found = findProduct(hit, hit.product);
    return found && found.category === hit.category ? toResult(found) : result;
  }
  const inside =
    result.main_category === hit.main &&
    result.category === hit.category &&
    (!hit.sub || result.sub_category === hit.sub);
  if (inside) return result;
  return { main_category: hit.main, category: hit.category, sub_category: hit.sub || null, product_name: null };
};

/** 辞書の中身が変わったかを調べる印（ファイルの辞書の件数と中身、DB の辞書の件数と中身） */
export const dictionaryFingerprint = (rules = null) => {
  let hash = 5381;
  const add = (text) => {
    for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  };
  Object.entries(PRINT_NAME_DICTIONARY).forEach(([k, v]) => add(`${k}=${v.main}>${v.category}>${v.sub || ''}>${v.product || ''};`));
  (rules ? [...rules.entries()] : []).forEach(([k, v]) => add(`${k}=${v.main}>${v.category}>${v.sub || ''}>${v.product || ''};`));
  return `${Object.keys(PRINT_NAME_DICTIONARY).length}:${rules ? rules.size : 0}:${hash}`;
};
