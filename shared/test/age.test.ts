import { describe, it, expect } from 'vitest';
import { computeAge, formatAge } from '../src/age';

describe('age: computeAge', () => {
  it('1 岁以上显示「X 岁 Y 个月」', () => {
    const r = computeAge({ year: 2020, month: 1 }, { year: 2024, month: 3 });
    expect(r.totalMonths).toBe(50);
    expect(r.years).toBe(4);
    expect(r.months).toBe(2);
    expect(r.text).toBe('4 岁 2 个月');
  });

  it('不足 1 岁显示「Y 个月」', () => {
    const r = computeAge({ year: 2024, month: 1 }, { year: 2024, month: 10 });
    expect(r.text).toBe('9 个月');
  });

  it('恰好满 1 岁显示「1 岁 0 个月」', () => {
    const r = computeAge({ year: 2023, month: 5 }, { year: 2024, month: 5 });
    expect(r.text).toBe('1 岁 0 个月');
  });

  it('跨年不足 1 岁', () => {
    const r = computeAge({ year: 2023, month: 12 }, { year: 2024, month: 1 });
    expect(r.text).toBe('1 个月');
  });

  it('当前早于出生时按 0 个月处理', () => {
    const r = computeAge({ year: 2024, month: 6 }, { year: 2024, month: 1 });
    expect(r.totalMonths).toBe(0);
    expect(r.text).toBe('0 个月');
  });
});

describe('age: formatAge', () => {
  it('推测且要求标注时追加（推测）', () => {
    expect(
      formatAge({ year: 2023, month: 1, estimated: true }, { year: 2024, month: 3 }, true)
    ).toBe('1 岁 2 个月（推测）');
  });

  it('未勾选推测不追加', () => {
    expect(
      formatAge({ year: 2023, month: 1, estimated: false }, { year: 2024, month: 3 }, true)
    ).toBe('1 岁 2 个月');
  });

  it('includeEstimated=false 时不标注', () => {
    expect(
      formatAge({ year: 2023, month: 1, estimated: true }, { year: 2024, month: 3 })
    ).toBe('1 岁 2 个月');
  });
});
