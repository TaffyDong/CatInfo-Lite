/**
 * 宠物姓名颜色标识（REQUIREMENTS.md §2.7）。
 * 优先级：红(走失) > 金 > 绿 > 默认(黑)。
 * - 金：存在狂犬记录 且 距「内/外驱较晚的最近一次记录日期」未满 3 个自然月（**不套用两周过渡期**）。
 * - 绿：存在狂犬记录但不满足金色。
 * - 默认：以上都不满足。
 */
import { addMonths, diffInDays, maxIsoDate, parseIsoDate } from './date';

export type NameColor = 'red' | 'gold' | 'green' | 'default';

export interface NameColorInput {
  /** 是否走失（最高优先级）。 */
  isLost: boolean;
  /** 是否存在任一条狂犬疫苗记录（严格"有记录即可"，与三联进度无关，§2.11.2 注）。 */
  hasRabiesRecord: boolean;
  /** 内驱、外驱各自的最近一次记录日期（可含 undefined）。 */
  dewormingDates?: (string | undefined)[];
  /** 当前日期 YYYY-MM-DD。 */
  now: string;
}

/**
 * now 是否严格早于 from + months 个自然月（即"未满" months 个自然月）。
 */
export function isUnFullNaturalMonths(fromIso: string, nowIso: string, months: number): boolean {
  const boundary = addMonths(parseIsoDate(fromIso), months);
  return diffInDays(parseIsoDate(nowIso), boundary) < 0;
}

/** 取内/外驱中较晚的最近一次驱虫日期。 */
export function getLatestDewormingDate(dates: (string | undefined)[]): string | undefined {
  return maxIsoDate(dates);
}

/**
 * 计算姓名颜色（§2.7）。
 */
export function getNameColor(input: NameColorInput): NameColor {
  if (input.isLost) return 'red';
  if (!input.hasRabiesRecord) return 'default';
  const latest = getLatestDewormingDate(input.dewormingDates ?? []);
  if (latest !== undefined && isUnFullNaturalMonths(latest, input.now, 3)) {
    return 'gold';
  }
  return 'green';
}
