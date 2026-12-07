import { describe, it, expect } from 'vitest';
import {
  GRACE_DAYS,
  addValidity,
  isInEffect,
  validateDewormingValidity,
  validateVaccinationValidity,
  validityToDays
} from '../src/validity';

describe('validity: validityToDays', () => {
  it('按 日 / 月(30天) / 年(365天) 换算', () => {
    expect(validityToDays({ value: 5, unit: 'day' })).toBe(5);
    expect(validityToDays({ value: 2, unit: 'month' })).toBe(60);
    expect(validityToDays({ value: 1, unit: 'year' })).toBe(365);
    expect(GRACE_DAYS).toBe(14);
  });
});

describe('validity: addValidity', () => {
  it('日 / 月 / 年单位分别计算到期日', () => {
    expect(addValidity('2024-01-01', { value: 30, unit: 'day' })).toBe('2024-01-31');
    expect(addValidity('2024-01-31', { value: 1, unit: 'month' })).toBe('2024-02-29');
    expect(addValidity('2024-02-29', { value: 1, unit: 'year' })).toBe('2025-02-28');
  });
});

describe('validity: isInEffect 两周过渡期', () => {
  const expiryCase = { date: '2024-06-01', validity: { value: 1, unit: 'month' as const } };
  // 到期日 2024-07-01，宽限到 2024-07-15

  it('到期前有效', () => {
    expect(isInEffect(expiryCase.date, expiryCase.validity, '2024-06-30')).toBe(true);
  });

  it('过期后第 13 / 14 天仍有效', () => {
    expect(isInEffect(expiryCase.date, expiryCase.validity, '2024-07-14')).toBe(true); // 13 天
    expect(isInEffect(expiryCase.date, expiryCase.validity, '2024-07-15')).toBe(true); // 14 天
  });

  it('过期后第 15 天起失效', () => {
    expect(isInEffect(expiryCase.date, expiryCase.validity, '2024-07-16')).toBe(false);
  });

  it('可自定义宽限天数', () => {
    expect(isInEffect('2024-06-01', { value: 1, unit: 'month' }, '2024-07-16', 20)).toBe(true);
  });
});

describe('validity: validateDewormingValidity（只设上限）', () => {
  it('内驱上限 6 个月', () => {
    expect(validateDewormingValidity({ value: 6, unit: 'month' }, 'internal').valid).toBe(true);
    expect(validateDewormingValidity({ value: 7, unit: 'month' }, 'internal').valid).toBe(false);
    expect(validateDewormingValidity({ value: 180, unit: 'day' }, 'internal').valid).toBe(true);
    expect(validateDewormingValidity({ value: 181, unit: 'day' }, 'internal').valid).toBe(false);
    expect(validateDewormingValidity({ value: 1, unit: 'year' }, 'internal').valid).toBe(false);
  });

  it('外驱上限 3 个月', () => {
    expect(validateDewormingValidity({ value: 3, unit: 'month' }, 'external').valid).toBe(true);
    expect(validateDewormingValidity({ value: 4, unit: 'month' }, 'external').valid).toBe(false);
    expect(validateDewormingValidity({ value: 90, unit: 'day' }, 'external').valid).toBe(true);
    expect(validateDewormingValidity({ value: 91, unit: 'day' }, 'external').valid).toBe(false);
  });

  it('内外同驱按外驱上限（3 个月）校验', () => {
    expect(validateDewormingValidity({ value: 3, unit: 'month' }, 'combo').valid).toBe(true);
    expect(validateDewormingValidity({ value: 4, unit: 'month' }, 'combo').valid).toBe(false);
    const r = validateDewormingValidity({ value: 4, unit: 'month' }, 'combo');
    expect(r.maxMonths).toBe(3);
    expect(r.reason).toContain('外驱');
  });

  it('非正数 / 非数值无效', () => {
    expect(validateDewormingValidity({ value: 0, unit: 'month' }, 'internal').valid).toBe(false);
    expect(validateDewormingValidity({ value: -1, unit: 'month' }, 'internal').valid).toBe(false);
    expect(validateDewormingValidity({ value: Number.NaN, unit: 'month' }, 'internal').valid).toBe(false);
  });
});

describe('validity: validateVaccinationValidity（一周~三年）', () => {
  it('下限一周', () => {
    expect(validateVaccinationValidity({ value: 7, unit: 'day' }).valid).toBe(true);
    expect(validateVaccinationValidity({ value: 6, unit: 'day' }).valid).toBe(false);
  });

  it('上限三年（默认一年）', () => {
    expect(validateVaccinationValidity({ value: 1, unit: 'year' }).valid).toBe(true);
    expect(validateVaccinationValidity({ value: 3, unit: 'year' }).valid).toBe(true);
    expect(validateVaccinationValidity({ value: 4, unit: 'year' }).valid).toBe(false);
    expect(validateVaccinationValidity({ value: 36, unit: 'month' }).valid).toBe(true);
    expect(validateVaccinationValidity({ value: 37, unit: 'month' }).valid).toBe(false);
    expect(validateVaccinationValidity({ value: 1095, unit: 'day' }).valid).toBe(true);
    expect(validateVaccinationValidity({ value: 1096, unit: 'day' }).valid).toBe(false);
  });

  it('非正数无效', () => {
    expect(validateVaccinationValidity({ value: 0, unit: 'year' }).valid).toBe(false);
  });
});
