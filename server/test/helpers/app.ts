/**
 * 测试辅助：创建带内存 Storage 的应用实例、构造合法图片字节、固定时钟。
 */
import { createApp, type AppConfig } from '../../src/app';
import { hashPassword, type AuthAlgo } from '../../src/auth';
import type { StorageBackend } from '@catinfo/shared';
import { MemoryStorage } from './memoryStorage';

/** 固定基准时间：2026-12-06 12:00:00 UTC。 */
export const FIXED_NOW = Date.UTC(2026, 11, 6, 12, 0, 0);

export interface TestAppOptions {
  /** 是否预置已初始化配置（默认 true）。 */
  initialized?: boolean;
  /** 后台密码（默认 'secret'）。 */
  password?: string;
  /** 哈希算法（默认 pbkdf2-sha256，测试更快）。 */
  authAlgo?: AuthAlgo;
  /** 存储后端（默认 d1）。 */
  storageBackend?: StorageBackend;
  /** 站点域名。 */
  siteDomain?: string;
  /** 部署方式。 */
  deployment?: 'serverless' | 'server';
  /** serverless 导出暗号。 */
  exportUuid?: string;
  /** 服务器模式根目录。 */
  rootDir?: string;
}

export interface TestApp {
  app: ReturnType<typeof createApp>;
  storage: MemoryStorage;
  config: AppConfig;
  token: string;
  setNow: (ms: number) => void;
  getNow: () => number;
}

export async function createTestApp(opts: TestAppOptions = {}): Promise<TestApp> {
  const storage = new MemoryStorage();
  let clock = FIXED_NOW;
  const authAlgo: AuthAlgo = opts.authAlgo ?? 'pbkdf2-sha256';
  const password = opts.password ?? 'secret';

  const config: AppConfig = {
    authAlgo,
    now: () => clock,
    deployment: opts.deployment,
    exportUuid: opts.exportUuid,
    rootDir: opts.rootDir
  };
  const app = createApp({ storage, config });

  let token = '';
  if (opts.initialized !== false) {
    await storage.saveSettings({
      adminPath: '/admin',
      passwordHash: await hashPassword(password, authAlgo),
      storageBackend: opts.storageBackend ?? 'd1',
      wizardCompleted: true,
      ...(opts.siteDomain ? { siteDomain: opts.siteDomain } : {})
    });
    const res = await app.request('/api/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password })
    });
    const json = (await res.json()) as { token: string };
    token = json.token;
  }

  return {
    app,
    storage,
    config,
    token,
    setNow: (ms: number) => {
      clock = ms;
    },
    getNow: () => clock
  };
}

/** 构造仅含签名 + IHDR 的合法 PNG 头（足够 getImageInfo 解析宽高）。 */
export function makePng(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  signature.forEach((v, i) => {
    bytes[i] = v;
  });
  bytes[8] = 0;
  bytes[9] = 0;
  bytes[10] = 0;
  bytes[11] = 13; // IHDR 数据长度
  bytes[12] = 0x49; // I
  bytes[13] = 0x48; // H
  bytes[14] = 0x44; // D
  bytes[15] = 0x52; // R
  const setU32 = (off: number, n: number) => {
    bytes[off] = (n >>> 24) & 0xff;
    bytes[off + 1] = (n >>> 16) & 0xff;
    bytes[off + 2] = (n >>> 8) & 0xff;
    bytes[off + 3] = n & 0xff;
  };
  setU32(16, width);
  setU32(20, height);
  return bytes;
}

export function pngBase64(width: number, height: number): string {
  return Buffer.from(makePng(width, height)).toString('base64');
}

/** 构造最小 JPEG（SOI + SOF0 + EOI），供 getImageInfo 解析宽高。 */
export function makeJpeg(width: number, height: number): Uint8Array {
  const parts = [
    0xff, 0xd8, // SOI
    0xff, 0xc0, // SOF0
    0x00, 0x11, // 段长度 = 17
    0x08, // 精度
    (height >> 8) & 0xff, height & 0xff, // 高
    (width >> 8) & 0xff, width & 0xff, // 宽
    0x03, // 3 个分量
    1, 0x11, 0x00,
    2, 0x11, 0x00,
    3, 0x11, 0x00,
    0xff, 0xd9 // EOI
  ];
  return new Uint8Array(parts);
}

/** 便捷：带鉴权头发起 JSON 请求。 */
export function authHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  return headers;
}

/** 便捷：JSON 请求。 */
export async function jsonRequest(
  app: ReturnType<typeof createApp>,
  path: string,
  method: string,
  token: string | undefined,
  body?: unknown
): Promise<Response> {
  return app.request(path, {
    method,
    headers: authHeaders(token),
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}
