import { Suspense, useCallback, useEffect, useState } from 'react';
import Login from './components/login/login';
import Home from './components/home/home';
import TabBar from './components/tabBar/tabBar';
import UndoToast from './components/undoToast/undoToast';
import UpdateBanner from './components/updateBanner/updateBanner';
import ErrorBanner from './components/errorBanner/errorBanner';
import AnnouncementPopup from './components/announcementPopup/announcementPopup';
import SameItemFix, { SameItemFixLoading } from './components/sameItemFix/sameItemFix';
import {
  Register,
  Settings,
  ProductDetail,
  ProductHistoryList,
  ReceiptScanner,
  ImageConfirm,
  CropImage,
  ReceiptConfirm,
  ReceiptSuccess,
  ReceiptHistoryList,
  ReceiptHistoryDetail,
  StoreDetail,
  StoreList,
  MyStores,
  CategoryProposal,
  Notices,
  ReassignOther,
  Tutorial,
  AdminHome,
  AdminProposals,
  AdminAnnouncements,
  AdminUsers,
  AdminCorrections,
  preloadScreens,
} from './app/lazyScreens';
import ScreenErrorBoundary from './app/ScreenErrorBoundary';
import { useNavigation } from './app/useNavigation';
import { useAccount } from './app/useAccount';
import { useAnnouncements } from './app/useAnnouncements';
import { useNotices } from './app/useNotices';
import { useFavorites } from './app/useFavorites';
import { useStateSync } from './app/useStateSync';
import { useAutoFixes } from './app/useAutoFixes';
import { useLoadingPopup } from './app/useLoadingPopup';
import { useTutorial } from './app/useTutorial';
import { addSkipIds, removeSkipIds } from './utils/reassignOther';
import { prepareRecategorize } from './utils/recategorize';
import { prepareNameConflicts, keepSameItems } from './utils/sameItemFix';
import { fetchReceiptById } from './utils/receiptDb';
import { isOpenablePath } from './utils/categoryUtils';
import { createManualReceiptData } from './utils/manualReceipt';
import { isFavorite } from './utils/favorites';
import { clearScreenState } from './utils/screenState';
import { forgetLocalUserData } from './utils/accountDb';

// 下のタブを出す画面と、そのタブ（ほかの画面は、戻るボタンで戻る）
const TAB_OF_SCREEN = {
  home: 'home',
  receiptHistoryList: 'receipts',
  storeList: 'stores',
  settings: 'settings',
};
const SCREEN_OF_TAB = {
  home: 'home',
  receipts: 'receiptHistoryList',
  camera: 'receiptScanner',
  stores: 'storeList',
  settings: 'settings',
};

// 読み込み中（開いた直後・分けた画面を読んでいる間）
const BootScreen = () => (
  <div className="boot-screen" aria-busy="true" aria-label="読み込み中">
    <span className="boot-spinner" />
  </div>
);

