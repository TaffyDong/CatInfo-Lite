import { describe, it, expect } from 'vitest';
import { createTestApp } from './helpers/app';

describe('app · 基础行为', () => {
  it('/health 返回 ok', async () => {
    const t = await createTestApp();
    const res = await t.app.request('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, name: 'catinfo-lite' });
  });

  it('所有响应带 Cache-Control: no-store', async () => {
    const t = await createTestApp();
    expect((await t.app.request('/health')).headers.get('cache-control')).toBe('no-store');
    // 错误响应也应带 no-store
    const notFound = await t.app.request('/api/public/pets/999');
    expect(notFound.status).toBe(404);
    expect(notFound.headers.get('cache-control')).toBe('no-store');
  });

  it('未匹配的 /api 请求返回 404 JSON 错误', async () => {
    const t = await createTestApp();
    const res = await t.app.request('/api/does/not/exist');
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('NOT_FOUND');
  });

  it('非 /api 请求交给 SPA 占位（HTML）', async () => {
    const t = await createTestApp();
    for (const p of ['/', '/visitor/page', '/admin']) {
      const res = await t.app.request(p);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type') ?? '').toContain('text/html');
    }
  });
});
