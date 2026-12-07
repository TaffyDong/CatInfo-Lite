import { describe, it, expect } from 'vitest';
import {
  RESERVED_ID,
  generateRandomId,
  isReservedId,
  isValidIdFormat,
  normalizeNewIdInput,
  normalizeVisitorId,
  validateNewId
} from '../src/id';

function sequenceRng(values: number[]): () => number {
  let i = 0;
  return () => {
    const v = values[i];
    i += 1;
    return v === undefined ? 0 : v;
  };
}

describe('id: 格式与保留 id', () => {
  it('isValidIdFormat 只接受 3 位纯数字', () => {
    expect(isValidIdFormat('001')).toBe(true);
    expect(isValidIdFormat('000')).toBe(true);
    expect(isValidIdFormat('12')).toBe(false);
    expect(isValidIdFormat('0000')).toBe(false);
    expect(isValidIdFormat('12a')).toBe(false);
  });

  it('000 为保留 id', () => {
    expect(RESERVED_ID).toBe('000');
    expect(isReservedId('000')).toBe(true);
    expect(isReservedId('001')).toBe(false);
  });
});

describe('id: normalizeNewIdInput', () => {
  it('不足 3 位左补 0，并去除首尾空白', () => {
    expect(normalizeNewIdInput('1')).toEqual({ ok: true, normalized: '001' });
    expect(normalizeNewIdInput('12')).toEqual({ ok: true, normalized: '012' });
    expect(normalizeNewIdInput('123')).toEqual({ ok: true, normalized: '123' });
    expect(normalizeNewIdInput(' 5 ')).toEqual({ ok: true, normalized: '005' });
  });

  it('空串 / 非数字 / 超长判为无效', () => {
    expect(normalizeNewIdInput('')).toEqual({ ok: false, reason: 'empty' });
    expect(normalizeNewIdInput('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(normalizeNewIdInput('1a')).toEqual({ ok: false, reason: 'non-digit' });
    expect(normalizeNewIdInput('1234')).toEqual({ ok: false, reason: 'too-long' });
  });
});

describe('id: validateNewId', () => {
  it('合法且不重复', () => {
    expect(validateNewId('5', [])).toEqual({ valid: true, normalized: '005' });
    expect(validateNewId('123', ['001', '002'])).toEqual({ valid: true, normalized: '123' });
  });

  it('保留 id 拒绝', () => {
    expect(validateNewId('000', [])).toEqual({ valid: false, reason: 'reserved' });
    expect(validateNewId('0', [])).toEqual({ valid: false, reason: 'reserved' }); // 补零后为 000
  });

  it('重复 id 拒绝', () => {
    expect(validateNewId('7', ['007'])).toEqual({ valid: false, reason: 'duplicate' });
    expect(validateNewId('123', ['123'])).toEqual({ valid: false, reason: 'duplicate' });
  });

  it('无效输入返回对应原因', () => {
    expect(validateNewId('', [])).toEqual({ valid: false, reason: 'empty' });
    expect(validateNewId('1a', [])).toEqual({ valid: false, reason: 'non-digit' });
    expect(validateNewId('1234', [])).toEqual({ valid: false, reason: 'too-long' });
  });
});

describe('id: normalizeVisitorId', () => {
  it('接受 1~3 位并左补 0', () => {
    expect(normalizeVisitorId('1')).toBe('001');
    expect(normalizeVisitorId('12')).toBe('012');
    expect(normalizeVisitorId('123')).toBe('123');
    expect(normalizeVisitorId(' 7 ')).toBe('007');
  });

  it('非法输入返回 null', () => {
    expect(normalizeVisitorId('1234')).toBeNull();
    expect(normalizeVisitorId('abc')).toBeNull();
    expect(normalizeVisitorId('')).toBeNull();
    expect(normalizeVisitorId('1.5')).toBeNull();
  });
});

describe('id: generateRandomId', () => {
  it('跳过保留 id 000', () => {
    const id = generateRandomId([], sequenceRng([0, 0.5]));
    expect(id).toBe('500'); // 第一次 000 被跳过，第二次 500
  });

  it('跳过已存在的 id', () => {
    const id = generateRandomId(['001', '002'], sequenceRng([0.001, 0.002, 0.5]));
    expect(id).toBe('500');
  });

  it('随机一直命中 000 时兜底顺序扫描返回 001', () => {
    const id = generateRandomId([], () => 0);
    expect(id).toBe('001');
  });
});
