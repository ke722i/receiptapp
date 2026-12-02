// 登録済みの明細のうち、未選択・商品名なしのものを、印字名の辞書（printNameDictionary.js）で直す SQL を作る。
//  辞書は、これから読み取るレシートにだけ効くので、すでに登録した明細は、このツールで直す（12/02〜）
//
// 使い方（プロジェクトの直下で。docs/manual/db-readonly.md の準備が済んでいること）:
//   npm run fix-dictionary
//   → 直る印字名の一覧（前 → 後・件数）を表示し、tools/receipt_json/dictionary_fix.sql を作る
//   → 一覧を見て、直したくない行は、SQL から消し、Supabase の SQL Editor で実行する
//
// 決め方:
//   ・対象は、未選択（中分類なし）と、商品名なしの明細だけ。「その他」を選んだ明細・商品名がある明細は、触らない
//   ・印字名が、辞書と同じとき（全角半角・空白・大文字小文字の違いは無視。解析のときと同じ foldName）だけ
//   ・直し方は、解析のときと同じ（applyPrintNameDictionary）。辞書の商品が表にあれば商品まで、なければ小分類・中分類まで
//   ・DB の辞書（管理者が承認した print_name_rules）は、読み取り専用の口からは見えないので、使わない
//   ・SQL は、今の分類が同じ明細だけを更新する（2 回実行しても、同じ結果）
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { applyPrintNameDictionary } from '../supabase/functions/parse-receipt/catalog.js';

const urlFile = fileURLToPath(new URL('../.db-readonly.url', import.meta.url));
const connectionString = process.env.DB_READONLY_URL || (existsSync(urlFile) ? readFileSync(urlFile, 'utf8').trim() : '');
if (!connectionString) {
  console.error('接続の設定がありません。docs/manual/db-readonly.md の手順で、.db-readonly.url を作ってください。');
  process.exit(1);
}

const client = new pg.Client({ connectionString, ssl: { rejectUnauthorized: false }, statement_timeout: 15000 });
let rows;
try {
  await client.connect();
  await client.query('set default_transaction_read_only = on');
  rows = (await client.query(`
    select item_name, main_category, category, sub_category, sum(items)::int as n
    from analytics.unclassified_item_names
    where product_name is null
      and coalesce(main_category, '') <> 'その他' and coalesce(category, '') <> 'その他' and coalesce(sub_category, '') <> 'その他'
    group by 1, 2, 3, 4`)).rows;
} finally {
  await client.end().catch(() => {});
}

const same = (a, b) => (a ?? null) === (b ?? null);
const fixes = [];
rows.forEach((r) => {
  const before = { main_category: r.main_category, category: r.category, sub_category: r.sub_category, product_name: null };
  const after = applyPrintNameDictionary(r.item_name, before);
  if (!after.category || after.category === '未選択') return;
  if (same(after.main_category, r.main_category) && same(after.category, r.category) && same(after.sub_category, r.sub_category) && same(after.product_name, null)) return;
  fixes.push({ ...r, after });
});

const place = (m, c, s, p) => [m, c, s, p].filter(Boolean).join(' > ') || '（未選択）';
console.log(`未選択・商品名なしの印字名: ${rows.length} 種類 → 辞書で直るもの: ${fixes.length} 種類（${fixes.reduce((a, f) => a + f.n, 0)} 件）`);
fixes.sort((a, b) => b.n - a.n || a.item_name.localeCompare(b.item_name, 'ja'));
fixes.forEach((f) => console.log(`  ${f.item_name}  ${place(f.main_category, f.category, f.sub_category)}  →  ${place(f.after.main_category, f.after.category, f.after.sub_category, f.after.product_name)}（${f.n} 件）`));
if (fixes.length === 0) process.exit(0);

const q = (v) => (v === null || v === undefined ? 'null::text' : `'${String(v).replace(/'/g, "''")}'`);
const sql = `-- 未選択・商品名なしの明細を、印字名の辞書で直す（tools/fix_dictionary_items.mjs で作成）
--  今の分類が同じで、商品名が空の明細だけを更新する。2 回実行しても、同じ結果。直したくない行は、消してから実行する
with v(item_name, old_main, old_category, old_sub, main_category, category, sub_category, product_name) as (values
${fixes.map((f) => `  (${q(f.item_name)}, ${q(f.main_category)}, ${q(f.category)}, ${q(f.sub_category)}, ${q(f.after.main_category)}, ${q(f.after.category)}, ${q(f.after.sub_category)}, ${q(f.after.product_name)})`).join(',\n')}
)
update public.receipt_items i
set main_category = v.main_category, category = v.category, sub_category = v.sub_category, product_name = v.product_name
from v
where i.item_name = v.item_name
  and i.main_category is not distinct from v.old_main
  and i.category is not distinct from v.old_category
  and i.sub_category is not distinct from v.old_sub
  and i.product_name is null;
`;
const out = fileURLToPath(new URL('./receipt_json/dictionary_fix.sql', import.meta.url));
writeFileSync(out, sql, 'utf8');
console.log(`\n書き出しました: ${out}`);
