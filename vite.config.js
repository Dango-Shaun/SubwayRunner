import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * 两种构建模式：
 * - `npm run build`           常规构建 → dist/（开发/部署用）
 * - `npm run build:single`    单文件构建 → 一个 HTML（直接发给别人就能玩）
 *
 * 单文件模式把 JS/CSS 全部内联进 index.html，双击即可用浏览器打开，
 * 不需要服务器 —— 因为 WebGL 与内联 module 脚本在 file:// 下都能正常工作。
 * 手机上用任意浏览器打开同一份文件也有完整触屏操作。
 */
export default defineConfig(({ mode }) => {
  const singleFile = mode === 'single';
  return {
    plugins: singleFile ? [viteSingleFile()] : [],
    server: {
      host: '127.0.0.1',
      port: 5173,
      open: false,
    },
    build: {
      outDir: singleFile ? 'dist-single' : 'dist',
      assetsInlineLimit: singleFile ? (filePath) => filePath.endsWith('.glb') ? true : undefined : undefined,
      chunkSizeWarningLimit: 1600,
    },
  };
});
