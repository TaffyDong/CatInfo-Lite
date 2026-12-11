import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  authHeaders,
  createTestApp,
  jsonRequest,
  makePng,
  pngBase64,
  type TestApp
} from './helpers/app';

let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
});

async function createPet(body: Record<string, unknown>): Promise<Response> {
  return jsonRequest(t.app, '/api/admin/pets', 'POST', t.token, { sex: 'male', ...body });
}

async function uploadPhoto(id: string, base64: string, contentType = 'image/png'): Promise<Response> {
  return t.app.request(`/api/admin/pets/${id}/photo`, {
    method: 'PUT',
    headers: authHeaders(t.token),
    body: JSON.stringify({ base64, contentType })
  });
}

describe('admin · 宠物列表与新建', () => {
  it('列表按 id 升序且每项只含 name+id', async () => {
    await createPet({ species: 'cat', name: '三号', id: '3' });
    await createPet({ species: 'dog', name: '一号', id: '1' });
    const res = await t.app.request('/api/admin/pets', { headers: authHeaders(t.token) });
    const body = (await res.json()) as { pets: { id: string; name: string }[] };
    expect(body.pets).toEqual([
      { id: '001', name: '一号' },
      { id: '003', name: '三号' }
    ]);
  });

  it('新建时 id 不足 3 位自动补 0，且初始为草稿（访客 404）', async () => {
    const res = await createPet({ species: 'cat', name: '咪', id: '1' });
    expect(res.status).toBe(201);
    const { pet } = (await res.json()) as { pet: { id: string; status: string; photo?: unknown } };
    expect(pet.id).toBe('001');
    expect(pet.status).toBe('draft');
    expect(pet.photo).toBeUndefined();
    expect((await t.app.request('/api/public/pets/1')).status).toBe(404);
  });

  it('非法 id（含非数字 / 超长）返回 400', async () => {
    expect((await createPet({ species: 'cat', name: 'a', id: 'abcd' })).status).toBe(400);
    expect((await createPet({ species: 'cat', name: 'a', id: '1234' })).status).toBe(400);
  });

  it('000 为保留 id，返回 400', async () => {
    expect((await createPet({ species: 'cat', name: 'a', id: '000' })).status).toBe(400);
  });

  it('重复 id 返回 409', async () => {
    expect((await createPet({ species: 'cat', name: 'a', id: '001' })).status).toBe(201);
    expect((await createPet({ species: 'cat', name: 'b', id: '001' })).status).toBe(409);
  });

  it('id 留空时随机生成，跳过 000', async () => {
    const original = Math.random;
    Math.random = () => 0; // 0 -> "000" 被跳过，应回落到 "001"
    try {
      const first = (await (await createPet({ species: 'cat', name: 'a' })).json()) as { pet: { id: string } };
      expect(first.pet.id).toBe('001');
      const second = (await (await createPet({ species: 'cat', name: 'b' })).json()) as { pet: { id: string } };
      expect(second.pet.id).toBe('002');
    } finally {
      Math.random = original;
    }
  });

  it('物种非法 / 姓名为空返回 400', async () => {
    expect((await createPet({ species: 'bird', name: 'a' })).status).toBe(400);
    expect((await createPet({ species: 'cat', name: '   ' })).status).toBe(400);
  });
});

describe('admin · 编辑姓名 / 不可改字段', () => {
  it('修改姓名成功', async () => {
    await createPet({ species: 'cat', name: '旧名', id: '010' });
    const res = await jsonRequest(t.app, '/api/admin/pets/010', 'PATCH', t.token, { name: '新名' });
    expect(res.status).toBe(200);
    const { pet } = (await res.json()) as { pet: { name: string } };
    expect(pet.name).toBe('新名');
  });

  it('改物种返回 400、改 id 返回 400', async () => {
    await createPet({ species: 'cat', name: 'a', id: '011' });
    expect((await jsonRequest(t.app, '/api/admin/pets/011', 'PATCH', t.token, { species: 'dog' })).status).toBe(400);
    expect((await jsonRequest(t.app, '/api/admin/pets/011', 'PATCH', t.token, { id: '012' })).status).toBe(400);
  });

  it('编辑不存在的宠物返回 404', async () => {
    expect((await jsonRequest(t.app, '/api/admin/pets/999', 'PATCH', t.token, { name: 'x' })).status).toBe(404);
  });
});

