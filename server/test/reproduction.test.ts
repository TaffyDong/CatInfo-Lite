import { describe, it, expect, beforeEach } from 'vitest';
import { createTestApp, jsonRequest, type TestApp } from './helpers/app';

let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
});

async function createPet(body: Record<string, unknown>): Promise<Response> {
  return jsonRequest(t.app, '/api/admin/pets', 'POST', t.token, body);
}

async function getPet(id: string): Promise<any> {
  const res = await jsonRequest(t.app, `/api/admin/pets/${id}`, 'GET', t.token);
  return ((await res.json()) as { pet: any }).pet;
}

describe('sex · 创建时必填且合法', () => {
  it('缺少 sex 返回 400', async () => {
    const res = await createPet({ species: 'cat', name: 'a', id: '101' });
    expect(res.status).toBe(400);
  });

  it('sex 非法返回 400', async () => {
    const res = await createPet({ species: 'cat', name: 'a', id: '102', sex: 'unknown' });
    expect(res.status).toBe(400);
  });

  it('母猫创建后 reproduction 默认 unknown，公猫不含 reproduction', async () => {
    const female = await createPet({ species: 'cat', name: '母', id: '103', sex: 'female' });
    expect(female.status).toBe(201);
    const fp = ((await female.json()) as { pet: any }).pet;
    expect(fp.sex).toBe('female');
    expect(fp.reproduction).toEqual({ status: 'unknown' });

    const male = await createPet({ species: 'cat', name: '公', id: '104', sex: 'male' });
    const mp = ((await male.json()) as { pet: any }).pet;
    expect(mp.sex).toBe('male');
    expect(mp.reproduction).toBeUndefined();
  });
});

describe('sex · 创建后不可修改', () => {
  it('PATCH 改性别返回 400，相同性别可通过', async () => {
    await createPet({ species: 'cat', name: 'a', id: '110', sex: 'male' });
    expect((await jsonRequest(t.app, '/api/admin/pets/110', 'PATCH', t.token, { sex: 'female' })).status).toBe(400);
    expect((await jsonRequest(t.app, '/api/admin/pets/110', 'PATCH', t.token, { sex: 'male', name: 'b' })).status).toBe(200);
  });
});

describe('reproduction · 母猫怀孕状态', () => {
  beforeEach(async () => {
    await createPet({ species: 'cat', name: '母', id: '120', sex: 'female' });
  });

  it('已绝育：保存年月与医院，并同步 neutered', async () => {
    const res = await jsonRequest(t.app, '/api/admin/pets/120/reproduction', 'PUT', t.token, {
      status: 'sterilized',
      neuterDate: { year: 2020, month: 5 },
      neuterHospital: '宠物医院'
    });
    expect(res.status).toBe(200);
    const pet = await getPet('120');
    expect(pet.reproduction).toEqual({
      status: 'sterilized',
      neuterDate: { year: 2020, month: 5 },
      neuterHospital: '宠物医院'
    });
    expect(pet.neutered).toEqual({ neutered: true, date: { year: 2020, month: 5 }, hospital: '宠物医院' });
  });

  it('已绝育：缺医院 / 月份非法返回 400', async () => {
    expect(
      (await jsonRequest(t.app, '/api/admin/pets/120/reproduction', 'PUT', t.token, {
        status: 'sterilized',
        neuterDate: { year: 2020, month: 5 }
      })).status
    ).toBe(400);
    expect(
      (await jsonRequest(t.app, '/api/admin/pets/120/reproduction', 'PUT', t.token, {
        status: 'sterilized',
        neuterDate: { year: 2020, month: 13 },
        neuterHospital: '医院'
      })).status
    ).toBe(400);
  });

  it('未绝育：生育次数与推测，同步 neutered=false', async () => {
    const res = await jsonRequest(t.app, '/api/admin/pets/120/reproduction', 'PUT', t.token, {
      status: 'intact',
      birthCount: 2,
      birthCountEstimated: true
    });
    expect(res.status).toBe(200);
    const pet = await getPet('120');
    expect(pet.reproduction).toEqual({ status: 'intact', birthCount: 2, birthCountEstimated: true });
    expect(pet.neutered).toEqual({ neutered: false });
  });

  it('未绝育：生育次数为负数返回 400', async () => {
    expect(
      (await jsonRequest(t.app, '/api/admin/pets/120/reproduction', 'PUT', t.token, {
        status: 'intact',
        birthCount: -1
      })).status
    ).toBe(400);
  });

  it('怀孕：合法日期保存，同步 neutered=false', async () => {
    const res = await jsonRequest(t.app, '/api/admin/pets/120/reproduction', 'PUT', t.token, {
      status: 'pregnant',
      pregnancyDate: '2026-01-01',
      pregnancyDateEstimated: false
    });
    expect(res.status).toBe(200);
    const pet = await getPet('120');
    expect(pet.reproduction).toEqual({ status: 'pregnant', pregnancyDate: '2026-01-01', pregnancyDateEstimated: false });
    expect(pet.neutered).toEqual({ neutered: false });
  });

  it('怀孕：非法日期返回 400', async () => {
    expect(
      (await jsonRequest(t.app, '/api/admin/pets/120/reproduction', 'PUT', t.token, {
        status: 'pregnant',
        pregnancyDate: '2026-13-40'
      })).status
    ).toBe(400);
  });

  it('不明：无额外字段，同步 neutered=false', async () => {
    const res = await jsonRequest(t.app, '/api/admin/pets/120/reproduction', 'PUT', t.token, { status: 'unknown' });
    expect(res.status).toBe(200);
    const pet = await getPet('120');
    expect(pet.reproduction).toEqual({ status: 'unknown' });
    expect(pet.neutered).toEqual({ neutered: false });
  });

  it('非法状态返回 400', async () => {
    expect(
      (await jsonRequest(t.app, '/api/admin/pets/120/reproduction', 'PUT', t.token, { status: 'xxx' })).status
    ).toBe(400);
  });

  it('公猫调用返回 400', async () => {
    await createPet({ species: 'cat', name: '公', id: '121', sex: 'male' });
    expect(
      (await jsonRequest(t.app, '/api/admin/pets/121/reproduction', 'PUT', t.token, { status: 'unknown' })).status
    ).toBe(400);
  });
});

describe('drug · manufacturerContact 剥离', () => {
  it('保存驱虫药品时服务端剥离企业联系方式', async () => {
    await createPet({ species: 'cat', name: 'a', id: '130', sex: 'male' });
    const base = { name: '药A', manufacturer: '厂A', drugCode: 'C1', batchNo: 'B1' };
    await jsonRequest(t.app, '/api/admin/pets/130/deworming', 'PUT', t.token, {
      internal: {
        date: '2026-01-01',
        drug: { ...base, manufacturerContact: '  400-000-0000  ' },
        validity: { value: 3, unit: 'month' }
      }
    });
    let pet = await getPet('130');
    const internal = pet.deworming.find((r: any) => r.kind === 'internal');
    expect(JSON.stringify(internal.drug)).not.toContain('manufacturerContact');

    await jsonRequest(t.app, '/api/admin/pets/130/deworming', 'PUT', t.token, {
      external: {
        date: '2026-01-02',
        drug: { ...base, manufacturerContact: '   ' },
        validity: { value: 1, unit: 'month' }
      }
    });
    pet = await getPet('130');
    const external = pet.deworming.find((r: any) => r.kind === 'external');
    expect(JSON.stringify(external.drug)).not.toContain('manufacturerContact');
  });
});
