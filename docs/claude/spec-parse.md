<!-- CLAUDE.md から分けたもの。該当する作業をするときだけ読む -->
# 4. レシート解析（Edge Function）
- Gemini の呼び出しは Edge Function（supabase/functions/parse-receipt）で行う。API キーとプロンプトをブラウザ側のコードや VITE_ の環境変数に戻さない。
- GEMINI_API_KEY は Supabase のシークレットに置く。ブラウザからは画像だけを送り、プロンプトは受け取らない（Gemini を別の用途に使われないため）。
- Gemini が混み合っている（503 など）ときは、2 秒待って同じモデルでもう一度、それでもだめなら代わりのモデル（シークレット GEMINI_FALLBACK_MODELS、既定 gemini-3.8-flash）で試す。
  全体の待ち時間は 140 秒まで（Edge Function の上限 150 秒の内側）。すべてだめなら ai_busy（「AI が混み合っていて…」）を返す。原因はログの「receipt parse attempt」「receipt parse failed」で分かる。
- 解析は 1 ユーザー 1 日 30 回まで。上限は supabase/migrations の consume_receipt_parse_quota の v_limit にあり、この関数がログイン確認も兼ねる。
- supabase/functions/_shared/categoryData.js は src/constants/categoryData.js のコピー。直接編集しない。
- 関数を変更したら npm run deploy-functions でデプロイする（ユーザーの Supabase ログインが必要）。
- テスト用ダミーデータは開発中（npm run dev）だけ。本番の解析失敗はエラーを表示する。
- 解析できないとき（混雑・1 日の上限・通信の失敗など）は、画像確認のポップアップの「手動で入力する」から、空の確認画面で手で入力して登録できる（src/utils/manualReceipt.js）。
  確認画面には「＋ 商品を追加」と、選んだ商品の「削除」がある（AI の結果にも使える）。登録の前に、商品なし・印字名が空・値段 0 円の商品を止める。DB の変更なし。
- カテゴリの答えさせ方（`parse-receipt/catalog.js`。11/19〜）: 表は、中分類に M番号（58 個ほど）、商品は番号なしの名前だけ。AI は `mid_code`（M番号）と `product_name`（その中分類の商品名を、表の文字のまま）で答える。`findProduct` で、①その中分類の中の同じ名前（`foldName`: NFKC・空白・大小文字を無視）→ ②表全体で 1 か所だけの名前 → ③なければ「その他」、の順に決める。12/03〜: 答えに `sub_name`（小分類の名前）・`main_name`（中分類が無いときの大分類）を足し、`printNameMatch.js` の `resolveAnswer` で、決められたところまで決めて下の階層を「その他」にする（商品名なし→商品名「その他」、小分類なし→小分類「その他」、中分類なし→中分類「その他」、何も無し→未選択）。辞書が小分類・中分類までのときも、下の階層は「その他」。AI の「その他」は `category_by_user=false` なので要確認に出て、辞書の自動修正（dictionaryFix.js）の対象になる。前の P番号（1,161 個）で答えさせる形は、AI が近い番号の別の商品を選ぶずれが出たため、やめた（`product_code` は、古い JSON のために読むだけ）。商品名は、同じ中分類の中では重ならない（表を足すときも、同じ中分類に同じ名前を入れない）。JSON の取り込み（`tools/receipt_json_to_sql.mjs`）も、同じ `findProduct` を使う。
- 印字名の辞書（11/20〜）: `tools/wrongCategory.xlsx`（ユーザーの分類の間違いの記録。シート「ミス」、J 列 = 印字名、T 列 = 上の行が間違い・下の行が正しい分類。「追加」の列は使わない）から、`python tools/build_print_dictionary.py` で `parse-receipt/printNameDictionary.js`（生成物）を作る。`--check` は作らずに結果だけ。正しい分類が、今の表で 1 か所に決まるものだけ入れる（商品 → 小分類 → 中分類の順。「？」・表に無い名前・同じ印字名で食い違うものは入れない）。`catalog.js` の `applyPrintNameDictionary` が、AI の答えのあとに当てる（印字名を `foldName` で畳んで、ぴったり同じだけ。部分一致はしない）。辞書が小分類・中分類までなら、AI の答えがその中にあれば AI のまま。`receipt_json_to_sql.mjs` も同じ。作り直したら `npm run deploy-functions`。
- 考える量（12/04〜）: 費用の約半分が thoughts だったので、`thinkingConfig.thinkingLevel` を指定する（既定 `low`）。Supabase のシークレット `GEMINI_THINKING_LEVEL`（minimal / low / medium / high。空文字は指定なし）で変える。モデルが指定を断った（400）ときは、指定なしでやり直す。ログの `level=` に出る
- 使用量の記録: 解析が成功するたびに、ログに「receipt parse usage (モデル名) prompt=… output=… thoughts=… total=… imageBase64Chars=…」が出る（数字だけ）。どこが重いか（指示文・カテゴリ表・画像・考えた分）を調べるために使う。
- **値段は値引き前の金額**（11/30〜。ユーザーの決定 B）: 指示文（`catalog.js` の PROMPT_TEXT）で、price は必ず値引き前（定価）、「値引」などの行は商品として出さない・足し引きしない、値引きされた商品は is_discount = true と指示する。DB は値段を 1 つだけ持つ（値引き後の金額は記録しない）。比較の最安値は、値引きありの明細も含めて選ぶ（画面は「値引きあり」の印を出す）。11/30 より前の明細は、値引き前か後か、そろっていない。
