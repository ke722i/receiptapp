"""分類の間違いの記録（tools/wrongCategory.xlsx）から、「印字名 → 正しい商品」の辞書を作る。

使い方（プロジェクトの直下で）:
    python tools/build_print_dictionary.py            … 辞書を作って、結果を表示する
    python tools/build_print_dictionary.py --check    … 作らずに、結果だけを表示する

できるもの: supabase/functions/parse-receipt/printNameDictionary.js（生成物。手で直さない）
  レシートの解析（Edge Function）と、JSON の取り込み（tools/receipt_json_to_sql.mjs）が、AI の答えのあとに使う。
  作り直したら、npm run deploy-functions でデプロイする。

もう 1 つの入力: tools/dictionary_candidates.xlsx（DB の未選択・中分類までの印字名の候補。ユーザーが確認して、書き込んだもの）
  ・シート「候補」: G 列「採用」が ○ なら、D 列の候補の分類を使う。○ 以外の文字（例: 肉>豚肉>…>豚こま切れ）なら、その分類を使う。× や空は、使わない
  ・シート「候補なし」: E 列「正しい分類」に書いた分類を使う（空は使わない）
  ・同じ印字名で、wrongCategory.xlsx と食い違ったら、「食い違い」として入れない
  ・辞書に反映した行は、候補の Excel から消してよい。消す前に、tools/dictionary_adopted.tsv（印字名<TAB>正しい分類）に写す
    （辞書は、毎回、これらの入力から作り直すため。TSV に無いと、Excel から消した分が、辞書から消える）

記録の読み方（シート「ミス」。1 件 = 2 行。結合セル）
  ・J 列 = 商品名（レシートの印字名）
  ・T 列 = カテゴリ。上の行 = 間違っていた分類、下の行 = 正しい分類（「？」は不明）
  ・「追加」の列（AC 列）は使わない（新しい分類は、アプリの提案から足す）
  ・購入日・店名・確認の列は使わない

辞書に入れるもの
  ・正しい分類の名前が、今のカテゴリ表で 1 か所に決まるもの（商品名 → 小分類 → 中分類の順に探す）
  ・同じ印字名で、正しい分類が食い違うものは入れない（どちらが正しいか、決められないため）
  ・「？」・空・未選択・表に無い名前は入れない（結果の表示で知らせる）
"""
import json
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
XLSX = ROOT / 'tools' / 'wrongCategory.xlsx'
CANDIDATES = ROOT / 'tools' / 'dictionary_candidates.xlsx'
ADOPTED = ROOT / 'tools' / 'dictionary_adopted.tsv'
OUT = ROOT / 'supabase' / 'functions' / 'parse-receipt' / 'printNameDictionary.js'
SHEET = 'ミス'
COL_ITEM = 'J'
COL_CATEGORY = 'T'
UNKNOWN = {'', '?', '？', '未選択', 'その他', '不明'}


def fold(text):
    """catalog.js の foldName と同じ（全角半角・空白・大文字小文字を無視する）"""
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', str(text or ''))).lower()


def load_tree():
    """カテゴリ表（categoryData.js）を、node で読む"""
    js = (ROOT / 'supabase' / 'functions' / '_shared' / 'categoryData.js').as_uri()
    code = f"import('{js}').then((m) => process.stdout.write(JSON.stringify(m.CATEGORY_TREE)))"
    out = subprocess.run(['node', '-e', code], capture_output=True, check=True)
    return json.loads(out.stdout.decode('utf-8'))


def build_index(tree):
    products, subs, mids = {}, {}, {}
    for top in tree:
        for mid in top['categories']:
            mids.setdefault(fold(mid['name']), []).append({'main': top['name'], 'category': mid['name'], 'sub': None, 'product': None})
            for sub in mid.get('subCategories') or []:
                subs.setdefault(fold(sub['name']), []).append({'main': top['name'], 'category': mid['name'], 'sub': sub['name'], 'product': None})
                for item in sub.get('items') or []:
                    products.setdefault(fold(item), []).append({'main': top['name'], 'category': mid['name'], 'sub': sub['name'], 'product': item})
    return products, subs, mids


