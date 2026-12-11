import { describe, it, expect, beforeEach } from 'vitest';
import { authHeaders, createTestApp, jsonRequest, type TestApp } from './helpers/app';

let t: TestApp;

const drug = { name: '疫苗A', manufacturer: '厂A', drugCode: 'C1', batchNo: 'B1' };

function rec(date: string, validity = { value: 1, unit: 'year' as const }) {
  return { date, drug, validity };
}

beforeEach(async () => {
  t = await createTestApp();
  await jsonRequest(t.app, '/api/admin/pets', 'POST', t.token, { species: 'cat', sex: 'male', name: '苗苗', id: '001' });
});

async function putVacc(body: unknown) {
  return jsonRequest(t.app, '/api/admin/pets/001/vaccinations', 'PUT', t.token, body);
}

describe('vaccinations · 狂犬记录独立保留最近 4 条', () => {
  it('写入 5 条只保留最近 4 条，淘汰最旧', async () => {
    const res = await putVacc({
      rabies: [rec('2024-01-01'), rec('2024-02-01'), rec('2024-03-01'), rec('2024-04-01'), rec('2024-05-01')]
    });
    expect(res.status).toBe(200);
    const { pet } = (await res.json()) as { pet: { vaccinations: { rabies: { date: string }[] } } };
    const dates = pet.vaccinations.rabies.map((r) => r.date);
    expect(dates).toHaveLength(4);
    expect(dates[0]).toBe('2024-05-01');
    expect(dates).not.toContain('2024-01-01');
  });
});

describe('vaccinations · 猫三联进度与完成日期', () => {
  it('达到版本针数后固化完成日期，超过 4 条进度不回落', async () => {
    const first = await putVacc({
      triple: { version: 3, records: [rec('2024-01-01'), rec('2024-02-01'), rec('2024-03-01')] }
    });
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as {
      pet: { vaccinations: { triple: { cumulativeDoses: number; completionDate?: string; records: { date: string }[] } } };
      tripleProgress: { status: string };
    };
    expect(firstBody.pet.vaccinations.triple.cumulativeDoses).toBe(3);
    expect(firstBody.pet.vaccinations.triple.completionDate).toBe('2024-03-01');
    expect(firstBody.tripleProgress.status).toBe('completed');

    // 再接种第 4、5 针：展示只保留最近 4 条，但累计针数上升、完成日期不变、进度不回退
    const second = await putVacc({
      triple: { version: 3, records: [rec('2024-04-01'), rec('2024-05-01')] }
    });
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as typeof firstBody;
    const triple = secondBody.pet.vaccinations.triple;
    expect(triple.cumulativeDoses).toBe(5);
    expect(triple.records).toHaveLength(4);
    expect(triple.records[0].date).toBe('2024-05-01');
    expect(triple.records.map((r) => r.date)).not.toContain('2024-01-01');
    expect(triple.completionDate).toBe('2024-03-01');
    expect(secondBody.tripleProgress.status).toBe('completed');
  });

  it('三联针次版本创建后不可修改', async () => {
    await putVacc({ triple: { version: 3, records: [rec('2024-01-01')] } });
    const res = await putVacc({ triple: { version: 2, records: [] } });
    expect(res.status).toBe(400);
  });

  it('首次录入三联缺少针次版本返回 400', async () => {
    const res = await putVacc({ triple: { records: [rec('2024-01-01')] } });
    expect(res.status).toBe(400);
  });

  it('三联与狂犬各自独立计数', async () => {
    const res = await putVacc({
      rabies: [rec('2024-01-01'), rec('2024-02-01')],
      triple: { version: 3, records: [rec('2024-01-01')] }
    });
    expect(res.status).toBe(200);
    const { pet } = (await res.json()) as {
      pet: { vaccinations: { rabies: unknown[]; triple: { records: unknown[]; cumulativeDoses: number } } };
    };
    expect(pet.vaccinations.rabies).toHaveLength(2);
    expect(pet.vaccinations.triple.records).toHaveLength(1);
    expect(pet.vaccinations.triple.cumulativeDoses).toBe(1);
  });
});