function App() {
  const { currentScreen, setCurrentScreen, goTo, backOf } = useNavigation();
  const loggedIn = currentScreen !== 'login' && currentScreen !== 'register' && currentScreen !== 'boot';
  const { userId, avatarId, changeAvatar, isAdmin, handleLoginSuccess, handleRegisterSuccess, handleLogout } = useAccount({
    currentScreen,
    setCurrentScreen,
  });

  // 画面のあいだで受け渡すもの
  const [selectedImage, setSelectedImage] = useState(null);
  const [parsedReceiptData, setParsedReceiptData] = useState(null); // AI 解析の結果
  const [selectedReceipt, setSelectedReceipt] = useState(null);
  const [selectedStoreName, setSelectedStoreName] = useState(''); // 店舗詳細で開く店舗（「チェーン名 支店名」）
  const [storeListOpenChain, setStoreListOpenChain] = useState(null); // 店舗別一覧で開いているチェーン（詳細から戻っても、開いたまま）
  const [productSearchText, setProductSearchText] = useState(''); // 商品詳細を開いたときの、印字名の検索の文字
  const [selectedProduct, setSelectedProduct] = useState(null); // { main, category, sub, product }

  // お知らせ・通知・お気に入りと、DB とのそろえ
  const ann = useAnnouncements({ userId, loggedIn, currentScreen });
  const notices = useNotices({ userId, currentScreen, announcements: ann.announcements });
  const fav = useFavorites(userId);
  const { reloadRead, reloadRuns } = notices;
  const { reloadStates } = ann;
  const { reload: reloadFavorites } = fav;
  const onNoticesChanged = useCallback(() => {
    reloadRead();
    reloadStates();
  }, [reloadRead, reloadStates]);
  const onPrefsChanged = useCallback(() => {
    reloadFavorites();
    reloadRuns();
  }, [reloadFavorites, reloadRuns]);
  const { syncStates, prefsVersion } = useStateSync({ userId, loggedIn, currentScreen, onNoticesChanged, onPrefsChanged });
  useAutoFixes({ userId, currentScreen, syncStates, onRunsChanged: reloadRuns });

  // 設定・通知から開く見直し（読み込んでから一覧を出す）
  const recat = useLoadingPopup(() => prepareRecategorize(userId), '見直す商品はありません');
  const conflicts = useLoadingPopup(() => prepareNameConflicts(userId), '分類が分かれている商品はありません');
  const tutorial = useTutorial({ userId, loggedIn });

  // ログインしたら、手が空いたときに、ほかの画面を先に読んでおく
  useEffect(() => {
    if (loggedIn) preloadScreens();
  }, [loggedIn]);

  // 商品詳細を開く（options.itemSearch: ホームの検索で、印字名から開いたときの文字）
  const handleSelectProduct = (path, options = {}) => {
    if (!isOpenablePath(path)) return; // 表の商品、またはホームのカテゴリの「その他」
    clearScreenState(); // あらためて開いたときは、前の並び替え・位置を使わない（戻ったときだけ使う）
    setSelectedProduct(path);
    setProductSearchText(options.itemSearch || '');
    goTo('productDetail');
  };
  const openReceipt = (receipt, from) => {
    setSelectedReceipt(receipt);
    goTo('receiptHistoryDetail', from);
  };
  // 商品詳細・購入履歴から、そのレシートの詳細へ
  const openReceiptById = async (receiptId, from) => {
    if (!receiptId) return;
    const result = await fetchReceiptById(receiptId);
    if (!result.success) {
      alert(result.error || 'レシートの取得に失敗しました。');
      return;
    }
    openReceipt(result.data, from);
  };
  const openReceiptConfirm = (data, compressedImage) => {
    setParsedReceiptData(data);
    if (compressedImage) setSelectedImage(compressedImage);
    goTo('receiptConfirm');
  };

  const activeTab = TAB_OF_SCREEN[currentScreen] || null;
  const back = (screen) => () => goTo(backOf(screen));

  return (
    <div className={`app ${activeTab ? 'has-tabbar' : ''}`}>
      {currentScreen === 'boot' && <BootScreen />}
      <ScreenErrorBoundary>
      <Suspense fallback={<BootScreen />}>
        {/* ログイン・新規登録 */}
        {currentScreen === 'login' && <Login onNavigateToRegister={() => goTo('register')} onLoginSuccess={handleLoginSuccess} />}
        {currentScreen === 'register' && <Register onNavigateToLogin={() => goTo('login')} onRegisterSuccess={handleRegisterSuccess} />}

        {/* ホーム */}
        {currentScreen === 'home' && (
          <Home
            userId={userId}
            prefsVersion={prefsVersion}
            favorites={fav.favorites}
            announcements={ann.homeAnnouncements}
            onCloseAnnouncement={ann.closeAnnouncement}
            unreadCount={notices.unreadList.length}
            onOpenNotices={() => goTo('notices')}
            onOpenCategoryProposal={() => goTo('categoryProposal', 'home')}
            onNavigateToCategory={handleSelectProduct}
            onSelectProduct={handleSelectProduct}
          />
        )}

        {/* 設定 */}
        {currentScreen === 'settings' && (
          <Settings
            avatarId={avatarId}
            onAvatarChange={changeAvatar}
            onLogout={handleLogout}
            onOpenMyStores={() => goTo('myStores', 'settings')}
            onOpenAdminHome={() => goTo('adminHome')}
            onDeleteAccount={async () => {
              // アカウントは消えている。端末の控え（検索履歴・お気に入りなど）も消して、ログイン画面へ
              forgetLocalUserData(userId);
              changeAvatar('');
              await handleLogout();
            }}
            onOpenCategoryProposal={() => goTo('categoryProposal', 'settings')}
            onOpenReassign={() => goTo('reassignOther', 'settings')}
            onOpenRecategorize={recat.open}
            onOpenSameItems={conflicts.open}
            onOpenTutorial={tutorial.show}
            isAdmin={isAdmin}
          />
        )}

        {/* 管理者の画面（管理者のアカウントでログインすると、管理者ホームから始まる） */}
        {currentScreen === 'adminHome' && (
          <AdminHome
            userId={userId}
            onOpenProposals={() => goTo('adminProposals')}
            onOpenCorrections={() => goTo('adminCorrections')}
            onOpenAnnouncements={() => goTo('adminAnnouncements')}
            onOpenUsers={() => goTo('adminUsers')}
            onOpenGeneralHome={() => goTo('home')}
            onLogout={handleLogout}
          />
        )}
        {currentScreen === 'adminProposals' && <AdminProposals onBack={() => goTo('adminHome')} />}
        {currentScreen === 'adminCorrections' && <AdminCorrections onBack={() => goTo('adminHome')} />}
        {currentScreen === 'adminAnnouncements' && <AdminAnnouncements onBack={() => goTo('adminHome')} />}
        {currentScreen === 'adminUsers' && <AdminUsers currentLoginId={userId} onBack={() => goTo('adminHome')} />}

        {/* 通知・カテゴリ */}
        {currentScreen === 'notices' && (
          <Notices
            notices={notices.sortedItems}
            unreadIds={notices.unreadList}
            onMarkRead={notices.markRead}
            onMarkUnread={notices.markUnread}
            onUndoReassign={notices.undoReassign}
            onOpenReassign={() => goTo('reassignOther', 'notices')}
            onOpenRecategorize={recat.open}
            status={notices.status}
            onBack={() => goTo('home')}
          />
        )}
        {currentScreen === 'reassignOther' && <ReassignOther userId={userId} onBack={back('reassignOther')} />}
        {currentScreen === 'categoryProposal' && <CategoryProposal onBack={back('categoryProposal')} />}

        {/* 商品 */}
        {currentScreen === 'productDetail' && (
          <ProductDetail
            product={selectedProduct}
            initialSearchText={productSearchText}
            isFavorite={isFavorite(fav.favorites, selectedProduct)}
            onToggleFavorite={fav.toggle}
            onBack={() => goTo('home')}
            onViewAllHistory={() => goTo('productHistoryList')}
            onSelectReceipt={(id) => openReceiptById(id, 'productDetail')}
            onNavigateToMyStores={() => goTo('myStores', 'productDetail')}
          />
        )}
        {currentScreen === 'productHistoryList' && (
          <ProductHistoryList
            product={selectedProduct}
            onBack={() => goTo('productDetail')}
            onSelectReceipt={(id) => openReceiptById(id, 'productHistoryList')}
          />
        )}
        {currentScreen === 'myStores' && <MyStores onBack={back('myStores')} />}

        {/* レシートを撮って登録する（撮影 → 範囲 → 読み取り → 確認） */}
        {currentScreen === 'receiptScanner' && (
          <ReceiptScanner
            onBack={() => goTo('home')}
            onImageSelected={(image) => {
              setSelectedImage(image);
              goTo('cropImage', 'receiptScanner'); // 撮影直後の範囲で「キャンセル」→ 撮影画面へ
            }}
          />
        )}
        {currentScreen === 'cropImage' && (
          <CropImage
            imageSrc={selectedImage}
            onCancel={back('cropImage')}
            onCropComplete={(croppedImage) => {
              setSelectedImage(croppedImage);
              goTo('imageConfirm');
            }}
          />
        )}
        {currentScreen === 'imageConfirm' && (
          <ImageConfirm
            imageSrc={selectedImage}
            onCancel={() => goTo('receiptScanner')}
            onNavigateToCrop={() => goTo('cropImage', 'imageConfirm')} // 範囲の調整で「キャンセル」→ この画面へ
            onAnalysisComplete={({ parsedData, compressedImage }) =>
              openReceiptConfirm({ ...parsedData, _scanId: Date.now() }, compressedImage)
            }
            // AI で解析できなかったとき: 空の確認画面で、商品を手で入力して登録する
            onManualEntry={({ compressedImage }) => openReceiptConfirm(createManualReceiptData(), compressedImage)}
          />
        )}
        {currentScreen === 'receiptConfirm' && (
          <ReceiptConfirm
            key={parsedReceiptData?._scanId || 'receipt-confirm-screen'}
            imageSrc={selectedImage}
            parsedData={parsedReceiptData}
            userId={userId}
            onBack={() => goTo('receiptScanner')}
            onSaveComplete={() => goTo('receiptSuccess')}
          />
        )}
        {currentScreen === 'receiptSuccess' && (
          <ReceiptSuccess onGoHome={() => goTo('home')} onScanAgain={() => goTo('receiptScanner')} />
        )}

        {/* レシート一覧・店舗・レシート詳細 */}
        {currentScreen === 'receiptHistoryList' && (
          <ReceiptHistoryList
            onOpenCamera={() => goTo('receiptScanner')}
            onSelectReceiptDetail={(receipt) => openReceipt(receipt, 'receiptHistoryList')}
          />
        )}
        {currentScreen === 'storeList' && (
          <StoreList
            onOpenCamera={() => goTo('receiptScanner')}
            onOpenMyStores={() => goTo('myStores', 'storeList')}
            openChain={storeListOpenChain}
            onOpenChainChange={setStoreListOpenChain}
            onSelectStore={(name) => {
              setSelectedStoreName(name);
              goTo('storeDetail');
            }}
          />
        )}
        {currentScreen === 'storeDetail' && (
          <StoreDetail
            storeName={selectedStoreName}
            onBack={() => goTo('storeList')}
            onSelectReceiptDetail={(receipt) => openReceipt(receipt, 'storeDetail')}
          />
        )}
        {currentScreen === 'receiptHistoryDetail' && (
          <ReceiptHistoryDetail
            receipt={selectedReceipt}
            userId={userId}
            onBack={back('receiptHistoryDetail')}
            onUpdate={setSelectedReceipt} // 編集して保存した内容を、親が持つレシートにも反映
          />
        )}
      </Suspense>
      </ScreenErrorBoundary>

      {/* 見直しのポップアップ（設定・通知から） */}
      {recat.loading && <SameItemFixLoading title="新しいカテゴリに移しますか？" onCancel={recat.cancel} />}
      {recat.groups && (
        <SameItemFix
          groups={recat.groups}
          title="新しいカテゴリに移しますか？"
          lead="印字名に、同じ中分類の別の商品名が入っている商品です。移すものにチェックを付けてください。"
          showSource={false}
          badges={{ same: '同じ名前', similar: 'ほかの言葉あり' }}
          onKeepAll={(groups) => {
            const ids = groups.flatMap((g) => g.items.map((i) => i.id));
            addSkipIds(userId, ids);
            return () => removeSkipIds(userId, ids);
          }}
          onClose={recat.close}
        />
      )}
      {conflicts.loading && <SameItemFixLoading title="同じ商品の分類をそろえますか？" onCancel={conflicts.cancel} />}
      {conflicts.groups && (
        <SameItemFix
          groups={conflicts.groups}
          title="同じ商品の分類をそろえますか？"
          lead="同じ印字名で、分類が分かれている商品です。直すものにチェックを付けてください。"
          showSource={false}
          onKeepAll={(groups) => keepSameItems(userId, groups)}
          onClose={conflicts.close}
        />
      )}

      {/* 下のタブ（ホーム・レシート・撮影・店舗・設定の画面だけ） */}
      {activeTab && (
        <TabBar
          active={activeTab}
          onSelect={(tab) => {
            clearScreenState(); // タブで開くときは、前の「戻る位置」を使わない（いちばん上から）
            goTo(SCREEN_OF_TAB[tab]);
          }}
        />
      )}
      {/* 新しい版が公開されたら、上に「更新する」を出す */}
      <UpdateBanner />
      <ErrorBanner />
      {/* 削除・上書きのあとの「元に戻す」 */}
      <UndoToast raised={!!activeTab} />
      {tutorial.isOpen && (
        <ScreenErrorBoundary>
          <Suspense fallback={null}>
            <Tutorial onClose={tutorial.close} />
          </Suspense>
        </ScreenErrorBoundary>
      )}
      {/* 重要度「高」のお知らせ（ログインしている間、どの画面でも出す） */}
      {ann.popupAnnouncement && (
        <AnnouncementPopup announcement={ann.popupAnnouncement} onConfirm={() => ann.confirmAnnouncement(ann.popupAnnouncement)} />
      )}
    </div>
  );
}

export default App;
