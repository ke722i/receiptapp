import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// ビルドの番号（ビルドした時刻）。公開した版を見分けるのに使う（src/utils/appUpdate.js）
const BUILD_ID = new Date().toISOString();

// ビルドのたびに dist/version.json を書き出す。開いたままのタブが、これを読んで、新しい版に気づく
const versionFilePlugin = () => ({
  name: 'version-file',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) });
  },
});

export default defineConfig({
  plugins: [react(), versionFilePlugin()],
  resolve: {
    alias: [
      // 解析の関数（supabase/functions）のカテゴリ表は、src/constants/categoryData.js の写し（npm run sync-categories）。
      // アプリでは、同じ表を 2 回入れないように、元のほうを使う
      { find: /^\.\.\/_shared\/categoryData\.js$/, replacement: fileURLToPath(new URL('./src/constants/categoryData.js', import.meta.url)) },
    ],
  },
  build: {
    // 商品のアイコン（小さい SVG）は、JS に埋め込まず、別のファイルにする（表示するときだけ読む。最初の表示を速くする）
    assetsInlineLimit: (file) => (/[\\/]categoryIcons[\\/]/.test(file) ? false : undefined),
  },
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  server: {
    port: 5173,
    // cloudflare tunnel のサブドメイン全般を許可
    allowedHosts: ['.trycloudflare.com'],

    // または全ホストを許可したい場合はこちら:
    // allowedHosts: true,
  },
});