describe('vaccinations · 有效期范围校验', () => {
  it('超过三年返回 400；不足一周返回 400', async () => {
    expect((await putVacc({ rabies: [rec('2024-01-01', { value: 4, unit: 'year' })] })).status).toBe(400);
    expect((await putVacc({ rabies: [rec('2024-01-01', { value: 5, unit: 'day' })] })).status).toBe(400);
  });

  it('非法接种日期返回 400', async () => {
    expect((await putVacc({ rabies: [rec('2024-13-40')] })).status).toBe(400);
  });
});

describe('vaccinations · 覆盖最新一条（replaceLatest）', () => {
  it('狂犬 rabiesReplaceLatest=true 覆盖日期最新的一条，条数不变', async () => {
    await putVacc({ rabies: [rec('2024-01-01'), rec('2024-02-01'), rec('2024-03-01')] });
    const res = await putVacc({
      rabies: [rec('2024-02-15')],
      rabiesReplaceLatest: true
    });
    expect(res.status).toBe(200);
    const { pet } = (await res.json()) as { pet: { vaccinations: { rabies: { date: string }[] } } };
    const dates = pet.vaccinations.rabies.map((r) => r.date);
    expect(dates).toHaveLength(3);
    expect(dates).toContain('2024-02-15');
    expect(dates).not.toContain('2024-03-01');
    expect(dates).toEqual(['2024-02-15', '2024-02-01', '2024-01-01']);
  });

  it('狂犬默认（无 replaceLatest）为追加，条数增加', async () => {
    await putVacc({ rabies: [rec('2024-01-01'), rec('2024-02-01')] });
    const res = await putVacc({ rabies: [rec('2024-03-01')] });
    const { pet } = (await res.json()) as { pet: { vaccinations: { rabies: { date: string }[] } } };
    expect(pet.vaccinations.rabies).toHaveLength(3);
    expect(pet.vaccinations.rabies[0].date).toBe('2024-03-01');
  });

  it('狂犬 replaceLatest 在无历史记录时退化为追加', async () => {
    const res = await putVacc({ rabies: [rec('2024-05-01')], rabiesReplaceLatest: true });
    expect(res.status).toBe(200);
    const { pet } = (await res.json()) as { pet: { vaccinations: { rabies: unknown[] } } };
    expect(pet.vaccinations.rabies).toHaveLength(1);
  });

  it('猫三联 tripleReplaceLatest=true 覆盖最新一条，累计针数与完成日期不变', async () => {
    await putVacc({
      triple: { version: 3, records: [rec('2024-01-01'), rec('2024-02-01'), rec('2024-03-01')] }
    });
    const res = await putVacc({
      triple: { version: 3, records: [rec('2024-02-15')] },
      tripleReplaceLatest: true
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      pet: {
        vaccinations: {
          triple: { cumulativeDoses: number; completionDate?: string; records: { date: string }[] };
        };
      };
      tripleProgress: { status: string };
    };
    const triple = body.pet.vaccinations.triple;
    expect(triple.records).toHaveLength(3);
    expect(triple.cumulativeDoses).toBe(3);
    expect(triple.records.map((r) => r.date)).toContain('2024-02-15');
    expect(triple.records.map((r) => r.date)).not.toContain('2024-03-01');
    expect(triple.completionDate).toBe('2024-03-01');
    expect(body.tripleProgress.status).toBe('completed');
  });

  it('猫三联 replaceLatest 在无历史记录时退化为追加', async () => {
    const res = await putVacc({
      triple: { version: 2, records: [rec('2024-01-01')] },
      tripleReplaceLatest: true
    });
    expect(res.status).toBe(200);
    const { pet } = (await res.json()) as {
      pet: { vaccinations: { triple: { cumulativeDoses: number; records: unknown[] } } };
    };
    expect(pet.vaccinations.triple.records).toHaveLength(1);
    expect(pet.vaccinations.triple.cumulativeDoses).toBe(1);
  });
});
