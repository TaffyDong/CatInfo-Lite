import { describe, it, expect } from 'vitest';
import { createTestApp, jsonRequest } from './helpers/app';

describe('setup · 设置向导', () => {
  it('未初始化时 state.initialized=false、storageBackend=null', async () => {
    const t = await createTestApp({ initialized: false });
    const res = await t.app.request('/api/setup/state');
    expect(await res.json()).toEqual({ initialized: false, storageBackend: null });
  });

  it('提交一次后 initialized=true 且记录 storageBackend', async () => {
    const t = await createTestApp({ initialized: false });
    const res = await jsonRequest(t.app, '/api/setup/submit', 'POST', undefined, {
      deployment: 'serverless',
      storageBackend: 'd1',
      adminPath: 'admin',
      password: 'pw',
      siteDomain: 'example.com'
    });
    expect(res.status).toBe(200);
    const state = (await (await t.app.request('/api/setup/state')).json()) as { initialized: boolean; storageBackend: string };
    expect(state.initialized).toBe(true);
    expect(state.storageBackend).toBe('d1');
  });

  it('重复提交返回 409', async () => {
    const t = await createTestApp({ initialized: false });
    const payload = { deployment: 'serverless', storageBackend: 'd1', adminPath: 'admin', password: 'pw' };
    expect((await jsonRequest(t.app, '/api/setup/submit', 'POST', undefined, payload)).status).toBe(200);
    expect((await jsonRequest(t.app, '/api/setup/submit', 'POST', undefined, payload)).status).toBe(409);
  });

  it('后台路径非法（不以字母开头 / 含 3 位数字段 / 空）返回 400', async () => {
    const t = await createTestApp({ initialized: false });
    const base = { deployment: 'serverless', storageBackend: 'd1', password: 'pw' };
    for (const adminPath of ['1admin', 'admin/123', '123', '']) {
      const res = await jsonRequest(t.app, '/api/setup/submit', 'POST', undefined, { ...base, adminPath });
      expect(res.status, `adminPath=${adminPath}`).toBe(400);
    }
  });

  it('密码为空返回 400', async () => {
    const t = await createTestApp({ initialized: false });
    const res = await jsonRequest(t.app, '/api/setup/submit', 'POST', undefined, {
      deployment: 'serverless',
      storageBackend: 'd1',
      adminPath: 'admin',
      password: '   '
    });
    expect(res.status).toBe(400);
  });

  it('部署方式与存储后端组合非法返回 400', async () => {
    const t = await createTestApp({ initialized: false });
    const base = { adminPath: 'admin', password: 'pw' };
    // server 只能 local
    expect(
      (await jsonRequest(t.app, '/api/setup/submit', 'POST', undefined, { ...base, deployment: 'server', storageBackend: 'd1' })).status
    ).toBe(400);
    // serverless 不能 local
    expect(
      (await jsonRequest(t.app, '/api/setup/submit', 'POST', undefined, { ...base, deployment: 'serverless', storageBackend: 'local' })).status
    ).toBe(400);
    // 未知后端
    expect(
      (await jsonRequest(t.app, '/api/setup/submit', 'POST', undefined, { ...base, deployment: 'serverless', storageBackend: 'x' })).status
    ).toBe(400);
    // 缺少 deployment
    expect(
      (await jsonRequest(t.app, '/api/setup/submit', 'POST', undefined, { ...base, storageBackend: 'local' })).status
    ).toBe(400);
  });

  it('服务器部署 + local 成功', async () => {
    const t = await createTestApp({ initialized: false });
    const res = await jsonRequest(t.app, '/api/setup/submit', 'POST', undefined, {
      deployment: 'server',
      storageBackend: 'local',
      adminPath: 'admin',
      password: 'pw'
    });
    expect(res.status).toBe(200);
  });
});
