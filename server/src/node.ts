/**
 * Node 服务器部署入口（本地服务器模式）。
 *
 * - 存储：LocalStorage（根目录 = 环境变量 CATINFO_DATA_DIR，默认 <repo>/data）。
 * - 静态托管：web/dist，非 /api 的未知路径回退 index.html（SPA）。
 * - 导出暗号：服务器语义 —— CATINFO_DATA_DIR 下同时存在 `<uuid>.json` 文件与 `<uuid>/` 目录才触发；
 *   根目录即 config.rootDir（与 app.ts 的 serverSecretPaths 语义一致）。
 * - AUTH_ALGO 默认 bcrypt（本地无 CPU 限制，符合 REQUIREMENTS §4）。
 * - 端口取环境变量 PORT（默认 8791），启动前探测占用，占用则顺延；**绝不使用 8787**。
 */
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import net from 'node:net';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { LocalStorage } from './storage/local';
import type { AuthAlgo } from './auth';

const here = path.dirname(fileURLToPath(import.meta.url));
// server/dist/node.js -> 仓库根目录
const repoRoot = path.resolve(here, '..', '..');

const dataDir = process.env.CATINFO_DATA_DIR
  ? path.resolve(process.env.CATINFO_DATA_DIR)
  : path.join(repoRoot, 'data');
const webDist = process.env.WEB_DIST_DIR
  ? path.resolve(process.env.WEB_DIST_DIR)
  : path.join(repoRoot, 'web', 'dist');

const authAlgo: AuthAlgo =
  process.env.AUTH_ALGO === 'pbkdf2-sha256'
    ? 'pbkdf2-sha256'
    : process.env.AUTH_ALGO === 'bcrypt'
      ? 'bcrypt'
      : 'bcrypt';

const exportUuid = process.env.EXPORT_UUID;

/** 判断某路径是否为「服务器模式导出暗号」：需同时存在 <uuid>.json 文件与 <uuid>/ 目录。 */
async function isServerSecret(uuid: string): Promise<boolean> {
  try {
    const js = await fs.stat(path.join(dataDir, `${uuid}.json`));
    const zd = await fs.stat(path.join(dataDir, uuid));
    return js.isFile() && zd.isDirectory();
  } catch {
    return false;
  }
}

function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '127.0.0.1');
  });
}

/** 从 preferred 起顺延找一个空闲端口（跳过被 ACP 桥接占用的 8787）。 */
async function pickPort(preferred: number): Promise<number> {
  let port = preferred;
  for (let i = 0; i < 30; i += 1) {
    if (port !== 8787 && (await isPortFree(port))) return port;
    port += 1;
  }
  throw new Error('没有可用端口（已尝试 30 个）');
}

async function main(): Promise<void> {
  const storage = new LocalStorage(dataDir);
  await storage.init();

  const api = createApp({
    storage,
    config: {
      authAlgo,
      deployment: 'server',
      rootDir: dataDir,
      exportUuid
    }
  });

  const app = new Hono();

  // 1) /health、/api/*、导出暗号 → 交给 API 应用
  app.use('*', async (c, next) => {
    const p = new URL(c.req.url).pathname;
    if (p === '/health' || p.startsWith('/api/')) return api.fetch(c.req.raw);
    if (exportUuid && p === `/${exportUuid}`) return api.fetch(c.req.raw);
    const m = /^\/([A-Za-z0-9_-]{1,128})$/.exec(p);
    if (m && (await isServerSecret(m[1]))) return api.fetch(c.req.raw);
    await next();
  });

  // 2) 静态资源（web/dist）
  app.use('/*', serveStatic({ root: path.relative(process.cwd(), webDist) || '.' }));

  // 3) SPA 回退：未命中静态文件 → index.html
  app.get('*', async (c) => {
    try {
      const html = await fs.readFile(path.join(webDist, 'index.html'), 'utf8');
      return c.html(html);
    } catch {
      return c.text('web/dist 未构建，请先执行 npm run build', 500);
    }
  });

  const preferred = Number(process.env.PORT ?? 8791);
  const port = await pickPort(Number.isFinite(preferred) && preferred > 0 ? preferred : 8791);

  serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
    console.log(`[catinfo] node server listening on http://0.0.0.0:${info.port}`);
    console.log(`[catinfo] data dir  : ${dataDir}`);
    console.log(`[catinfo] web dist  : ${webDist}`);
    console.log(`[catinfo] auth algo : ${authAlgo}`);
    if (exportUuid) console.log('[catinfo] EXPORT_UUID set (serverless-style ZIP also enabled)');
  });
}

main().catch((err) => {
  console.error('[catinfo] 启动失败：', err);
  process.exit(1);
});
