/*
 * 画面の高さを、CSS の変数 --app-h（px）に入れる。
 * iPhone の Safari は、下のバー（ツールバー）を出し入れしても、100dvh がすぐには変わらないことがあり、
 * 画面が上にずれたり、下が切れたりする。実際に見えている高さ（visualViewport）を、そのつど入れ直す。
 * CSS は `height: var(--app-h, 100dvh)` のように使う（変数がなければ 100dvh）。
 */
export const initViewportHeight = () => {
  const update = () => {
    const vv = window.visualViewport
    const h = Math.round(vv ? vv.height : window.innerHeight)
    if (h > 0) document.documentElement.style.setProperty('--app-h', `${h}px`)
  }
  update()
  window.addEventListener('resize', update)
  window.addEventListener('orientationchange', update)
  window.visualViewport?.addEventListener('resize', update)
}
