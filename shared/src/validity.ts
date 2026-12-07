/**
 * 有效期计算与校验（REQUIREMENTS.md §2.10 / §2.11）。
 * - 驱虫：只设上限、不设下限（内驱 ≤6 月、外驱 ≤3 月；「内外同驱」按外驱上限 ≤3 月校验）。
 * - 疫苗：范围一周 ~ 三年，默认一年。
 * - 单位换算：选「日」一律按 1 月 ≈ 30 天换算校验。
 * - 两周过渡期：过期后两周内仍按有效处理（色块过期判定同样适用）。
 */
import {
  addDays,
  addMonths,
  diffInDays,
  parseIsoDate,
  toIsoDate,
  type CivilDate
} from './date';

export type ValidityUnit = 'day' | 'month' | 'year';

/** 用一次有效期：一个数字 + 单位（日/月/年）。 */
export interface Validity {
  value: number;
  unit: ValidityUnit;
}

/** 单位换算常量：1 月 ≈ 30 天（§5 已采纳默认值）。 */
export const DAYS_PER_MONTH = 30;

/** 两周过渡期天数。 */
export const GRACE_DAYS = 14;

/** 一年按 365 天计。 */
export const DAYS_PER_YEAR = 365;

/** 将有效期换算为"天"（用于范围/上限校验）。 */
export function validityToDays(v: Validity): number {
  switch (v.unit) {
    case 'day':
      return v.value;
    case 'month':
      return v.value * DAYS_PER_MONTH;
    case 'year':
      return v.value * DAYS_PER_YEAR;
  }
}

/** 计算到期日（接种/驱虫日期 + 有效期）。月按自然月、年按 12 个月、日按天。 */
export function addValidity(dateIso: string, v: Validity): string {
  const d = parseIsoDate(dateIso);
  let result: CivilDate;
  if (v.unit === 'day') {
    result = addDays(d, v.value);
  } else if (v.unit === 'month') {
    result = addMonths(d, v.value);
  } else {
    result = addMonths(d, v.value * 12);
  }
  return toIsoDate(result);
}

/**
 * 记录在 now 时点是否"在有效期"（含两周过渡期）。
 * 判定：now <= 到期日 + graceDays。第 14 天仍有效，第 15 天起失效。
 */
export function isInEffect(
  dateIso: string,
  v: Validity,
  nowIso: string,
  graceDays: number = GRACE_DAYS
): boolean {
  const expiry = parseIsoDate(addValidity(dateIso, v));
  const graceEnd = addDays(expiry, graceDays);
  const now = parseIsoDate(nowIso);
  return diffInDays(now, graceEnd) <= 0;
}

export interface ValidityValidation {
  valid: boolean;
  reason?: string;
  /** 驱虫校验时返回的对应上限（月）。 */
  maxMonths?: number;
}

/**
 * 驱虫有效期校验（§2.10）：只设上限、不设下限。
 * - internal：≤ 6 个月
 * - external / combo：≤ 3 个月（内外同驱按较严的外驱上限）
 */
export function validateDewormingValidity(
  v: Validity,
  kind: 'internal' | 'external' | 'combo'
): ValidityValidation {
  if (!Number.isFinite(v.value) || v.value <= 0) {
    return { valid: false, reason: '有效期数值必须为正数' };
  }
  const maxMonths = kind === 'internal' ? 6 : 3;
  const months =
    v.unit === 'day' ? v.value / DAYS_PER_MONTH : v.unit === 'month' ? v.value : v.value * 12;
  if (months > maxMonths) {
    const label = kind === 'internal' ? '内驱' : '外驱';
    return { valid: false, maxMonths, reason: `超过上限：${label}最多 ${maxMonths} 个月` };
  }
  return { valid: true, maxMonths };
}

/**
 * 疫苗有效期校验（§2.11）：范围一周 ~ 三年（含端点），选「日」按 1 月≈30 天换算。
 */
export function validateVaccinationValidity(v: Validity): ValidityValidation {
  if (!Number.isFinite(v.value) || v.value <= 0) {
    return { valid: false, reason: '有效期数值必须为正数' };
  }
  const days = validityToDays(v);
  if (days < 7) return { valid: false, reason: '不得小于一周' };
  if (days > DAYS_PER_YEAR * 3) return { valid: false, reason: '不得超过三年' };
  return { valid: true };
}