# 11/30 に、小分類・商品名を、まとめた・名前を変えたもの。Excel に、古い名前で書いてあっても、新しい名前として読む（12/02〜）
# {小分類（古い名前でも新しい名前でもよい）: {古い商品名: 新しい商品名}}、小分類の名前の変更は SUB_RENAMED
SUB_RENAMED = {'麺用つゆ・スープ': 'つゆ・スープ'}
PRODUCT_RENAMED = {
    '惣菜・合わせ調味料の素': {'八宝菜の素': '中華の素', '酢豚の素': '中華の素', 'チャーハンの素': '中華の素', '油淋鶏の素': '中華の素',
                    'スンドゥブの素': '韓国料理の素', 'プルコギ春雨の素': '味付け春雨の素', '麻婆春雨の素': '味付け春雨の素', 'ユッケジャンの素': '韓国料理の素',
                    'ハンバーグの素': '和洋の素', 'ハンバーグヘルパー': '和洋の素', 'ちらし寿司の素': '和洋の素', 'すき焼肉豆腐の素': '和洋の素'},
    'レトルト惣菜・丼の素': {'中華丼の素': '丼の素', '麻婆丼の素': '丼の素', '豚丼の素': '丼の素'},
    'ジャム・スプレッド': {'リンゴジャム': 'ジャム', 'あんずジャム': 'ジャム', 'チョコスプレッド': 'スプレッド'},
    '即席スープ・味噌汁': {'即席みそ汁（生みそ）': '即席みそ汁', '即席みそ汁（粉末）': '即席みそ汁', '即席みそ汁（フリーズドライ）': '即席みそ汁',
                   '即席みそ汁（具だくさん）': '即席みそ汁', 'カップみそ汁': '即席みそ汁', 'わかめスープ': '和風・中華スープ', '卵スープ': '和風・中華スープ',
                   '中華スープ': '和風・中華スープ', 'ポタージュスープ': '洋風スープ', 'オニオンスープ': '洋風スープ', 'カップスープ': '洋風スープ'},
    '中華・点心': {'麻婆豆腐': '中華おかず', 'エビチリ': '中華おかず', '酢豚': '中華おかず', '青椒肉絲': '中華おかず', '回鍋肉': '中華おかず', '天津飯': '中華おかず'},
    'ソース・タレ': {'生姜焼きのたれ': '肉料理のたれ', '照り焼きのたれ': '肉料理のたれ', '蒲焼のたれ': '肉料理のたれ', 'しゃぶしゃぶのたれ': '肉料理のたれ', '生姜焼のたれ': '肉料理のたれ'},
    '雑穀・麦類': {'もち麦': '麦類', '押し麦': '麦類', '大麦': '麦類', '丸麦': '麦類', 'キヌア': '外国の雑穀', 'アマランサス': '外国の雑穀'},
    '魚介缶詰': {'鮭缶': '貝・かに・鮭缶', 'カニ缶': '貝・かに・鮭缶', 'ホタテ缶': '貝・かに・鮭缶', '赤貝缶': '貝・かに・鮭缶', 'アサリ缶': '貝・かに・鮭缶'},
    '製菓・即席デザートの素': {'プリンの素': 'デザートの素', '杏仁豆腐の素': 'デザートの素', 'ババロアの素': 'デザートの素', 'シャーベットの素': 'デザートの素'},
    'その他の肉': {'ラム肉': '羊肉', 'マトン': '羊肉', '馬肉': 'ジビエ・珍しい肉', 'ジビエ（猪・鹿）': 'ジビエ・珍しい肉', '七面鳥': 'ジビエ・珍しい肉', '鴨肉': 'ジビエ・珍しい肉'},
    'えび': {'芝えび': '小えび'},
    '粉類・製菓材料': {'白玉粉': '白玉粉・だんご粉', 'だんご粉': '白玉粉・だんご粉'},
    '豆類・ゴマ': {'小豆': 'あずき・煮豆用の豆', '黒豆': 'あずき・煮豆用の豆', '金時豆': 'あずき・煮豆用の豆'},
    '食卓用品・使い捨て食器': {'スプーン': 'カトラリー', 'フォーク': 'カトラリー', 'ナイフ': 'カトラリー', '使い捨てスプーン': '使い捨てカトラリー', '使い捨てフォーク': '使い捨てカトラリー'},
    '一般用医薬品': {'点鼻薬': '鼻炎薬（内服・点鼻）'},  # 12/18: 点鼻薬を、鼻炎薬（内服・点鼻）に 1 つにまとめた
    '冷凍フルーツ': {'冷凍いちご': '冷凍ベリー', '冷凍ブルーベリー': '冷凍ベリー', '冷凍マンゴー': '冷凍トロピカルフルーツ',
                '冷凍パイナップル': '冷凍トロピカルフルーツ', '冷凍バナナ': '冷凍トロピカルフルーツ', '冷凍白ぶどう': '冷凍ぶどう'},
}


