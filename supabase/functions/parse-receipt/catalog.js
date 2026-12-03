import { CATEGORY_TREE } from '../_shared/categoryData.js';
import { foldName, findProduct, hasMid, toResult, buildRuleMap, applyPrintNameDictionary, resolveAnswer } from './printNameMatch.js';

// 辞書まわり（printNameMatch.js）は、これまでどおり、ここからも使える（JSON の取り込みツール・fix-dictionary）
export { foldName, findProduct, hasMid, buildRuleMap, applyPrintNameDictionary, resolveAnswer };

/*
 * AI に渡すカテゴリ表を作る。
 *  ・中分類に M番号 を振る（58 個ほど）。商品は、番号を付けず、名前だけを並べる
 *  ・AI は「中分類の M番号」と「その中分類の商品名（表の文字のまま）」で答える
 *    - 商品名は、同じ中分類の中では重ならないので、2 つで商品が 1 つに決まる（ぶり・鯛のように、別の中分類に同じ名前があっても、取り違えない）
 *    - 以前は商品に P番号（1,000 以上）を振って番号で答えさせていたが、AI が近い番号の別の商品を選ぶ「ずれ」が起きたため、名前に変えた（11/19）
 *  ・P番号は、古い答え（Gemini のチャットの JSON など）を読むためだけに、内部で残す（表には出さない）
 *  ・番号は、この表の中だけで使う（DB には名前で保存する）
 */
const buildCatalog = () => {
  const mids = new Map(); // 'M1' -> { main, category }
  const products = new Map(); // 'P1' -> { main, category, sub, product }（古い答えのためだけ）
  const byMid = new Map(); // '大分類>中分類' -> Map(畳んだ商品名 -> { main, category, sub, product })
  const byName = new Map(); // 畳んだ商品名 -> [{ main, category, sub, product }]（中分類が合わないときの予備）
  const lines = [];

  CATEGORY_TREE.forEach((top) => {
    top.categories.forEach((mid) => {
      const mCode = `M${mids.size + 1}`;
      mids.set(mCode, { main: top.name, category: mid.name });
      lines.push(`【${mCode} ${top.name}>${mid.name}】`);
      const inMid = new Map();
      byMid.set(`${top.name}>${mid.name}`, inMid);

      (mid.subCategories || []).forEach((sub) => {
        (sub.items || []).forEach((product) => {
          const path = { main: top.name, category: mid.name, sub: sub.name, product };
          products.set(`P${products.size + 1}`, path);
          inMid.set(foldName(product), path);
          const key = foldName(product);
          if (!byName.has(key)) byName.set(key, []);
          byName.get(key).push(path);
        });
        lines.push(`  ${sub.name}: ${(sub.items || []).join('、')}`);
      });
    });
  });

  return { mids, products, byMid, byName, text: lines.join('\n') };
};

// 表は変わらないので1度だけ作る
const CATALOG = buildCatalog();

/**
 * レシートの商品名から、いちばん長く一致した商品の 大分類＋中分類 を返す
 *  ※ 文字列の一致だけでは商品名までは決めきれないため、商品名・小分類は返さない
 */
const matchCategoryPath = (itemName) => {
  if (!itemName) return null;
  let best = null;
  let bestLength = 0;
  CATALOG.products.forEach((p) => {
    if (p.product.length > bestLength && itemName.includes(p.product)) {
      bestLength = p.product.length;
      best = { main: p.main, category: p.category };
    }
  });
  return best;
};

// AI の答え（中分類の M番号＋小分類・商品名の名前、または大分類の名前）を 4階層の名前に変換する
//  決められたところまで決めて、決められない階層は「その他」にする（12/03〜。printNameMatch.js の resolveAnswer）
const resolveCategory = (item) => {
  const mid = CATALOG.mids.get(String(item.mid_code || '').trim()) || null;

  // 古い答えの形（P番号）。今の表の番号として読む
  const product = CATALOG.products.get(String(item.product_code || '').trim());
  if (product && !item.product_name && !item.sub_name) return toResult(product);

  const answered = resolveAnswer(mid, item);
  if (answered) return answered;

  // AI の番号が不正 → 商品名の文字列一致で中分類まで推定（小分類は「その他」）
  const guessed = matchCategoryPath(item.item_name);
  if (guessed) return resolveAnswer(guessed, {});

  return { main_category: null, category: '未選択', sub_category: null, product_name: null };
};

/**
 * 容量（例: "900ml" "1L" "10個" "6枚切"）を整える。
 *  印字名に書かれていなければ AI は null を返す。数字を含まない値や長すぎる値は捨てる（DB は 30 文字まで）
 */
const normalizeVolume = (value) => {
  if (typeof value !== 'string') return null;
  const text = value.normalize('NFKC').replace(/\s+/g, '').trim();
  if (!text || !/\d/.test(text) || text.length > 30) return null;
  return text;
};

