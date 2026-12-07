/**
 * Cloudflare Workers 部署入口。
 *
 * 路由归属（关键）：
 *   - `/api/*` 与 `/health` → 交给 Hono API 应用（createApp）。
 *   - 导出暗号 `/<EXPORT_UUID>`（serverless 语义，来自运行时环境变量）→ 交给 API 应用（返回 ZIP）。
 *   - 其余路径 → 交给静态资源绑定 `env.ASSETS`（web/dist，SPA 回退由 not_found_handling 处理）。
 *
 * 说明：EXPORT_UUID 是运行时变量，静态配置（run_worker_first 等）无法表达，
 * 因此在 Worker 入口里显式判断路径后再分发。
 */
import { createApp } from './app';
import { D1Storage } from './storage/d1';
import type { D1Database } from '@cloudflare/workers-types';
import type { AuthAlgo } from './auth';

export interface Env {
  /** 平台侧已绑定的 D1 数据库。 */
  CATINFO_D1: D1Database;
  /** 静态资源绑定（web/dist）。 */
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  /** 密码哈希算法；serverless 必须用 pbkdf2-sha256（Workers Free 10ms CPU 上限）。 */
  AUTH_ALGO?: string;
  /** 导出暗号；访问 /<该值> 触发 ZIP 导出。等同密钥，必须保密。 */
  EXPORT_UUID?: string;
}

function resolveAuthAlgo(value: string | undefined): AuthAlgo {
  if (value === 'bcrypt') return 'bcrypt';
  if (value === 'pbkdf2-sha256') return 'pbkdf2-sha256';
  // serverless 默认使用 pbkdf2-sha256，规避 bcryptjs 在 Workers Free 上触发 Error 1102。
  return 'pbkdf2-sha256';
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const pathname = new URL(request.url).pathname;
    const isApi = pathname === '/health' || pathname.startsWith('/api/');
    const isExport = Boolean(env.EXPORT_UUID) && pathname === `/${env.EXPORT_UUID}`;

    if (!isApi && !isExport) {
      return env.ASSETS.fetch(request);
    }

    const app = createApp({
      storage: new D1Storage(env.CATINFO_D1),
      config: {
        authAlgo: resolveAuthAlgo(env.AUTH_ALGO),
        deployment: 'serverless',
        exportUuid: env.EXPORT_UUID
      }
    });
    return app.fetch(request);
  }
};
