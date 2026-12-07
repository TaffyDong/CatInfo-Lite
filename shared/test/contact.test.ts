import { describe, it, expect } from 'vitest';
import { getVisibleContacts, isValidPhone, isValidQQ } from '../src/contact';
import type { Contact } from '../src/types';

const contact: Contact = {
  phone: { value: '13800138000', dailyPublic: true, lostPublic: false },
  qq: { value: '123456', dailyPublic: false, lostPublic: true },
  wechat: { value: 'wechat-link-string', dailyPublic: true, lostPublic: true }
};

describe('contact: getVisibleContacts（三渠道 + 两场景）', () => {
  it('未提供联系方式 → 空', () => {
    expect(getVisibleContacts(undefined, 'daily')).toEqual([]);
    expect(getVisibleContacts({}, 'daily')).toEqual([]);
  });

  it('日常场景按 dailyPublic 过滤，保持渠道顺序', () => {
    const visible = getVisibleContacts(contact, 'daily');
    expect(visible).toEqual([
      { channel: 'phone', value: '13800138000' },
      { channel: 'wechat', value: 'wechat-link-string' }
    ]);
  });

  it('走失场景按 lostPublic 过滤', () => {
    const visible = getVisibleContacts(contact, 'lost');
    expect(visible).toEqual([
      { channel: 'qq', value: '123456' },
      { channel: 'wechat', value: 'wechat-link-string' }
    ]);
  });

  it('值为空或未配置的渠道被跳过', () => {
    const c: Contact = {
      phone: { value: '', dailyPublic: true, lostPublic: true },
      qq: { dailyPublic: true, lostPublic: true }
    };
    expect(getVisibleContacts(c, 'daily')).toEqual([]);
  });
});

describe('contact: 格式校验', () => {
  it('手机号 11 位且 1 开头', () => {
    expect(isValidPhone('13800138000')).toBe(true);
    expect(isValidPhone('1380013800')).toBe(false); // 10 位
    expect(isValidPhone('23800138000')).toBe(false); // 非 1 开头
    expect(isValidPhone('138001380001')).toBe(false); // 12 位
  });

  it('QQ 号 5~12 位数字', () => {
    expect(isValidQQ('12345')).toBe(true);
    expect(isValidQQ('123456789012')).toBe(true);
    expect(isValidQQ('1234')).toBe(false);
    expect(isValidQQ('1234567890123')).toBe(false); // 13 位
    expect(isValidQQ('abcde')).toBe(false);
  });
});
