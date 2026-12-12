import { describe, it, expect } from 'vitest';
import {
  computeDewormingStatus,
  getLatestExternalRecord,
  getLatestInternalRecord
} from '../src/deworming';
import type { DewormingRecord } from '../src/types';

const drug = { name: '药A', manufacturer: '厂A', drugCode: 'D001', batchNo: 'B001' };
const NOW = '2024-07-01';
const validV = { value: 1, unit: 'year' as const };
const expiredV = { value: 1, unit: 'month' as const };

function rec(
  kind: 'internal' | 'external',
  date: string,
  validity: { value: number; unit: 'day' | 'month' | 'year' },
  combo = false
): DewormingRecord {
  return { kind, combo, date, drug, validity };
}

describe('deworming: 五态色块', () => {
  it('无任何驱虫信息 → 红「无驱虫信息」', () => {
    const s = computeDewormingStatus([], NOW);
    expect(s.color).toBe('red');
    expect(s.text).toBe('无驱虫信息');
    expect(s.internalInEffect).toBe(false);
    expect(s.externalInEffect).toBe(false);
  });

  it('内外均有效 → 绿「内外驱均在有效期」', () => {
    const s = computeDewormingStatus(
      [rec('internal', '2024-06-01', validV), rec('external', '2024-06-01', validV)],
      NOW
    );
    expect(s).toMatchObject({ color: 'green', text: '内外驱均在有效期', internalInEffect: true, externalInEffect: true });
  });

  it('仅内驱有效 → 黄「内驱在有效期」', () => {
    const s = computeDewormingStatus([rec('internal', '2024-06-01', validV)], NOW);
    expect(s).toMatchObject({ color: 'yellow', text: '内驱在有效期', internalInEffect: true, externalInEffect: false });
  });

  it('仅外驱有效 → 黄「外驱在有效期」', () => {
    const s = computeDewormingStatus([rec('external', '2024-06-01', validV)], NOW);
    expect(s).toMatchObject({ color: 'yellow', text: '外驱在有效期', internalInEffect: false, externalInEffect: true });
  });

  it('内驱有效、外驱过期 → 黄「内驱在有效期」', () => {
    const s = computeDewormingStatus(
      [rec('internal', '2024-06-01', validV), rec('external', '2020-01-01', expiredV)],
      NOW
    );
    expect(s).toMatchObject({ color: 'yellow', text: '内驱在有效期' });
  });

  it('外驱有效、内驱过期 → 黄「外驱在有效期」', () => {
    const s = computeDewormingStatus(
      [rec('internal', '2020-01-01', expiredV), rec('external', '2024-06-01', validV)],
      NOW
    );
    expect(s).toMatchObject({ color: 'yellow', text: '外驱在有效期' });
  });

  it('均过期（有记录）→ 白「驱虫信息过期」', () => {
    const s = computeDewormingStatus(
      [rec('internal', '2020-01-01', expiredV), rec('external', '2020-01-01', expiredV)],
      NOW
    );
    expect(s).toMatchObject({ color: 'white', text: '驱虫信息过期', internalInEffect: false, externalInEffect: false });
  });

  it('单种有记录但过期、另一种无记录 → 白（有记录但均无有效）', () => {
    const s = computeDewormingStatus([rec('internal', '2020-01-01', expiredV)], NOW);
    expect(s).toMatchObject({ color: 'white', text: '驱虫信息过期' });
  });
});

describe('deworming: 内外同驱', () => {
  it('内驱勾选内外同驱且有效 → 同时计入外驱，绿', () => {
    const s = computeDewormingStatus([rec('internal', '2024-06-01', validV, true)], NOW);
    expect(s).toMatchObject({ color: 'green', text: '内外驱均在有效期', internalInEffect: true, externalInEffect: true });
  });

  it('内外同驱记录过期 → 白', () => {
    const s = computeDewormingStatus([rec('internal', '2020-01-01', expiredV, true)], NOW);
    expect(s).toMatchObject({ color: 'white', text: '驱虫信息过期' });
  });

  it('外驱取「外驱记录」与「内外同驱内驱」中较晚者', () => {
    const records = [
      rec('external', '2024-01-01', validV),
      rec('internal', '2024-06-01', validV, true)
    ];
    expect(getLatestExternalRecord(records)?.date).toBe('2024-06-01');
  });
});