def rename_old(name):
    """古い名前で書かれた分類を、今の名前にする（「大分類>中分類>小分類>商品」の形）"""
    parts = [p.strip().replace('(', '（').replace(')', '）') for p in re.split(r'[>＞]', str(name)) if p.strip()]
    parts = [SUB_RENAMED.get(p, p) for p in parts]
    if len(parts) >= 2:
        table = PRODUCT_RENAMED.get(parts[-2])
        if table and parts[-1] in table:
            parts[-1] = table[parts[-1]]
    return '>'.join(parts)


def resolve(name, index):
    name = rename_old(name)
    """正しい分類の名前 → 表の場所（1 か所に決まらなければ、理由）。「A>B」の形なら、前の名前で絞る"""
    products, subs, mids = index
    parts = [p for p in re.split(r'[>＞]', str(name)) if p.strip()]
    last = fold(parts[-1]) if parts else ''
    hints = [fold(p) for p in parts[:-1]]
    for level, table in (('商品', products), ('小分類', subs), ('中分類', mids)):
        cands = table.get(last, [])
        if hints:
            cands = [c for c in cands if all(h in {fold(c['main']), fold(c['category']), fold(c['sub'] or '')} for h in hints)]
        if len(cands) == 1:
            return cands[0], level
        if len(cands) > 1:
            return None, f'{level}に同じ名前が {len(cands)} か所（' + ' / '.join(f"{c['main']}>{c['category']}" for c in cands) + '）'
    return None, '今のカテゴリ表に無い'


def read_records():
    wb = openpyxl.load_workbook(XLSX, data_only=True)
    ws = wb[SHEET]
    item_col = openpyxl.utils.column_index_from_string(COL_ITEM)
    cat_col = openpyxl.utils.column_index_from_string(COL_CATEGORY)
    rows = list(ws.iter_rows(min_row=2, values_only=True))
    records = []
    # 1 件 = 2 行（上 = 間違い、下 = 正しい）。印字名のある行を、件の始まりとみなす
    i = 0
    while i < len(rows):
        item = rows[i][item_col - 1]
        if item and str(item).strip():
            wrong = rows[i][cat_col - 1]
            right = rows[i + 1][cat_col - 1] if i + 1 < len(rows) else None
            records.append({'row': i + 2, 'item': str(item).strip(), 'wrong': str(wrong or '').strip(), 'right': str(right or '').strip()})
            i += 2
        else:
            i += 1
    return records


def is_skipped_row(ws, i):
    """行のどこかのセルが、赤（保留）か青に塗られていれば、辞書に入れない"""
    for col in range(1, 8):
        fill = ws.cell(i, col).fill
        if fill is not None and fill.fill_type and str(fill.fgColor.rgb).upper()[-6:] in ('FF0000', '0070C0'):
            return True
    return False


def read_candidate_records():
    """dictionary_candidates.xlsx で、ユーザーが採用した行"""
    if not CANDIDATES.exists():
        return []
    wb = openpyxl.load_workbook(CANDIDATES, data_only=True)
    records = []
    if '候補' in wb.sheetnames:
        ws = wb['候補']
        for i, row in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
            item, cand, adopt = row[0], row[3], row[6]
            # G 列（採用）が赤く塗られた行は、保留（ユーザーがまだ決めていない）。辞書に入れない（11/30〜）
            if is_skipped_row(ws, i):
                continue
            adopt = str(adopt or '').strip()
            if not item or not adopt or adopt in ('×', 'x', 'X'):
                continue
            right = str(cand or '').strip() if adopt in ('○', '〇', 'o', 'O') else adopt
            records.append({'row': i, 'item': str(item).strip(), 'wrong': '候補表', 'right': right})
    # 「候補なし」シートも読む。赤・青に塗られた行は飛ばす（12/02〜）
    if '候補なし' in wb.sheetnames:
        ws = wb['候補なし']
        for i, row in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
            if is_skipped_row(ws, i):
                continue
            item, right = row[0], str(row[4] or '').strip()
            if item and right:
                records.append({'row': i, 'item': str(item).strip(), 'wrong': '候補なし表', 'right': right})
    return records


