/**
 * 疫苗状态色块与猫三联接种进度（REQUIREMENTS.md §2.11 / §2.11.1 / §2.11.2）。
 * - 色块只反映狂犬状态；猫三联仅以"有效期"参与合并文案。
 * - 三联进度按累计已接种针数判定，不因"仅保留最近 4 条"的展示裁剪而回退；
 *   「三联接种完成日期」在达成时固化。
 */
import { addMonths, diffInDays, isoToYearMonth, parseIsoDate } from './date';
import { isInEffect } from './validity';
import { isAgeAtMostMonths } from './age';
import type { BirthDate, CatTripleInfo, Species, TripleVersion, VaccinationRecord } from './types';

export type TripleStatus = 'not_started' | 'in_progress' | 'completed';

export interface TripleProgress {
  status: TripleStatus;
  text: string;
}

const TRIPLE_TEXT: Record<TripleStatus, string> = {
  not_started: '未开始',
  in_progress: '三联疫苗接种中',
  completed: '三联疫苗接种完成'
};

/**
 * 猫三联接种进度（§2.11.1）：按累计已接种针数 cumulativeDoses 与版本针数比较。
 * 不因展示裁剪（最近 4 条）而回退。
 */
export function computeTripleProgress(triple?: CatTripleInfo): TripleProgress {
  if (!triple || triple.cumulativeDoses <= 0) {
    return { status: 'not_started', text: TRIPLE_TEXT.not_started };
  }
  const status: TripleStatus =
    triple.cumulativeDoses >= triple.version ? 'completed' : 'in_progress';
  return { status, text: TRIPLE_TEXT[status] };
}

/**
 * 计算「三联接种完成日期」：累计针数达到版本针数那一针的接种日期（升序第 version 条）。
 * 针数不足时返回 undefined。用于数据写入时固化 completionDate。
 */
export function deriveTripleCompletionDate(
  version: TripleVersion,
  doseDates: readonly string[]
): string | undefined {
  if (doseDates.length < version) return undefined;
  const sorted = [...doseDates].sort();
  return sorted[version - 1];
}

/** 取最近一条记录（按日期）。 */
export function latestVaccinationRecord(
  records: readonly VaccinationRecord[]
): VaccinationRecord | undefined {
  let best: VaccinationRecord | undefined;
  for (const r of records) {
    if (best === undefined || r.date > best.date) best = r;
  }
  return best;
}

/** 猫三联最近一条记录是否在有效期内（用于合并文案）。 */
function isTripleInEffect(triple: CatTripleInfo | undefined, now: string): boolean {
  if (!triple) return false;
  const latest = latestVaccinationRecord(triple.records);
  return latest ? isInEffect(latest.date, latest.validity, now) : false;
}

/** now 是否在 from + months 自然月内（含端点）。用于"完成后 6 个自然月内"。 */
export function isWithinNaturalMonthsInclusive(
  fromIso: string,
  nowIso: string,
  months: number
): boolean {
  const boundary = addMonths(parseIsoDate(fromIso), months);
  return diffInDays(parseIsoDate(nowIso), boundary) <= 0;
}

export type VaccinationColor = 'green' | 'yellow' | 'red';

export interface VaccinationStatus {
  color: VaccinationColor;
  text: string;
}

export interface VaccinationStatusInput {
  rabies: readonly VaccinationRecord[];
  triple?: CatTripleInfo;
  now: string;
  /** 物种（可选）；与 birth 同时提供时启用「未达免疫年龄」绿色豁免。 */
  species?: Species;
  /** 出生日期（可选）；与 species 同时提供时启用「未达免疫年龄」绿色豁免。 */
  birth?: BirthDate;
}

/** 猫的免疫接种最小月龄（≤ 6 个月才豁免）。 */
const VACCINATION_MIN_AGE_MONTHS = 6;

/**
 * 疫苗状态色块（§2.11.2）：只反映狂犬状态。
 * 判定优先级：
 * ① 有狂犬记录 → 按最近一条判 绿(有效)/黄(过期)；狂犬有效且猫三联也在有效期 → 文案合并。
 * ② 无狂犬记录 → 「三联接种中」或「三联完成且完成后 6 个自然月内」→ 绿 +「正在按顺序接受免疫」；否则红。
 * 未达免疫年龄豁免：猫且完全无疫苗记录（狂犬为空，且三联不存在或 records 为空且 cumulativeDoses 为 0）且年龄 ≤ 6 个月 → 绿「未达到免疫接种年龄」。
 */
export function computeVaccinationStatus(input: VaccinationStatusInput): VaccinationStatus {
  const latestRabies = latestVaccinationRecord(input.rabies);
  if (latestRabies) {
    if (isInEffect(latestRabies.date, latestRabies.validity, input.now)) {
      const tripleInEffect = isTripleInEffect(input.triple, input.now);
      return {
        color: 'green',
        text: tripleInEffect ? '狂犬及猫三联均在有效期内' : '狂犬在有效期内'
      };
    }
    return { color: 'yellow', text: '狂犬疫苗已过期' };
  }

  const progress = computeTripleProgress(input.triple);
  if (progress.status === 'in_progress') {
    return { color: 'green', text: '正在按顺序接受免疫' };
  }
  if (
    progress.status === 'completed' &&
    input.triple?.completionDate !== undefined &&
    isWithinNaturalMonthsInclusive(input.triple.completionDate, input.now, 6)
  ) {
    return { color: 'green', text: '正在按顺序接受免疫' };
  }
  // 「完全无疫苗记录」需显式满足：狂犬为空，且三联不存在 / records 为空 且 cumulativeDoses 为 0。
  // 不能仅凭 progress.status === 'not_started'（它只等价于三联不存在或 cumulativeDoses <= 0，未覆盖 records 非空的不一致数据）。
  const tripleRecordsEmpty = (input.triple?.records.length ?? 0) === 0;
  const tripleDosesZero = (input.triple?.cumulativeDoses ?? 0) === 0;
  if (
    input.rabies.length === 0 &&
    tripleRecordsEmpty &&
    tripleDosesZero &&
    input.species === 'cat' &&
    input.birth !== undefined &&
    isAgeAtMostMonths(input.birth, isoToYearMonth(input.now), VACCINATION_MIN_AGE_MONTHS)
  ) {
    return { color: 'green', text: '未达到免疫接种年龄' };
  }
  return { color: 'red', text: '无狂犬疫苗接种信息' };
}
