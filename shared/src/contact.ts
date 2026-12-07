/**
 * 主人联系方式可见性（REQUIREMENTS.md §2.12）。
 * 三渠道分别设置公开开关；日常 / 走失两套场景分别设置。
 * 未走失用「日常」设置；走失用「走失」设置；取消走失回日常。
 */
import type { Contact } from './types';

export type ContactScenario = 'daily' | 'lost';
export type ContactChannelName = 'phone' | 'qq' | 'wechat';

export interface VisibleContact {
  channel: ContactChannelName;
  value: string;
}

const CHANNEL_ORDER: readonly ContactChannelName[] = ['phone', 'qq', 'wechat'];

/**
 * 按场景返回公开可见的联系方式：只返回"有值且该场景公开"的渠道。
 */
export function getVisibleContacts(
  contact: Contact | undefined,
  scenario: ContactScenario
): VisibleContact[] {
  if (!contact) return [];
  const out: VisibleContact[] = [];
  for (const channel of CHANNEL_ORDER) {
    const c = contact[channel];
    if (!c || !c.value) continue;
    const isPublic = scenario === 'daily' ? c.dailyPublic : c.lostPublic;
    if (isPublic) out.push({ channel, value: c.value });
  }
  return out;
}

/** 手机号基本格式校验（11 位，1 开头）。 */
export function isValidPhone(phone: string): boolean {
  return /^1\d{10}$/.test(phone);
}

/** QQ 号基本格式校验（5~12 位数字）。 */
export function isValidQQ(qq: string): boolean {
  return /^\d{5,12}$/.test(qq);
}
