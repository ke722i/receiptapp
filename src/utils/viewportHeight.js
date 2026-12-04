/*
 * 画面の高さを、CSS の変数 --app-h（px）に入れる。
 * iPhone の Safari は、下のバー（ツールバー）を出し入れしても、100dvh がすぐには変わらないことがあり、
 * 画面が上にずれたり、下が切れたりする。実際に見えている高さ（visualViewport）を、そのつど入れ直す。
 * CSS は `height: var(--app-h, 100dvh)` のように使う（変数がなければ 100dvh）。
 *
 * キーボードが出ている間は、入れ直さない（visualViewport はキーボードの分だけ低くなり、
 * それに合わせると、画面が縮んで、下のボタンが途中に浮き、下に空白ができる）。閉じたら、入れ直す。
 */
const NOT_TYPING = ['button', 'checkbox', 'radio', 'range', 'file', 'submit', 'reset', 'color', 'image']

const isTyping = () => {
  const el = document.activeElement
  if (!el) return false
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true
  return el.tagName === 'INPUT' && !NOT_TYPING.includes(el.type)
}

export const initViewportHeight = () => {
  const apply = () => {
    const vv = window.visualViewport
    const h = Math.round(vv ? vv.height : window.innerHeight)
    if (h > 0) document.documentElement.style.setProperty('--app-h', `${h}px`)
  }
  const update = () => {
    if (!isTyping()) apply()
  }
  apply()
  window.addEventListener('resize', update)
  window.addEventListener('orientationchange', update)
  window.visualViewport?.addEventListener('resize', update)
  // 入力欄から出たあと（キーボードが閉じるのを待ってから）、入れ直す
  document.addEventListener('focusout', () => {
    setTimeout(update, 100)
    setTimeout(update, 500)
  })
}
