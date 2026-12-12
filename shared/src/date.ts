/**
 * 纯日期工具（UTC、无时区副作用）。所有时间以显式参数传入，便于测试。
 * 支持跨月 / 跨年 / 闰年的自然月加减与天数差计算。
 */

/** 年 + 月（month 取 1-12）。 */
export interface YearMonth {
  year: number;
  month: number;
}

/** 民用日期（年/月/日）。 */
export interface CivilDate {
  year: number;
  month: number;
  day: number;
}

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 是否闰年。 */
export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** 某年某月的天数（month 取 1-12）。 */
export function daysInMonth(year: number, month: number): number {
  const table = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const days = table[month - 1];
  if (days === undefined) throw new Error(`Invalid month: ${month}`);
  return days;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

/** 校验 ISO 日期字符串（YYYY-MM-DD）是否为合法日历日。 */
export function isValidIsoDate(iso: string): boolean {
  const m = ISO_RE.exec(iso);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

/** 解析 ISO 日期字符串为 CivilDate（非法抛错）。 */
export function parseIsoDate(iso: string): CivilDate {
  const m = ISO_RE.exec(iso);
  if (!m) throw new Error(`Invalid ISO date: ${iso}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new Error(`Invalid ISO date: ${iso}`);
  }
  return { year, month, day };
}

/** 将 CivilDate 格式化为 ISO 字符串（YYYY-MM-DD）。 */
export function toIsoDate(d: CivilDate): string {
  return `${pad4(d.year)}-${pad2(d.month)}-${pad2(d.day)}`;
}

function toUtcMs(d: CivilDate): number {
  return Date.UTC(d.year, d.month - 1, d.day);
}

/** 加 / 减天数。 */
export function addDays(d: CivilDate, days: number): CivilDate {
  const dt = new Date(toUtcMs(d) + days * 86_400_000);
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
}

/**
 * 加 / 减自然月。若目标月天数不足，则取该月最后一天（如 1/31 + 1 月 = 2/28 或 2/29）。
 */
export function addMonths(d: CivilDate, months: number): CivilDate {
  const total = d.year * 12 + (d.month - 1) + months;
  const year = Math.floor(total / 12);
  const month = total - year * 12 + 1;
  const day = Math.min(d.day, daysInMonth(year, month));
  return { year, month, day };
}

/** a - b 的天数差（正数表示 a 晚于 b）。 */
export function diffInDays(a: CivilDate, b: CivilDate): number {
  return Math.round((toUtcMs(a) - toUtcMs(b)) / 86_400_000);
}

/** 两个"年+月"之间的整月数（to - from）。 */
export function monthsBetween(from: YearMonth, to: YearMonth): number {
  return (to.year - from.year) * 12 + (to.month - from.month);
}

/** 取 ISO 日期字符串对应的「年+月」（忽略日），供整月差推算复用。 */
export function isoToYearMonth(iso: string): YearMonth {
  const d = parseIsoDate(iso);
  return { year: d.year, month: d.month };
}

/** 取一组 ISO 日期中最晚的一个（忽略 undefined / 空）。 */
export function maxIsoDate(dates: (string | undefined)[]): string | undefined {
  let best: string | undefined;
  for (const d of dates) {
    if (!d) continue;
    if (best === undefined || d > best) best = d;
  }
  return best;
}
