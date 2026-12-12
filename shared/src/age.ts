/**
 * 年龄推算（REQUIREMENTS.md §2.6.1）。
 * 由出生日期（年 + 月）推算，格式「X 岁 Y 个月」，不足 1 岁显示「Y 个月」。
 * 勾选「推测」时在年龄后标注「推测」。
 */
import { monthsBetween, type YearMonth } from './date';
import type { BirthDate } from './types';

export interface AgeResult {
  totalMonths: number;
  years: number;
  months: number;
  text: string;
}

/**
 * 计算年龄（精确到月）。now 为"当前年+月"。
 * 出生日期仅到月，故按整月差计算；若 now 早于出生，则按 0 处理。
 */
export function computeAge(birth: YearMonth, now: YearMonth): AgeResult {
  let total = monthsBetween(birth, now);
  if (total < 0) total = 0;
  const years = Math.floor(total / 12);
  const months = total % 12;
  const text = years >= 1 ? `${years} 岁 ${months} 个月` : `${months} 个月`;
  return { totalMonths: total, years, months, text };
}

/**
 * 是否「年龄不超过指定整月数」（闭区间，≤ months）。
 * 复用 computeAge 的整月差语义：出生晚于当前时按 0 个月处理（此时 0 <= months 仍成立）。
 */
export function isAgeAtMostMonths(birth: YearMonth, now: YearMonth, months: number): boolean {
  return computeAge(birth, now).totalMonths <= months;
}

/**
 * 生成展示用年龄文本；includeEstimated 为 true 且出生日期标记「推测」时追加「（推测）」。
 */
export function formatAge(birth: BirthDate, now: YearMonth, includeEstimated = false): string {
  const result = computeAge(birth, now);
  const suffix = includeEstimated && birth.estimated ? '（推测）' : '';
  return result.text + suffix;
}
