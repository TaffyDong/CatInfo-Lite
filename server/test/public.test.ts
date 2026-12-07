import { describe, it, expect } from 'vitest';
import type { Contact, Pet } from '@catinfo/shared';
import { createTestApp, makePng } from './helpers/app';
import type { MemoryStorage } from './helpers/memoryStorage';

function basePet(overrides: Partial<Pet> & { id: string }): Pet {
  return {
    name: '咪咪',
    species: 'cat',
    birth: { year: 2020, month: 3, estimated: false },
    neutered: { neutered: false },
    lost: { isLost: false },
    status: 'draft',
    ...overrides
  } as Pet;
}

async function seedActive(storage: MemoryStorage, overrides: Partial<Pet> & { id: string }): Promise<Pet> {
  const bytes = makePng(300, 400);
  await storage.putPhoto(overrides.id, bytes, 'image/png');
  const pet = basePet({
    photo: { key: overrides.id, mimeType: 'image/png', sizeBytes: bytes.length, width: 300, height: 400 },
    status: 'active',
    ...overrides
  });
  await storage.createPet(pet);
  return pet;
}

describe('public · 访客查看宠物', () => {
  it('1 位 id 自动补 0 查到 001', async () => {
    const t = await createTestApp();
    await seedActive(t.storage, { id: '001', name: '小花' });
    const res = await t.app.request('/api/public/pets/1');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Pet;
    expect(body.id).toBe('001');
    expect(body.name).toBe('小花');
  });

  it('非法 id 返回 400', async () => {
    const t = await createTestApp();
    for (const bad of ['abc', '1234', '1a']) {
      expect((await t.app.request(`/api/public/pets/${bad}`)).status).toBe(400);
    }
  });

  it('不存在的 id 返回 404', async () => {
    const t = await createTestApp();
    expect((await t.app.request('/api/public/pets/999')).status).toBe(404);
  });

  it('草稿宠物（无照片）返回 404', async () => {
    const t = await createTestApp();
    await t.storage.createPet(basePet({ id: '002' }));
    expect((await t.app.request('/api/public/pets/002')).status).toBe(404);
  });

  it('有照片后返回 200', async () => {
    const t = await createTestApp();
    await seedActive(t.storage, { id: '003' });
    expect((await t.app.request('/api/public/pets/3')).status).toBe(200);
  });

  it('日常/走失场景按开关过滤联系方式，隐藏渠道不出现', async () => {
    const t = await createTestApp();
    const contact: Contact = {
      phone: { value: '13800000000', dailyPublic: true, lostPublic: false },
      qq: { value: 'HIDDENQQ', dailyPublic: false, lostPublic: true },
      wechat: { value: 'HIDDENWX', dailyPublic: false, lostPublic: false }
    };
    const pet = await seedActive(t.storage, { id: '004', contact });

    // 日常场景：只公开 phone
    const dailyRes = await t.app.request('/api/public/pets/4');
    const dailyText = await dailyRes.text();
    expect(dailyRes.status).toBe(200);
    const daily = JSON.parse(dailyText) as { contacts: { channel: string; value: string }[] };
    expect(daily.contacts).toEqual([{ channel: 'phone', value: '13800000000' }]);
    expect(dailyText).not.toContain('HIDDENQQ');
    expect(dailyText).not.toContain('HIDDENWX');

    // 走失场景：只公开 qq
    pet.lost = { isLost: true, lostAt: '2026-01-02', lostLocation: '公园' };
    await t.storage.updatePet(pet);
    const lostRes = await t.app.request('/api/public/pets/4');
    const lostText = await lostRes.text();
    const lost = JSON.parse(lostText) as {
      contacts: { channel: string; value: string }[];
      lost: { isLost: boolean; lostAt?: string; lostLocation?: string };
    };
    expect(lost.contacts).toEqual([{ channel: 'qq', value: 'HIDDENQQ' }]);
    expect(lostText).not.toContain('13800000000');
    expect(lost.lost).toEqual({ isLost: true, lostAt: '2026-01-02', lostLocation: '公园' });
  });

  it('返回派生状态（姓名颜色 / 驱虫 / 疫苗）', async () => {
    const t = await createTestApp();
    await seedActive(t.storage, { id: '005', lost: { isLost: true, lostAt: '2026-01-01', lostLocation: 'x' } });
    const body = (await (await t.app.request('/api/public/pets/5')).json()) as {
      derived: { nameColor: string; dewormingStatus: { color: string }; vaccinationStatus: { color: string } };
    };
    expect(body.derived.nameColor).toBe('red');
    expect(body.derived.dewormingStatus.color).toBe('red');
    expect(body.derived.vaccinationStatus.color).toBe('red');
  });
});

describe('public · 照片二进制', () => {
  it('返回图片、Content-Type 与 ETag，支持 If-None-Match 304', async () => {
    const t = await createTestApp();
    await seedActive(t.storage, { id: '010' });
    const res = await t.app.request('/api/public/pets/10/photo');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    const etag = res.headers.get('etag');
    expect(etag).toBeTruthy();
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(0);

    const cached = await t.app.request('/api/public/pets/10/photo', {
      headers: { 'if-none-match': etag as string }
    });
    expect(cached.status).toBe(304);
  });

  it('非法 id / 不存在 / 草稿均返回 404/400', async () => {
    const t = await createTestApp();
    await t.storage.createPet(basePet({ id: '011' })); // 草稿
    expect((await t.app.request('/api/public/pets/abc/photo')).status).toBe(400);
    expect((await t.app.request('/api/public/pets/999/photo')).status).toBe(404);
    expect((await t.app.request('/api/public/pets/11/photo')).status).toBe(404);
  });
});
