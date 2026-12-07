import { describe, it, expect } from 'vitest';
import {
  getNameColor,
  getLatestDewormingDate,
  isUnFullNaturalMonths
} from '../src/nameColor';

describe('nameColor: 优先级 红 > 金 > 绿 > 默认', () => {
  it('走失 → 红（最高优先级，即使无狂犬记录）', () => {
    expect(
      getNameColor({ isLost: true, hasRabiesRecord: false, dewormingDates: [], now: '2024-07-01' })
    ).toBe('red');
    expect(
      getNameColor({ isLost: true, hasRabiesRecord: true, dewormingDates: ['2024-06-30'], now: '2024-07-01' })
    ).toBe('red');
  });

  it('无狂犬记录 → 默认黑', () => {
    expect(
      getNameColor({ isLost: false, hasRabiesRecord: false, dewormingDates: ['2024-06-30'], now: '2024-07-01' })
    ).toBe('default');
  });

  it('有狂犬记录且近 3 个月内有驱虫 → 金', () => {
    expect(
      getNameColor({ isLost: false, hasRabiesRecord: true, dewormingDates: ['2024-06-01'], now: '2024-07-01' })
    ).toBe('gold');
  });

  it('有狂犬记录但无驱虫 → 绿', () => {
    expect(
      getNameColor({ isLost: false, hasRabiesRecord: true, dewormingDates: [], now: '2024-07-01' })
    ).toBe('green');
    expect(
      getNameColor({ isLost: false, hasRabiesRecord: true, now: '2024-07-01' })
    ).toBe('green');
  });

  it('驱虫超过 3 个月 → 绿', () => {
    expect(
      getNameColor({ isLost: false, hasRabiesRecord: true, dewormingDates: ['2024-01-01'], now: '2024-07-01' })
    ).toBe('green');
  });

  it('边界：恰好满 3 个自然月 → 未满不成立，非金（绿）', () => {
    // 2024-01-15 + 3 月 = 2024-04-15，now 恰好等于边界 → 严格小于不成立
    expect(
      getNameColor({ isLost: false, hasRabiesRecord: true, dewormingDates: ['2024-01-15'], now: '2024-04-15' })
    ).toBe('green');
    // 差一天（2024-04-14）→ 金
    expect(
      getNameColor({ isLost: false, hasRabiesRecord: true, dewormingDates: ['2024-01-15'], now: '2024-04-14' })
    ).toBe('gold');
  });

  it('取内/外驱中较晚的最近日期为基准', () => {
    expect(
      getNameColor({
        isLost: false,
        hasRabiesRecord: true,
        dewormingDates: ['2024-01-01', '2024-06-01'],
        now: '2024-07-01'
      })
    ).toBe('gold');
    expect(getLatestDewormingDate(['2024-01-01', undefined, '2024-06-01'])).toBe('2024-06-01');
  });

  it('金色判定不套用两周过渡期（只看是否未满 3 个自然月）', () => {
    // 驱虫日期距今 2 个月 20 天，仍在 3 个月内 → 金
    expect(
      getNameColor({ isLost: false, hasRabiesRecord: true, dewormingDates: ['2024-04-11'], now: '2024-07-01' })
    ).toBe('gold');
  });
});

describe('nameColor: isUnFullNaturalMonths', () => {
  it('严格早于到期边界返回 true', () => {
    expect(isUnFullNaturalMonths('2024-01-31', '2024-04-29', 3)).toBe(true);
    // 2024-01-31 + 3 月夹取为 2024-04-30，now 等于边界 → false
    expect(isUnFullNaturalMonths('2024-01-31', '2024-04-30', 3)).toBe(false);
  });
});
