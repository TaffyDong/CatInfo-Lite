/**
 * catinfo lite 服务端入口。
 * 阶段二：应用组装能力收敛到 `createApp(deps)`（见 ./app.ts）。
 * 具体部署入口（Workers / Node server）在部署阶段按需用真实 Storage 调用 createApp。
 */
export { createApp } from './app';
export type { AppConfig, AppDeps } from './app';
export { createApp as default } from './app';