describe('admin · 删除级联', () => {
  it('删除宠物级联删除照片与数据', async () => {
    await createPet({ species: 'cat', name: 'a', id: '020' });
    const up = await uploadPhoto('020', pngBase64(300, 400));
    expect(up.status).toBe(200);
    expect(await t.storage.getPhoto('020')).not.toBeNull();

    const del = await t.app.request('/api/admin/pets/020', { method: 'DELETE', headers: authHeaders(t.token) });
    expect(del.status).toBe(200);
    expect(await t.storage.getPet('020')).toBeNull();
    expect(await t.storage.getPhoto('020')).toBeNull();
  });

  it('删除不存在的宠物返回 404', async () => {
    expect((await t.app.request('/api/admin/pets/999', { method: 'DELETE', headers: authHeaders(t.token) })).status).toBe(404);
  });
});

describe('admin · 走失标记与取消', () => {
  it('标记走失写入时间地点，取消后清除', async () => {
    await createPet({ species: 'cat', name: 'a', id: '030' });
    const mark = await jsonRequest(t.app, '/api/admin/pets/030/lost', 'POST', t.token, {
      date: '2026-02-03',
      place: '小区公园'
    });
    expect(mark.status).toBe(200);
    let pet = (await mark.json()).pet as { lost: { isLost: boolean; lostAt?: string; lostLocation?: string } };
    expect(pet.lost).toEqual({ isLost: true, lostAt: '2026-02-03', lostLocation: '小区公园' });

    const cancel = await t.app.request('/api/admin/pets/030/lost', { method: 'DELETE', headers: authHeaders(t.token) });
    expect(cancel.status).toBe(200);
    pet = (await cancel.json()).pet as typeof pet;
    expect(pet.lost.isLost).toBe(false);
    expect(pet.lost.lostAt).toBeUndefined();
    expect(pet.lost.lostLocation).toBeUndefined();
  });

  it('走失日期非法返回 400', async () => {
    await createPet({ species: 'cat', name: 'a', id: '031' });
    expect((await jsonRequest(t.app, '/api/admin/pets/031/lost', 'POST', t.token, { date: '2026-13-01', place: 'x' })).status).toBe(400);
  });
});

describe('admin · 出生日期 / 绝育', () => {
  it('出生日期更新成功；月份非法 400', async () => {
    await createPet({ species: 'cat', name: 'a', id: '040' });
    const ok = await jsonRequest(t.app, '/api/admin/pets/040/birth', 'PUT', t.token, { year: 2021, month: 5, estimated: true });
    expect(ok.status).toBe(200);
    const pet = (await ok.json()).pet as { birth: { year: number; month: number; estimated: boolean } };
    expect(pet.birth).toEqual({ year: 2021, month: 5, estimated: true });
    expect((await jsonRequest(t.app, '/api/admin/pets/040/birth', 'PUT', t.token, { year: 2021, month: 13 })).status).toBe(400);
  });

  it('已绝育时日期与医院必填，未绝育清空', async () => {
    await createPet({ species: 'cat', name: 'a', id: '041' });
    expect((await jsonRequest(t.app, '/api/admin/pets/041/neuter', 'PUT', t.token, { neutered: true })).status).toBe(400);
    expect(
      (await jsonRequest(t.app, '/api/admin/pets/041/neuter', 'PUT', t.token, { neutered: true, date: { year: 2020, month: 1 } })).status
    ).toBe(400);
    const ok = await jsonRequest(t.app, '/api/admin/pets/041/neuter', 'PUT', t.token, {
      neutered: true,
      date: { year: 2020, month: 1 },
      hospital: '宠物医院'
    });
    expect(ok.status).toBe(200);
    expect((await ok.json()).pet.neutered).toEqual({ neutered: true, date: { year: 2020, month: 1 }, hospital: '宠物医院' });
    const clear = await jsonRequest(t.app, '/api/admin/pets/041/neuter', 'PUT', t.token, { neutered: false });
    expect((await clear.json()).pet.neutered).toEqual({ neutered: false });
  });
});

describe('admin · 驱虫', () => {
  const drug = { name: '药A', manufacturer: '厂A', drugCode: 'CODE1', batchNo: 'BATCH1' };

  it('内驱 3 个月有效保存，且内外同驱计入外驱', async () => {
    await createPet({ species: 'cat', name: 'a', id: '050' });
    const res = await jsonRequest(t.app, '/api/admin/pets/050/deworming', 'PUT', t.token, {
      internal: { date: '2026-01-01', drug, validity: { value: 3, unit: 'month' }, combo: true },
      external: { date: '2026-01-02', drug, validity: { value: 1, unit: 'month' } }
    });
    expect(res.status).toBe(200);
    const pet = (await res.json()).pet as { deworming: { kind: string; combo: boolean }[] };
    expect(pet.deworming.find((r) => r.kind === 'internal')?.combo).toBe(true);
    expect(pet.deworming.find((r) => r.kind === 'external')).toBeTruthy();
  });

  it('外驱有效期超过 3 个月返回 400；内外同驱按外驱上限校验', async () => {
    await createPet({ species: 'cat', name: 'a', id: '051' });
    const badExternal = await jsonRequest(t.app, '/api/admin/pets/051/deworming', 'PUT', t.token, {
      external: { date: '2026-01-01', drug, validity: { value: 6, unit: 'month' } }
    });
    expect(badExternal.status).toBe(400);
    const comboTooLong = await jsonRequest(t.app, '/api/admin/pets/051/deworming', 'PUT', t.token, {
      internal: { date: '2026-01-01', drug, validity: { value: 5, unit: 'month' }, combo: true }
    });
    expect(comboTooLong.status).toBe(400);
  });

  it('驱虫日期非法返回 400', async () => {
    await createPet({ species: 'cat', name: 'a', id: '052' });
    const res = await jsonRequest(t.app, '/api/admin/pets/052/deworming', 'PUT', t.token, {
      internal: { date: '2026-99-01', drug, validity: { value: 3, unit: 'month' } }
    });
    expect(res.status).toBe(400);
  });
});