/**
 * AI の答えの番号を 4階層の名前に変換する（表に無い番号はここで捨てる）。印字名の辞書に当たれば、辞書で直す
 * @param {Map} [rules] DB の辞書（管理者が承認したもの。buildRuleMap）
 */
export const resolveItems = (parsedData, rules = null) => {
  if (!parsedData || !Array.isArray(parsedData.items)) return parsedData;
  return {
    ...parsedData,
    items: parsedData.items.map((item) => ({
      item_name: item.item_name,
      // 値段は、いつも 0 以上（「ー」をマイナスと読んだ答えを直す）
      price: Number.isFinite(item.price) ? Math.abs(item.price) : item.price,
      is_discount: item.is_discount,
      volume: normalizeVolume(item.volume),
      ...applyPrintNameDictionary(item.item_name, resolveCategory(item), rules),
    })),
  };
};

export const PROMPT_TEXT = `レシート画像から情報を抽出してください。

【抽出ルール】
- store_name: レシートに印字された店舗名。チェーン名と支店名を半角スペースで区切り、支店名まで書く
  （例: 「ディオ 和泉店」「イオン 堺北花田店」）。支店名が印字されていなければチェーン名だけでよい。
- store_address: 店舗の住所。印字がなければ null
- store_number: 店舗の電話番号。印字がなければ null
- purchase_date: 購入日。必ず YYYY-MM-DD 形式（例: 2026-11-06）で書く。
  和暦（令和など）や2桁の年は西暦に直す。時刻は含めない。読み取れなければ null
- item_name: 「単100」等の単価表記を除いた純粋な商品名
- price: 複数購入（例: @100、3点 300）の場合、合計額ではなく必ず「1点あたりの単品価格」を数値で取得
  price は必ず 0 以上の整数（マイナスにしない）。商品名の中の「ー」「−」「-」（長音・区切りの記号。例: コストコのレシート）は、
  値段のマイナスではない。
  price は必ず「値引き前の金額」（定価）にする。値引き・割引・半額・見切りがあっても、値引き後の金額にしない。
  「値引」「割引」「○%引」などの行は、商品として出さない（その行の金額を、どの商品の price にも足し引きしない）。
  値引きされた商品は、price を値引き前の金額のまま、is_discount を true にする。
- is_discount: 対象商品が値引き・割引されているか(boolean)。値引きの行がすぐ下・横にある商品や、値引きのシールの印字がある商品は true
- volume: レシートの印字名に容量・数量が書かれていれば、その表記を単位つきで（例: "900ml" "1L" "300g" "10個" "6枚切"）。
  印字名に書かれていなければ必ず null。商品から推測しない。
- mid_code: 下の「カテゴリ表」から、その商品が入る中分類の M番号 を1つ（例: "M3"）。中分類が決められなければ null。
- product_name: その中分類（mid_code の【 】の下）に並ぶ商品名から、その商品に最も当てはまるものを1つ、
  **表に書かれた文字のとおりに**写す（例: "牛乳"、"ステーキ用（ヒレ）"）。言いかえ・省略・新しい名前を作らない。
  当てはまる商品名がなければ必ず null（無理に当てはめない）。
- sub_name: product_name が null のとき、その中分類の中で、その商品が入る小分類の名前（「小分類: 」の前の文字のとおり）。
  小分類も決められなければ null。product_name が決まったときは null でよい。
- main_name: mid_code が null のとき、大分類の名前（常温・冷蔵・冷凍・日用品・肉・魚・野菜果物 のどれか）。決められなければ null。
- 決められるところまで決める: 商品名 → 小分類 → 中分類 → 大分類 の順に、決められたところまで答える。
  決められなかった階層は、アプリが、その分類の「その他」に入れる（例: 小分類までなら「○○のその他」）。推測で当てはめない。
- 選び方: まず、商品の種類から大分類（常温・冷蔵・冷凍・日用品・肉・魚・野菜果物）を決め、次に中分類、次に小分類、最後に商品名を選ぶ。
  名前が似ていても、別の中分類の商品名は選ばない（例: 刺身の「ぶり」と、切り身の「ぶり」は別の中分類）。
- M番号は、表に載っているものだけを使うこと。

【カテゴリ表（【M番号 大分類>中分類】の下に 小分類: 商品名、商品名… が並ぶ）】
${CATALOG.text}`;

// JSON の構造とデータ型を厳格に指定する
export const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    store_name: { type: 'STRING', nullable: true },
    store_address: { type: 'STRING', nullable: true },
    store_number: { type: 'STRING', nullable: true },
    purchase_date: { type: 'STRING', nullable: true },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          item_name: { type: 'STRING' },
          price: { type: 'INTEGER' },
          is_discount: { type: 'BOOLEAN' },
          volume: { type: 'STRING', nullable: true },
          mid_code: { type: 'STRING', nullable: true },
          sub_name: { type: 'STRING', nullable: true },
          product_name: { type: 'STRING', nullable: true },
          main_name: { type: 'STRING', nullable: true },
        },
        required: ['item_name', 'price', 'is_discount'],
      },
    },
  },
  required: ['items'],
};