describe('deworming: 两周过渡期（色块同样适用）', () => {
  const expiring = rec('internal', '2024-06-01', { value: 1, unit: 'month' }); // 到期 2024-07-01，宽限至 07-15

  it('过期后第 13 / 14 天仍按有效（黄「内驱在有效期」）', () => {
    expect(computeDewormingStatus([expiring], '2024-07-14').color).toBe('yellow'); // 13 天
    expect(computeDewormingStatus([expiring], '2024-07-15').color).toBe('yellow'); // 14 天
  });

  it('过期后第 15 天 → 白', () => {
    expect(computeDewormingStatus([expiring], '2024-07-16').color).toBe('white');
  });
});

describe('deworming: 只取最近一条', () => {
  it('更新的记录已过期时，较旧但仍有效的记录不参与判定 → 白', () => {
    const records = [
      rec('internal', '2024-06-01', validV), // 较旧，仍有效
      rec('internal', '2024-06-02', { value: 1, unit: 'day' }) // 较新，已过期（含宽限）
    ];
    const s = computeDewormingStatus(records, NOW);
    expect(s.internalInEffect).toBe(false);
    expect(s.color).toBe('white');
    expect(getLatestInternalRecord(records)?.date).toBe('2024-06-02');
  });

  it('无对应记录时返回 undefined', () => {
    expect(getLatestInternalRecord([])).toBeUndefined();
    expect(getLatestExternalRecord([])).toBeUndefined();
  });
});

describe('deworming: 猫未达年龄绿色豁免', () => {
  const NOW_YM = NOW; // 2024-07-01

  it('猫 + 2 月龄 + 无驱虫记录 → 绿「未达到驱虫药耐受年龄」', () => {
    const s = computeDewormingStatus([], NOW_YM, {
      species: 'cat',
      birth: { year: 2024, month: 5 }
    });
    expect(s).toMatchObject({ color: 'green', text: '未达到驱虫药耐受年龄' });
  });

  it('猫 + 3 月龄 + 无驱虫记录 → 绿「未达到驱虫药耐受年龄」（恰好 3 个月豁免）', () => {
    const s = computeDewormingStatus([], NOW_YM, {
      species: 'cat',
      birth: { year: 2024, month: 4 }
    });
    expect(s).toMatchObject({ color: 'green', text: '未达到驱虫药耐受年龄' });
  });

  it('猫 + 4 月龄 + 无驱虫记录 → 红「无驱虫信息」（超过 3 个月不豁免）', () => {
    const s = computeDewormingStatus([], NOW_YM, {
      species: 'cat',
      birth: { year: 2024, month: 3 }
    });
    expect(s).toMatchObject({ color: 'red', text: '无驱虫信息' });
  });

  it('猫 + 2 月龄 + 一条已过期驱虫记录 → 白「驱虫信息过期」（有记录不豁免）', () => {
    const s = computeDewormingStatus([rec('internal', '2020-01-01', expiredV)], NOW_YM, {
      species: 'cat',
      birth: { year: 2024, month: 5 }
    });
    expect(s).toMatchObject({ color: 'white', text: '驱虫信息过期' });
  });

  it('狗 + 2 月龄 + 无驱虫记录 → 红「无驱虫信息」（狗不豁免）', () => {
    const s = computeDewormingStatus([], NOW_YM, {
      species: 'dog',
      birth: { year: 2024, month: 5 }
    });
    expect(s).toMatchObject({ color: 'red', text: '无驱虫信息' });
  });

  it('不传年龄/物种参数时行为与改动前一致 → 红「无驱虫信息」', () => {
    expect(computeDewormingStatus([], NOW_YM)).toMatchObject({ color: 'red', text: '无驱虫信息' });
  });
});
