/**
 * 无状态会话令牌（§2.2）。
 * 令牌 = base64url(payload) + "." + base64url(HMAC-SHA256(payload, secret))。
 * 签名密钥由配置里的密码哈希派生 → 换密码即失效所有旧令牌。
 * 全程使用 WebCrypto HMAC，Workers 与 Node 22 皆可用。
 */
import { base64UrlToBytes, bytesToBase64Url, timingSafeEqual } from './util';

const encoder = new TextEncoder();
const SESSION_SALT = 'catinfo-session';

/** 默认会话有效期：12 小时。 */
export const DEFAULT_SESSION_TTL_SECONDS = 12 * 60 * 60;

export interface SessionPayload {
  /** 签发时间（秒）。 */
  iat: number;
  /** 过期时间（秒）。 */
  exp: number;
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('WebCrypto (crypto.subtle) 不可用');
  return subtle;
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const subtle = getSubtle();
  const key = await subtle.importKey('raw', keyBytes as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign'
  ]);
  return new Uint8Array(await subtle.sign('HMAC', key, data as BufferSource));
}

/** 由密码哈希派生会话签名密钥：HMAC(passwordHash, "catinfo-session")。 */
async function deriveSecretKey(passwordHash: string): Promise<Uint8Array> {
  return hmacSha256(
    encoder.encode(passwordHash) as unknown as Uint8Array,
    encoder.encode(SESSION_SALT) as unknown as Uint8Array
  );
}

/** 签发令牌。nowMs 为当前毫秒时间戳，ttlSeconds 为有效期。 */
export async function signToken(
  passwordHash: string,
  nowMs: number,
  ttlSeconds: number = DEFAULT_SESSION_TTL_SECONDS
): Promise<string> {
  const nowSec = Math.floor(nowMs / 1000);
  const payload: SessionPayload = { iat: nowSec, exp: nowSec + ttlSeconds };
  const payloadB64 = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const secret = await deriveSecretKey(passwordHash);
  const sig = await hmacSha256(secret, encoder.encode(payloadB64));
  return `${payloadB64}.${bytesToBase64Url(sig)}`;
}

/** 校验令牌：验签 + 过期检查。成功返回 payload，失败返回 null。 */
export async function verifyToken(
  token: string,
  passwordHash: string,
  nowMs: number
): Promise<SessionPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [payloadB64, sigB64] = parts;
  const secret = await deriveSecretKey(passwordHash);
  const expected = await hmacSha256(secret, encoder.encode(payloadB64));
  const actual = base64UrlToBytes(sigB64);
  if (!timingSafeEqual(expected, actual)) return null;

  let payload: SessionPayload;
  try {
    payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadB64))) as SessionPayload;
  } catch {
    return null;
  }
  if (typeof payload?.iat !== 'number' || typeof payload?.exp !== 'number') return null;
  const nowSec = Math.floor(nowMs / 1000);
  if (payload.exp <= nowSec) return null;
  return payload;
}
