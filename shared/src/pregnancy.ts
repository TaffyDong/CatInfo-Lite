/**
 * 母猫怀孕孕周纯函数（REQUIREMENTS 猫咪档案增强）。
 * 以怀孕日期为起点，按自然日差计算已孕天数与周数，供前后端共用。
 */
import { diffInDays, parseIsoDate } from './date';

export interface GestationResult {
  /** 已孕天数（负数按 0 处理）。 */
  days: number;
  /** 已孕整周数。 */
  weeks: number;
  /** 展示文本：如「孕 3 周 2 天」/「孕 3 周」/「孕 5 天」。 */
  text: string;
}

/**
 * 计算孕周。非法日期（pregnancyDate 或 nowIso）会抛错。
 * @param pregnancyDate 怀孕日期 YYYY-MM-DD
 * @param nowIso 当前日期 YYYY-MM-DD
 */
export function computeGestation(pregnancyDate: string, nowIso: string): GestationResult {
  const start = parseIsoDate(pregnancyDate);
  const now = parseIsoDate(nowIso);
  const diff = diffInDays(now, start);
  const days = diff < 0 ? 0 : diff;
  const weeks = Math.floor(days / 7);
  let text: string;
  if (weeks >= 1) {
    const remain = days % 7;
    text = remain === 0 ? `孕 ${weeks} 周` : `孕 ${weeks} 周 ${remain} 天`;
  } else {
    text = `孕 ${days} 天`;
  }
  return { days, weeks, text };
}