describe('admin · 联系方式', () => {
  it('手机号格式非法返回 400；QQ 非法返回 400', async () => {
    await createPet({ species: 'cat', name: 'a', id: '060' });
    expect((await jsonRequest(t.app, '/api/admin/pets/060/contact', 'PUT', t.token, { phone: '123' })).status).toBe(400);
    expect((await jsonRequest(t.app, '/api/admin/pets/060/contact', 'PUT', t.token, { qq: 'abc' })).status).toBe(400);
  });

  it('合法联系方式按三渠道保存', async () => {
    await createPet({ species: 'cat', name: 'a', id: '061' });
    const res = await jsonRequest(t.app, '/api/admin/pets/061/contact', 'PUT', t.token, {
      phone: '13800000000',
      qq: '123456',
      wechatPayload: 'wxid_abc',
      daily: { phone: true, qq: false, wechat: false },
      lost: { phone: false, qq: true, wechat: false }
    });
    expect(res.status).toBe(200);
    const pet = (await res.json()).pet as {
      contact: { phone?: { value: string; dailyPublic: boolean }; qq?: { value: string; lostPublic: boolean } };
    };
    expect(pet.contact.phone?.value).toBe('13800000000');
    expect(pet.contact.phone?.dailyPublic).toBe(true);
    expect(pet.contact.qq?.lostPublic).toBe(true);
  });
});

describe('admin · 照片上传', () => {
  it('非 3:4 比例返回 400', async () => {
    await createPet({ species: 'cat', name: 'a', id: '070' });
    expect((await uploadPhoto('070', pngBase64(300, 300))).status).toBe(400);
  });

  it('非 jpeg/png 类型返回 400', async () => {
    await createPet({ species: 'cat', name: 'a', id: '071' });
    expect((await uploadPhoto('071', pngBase64(300, 400), 'text/plain')).status).toBe(400);
  });

  it('无法识别尺寸返回 400', async () => {
    await createPet({ species: 'cat', name: 'a', id: '072' });
    const garbage = Buffer.from([1, 2, 3, 4, 5]).toString('base64');
    expect((await uploadPhoto('072', garbage)).status).toBe(400);
  });

  it('合法 3:4 照片上传成功、宠物转为建档完成且访客可见', async () => {
    await createPet({ species: 'cat', name: 'a', id: '073' });
    const res = await uploadPhoto('073', pngBase64(300, 400));
    expect(res.status).toBe(200);
    const pet = (await res.json()).pet as { status: string; photo?: { width: number; height: number } };
    expect(pet.status).toBe('active');
    expect(pet.photo).toMatchObject({ width: 300, height: 400 });
    expect((await t.app.request('/api/public/pets/73')).status).toBe(200);
  });

  it('multipart/form-data 上传成功', async () => {
    await createPet({ species: 'cat', name: 'a', id: '074' });
    const fd = new FormData();
    fd.append('photo', new File([makePng(300, 400)], 'a.png', { type: 'image/png' }));
    const res = await t.app.request('/api/admin/pets/074/photo', {
      method: 'PUT',
      headers: { authorization: `Bearer ${t.token}` },
      body: fd
    });
    expect(res.status).toBe(200);
  });

  it('不存在的宠物上传照片返回 404', async () => {
    expect((await uploadPhoto('999', pngBase64(300, 400))).status).toBe(404);
  });
});

describe('admin · 二维码', () => {
  it('返回 PNG', async () => {
    await createPet({ species: 'cat', name: 'a', id: '080' });
    const res = await t.app.request('/api/admin/pets/080/qr', { headers: authHeaders(t.token) });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(0);
  });

  it('不存在的宠物返回 404', async () => {
    expect((await t.app.request('/api/admin/pets/999/qr', { headers: authHeaders(t.token) })).status).toBe(404);
  });
});
