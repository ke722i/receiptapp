import { useEffect, useState } from 'react';
import { supabase } from '../services/supabaseClient';
import { restoreSession, signOutHere, rememberRegistered } from '../utils/authSession';
import { clearReceiptCache } from '../utils/receiptCache';
import { checkIsAdmin } from '../utils/adminDb';

const STORAGE_KEY_USER_ID = 'receipt_app_user_id';
const STORAGE_KEY_AVATAR = 'receipt_app_avatar'; // 選んだアイコン（すぐ表示するための控え。本体は、アカウントの情報）

const readLocal = (key) => {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
};

/**
 * ログインしているアカウント（ユーザー ID・アイコン・管理者か）と、ログイン・新規登録・ログアウト
 *  ・開いたとき、保存されたログイン状態があれば、ログイン画面を出さずに始める（utils/authSession.js）
 *  ・ほかの理由でログアウトされたら、ログイン画面に戻す
 */
export function useAccount({ currentScreen, setCurrentScreen }) {
  // ログインユーザーID（端末の控えから。無ければ仮の値）
  const [userId, setUserId] = useState(() => readLocal(STORAGE_KEY_USER_ID) || 'User_12345');

  // ユーザーアイコン（用意された画像の id。選んでいなければ空）。アカウントの情報（user_metadata.avatar）が本体
  const [avatarId, setAvatarId] = useState(() => readLocal(STORAGE_KEY_AVATAR));
  const changeAvatar = (id) => {
    setAvatarId(id || '');
    try {
      if (id) localStorage.setItem(STORAGE_KEY_AVATAR, id);
      else localStorage.removeItem(STORAGE_KEY_AVATAR);
    } catch {
      // 控えを保存できなくても、アカウントの情報には保存されている
    }
  };

  // 管理者のアカウントか（ホームを開くたびに確かめる。実際の権限は、DB の関数が確かめる）
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    if (currentScreen !== 'home') return undefined;
    let cancelled = false;
    checkIsAdmin().then((v) => {
      if (!cancelled) setIsAdmin(v);
    });
    return () => {
      cancelled = true;
    };
  }, [currentScreen]);

  // ログイン・新規登録のあと: 前のアカウントの控え（レシート・管理者の印）を消して、このアカウントにする
  const startSession = (userObj, rawInputUserId) => {
    clearReceiptCache(); // 前のアカウントのレシート（覚えた一覧・画像）を出さない
    const id = rawInputUserId || userObj?.user_metadata?.user_id || userObj?.email?.split('@')[0] || 'User_12345';
    setUserId(id);
    setIsAdmin(false);
    localStorage.setItem(STORAGE_KEY_USER_ID, id);
    changeAvatar(userObj?.user_metadata?.avatar || ''); // 別の端末で選んだアイコンも出る（新しいアカウントは空）
  };

  const handleLoginSuccess = (userObj, rawInputUserId) => {
    startSession(userObj, rawInputUserId);
    // 管理者のアカウントなら、管理者ホームを最初に開く（確かめられなかったときは、一般のホーム）
    checkIsAdmin()
      .catch(() => false)
      .then((admin) => {
        setIsAdmin(admin);
        setCurrentScreen(admin ? 'adminHome' : 'home');
      });
  };

  const handleRegisterSuccess = (userObj, rawInputUserId) => {
    rememberRegistered(); // 新規登録のあとは、自動ログイン
    startSession(userObj, rawInputUserId);
    setCurrentScreen('home');
  };

  // ログアウト: この端末のログイン状態を消してから、ログイン画面へ
  const handleLogout = async () => {
    clearReceiptCache();
    setIsAdmin(false);
    await signOutHere();
    setCurrentScreen('login');
  };

  // アプリを開いたとき: 保存されたログイン状態があれば、そのまま始める（ログアウトするのは、ログアウトボタンを押したときだけ）
  useEffect(() => {
    let cancelled = false;
    restoreSession().then((user) => {
      if (cancelled) return;
      if (!user) {
        setCurrentScreen('login');
        return;
      }
      // ユーザー ID は、前に入力した表記（大文字・小文字）を使う。別のアカウントなら、メールアドレスから
      const emailId = user.email?.split('@')[0] || '';
      const savedId = readLocal(STORAGE_KEY_USER_ID);
      handleLoginSuccess(user, savedId && savedId.toLowerCase() === emailId.toLowerCase() ? savedId : '');
    });
    return () => {
      cancelled = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ログイン状態が切れたとき（ほかの理由でログアウトされたとき）は、ログイン画面に戻す
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        clearReceiptCache();
        setCurrentScreen((screen) => (screen === 'register' ? screen : 'login'));
      }
    });
    return () => data?.subscription?.unsubscribe();
  }, [setCurrentScreen]);

  return { userId, avatarId, changeAvatar, isAdmin, handleLoginSuccess, handleRegisterSuccess, handleLogout };
}
