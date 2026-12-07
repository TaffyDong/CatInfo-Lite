/**
 * 注册 Node ESM 解析钩子（见 esm-resolve-hooks.mjs）。
 * 用法：node --import ./server/register.mjs server/dist/node.js
 */
import { register } from 'node:module';

register('./esm-resolve-hooks.mjs', import.meta.url);
