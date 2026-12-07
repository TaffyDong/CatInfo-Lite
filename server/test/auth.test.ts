import { describe, it, expect } from 'vitest';
import { detectAlgo, hashPassword, verifyPassword } from '../src/auth';
import { createTestApp, FIXED_NOW, jsonRequest } from './helpers/app';

describe('auth · 密码哈希（可插拔算法）', () => {
  it('bcrypt 往返验证', async () => {
    const hash = await hashPassword('pw-123', 'bcrypt');
    expect(detectAlgo(hash)).toBe('bcrypt');
    expect(await verifyPassword('pw-123', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });

  it('pbkdf2-sha256 往返验证且格式正确', async () => {
    const hash = await hashPassword('pw-123', 'pbkdf2-sha256');
    expect(hash.startsWith('pbkdf2-sha256$100000$')).toBe(true);
    expect(detectAlgo(hash)).toBe('pbkdf2-sha256');
    expect(await verifyPassword('pw-123', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });

  it('未知哈希格式校验失败', async () => {
    expect(detectAlgo('garbage')).toBeNull();
    expect(await verifyPassword('pw', 'garbage')).toBe(false);
  });

  it('畸形 pbkdf2 串校验失败', async () => {
    expect(await verifyPassword('pw', 'pbkdf2-sha256$100000$onlythree')).toBe(false);
    expect(await verifyPassword('pw', 'pbkdf2-sha256$0$AAAA$BBBB')).toBe(false);
    expect(await verifyPassword('pw', 'pbkdf2-sha256$abc$AAAA$BBBB')).toBe(false);
  });
});

describe('auth · 登录与会话令牌', () => {
  it('正确密码登录成功、错误密码 401、空密码 400', async () => {
    const t = await createTestApp({ password: 'pw' });
    const ok = await jsonRequest(t.app, '/api/admin/login', 'POST', undefined, { password: 'pw' });
    expect(ok.status).toBe(200);
    const okJson = (await ok.json()) as { token: string; expiresIn: number };
    expect(typeof okJson.token).toBe('string');
    expect(okJson.expiresIn).toBe(12 * 60 * 60);

    const wrong = await jsonRequest(t.app, '/api/admin/login', 'POST', undefined, { password: 'bad' });
    expect(wrong.status).toBe(401);

    const empty = await jsonRequest(t.app, '/api/admin/login', 'POST', undefined, { password: '' });
    expect(empty.status).toBe(400);
  });

  it('有效令牌可访问管理接口', async () => {
    const t = await createTestApp();
    const res = await t.app.request('/api/admin/pets', {
      headers: { authorization: `Bearer ${t.token}` }
    });
    expect(res.status).toBe(200);
  });

  it('缺少令牌 / 非法令牌返回 401', async () => {
    const t = await createTestApp();
    expect((await t.app.request('/api/admin/pets')).status).toBe(401);
    const bad = await t.app.request('/api/admin/pets', {
      headers: { authorization: 'Bearer not-a-token' }
    });
    expect(bad.status).toBe(401);
  });

  it('篡改令牌返回 401', async () => {
    const t = await createTestApp();
    const [payload, sig] = t.token.split('.');
    const tampered = `${payload}.${sig.slice(0, -2)}xy`;
    const res = await t.app.request('/api/admin/pets', {
      headers: { authorization: `Bearer ${tampered}` }
    });
    expect(res.status).toBe(401);
  });

  it('令牌过期（超过 12 小时）返回 401', async () => {
    const t = await createTestApp();
    t.setNow(FIXED_NOW + 13 * 60 * 60 * 1000);
    const res = await t.app.request('/api/admin/pets', {
      headers: { authorization: `Bearer ${t.token}` }
    });
    expect(res.status).toBe(401);
  });

  it('换密码后旧令牌失效', async () => {
    const t = await createTestApp({ password: 'pw' });
    const settings = await t.storage.getSettings();
    settings!.passwordHash = await hashPassword('new-pw', 'pbkdf2-sha256');
    await t.storage.saveSettings(settings!);
    const res = await t.app.request('/api/admin/pets', {
      headers: { authorization: `Bearer ${t.token}` }
    });
    expect(res.status).toBe(401);
  });

  it('未初始化时登录返回 401', async () => {
    const t = await createTestApp({ initialized: false });
    const res = await jsonRequest(t.app, '/api/admin/login', 'POST', undefined, { password: 'x' });
    expect(res.status).toBe(401);
  });
});
