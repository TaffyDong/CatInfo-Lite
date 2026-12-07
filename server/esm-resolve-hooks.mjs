/**
 * Node ESM 解析钩子：把无扩展名的相对导入（如 './app'、'./types'）解析为 '.js'。
 *
 * 背景：本项目源码为 TS，采用 `moduleResolution: Bundler`，允许无扩展名导入；
 * tsc 输出会保留原始 specifier，而 Node ESM 运行时要求相对导入带扩展名。
 * 该钩子让编译产物（server/dist、shared/dist）无需改写源码即可在 Node 下运行。
 * Workers 由 wrangler/esbuild 打包、vitest 由 vite 解析，均不受影响。
 */
export async function resolve(specifier, context, nextResolve) {
  const isRelative =
    specifier.startsWith('./') || specifier.startsWith('../') || specifier.startsWith('/');
  const hasExt = /\.(m?js|cjs|json|node|wasm)$/i.test(specifier);
  if (isRelative && !hasExt) {
    try {
      return await nextResolve(specifier + '.js', context);
    } catch {
      // 回退到默认解析（目录 index 等情况由默认逻辑处理）
    }
  }
  return nextResolve(specifier, context);
}
