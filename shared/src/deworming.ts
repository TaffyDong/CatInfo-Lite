/**
 * 驱虫状态色块与判定（REQUIREMENTS.md §2.10 / §2.10.1）。
 * 每种驱虫只保留并显示最近一条；内驱勾「内外同驱」时同时计入外驱。
 * 过期判定适用两周过渡期（见 validity.isInEffect）。
 */
import { isInEffect } from './validity';
import { isAgeAtMostMonths } from './age';
import { isoToYearMonth } from './date';
import type { BirthDate, DewormingRecord, Species } from './types';

export type DewormingColor = 'green' | 'yellow' | 'white' | 'red';

export interface DewormingStatus {
  color: DewormingColor;
  text: string;
  internalInEffect: boolean;
  externalInEffect: boolean;
}

/** 驱虫状态色块可选的宠物上下文，用于「未达年龄」绿色豁免判定。不传则不启用豁免。 */
export interface DewormingPetContext {
  species: Species;
  birth: BirthDate;
}

/** 猫的驱虫药耐受最小月龄（≤ 3 个月才豁免）。 */
const DEWORMING_MIN_AGE_MONTHS = 3;

/** 取最近一条内驱记录。 */
export function getLatestInternalRecord(records: readonly DewormingRecord[]): DewormingRecord | undefined {
  return latestByDate(records.filter((r) => r.kind === 'internal'));
}

/**
 * 取最近一条"外驱"记录：外驱记录 + 勾选「内外同驱」的内驱记录，按日期取最新。
 */
export function getLatestExternalRecord(records: readonly DewormingRecord[]): DewormingRecord | undefined {
  return latestByDate(
    records.filter((r) => r.kind === 'external' || (r.kind === 'internal' && r.combo))
  );
}

function latestByDate(records: readonly DewormingRecord[]): DewormingRecord | undefined {
  let best: DewormingRecord | undefined;
  for (const r of records) {
    if (best === undefined || r.date > best.date) best = r;
  }
  return best;
}

function recordInEffect(record: DewormingRecord | undefined, now: string): boolean {
  return record ? isInEffect(record.date, record.validity, now) : false;
}

/**
 * 驱虫状态色块（§2.10.1）：
 * - 双有效 → 绿「内外驱均在有效期」
 * - 仅内有效 → 黄「内驱在有效期」
 * - 仅外有效 → 黄「外驱在有效期」
 * - 都无效但至少有一条记录 → 白「驱虫信息过期」
 * - 完全无任何驱虫信息 → 红「无驱虫信息」
 * 未达年龄豁免：猫且完全无驱虫记录且年龄 ≤ 3 个月 → 绿「未达到驱虫药耐受年龄」。
 */
export function computeDewormingStatus(
  records: readonly DewormingRecord[],
  now: string,
  petContext?: DewormingPetContext
): DewormingStatus {
  const internal = getLatestInternalRecord(records);
  const external = getLatestExternalRecord(records);
  const internalInEffect = recordInEffect(internal, now);
  const externalInEffect = recordInEffect(external, now);

  if (!internal && !external) {
    if (
      petContext !== undefined &&
      records.length === 0 &&
      petContext.species === 'cat' &&
      isAgeAtMostMonths(petContext.birth, isoToYearMonth(now), DEWORMING_MIN_AGE_MONTHS)
    ) {
      return { color: 'green', text: '未达到驱虫药耐受年龄', internalInEffect, externalInEffect };
    }
    return { color: 'red', text: '无驱虫信息', internalInEffect, externalInEffect };
  }
  if (internalInEffect && externalInEffect) {
    return { color: 'green', text: '内外驱均在有效期', internalInEffect, externalInEffect };
  }
  if (internalInEffect) {
    return { color: 'yellow', text: '内驱在有效期', internalInEffect, externalInEffect };
  }
  if (externalInEffect) {
    return { color: 'yellow', text: '外驱在有效期', internalInEffect, externalInEffect };
  }
  return { color: 'white', text: '驱虫信息过期', internalInEffect, externalInEffect };
}
