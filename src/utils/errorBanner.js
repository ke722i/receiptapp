/*
 * 画面の上に出る、赤いエラーのお知らせ（components/errorBanner）
 *  ・出せるのは 1 つだけ。数秒で消える。「閉じる」でも消える
 *  ・通信の失敗（ブラウザの英語の文「Load failed」「Failed to fetch」など）は、日本語の文にする
 */

const DEFAULT_MS = 6000;
const NETWORK = /load failed|failed to fetch|networkerror|network request failed/i;

export const NETWORK_ERROR_TEXT = '通信できませんでした。電波の状態を確認して、もう一度お試しください。';

let current = null; // { id, message }
let timer = null;
let nextId = 1;
const listeners = new Set();

const emit = () => listeners.forEach((fn) => fn(current));

export const subscribeErrorBanner = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const peekErrorBanner = () => current;

export const closeErrorBanner = () => {
  clearTimeout(timer);
  current = null;
  emit();
};

/** エラーの文を、画面に出す文にする（通信の失敗は、日本語にする） */
export const friendlyError = (message) => {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  return offline || NETWORK.test(String(message || '')) ? NETWORK_ERROR_TEXT : String(message || 'エラーが発生しました。');
};

export const showErrorBanner = (message, ms = DEFAULT_MS) => {
  clearTimeout(timer);
  current = { id: nextId++, message: friendlyError(message) };
  timer = setTimeout(closeErrorBanner, ms);
  emit();
};
