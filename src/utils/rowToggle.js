/**
 * 商品の行を押したら、チェックを切り替える。
 * 行の中のボタン（容量・「!」など）と、チェックボックスそのものを押したときは、何もしない（それぞれの動きのまま）。
 */
export const onRowToggle = (toggle) => (event) => {
  if (event.target.closest('button, input, select, a, label')) return;
  toggle();
};
