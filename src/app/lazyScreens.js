import { lazy } from 'react';
import { reloadToLatest } from '../utils/appUpdate';

// 最初に要らない画面は、別のファイルに分けて、開くときに読む（最初の表示を速くする）
//  開いた直後に、手が空いたら全部を先に読んでおく（preloadScreens）ので、ふだんは待たずに開く
const loaders = [];
const RELOAD_KEY = 'receipt_app_chunk_reload'; // 読み込めなくて、1 回だけ読み直した印（sessionStorage）
const screen = (load) => {
  loaders.push(load);
  return lazy(() =>
    load().then(
      (module) => {
        try {
          sessionStorage.removeItem(RELOAD_KEY);
        } catch {
          // 印を消せなくても、動く
        }
        return module;
      },
      (error) => {
        // 新しい版が公開されて、古いファイルが無くなったときなど。1 回だけ、自動で読み直す（それでもだめなら、ScreenErrorBoundary が知らせる）
        let tried = true;
        try {
          tried = sessionStorage.getItem(RELOAD_KEY) === '1';
          if (!tried) sessionStorage.setItem(RELOAD_KEY, '1');
        } catch {
          // 印が使えないときは、自動では読み直さない（ループを防ぐ）
        }
        if (!tried) {
          reloadToLatest();
          return new Promise(() => {}); // 読み直すまで、待つ
        }
        throw error;
      }
    )
  );
};

export const Register = screen(() => import('../components/register/register'));
export const Settings = screen(() => import('../components/settings/settings'));
export const ProductDetail = screen(() => import('../components/productDetail/productDetail'));
export const ProductHistoryList = screen(() => import('../components/productHistoryList/productHistoryList'));
export const ReceiptScanner = screen(() => import('../components/receiptScanner/receiptScanner'));
export const ImageConfirm = screen(() => import('../components/imageConfirm/imageConfirm'));
export const CropImage = screen(() => import('../components/cropImage/cropImage'));
export const ReceiptConfirm = screen(() => import('../components/receiptConfirm/receiptConfirm'));
export const ReceiptSuccess = screen(() => import('../components/receiptSuccess/receiptSuccess'));
export const ReceiptHistoryList = screen(() => import('../components/receiptHistoryList/receiptHistoryList'));
export const ReceiptHistoryDetail = screen(() => import('../components/receiptHistoryDetail/receiptHistoryDetail'));
export const StoreDetail = screen(() => import('../components/storeDetail/storeDetail'));
export const StoreList = screen(() => import('../components/storeList/storeList'));
export const MyStores = screen(() => import('../components/myStores/myStores'));
export const CategoryProposal = screen(() => import('../components/categoryProposal/categoryProposal'));
export const Notices = screen(() => import('../components/notices/notices'));
export const ReassignOther = screen(() => import('../components/reassignOther/reassignOther'));
export const Tutorial = screen(() => import('../components/tutorial/tutorial'));
export const AdminHome = screen(() => import('../components/adminHome/adminHome'));
export const AdminProposals = screen(() => import('../components/adminProposals/adminProposals'));
export const AdminAnnouncements = screen(() => import('../components/adminHome/adminAnnouncements'));
export const AdminUsers = screen(() => import('../components/adminHome/adminUsers'));
export const AdminCorrections = screen(() => import('../components/adminCorrections/adminCorrections'));

let preloaded = false;
/** 手が空いたときに、分けた画面を全部読んでおく（1 回だけ。失敗しても、開くときにもう一度読む） */
export const preloadScreens = () => {
  if (preloaded) return;
  preloaded = true;
  const run = () => loaders.forEach((load) => load().catch(() => {}));
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 1500);
};
