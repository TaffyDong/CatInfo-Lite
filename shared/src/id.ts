/**
 * 宠物 id 规则（REQUIREMENTS.md §2.5）。
 * - 3 位纯数字；不足补前导 0；`000` 为保留 id（不分配、随机时跳过）；
 * - 新建时校验有效性（合法 3 位纯数字）与是否重复；
 * - 访客输入接受 1~3 位数字并左补 0 到 3 位。
 */

/** 保留 id。 */
export const RESERVED_ID = '000';

const THREE_DIGIT = /^\d{3}$/;
const DIGITS = /^\d+$/;
const VISITOR_INPUT = /^\d{1,3}$/;

/** 是否为合法 3 位纯数字格式（不判断是否保留）。 */
export function isValidIdFormat(id: string): boolean {
  return THREE_DIGIT.test(id);
}

/** 是否为保留 id（000）。 */
export function isReservedId(id: string): boolean {
  return id === RESERVED_ID;
}

export interface NormalizeResult {
  ok: boolean;
  normalized?: string;
  reason?: 'empty' | 'non-digit' | 'too-long';
}

/**
 * 规范化"新建宠物"时手填的 id：接受 1~3 位数字并左补 0；
 * 含非数字 / 超过 3 位 / 空串则视为无效（空串由调用方决定是否随机生成）。
 */
export function normalizeNewIdInput(input: string): NormalizeResult {
  const trimmed = input.trim();
  if (trimmed === '') return { ok: false, reason: 'empty' };
  if (!DIGITS.test(trimmed)) return { ok: false, reason: 'non-digit' };
  if (trimmed.length > 3) return { ok: false, reason: 'too-long' };
  return { ok: true, normalized: trimmed.padStart(3, '0') };
}

export type NewIdError = 'empty' | 'non-digit' | 'too-long' | 'reserved' | 'duplicate';

export interface NewIdValidation {
  valid: boolean;
  normalized?: string;
  reason?: NewIdError;
}

/**
 * 新建宠物时校验手填 id：格式有效 && 非保留 && 不重复。
 */
export function validateNewId(input: string, existingIds: readonly string[]): NewIdValidation {
  const norm = normalizeNewIdInput(input);
  if (!norm.ok) return { valid: false, reason: norm.reason };
  const id = norm.normalized as string;
  if (isReservedId(id)) return { valid: false, reason: 'reserved' };
  if (existingIds.includes(id)) return { valid: false, reason: 'duplicate' };
  return { valid: true, normalized: id };
}

/**
 * 访客输入 id：接受 1~3 位数字，左补 0 到 3 位；非法返回 null。
 */
export function normalizeVisitorId(input: string): string | null {
  const trimmed = input.trim();
  if (!VISITOR_INPUT.test(trimmed)) return null;
  return trimmed.padStart(3, '0');
}

/**
 * 随机生成一个可用 id：范围 001~999，跳过 000 与已存在 id。
 * rng 注入以便测试（默认 Math.random）。
 */
export function generateRandomId(existingIds: readonly string[], rng: () => number = Math.random): string {
  for (let i = 0; i < 10000; i += 1) {
    const n = Math.floor(rng() * 1000); // 0..999
    const id = String(n).padStart(3, '0');
    if (isReservedId(id)) continue;
    if (existingIds.includes(id)) continue;
    return id;
  }
  // 兜底：顺序扫描（理论上到不了这里）
  for (let n = 1; n <= 999; n += 1) {
    const id = String(n).padStart(3, '0');
    if (!existingIds.includes(id)) return id;
  }
  throw new Error('没有可分配的 id');
}
