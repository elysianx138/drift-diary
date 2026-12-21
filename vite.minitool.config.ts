import { defineConfig, type Plugin } from 'vite';

/**
 * 将构建后的 index.html 转换为符合小红书小工具容器 CSP 的离线经典脚本格式：
 *  1. 提取内联 <script> 到独立文件 assets/boot.js（消除 unsafe-inline 风险）
 *  2. 移除 <script type="module" crossorigin ...>，改为经典 <script defer src="...">
 */
function minitoolCspPlugin(): Plugin {
  return {
    name: 'minitool-csp-transform',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const htmlAsset = bundle['index.html'];
      if (!htmlAsset || htmlAsset.type !== 'asset' || typeof htmlAsset.source !== 'string') return;

      let html = htmlAsset.source;
      const inlineScripts: string[] = [];

      // 提取所有无 src 属性的内联 <script>...</script>
      html = html.replace(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi, (_m, code: string) => {
        const trimmed = code.trim();
        if (trimmed) inlineScripts.push(trimmed);
        return '';
      });

      if (inlineScripts.length > 0) {
        this.emitFile({
          type: 'asset',
          fileName: 'assets/boot.js',
          source: 'window.__XHS_MINITOOL__ = true;\n' + inlineScripts.join('\n;\n'),
        });
        html = html.replace('</head>', '    <script src="./assets/boot.js"></script>\n  </head>');
      } else {
        this.emitFile({
          type: 'asset',
          fileName: 'assets/boot.js',
          source: 'window.__XHS_MINITOOL__ = true;\n',
        });
        html = html.replace('</head>', '    <script src="./assets/boot.js"></script>\n  </head>');
      }

      // 将 Vite 生成的 module script 转为经典 defer script
      html = html.replace(
        /<script\s+type="module"\s+(?:crossorigin\s+)?src="([^"]+)"\s*><\/script>/gi,
        '<script defer src="$1"></script>'
      );

      // 移除 CSS 上的 crossorigin 属性，避免本地 file/离线协议异常
      html = html.replace(/\s+crossorigin(?=\s|>)/gi, '');

      htmlAsset.source = html;
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [minitoolCspPlugin()],
  build: {
    outDir: 'dist-minitool',
    emptyOutDir: true,
    target: 'es2017',
    chunkSizeWarningLimit: 2000,
    rolldownOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'assets/app.js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});
