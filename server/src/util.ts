/**
 * 服务端通用工具：base64 / base64url 编解码、定长比较、ISO 日期、统一错误。
 * 只用 Web 标准（btoa / atob / TextEncoder / TextDecoder），Workers 与 Node 22 皆可用。
 */
import type { Context } from 'hono';

/** 统一业务错误：由 app.onError 转成 `{ error: { code, message } }`。 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** 抛出业务错误（便于在 handler 内 early-exit）。 */
export function fail(status: number, code: string, message: string): never {
  throw new ApiError(status, code, message);
}

/** 直接构造统一 JSON 错误响应。 */
export function jsonError(c: Context, status: number, code: string, message: string): Response {
  c.header('Cache-Control', 'no-store');
  return c.json({ error: { code, message } }, status as 400);
}

/** Uint8Array -> 标准 base64。 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

/** 标准 base64 -> Uint8Array。 */
export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

/** Uint8Array -> base64url（无填充）。 */
export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/** base64url -> Uint8Array。 */
export function base64UrlToBytes(input: string): Uint8Array {
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  return base64ToBytes(b64 + pad);
}

/** 字符串（UTF-8）-> base64url。 */
export function stringToBase64Url(s: string): string {
  return bytesToBase64Url(new TextEncoder().encode(s));
}

/** 定长比较，避免时序侧信道。 */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** 当前时间（毫秒）格式化为 UTC 的 YYYY-MM-DD。 */
export function isoDateFromMs(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 当前时间（毫秒）格式化为 ISO 时间戳字符串。 */
export function isoTimestampFromMs(ms: number): string {
  return new Date(ms).toISOString();
}
