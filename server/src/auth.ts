/**
 * 密码哈希（可插拔算法，§5 E1）。
 * - bcrypt：bcryptjs（纯 JS，服务器部署）
 * - pbkdf2-sha256：WebCrypto `crypto.subtle.deriveBits`（serverless，低成本）
 * 哈希串自带算法前缀，验证时按前缀自动选择，因此两种算法可并存。
 */
import bcrypt from 'bcryptjs';
import { base64ToBytes, bytesToBase64, timingSafeEqual } from './util';

export type AuthAlgo = 'bcrypt' | 'pbkdf2-sha256';

/** PBKDF2-HMAC-SHA256 默认迭代次数（§5 E1，建议 100000）。 */
export const PBKDF2_DEFAULT_ITERATIONS = 100_000;
const PBKDF2_PREFIX = 'pbkdf2-sha256';
const PBKDF2_DKLEN = 32;
const BCRYPT_ROUNDS = 10;

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('WebCrypto (crypto.subtle) 不可用');
  return subtle;
}

async function pbkdf2Derive(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const subtle = getSubtle();
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password) as BufferSource,
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    keyMaterial,
    PBKDF2_DKLEN * 8
  );
  return new Uint8Array(bits);
}

/** 生成密码哈希串（带算法前缀）。 */
export async function hashPassword(password: string, algo: AuthAlgo = 'bcrypt'): Promise<string> {
  if (algo === 'pbkdf2-sha256') {
    const salt = new Uint8Array(16);
    globalThis.crypto.getRandomValues(salt);
    const hash = await pbkdf2Derive(password, salt, PBKDF2_DEFAULT_ITERATIONS);
    return `${PBKDF2_PREFIX}$${PBKDF2_DEFAULT_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(hash)}`;
  }
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

/** 读取哈希串前缀对应的算法。 */
export function detectAlgo(stored: string): AuthAlgo | null {
  if (stored.startsWith(`${PBKDF2_PREFIX}$`)) return 'pbkdf2-sha256';
  if (/^\$2[aby]\$/.test(stored)) return 'bcrypt';
  return null;
}

/** 校验密码（按哈希串前缀自动选择算法）。 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const algo = detectAlgo(stored);
  if (algo === 'pbkdf2-sha256') {
    const parts = stored.split('$');
    // 结构: pbkdf2-sha256 $ <iters> $ <saltB64> $ <hashB64>
    if (parts.length !== 4) return false;
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations <= 0) return false;
    let salt: Uint8Array;
    let expected: Uint8Array;
    try {
      salt = base64ToBytes(parts[2]);
      expected = base64ToBytes(parts[3]);
    } catch {
      return false;
    }
    const actual = await pbkdf2Derive(password, salt, iterations);
    return timingSafeEqual(actual, expected);
  }
  if (algo === 'bcrypt') {
    try {
      return await bcrypt.compare(password, stored);
    } catch {
      return false;
    }
  }
  return false;
}
