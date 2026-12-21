// ---------------------------------------------------------------------------
// 静态资源路径解析：统一以当前 HTML 文档的 document.baseURI 为基准生成完整绝对 URL。
// 同时兼容：
//   - Vite 开发服务（http://127.0.0.1:5173/）
//   - 子路径静态部署（https://example.com/moonlight/）
//   - Electron / Tauri 桌面打包（file:///.../dist/index.html）
// 并避免 CSS 自定义属性 var(--np-bg-img) 中相对路径被错误按 /src/style.css 目录解析导致 404。
// ---------------------------------------------------------------------------

export function assetUrl(path: string): string {
  if (!path) return '';
  if (/^(data:|blob:|https?:|file:)/i.test(path)) return path;
  const clean = path.replace(/^\.?\//, '');
  try {
    if (typeof document !== 'undefined' && document.baseURI) {
      return new URL(clean, document.baseURI).href;
    }
  } catch {
    // 兜底相对路径
  }
  return `./${clean}`;
}
