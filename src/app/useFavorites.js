import { useCallback, useMemo, useState } from 'react';
import { loadFavorites, saveFavorites, toggleFavorite } from '../utils/favorites';

/** お気に入りの商品（ユーザーごと。DB とそろえる）。reload: 端末の控えから読み直す */
export function useFavorites(userId) {
  const [version, setVersion] = useState(0);
  const favorites = useMemo(() => loadFavorites(userId), [userId, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (path) => {
    saveFavorites(userId, toggleFavorite(favorites, path));
    setVersion((v) => v + 1);
  };
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { favorites, toggle, reload };
}
