import { describe, it, expect } from 'vitest';
import { promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import type { Pet } from '@catinfo/shared';
import { createTestApp, jsonRequest, makePng, pngBase64 } from './helpers/app';

function activePet(id: string, overrides: Partial<Pet> = {}): Pet {
  const bytes = makePng(300, 400);
  return {
    id,
    name: `宠物${id}`,
    species: 'cat',
    birth: { year: 2020, month: 1 },
    neutered: { neutered: false },
    lost: { isLost: false },
    photo: { key: id, mimeType: 'image/png', sizeBytes: bytes.length, width: 300, height: 400 },
    status: 'active',
    ...overrides
  } as Pet;
}

describe('export · serverless 暗号直接下载 ZIP', () => {
  it('ZIP 可解出 data.json（含未公开联系方式），且不含密码哈希与后台路径', async () => {
    const t = await createTestApp({ exportUuid: 'zip-uuid-x', deployment: 'serverless' });
    const pet = activePet('001', {
      contact: { qq: { value: 'HIDDENQQ', dailyPublic: false, lostPublic: false } }
    });
    await t.storage.putPhoto('001', makePng(300, 400), 'image/png');
    await t.storage.createPet(pet);

    const res = await t.app.request('/zip-uuid-x');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');

    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(files['data.json']).toBeTruthy();
    expect(files['photos/001.png']).toBeTruthy();

    const jsonStr = strFromU8(files['data.json']);
    const data = JSON.parse(jsonStr) as { pets: Pet[] };
    expect(data.pets[0].id).toBe('001');
    expect(jsonStr).toContain('HIDDENQQ'); // 未公开联系方式也随导出保留

    const settings = await t.storage.getSettings();
    expect(jsonStr).not.toContain('passwordHash');
    expect(jsonStr).not.toContain(settings!.passwordHash);
    expect(jsonStr).not.toContain('/admin');
  });

  it('未匹配暗号按 SPA 处理（非 ZIP）', async () => {
    const t = await createTestApp({ exportUuid: 'zip-uuid-x', deployment: 'serverless' });
    const res = await t.app.request('/other-path');
    expect(res.headers.get('content-type') ?? '').toContain('text/html');
  });
});

describe('export · 服务器模式文件/文件夹暗号', () => {
  it('文件与文件夹同时存在才触发，写出 JSON 与 ZIP', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'catinfo-exp-'));
    try {
      const uuid = 'server-uuid-y';
      await fsp.mkdir(path.join(dir, uuid)); // 文件夹
      await fsp.writeFile(path.join(dir, `${uuid}.json`), '', 'utf8'); // 文件

      const t = await createTestApp({ rootDir: dir, deployment: 'server' });
      await t.storage.putPhoto('002', makePng(300, 400), 'image/png');
      await t.storage.createPet(activePet('002'));

      const res = await t.app.request(`/${uuid}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type') ?? '').toContain('text/html');

      const jsonOut = JSON.parse(await fsp.readFile(path.join(dir, `${uuid}.json`), 'utf8')) as { pets: Pet[] };
      expect(jsonOut.pets[0].id).toBe('002');

      const zipOut = await fsp.readFile(path.join(dir, uuid, 'catinfo-export.zip'));
      expect(zipOut.length).toBeGreaterThan(0);
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });

  it('只有文件、缺文件夹时不触发（返回 SPA 且不写 JSON）', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'catinfo-exp-'));
    try {
      const uuid = 'only-file';
      await fsp.writeFile(path.join(dir, `${uuid}.json`), 'MARK', 'utf8');
      const t = await createTestApp({ rootDir: dir, deployment: 'server' });
      await t.storage.createPet(activePet('003'));

      const res = await t.app.request(`/${uuid}`);
      expect(res.headers.get('content-type') ?? '').toContain('text/html');
      // 标记文件应保持原样（未触发导出写入）
      expect(await fsp.readFile(path.join(dir, `${uuid}.json`), 'utf8')).toBe('MARK');
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });

  it('只有文件夹、缺文件时不触发', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'catinfo-exp-'));
    try {
      const uuid = 'only-dir';
      await fsp.mkdir(path.join(dir, uuid));
      const t = await createTestApp({ rootDir: dir, deployment: 'server' });
      await t.storage.createPet(activePet('004'));
      const res = await t.app.request(`/${uuid}`);
      expect(res.headers.get('content-type') ?? '').toContain('text/html');
      const entries = await fsp.readdir(path.join(dir, uuid));
      expect(entries).toHaveLength(0); // ZIP 未写入
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });

  it('非法 uuid（含路径穿越）不触发导出', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'catinfo-exp-'));
    try {
      const t = await createTestApp({ rootDir: dir, deployment: 'server' });
      await t.storage.createPet(activePet('005'));
      // 编码后的 ../secret 解码后含 '../'，应被路径穿越守卫拒绝、按普通 SPA 处理
      const res = await t.app.request('/' + encodeURIComponent('../secret'));
      expect(res.headers.get('content-type') ?? '').toContain('text/html');
      // 目录内不应产生任何导出产物
      expect(await fsp.readdir(dir)).toHaveLength(0);
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('import · 快速导入（向导提交前）', () => {
  it('还原宠物与照片', async () => {
    const t = await createTestApp({ initialized: false });
    const pet = activePet('001');
    const res = await jsonRequest(t.app, '/api/setup/import', 'POST', undefined, {
      data: { version: 1, exportedAt: 'x', pets: [pet] },
      photos: [{ filename: '001.png', contentType: 'image/png', base64: pngBase64(300, 400) }]
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { imported: { pets: number; photos: number } };
    expect(body.imported).toEqual({ pets: 1, photos: 1 });
    expect(await t.storage.getPet('001')).not.toBeNull();
    expect(await t.storage.getPhoto('001')).not.toBeNull();
  });

  it('id 冲突返回 409', async () => {
    const t = await createTestApp({ initialized: false });
    const pet = activePet('001');
    await jsonRequest(t.app, '/api/setup/import', 'POST', undefined, {
      data: { version: 1, pets: [pet] },
      photos: []
    });
    const conflict = await jsonRequest(t.app, '/api/setup/import', 'POST', undefined, {
      data: { version: 1, pets: [pet] },
      photos: []
    });
    expect(conflict.status).toBe(409);
    const body = (await conflict.json()) as { error: { message: string } };
    expect(body.error.message).toContain('001');
  });

  it('缺少 pets 返回 400；已完成向导时导入返回 409', async () => {
    const fresh = await createTestApp({ initialized: false });
    expect((await jsonRequest(fresh.app, '/api/setup/import', 'POST', undefined, { data: {}, photos: [] })).status).toBe(400);

    const inited = await createTestApp();
    expect(
      (await jsonRequest(inited.app, '/api/setup/import', 'POST', undefined, { data: { version: 1, pets: [] }, photos: [] })).status
    ).toBe(409);
  });
});
