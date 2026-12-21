import { defineConfig } from 'vite';

export default defineConfig({
  // 相对路径：dist 可直接放进 Electron / Tauri 等桌面壳打包上架
  base: './',
  build: {
    target: 'es2019',
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-three', test: /node_modules[\\/]three[\\/]/ },
            { name: 'vendor-post', test: /node_modules[\\/](postprocessing|n8ao)[\\/]/ },
          ],
        },
      },
    },
  },
});
