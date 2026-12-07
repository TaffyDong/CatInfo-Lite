import { describe, it, expect } from 'vitest';
import {
  addDays,
  addMonths,
  daysInMonth,
  diffInDays,
  isLeapYear,
  isValidIsoDate,
  maxIsoDate,
  monthsBetween,
  parseIsoDate,
  toIsoDate
} from '../src/date';

describe('date: isLeapYear', () => {
  it('识别普通闰年 / 平年 / 世纪闰年', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2023)).toBe(false);
    expect(isLeapYear(1900)).toBe(false); // 能被 100 整除但不能被 400 整除
    expect(isLeapYear(2000)).toBe(true); // 能被 400 整除
  });
});

describe('date: daysInMonth', () => {
  it('二月按闰年取 29 / 平年取 28', () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2023, 2)).toBe(28);
    expect(daysInMonth(2024, 1)).toBe(31);
    expect(daysInMonth(2024, 4)).toBe(30);
  });

  it('非法月份抛错', () => {
    expect(() => daysInMonth(2024, 13)).toThrow();
    expect(() => daysInMonth(2024, 0)).toThrow();
  });
});

describe('date: isValidIsoDate / parseIsoDate / toIsoDate', () => {
  it('校验合法与非法 ISO 日期', () => {
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2023-02-29')).toBe(false); // 平年无 2/29
    expect(isValidIsoDate('2024-13-01')).toBe(false);
    expect(isValidIsoDate('2024-1-01')).toBe(false); // 格式不合法
    expect(isValidIsoDate('abc')).toBe(false);
    expect(isValidIsoDate('2024-00-10')).toBe(false);
    expect(isValidIsoDate('2024-04-31')).toBe(false);
  });

  it('解析合法日期并保持前导 0', () => {
    expect(parseIsoDate('2024-03-05')).toEqual({ year: 2024, month: 3, day: 5 });
    expect(toIsoDate({ year: 2024, month: 3, day: 5 })).toBe('2024-03-05');
  });

  it('解析非法日期抛错', () => {
    expect(() => parseIsoDate('2024/01/01')).toThrow();
    expect(() => parseIsoDate('2023-02-30')).toThrow();
  });
});

describe('date: addDays', () => {
  it('跨月 / 跨年 / 负数', () => {
    expect(toIsoDate(addDays(parseIsoDate('2024-02-28'), 1))).toBe('2024-02-29');
    expect(toIsoDate(addDays(parseIsoDate('2024-02-28'), 2))).toBe('2024-03-01');
    expect(toIsoDate(addDays(parseIsoDate('2023-12-31'), 1))).toBe('2024-01-01');
    expect(toIsoDate(addDays(parseIsoDate('2024-01-01'), -1))).toBe('2023-12-31');
  });
});

describe('date: addMonths', () => {
  it('月末夹取与跨年', () => {
    expect(toIsoDate(addMonths(parseIsoDate('2024-01-31'), 1))).toBe('2024-02-29'); // 闰年夹到 29
    expect(toIsoDate(addMonths(parseIsoDate('2023-01-31'), 1))).toBe('2023-02-28'); // 平年夹到 28
    expect(toIsoDate(addMonths(parseIsoDate('2024-01-15'), 12))).toBe('2025-01-15');
    expect(toIsoDate(addMonths(parseIsoDate('2024-11-30'), 3))).toBe('2025-02-28');
    expect(toIsoDate(addMonths(parseIsoDate('2024-03-15'), -1))).toBe('2024-02-15');
  });
});

describe('date: diffInDays / monthsBetween', () => {
  it('天数差（含闰年）', () => {
    expect(diffInDays(parseIsoDate('2024-03-01'), parseIsoDate('2024-02-28'))).toBe(2);
    expect(diffInDays(parseIsoDate('2024-02-28'), parseIsoDate('2024-03-01'))).toBe(-2);
    expect(diffInDays(parseIsoDate('2024-01-01'), parseIsoDate('2024-01-01'))).toBe(0);
  });

  it('整月差', () => {
    expect(monthsBetween({ year: 2024, month: 12 }, { year: 2025, month: 2 })).toBe(2);
    expect(monthsBetween({ year: 2020, month: 1 }, { year: 2024, month: 3 })).toBe(50);
    expect(monthsBetween({ year: 2024, month: 5 }, { year: 2024, month: 5 })).toBe(0);
  });
});

describe('date: maxIsoDate', () => {
  it('返回最晚日期并忽略空值', () => {
    expect(maxIsoDate([undefined, '2024-01-01', '2024-06-01', '2023-12-31'])).toBe('2024-06-01');
    expect(maxIsoDate([undefined, undefined])).toBeUndefined();
    expect(maxIsoDate([])).toBeUndefined();
  });
});
