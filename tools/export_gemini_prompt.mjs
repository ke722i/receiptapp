// アプリの解析と同じ指示文・カテゴリ表（中分類の M番号つき）を、Gemini のチャットに貼る文字ファイルに書き出す。
// 使い方（プロジェクトの直下で）: node tools/export_gemini_prompt.mjs
//  → tools/gemini_chat_prompt.txt ができる（Git には入れない）。アプリと同じ表から作る。
//    返ってくる JSON は、中分類の M番号＋小分類・商品名（文字）。中分類が決まらなければ大分類の名前。決められない階層は、取り込みで「その他」になる（12/03〜）。商品名は、表が変わっても、そのまま名前で戻せる（M番号だけは、作った指示文の版に合わせる）。
//    カテゴリ表を更新したら（アプリ内の提案で商品が増えたときも）、作り直す。
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PROMPT_TEXT } from '../supabase/functions/parse-receipt/catalog.js';

const out = fileURLToPath(new URL('./gemini_chat_prompt.txt', import.meta.url));

const FORMAT = `

【出力の形（JSON だけを返す。説明文は不要）】
画像が 1 枚でも複数枚でも、次の形にする（レシート 1 枚につき 1 要素。画像の順に並べる）。
{"receipts":[
  {
    "store_name": "…", "store_address": null, "store_number": null,
    "purchase_date": "YYYY-MM-DD",
    "total": レシートに印字された合計金額（数値。読めなければ null）,
    "items": [
      {"item_name": "…", "price": 198, "is_discount": false, "volume": null, "mid_code": "M12", "sub_name": null, "product_name": "牛乳", "main_name": null},
      {"item_name": "…", "price": 150, "is_discount": false, "volume": null, "mid_code": "M20", "sub_name": "和菓子（常温）", "product_name": null, "main_name": null}
    ]
  }
]}
- カテゴリは、決められるところまで（商品名 → 小分類 → 中分類 → 大分類）答える。決められない階層は null（推測で当てはめない）。
- 値引き行（「値引」「-50」など）は、独立した商品にせず、直前の商品の is_discount を true にする（price は値引き前の金額のまま）。
- 軽減税率の印（※）などの記号は、item_name に含めない。
- 小計・合計・お預り・お釣り・税の行は、商品に含めない。

【読み落としを防ぐ（必ず守る）】
- 商品の行を、上から順に、1 行も飛ばさずに読む。長いレシートでも、途中でやめない。
- 商品の行が、1 行も抜けていないか、返す前にもう一度確かめる（長いレシートは、下の行を読み飛ばしやすい）。
- price は、上の「抽出ルール」のとおり、複数購入（@100、3点 300 など）は 1 点あたりの単品価格、値引きは引かない（値引きの有無は is_discount だけ）。
  そのため、price の合計は、レシートの合計と合わなくてよい。合わせるために、price を変えない。
`;

writeFileSync(out, `${PROMPT_TEXT}${FORMAT}`, 'utf8');
console.log(`書き出しました: ${out}`);
