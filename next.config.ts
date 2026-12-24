import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  experimental: {
    // 客户端路由缓存：动态页面返回后 30 秒内复用，返回/前进与重复切换不再重新请求
    staleTimes: { dynamic: 30, static: 300 },
  },
  async redirects() {
    return [{ source: '/favicon.ico', destination: '/icon.svg', permanent: false }];
  },
  turbopack: {
    resolveAlias: {
      // bridge-dds（Emscripten 产物）包含仅在 Node 下执行的 `await import("module")` 分支；
      // 浏览器 / Worker 构建时把它指向一个占位模块，避免 Turbopack 解析 node 内置模块失败。
      module: {
        browser: './src/lib/client/browser-module-stub.ts',
      },
    },
  },
};

export default nextConfig;