def read_adopted_records():
    """dictionary_adopted.tsv: 候補の Excel で採用して、辞書に反映したもの（Excel から消したあとも、辞書に残すため）"""
    if not ADOPTED.exists():
        return []
    records = []
    for i, line in enumerate(ADOPTED.read_text(encoding='utf-8').splitlines(), 1):
        if not line.strip() or line.startswith('# '):  # コメントは「# 」（# のあとに空白）。「#582_…」のような印字名もあるため
            continue
        parts = line.split('	')
        if len(parts) >= 2 and parts[0].strip():
            records.append({'row': i, 'item': parts[0].strip(), 'wrong': '採用済み', 'right': parts[1].strip()})
    return records


def main():
    check_only = '--check' in sys.argv
    index = build_index(load_tree())
    records = read_records() + read_candidate_records() + read_adopted_records()

    by_key = {}  # 畳んだ印字名 -> {'item', 'paths': {path_json: count}, 'wrong': set()}
    skipped = []
    for r in records:
        if r['right'] in UNKNOWN:
            skipped.append((r, '正しい分類が不明（？・空・未選択）'))
            continue
        path, why = resolve(r['right'], index)
        if not path:
            skipped.append((r, why))
            continue
        e = by_key.setdefault(fold(r['item']), {'item': r['item'], 'paths': {}, 'wrong': set()})
        k = json.dumps(path, ensure_ascii=False, sort_keys=True)
        e['paths'][k] = e['paths'].get(k, 0) + 1
        e['wrong'].add(r['wrong'])

    entries, conflicts = {}, []
    for key, e in sorted(by_key.items()):
        # 食い違いが「詳しさの違い」だけ（小分類までと、その中の商品まで）なら、詳しいほうを使う
        parsed = [json.loads(k) for k in e['paths']]
        if len(parsed) > 1:
            best = max(parsed, key=lambda p: sum(1 for v in p.values() if v))
            if all(all(not v or v == best.get(f) for f, v in p.items()) for p in parsed):
                e['paths'] = {json.dumps(best, ensure_ascii=False, sort_keys=True): sum(e['paths'].values())}
        if len(e['paths']) > 1:
            conflicts.append(e)
            continue
        path = json.loads(next(iter(e['paths'])))
        entries[key] = {**path, 'count': sum(e['paths'].values()), 'item': e['item']}

    print(f'記録: {len(records)} 件 → 辞書: {len(entries)} 個の印字名')
    if skipped:
        print(f'\n入れなかった記録: {len(skipped)} 件')
        for r, why in skipped:
            print(f"  {r['row']:>4} 行  {r['item']}  （{r['wrong']} → {r['right'] or '空'}）: {why}")
    if conflicts:
        print(f'\n同じ印字名で、正しい分類が食い違うもの（入れない）: {len(conflicts)} 個')
        for e in conflicts:
            print(f"  {e['item']}: " + ' / '.join(f"{json.loads(k)['category']}>{json.loads(k)['product'] or json.loads(k)['sub'] or ''}（{n} 件）" for k, n in e['paths'].items()))

    if check_only:
        return

    lines = [
        '// 印字名 → 正しい商品の辞書（tools/wrongCategory.xlsx から自動生成。手で直さない）',
        '//  作り直し: python tools/build_print_dictionary.py → npm run deploy-functions',
        '//  キー: 印字名を foldName（全角半角・空白・大文字小文字を無視）で畳んだもの',
        '//  product が null のものは、小分類（sub）または中分類までの指定（AI の答えが、その中にあれば、AI の答えを使う）',
        'export const PRINT_NAME_DICTIONARY = {',
    ]
    for key, v in entries.items():
        val = {'main': v['main'], 'category': v['category'], 'sub': v['sub'], 'product': v['product']}
        lines.append(f"  {json.dumps(key, ensure_ascii=False)}: {json.dumps(val, ensure_ascii=False)}, // {v['item']}（{v['count']} 件）")
    lines.append('};')
    OUT.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print(f'\n書き出しました: {OUT.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
