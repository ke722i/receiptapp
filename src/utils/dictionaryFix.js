import { supabase } from '../services/supabaseClient';
import { fetchMyItemsForFix, applyItemCategories } from './receiptDb';
import {
  applyPrintNameDictionary,
  buildRuleMap,
  dictionaryFingerprint,
} from '../../supabase/functions/parse-receipt/printNameMatch.js';
import { OTHER } from './categoryUtils';

/*
 * 印字名の辞書が増えたら、登録済みの自分の明細（未選択・商品名なし）を、自動で直す（12/02〜。tools/fix_dictionary_items.mjs のアプリ版）
 *  ・辞書（ファイルの辞書＋管理者が承認した DB の辞書）の中身が、前に調べたときから変わったときだけ動く（端末ごとの印）
 *  ・直すのは、未選択・商品名なしで、自分で選んだ分類ではない明細だけ（「その他」・商品名がある明細は触らない）
 *  ・直し方は、レシートの解析のときと同じ（applyPrintNameDictionary）
 *  ・「元に戻す」で戻した明細は、「自分で選んだ」の印を付けて戻す（次から、自動では直さない）
 *  ・失敗があったときは、印を更新しない（次に開いたとき、残りをやり直す）
 */

const FP_VERSION = 'v1';
const fpKey = (userId) => `receipt_app_dictfix_fp_${userId}`;
const loadFp = (userId) => {
  try {
    return localStorage.getItem(fpKey(userId)) || '';
  } catch {
    return '';
  }
};
const saveFp = (userId, value) => {
  try {
    localStorage.setItem(fpKey(userId), value);
  } catch {
    // 保存できなくても、次に開いたときに、もう一度調べるだけ
  }
};

const loadRules = async () => {
  try {
    const { data, error } = await supabase.rpc('list_print_name_rules');
    if (error) throw error;
    return buildRuleMap(data || []);
  } catch (error) {
    console.error('load print name rules failed:', error?.message || error);
    return null; // 読めなければ、ファイルの辞書だけで直す（印は更新しない）
  }
};

const isOther = (p) => p.main === OTHER || p.category === OTHER || p.sub === OTHER || p.product === OTHER;

/**
 * @returns {Promise<{ ran: boolean, moves: { id, itemName, from, to }[] }>}
 */
export const runDictionaryFix = async (userId) => {
  if (!userId) return { ran: false, moves: [] };
  const rules = await loadRules();
  const fingerprint = `${FP_VERSION}:${dictionaryFingerprint(rules)}`;
  if (loadFp(userId) === fingerprint) return { ran: false, moves: [] };

  const loaded = await fetchMyItemsForFix();
  if (!loaded.success) return { ran: false, moves: [] };

  const plan = [];
  loaded.data.forEach((item) => {
    const p = item.path;
    if (item.byUser || isOther(p)) return;
    const unselected = !p.category || p.category === '未選択';
    if (!unselected && p.product) return; // 商品名まで決まっている
    const before = { main_category: p.main || null, category: p.category || '未選択', sub_category: p.sub || null, product_name: null };
    const after = applyPrintNameDictionary(item.itemName, before, rules);
    if (!after.category || after.category === '未選択') return;
    const same =
      (after.main_category || null) === before.main_category &&
      after.category === before.category &&
      (after.sub_category || null) === before.sub_category &&
      !after.product_name;
    if (same) return;
    plan.push({
      id: item.id,
      itemName: item.itemName,
      from: { main: p.main || '', category: p.category || '未選択', sub: p.sub || null, product: null },
      to: { main: after.main_category, category: after.category, sub: after.sub_category || null, product: after.product_name || null },
    });
  });

  let failed = rules === null;
  let moves = [];
  if (plan.length > 0) {
    const result = await applyItemCategories(plan.map((m) => ({ id: m.id, ...m.to })));
    if (!result.success) failed = true;
    const done = new Set(result.doneIds.map(String));
    moves = plan.filter((m) => done.has(String(m.id)));
  }
  if (!failed) saveFp(userId, fingerprint);
  return { ran: true, moves };
};

/**
 * 自動で直したものを、元に戻す（「自分で選んだ」の印を付けて戻すので、次から自動では直さない）
 * @returns {Promise<{ success: boolean }>}
 */
export const undoDictionaryFix = async (moves) => {
  const result = await applyItemCategories(
    (moves || []).map((m) => ({ id: m.id, ...m.from })),
    { byUser: true }
  );
  return { success: result.success };
};
