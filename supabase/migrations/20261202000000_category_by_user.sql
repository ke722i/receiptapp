-- 明細の分類を、自分で選んだかどうかの印（2026-12-02）
--  ・true  = 確認画面・レシート詳細の編集・「同じ商品の分類をそろえる」で、自分で選んだ分類
--  ・false = AI（や辞書）が付けたまま
--  ・「その他」の明細は、false のときだけ要確認に出す（src/utils/needsCheck.js）
--  ・自分の明細の読み書きは、今までの receipt_items の RLS のまま（ポリシーは変えない）
alter table public.receipt_items
  add column if not exists category_by_user boolean not null default false;
