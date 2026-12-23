/**
 * 浏览器端占位模块。
 *
 * bridge-dds 的 Emscripten 产物里保留了 Node 分支 `await import("module")`，
 * 浏览器 Worker 永远不会执行该分支；这里只是给打包器一个可在浏览器环境下解析的目标。
 */
export function createRequire(): never {
  throw new Error('module.createRequire 仅在 Node 环境可用');
}
