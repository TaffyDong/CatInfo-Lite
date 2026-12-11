import { describe, it, expect } from 'vitest';
import { computeGestation } from '../src/pregnancy';

describe('pregnancy: computeGestation', () => {
  it('刚怀孕几天：不足一周只显示天数', () => {
    const r = computeGestation('2026-01-01', '2026-01-05');
    expect(r.days).toBe(4);
    expect(r.weeks).toBe(0);
    expect(r.text).toBe('孕 4 天');
  });

  it('满数周且余 0 天：只显示周', () => {
    const r = computeGestation('2026-01-01', '2026-01-22'); // 21 天 = 3 周
    expect(r.days).toBe(21);
    expect(r.weeks).toBe(3);
    expect(r.text).toBe('孕 3 周');
  });

  it('满数周且有余天：显示周 + 余天', () => {
    const r = computeGestation('2026-01-01', '2026-01-24'); // 23 天 = 3 周 2 天
    expect(r.days).toBe(23);
    expect(r.weeks).toBe(3);
    expect(r.text).toBe('孕 3 周 2 天');
  });

  it('超过预产期的负数按 0 处理', () => {
    const r = computeGestation('2026-02-01', '2026-01-01');
    expect(r.days).toBe(0);
    expect(r.weeks).toBe(0);
    expect(r.text).toBe('孕 0 天');
  });

  it('非法日期抛错', () => {
    expect(() => computeGestation('2026-13-01', '2026-01-01')).toThrow();
    expect(() => computeGestation('2026-01-01', 'not-a-date')).toThrow();
  });
});
