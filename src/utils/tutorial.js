// 使い方の紹介を見たかどうか。アカウントの情報（user_metadata.tutorial_seen）が本体で、端末にも控える
import { supabase } from '../services/supabaseClient';

const key = (userId) => `receipt_app_tutorial_${userId}`;

/** まだ見ていないか（確かめられないときは、出さない） */
export const needsTutorial = async (userId) => {
  try {
    if (localStorage.getItem(key(userId))) return false;
  } catch {
    // 控えが読めなくても、アカウントの情報で確かめる
  }
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) return false;
  return !data.user.user_metadata?.tutorial_seen;
};

export const markTutorialSeen = async (userId) => {
  try {
    localStorage.setItem(key(userId), '1');
  } catch {
    // 保存できなくても、アカウントの情報には保存する
  }
  const { error } = await supabase.auth.updateUser({ data: { tutorial_seen: true } });
  if (error) console.warn('使い方を見た記録を保存できませんでした', error);
};
