import { OTHER } from './categoryUtils';

/*
 * 直してほしい明細（未選択・その他・商品名なし）を見分ける。確認画面・レシート詳細・レシート一覧で、色を付ける
 *  ・未選択: 中分類が決まっていない
 *  ・商品名なし: 中分類までで、商品名が決まっていない（AI が中分類だけ答えたときなど）
 *  ・その他: どこかの階層が「その他」で、AI が付けたまま（自分で選んだ「その他」は、要確認にしない）
 *    自分で選んだかどうかは、明細の印 categoryByUser（DB は receipt_items.category_by_user）で見分ける
 */

/** 明細の分類（大・中・小・商品名）が、同じか（画面の形） */
const samePath = (a, b) =>
  (a?.mainCategory || '') === (b?.mainCategory || '') &&
  (a?.category || '未選択') === (b?.category || '未選択') &&
  (a?.subCategory || '') === (b?.subCategory || '') &&
  (a?.productName || '') === (b?.productName || '');

/**
 * 編集画面などで直した明細に、「自分で選んだ」の印を付ける（分類が変わったときだけ。変わらなければ、前の印のまま）
 * @param {object | undefined} before 直す前の明細（画面の形）。無ければ（手で足した商品）、自分で選んだことにする
 * @param {object} after 直した後の明細（画面の形）
 */
export const markCategoryByUser = (before, after) =>
  before && samePath(before, after)
    ? { ...after, categoryByUser: Boolean(before.categoryByUser) }
    : { ...after, categoryByUser: true };

/**
 * @param {{ mainCategory?, category?, subCategory?, productName?, categoryByUser?, main_category?, sub_category?, product_name?, category_by_user? }} item
 *   画面の形（camelCase）でも、DB の形（snake_case）でもよい
 * @returns {'未選択' | '商品名なし' | 'その他' | null}
 */
export const needsCheckReason = (item) => {
  if (!item) return null;
  const main = item.mainCategory ?? item.main_category ?? '';
  const category = item.category ?? '';
  const sub = item.subCategory ?? item.sub_category ?? '';
  const product = item.productName ?? item.product_name ?? '';
  const byUser = Boolean(item.categoryByUser ?? item.category_by_user);
  if (!category || category === '未選択') return '未選択';
  if (main === OTHER || category === OTHER || sub === OTHER || product === OTHER) return byUser ? null : 'その他';
  if (!product) return '商品名なし';
  return null;
};

/** レシートの明細のうち、直してほしいものの数 */
export const countNeedsCheck = (items = []) => items.filter((item) => needsCheckReason(item)).length;
