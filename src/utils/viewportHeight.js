/*
 * 画面の高さを、CSS の変数 --app-h（px）に入れる。
 * iPhone の Safari は、下のバー（ツールバー）を出し入れしても、100dvh がすぐには変わらないことがあり、
 * 画面が上にずれたり、下が切れたりする。実際に見えている高さ（visualViewport）を、そのつど入れ直す。
 * CSS は `height: var(--app-h, 100dvh)` のように使う（変数がなければ 100dvh）。
 *
 * キーボード（と、プルダウンの選択の一覧・入力の候補）が出ている間の高さは、使わない。
 * 使うと、画面が縮んで、下のボタンが途中に浮き、下に空白ができる。
 * 前は「入力欄にカーソルがあるか」で決めていたが、iPhone では、カーソルの有無とキーボードの出入りがずれることがあり、
 * 縮んだ高さが残ったままになった（12/04 の報告）。今は、高さの減り方で決める:
 *  ・同じ画面の幅で、今までで一番高かった高さより、KEYBOARD_MIN 以上低い → キーボードなど。入れ直さない
 *  ・それより高い（下のバーの出し入れは、これより小さい）→ 入れ直す。キーボードが閉じたら、ここで元に戻る
 */
const KEYBOARD_MIN = 150 // px。キーボードは 250px 以上、下のバーの出し入れは 100px くらいまで

export const initViewportHeight = () => {
  const tallest = new Map() // 画面の幅 → 今までで一番高かった高さ（縦・横の向きで分ける）

  const update = () => {
    const vv = window.visualViewport
    const h = Math.round(vv ? vv.height : window.innerHeight)
    if (!(h > 0)) return
    const w = Math.round(window.innerWidth)
    const max = Math.max(tallest.get(w) || 0, h)
    tallest.set(w, max)
    if (h < max - KEYBOARD_MIN) return
    document.documentElement.style.setProperty('--app-h', `${h}px`)
  }

  update()
  window.addEventListener('resize', update)
  window.addEventListener('orientationchange', () => setTimeout(update, 300))
  window.addEventListener('pageshow', update)
  window.visualViewport?.addEventListener('resize', update)
  window.visualViewport?.addEventListener('scroll', update)
  // キーボード・選択の一覧が閉じたあと、resize が来ないことがあるので、少し待って入れ直す
  document.addEventListener('focusout', () => {
    setTimeout(update, 100)
    setTimeout(update, 500)
    setTimeout(update, 1000)
  })
}
