import { describe, it, expect } from 'vitest';
import {
  computeTripleProgress,
  computeVaccinationStatus,
  deriveTripleCompletionDate,
  isWithinNaturalMonthsInclusive,
  latestVaccinationRecord
} from '../src/vaccination';
import type { CatTripleInfo, VaccinationRecord } from '../src/types';

const drug = { name: '疫苗A', manufacturer: '厂A', drugCode: 'V001', batchNo: 'VB01' };
const validV = { value: 1, unit: 'year' as const };
const expiredV = { value: 1, unit: 'month' as const };
const NOW = '2024-07-01';

function vrec(date: string, validity: { value: number; unit: 'day' | 'month' | 'year' }): VaccinationRecord {
  return { date, drug, validity };
}

function triple(
  version: 1 | 2 | 3,
  cumulativeDoses: number,
  records: VaccinationRecord[] = [],
  completionDate?: string
): CatTripleInfo {
  return { version, cumulativeDoses, records, completionDate };
}

describe('vaccination: computeTripleProgress 针次版本', () => {
  it('无信息 / 0 针 → 未开始', () => {
    expect(computeTripleProgress(undefined).status).toBe('not_started');
    expect(computeTripleProgress(triple(2, 0)).text).toBe('未开始');
  });

  it('一针版本：≥1 即完成', () => {
    expect(computeTripleProgress(triple(1, 0)).status).toBe('not_started');
    expect(computeTripleProgress(triple(1, 1))).toMatchObject({ status: 'completed', text: '三联疫苗接种完成' });
  });

  it('两针版本：1 针接种中、≥2 完成', () => {
    expect(computeTripleProgress(triple(2, 1))).toMatchObject({ status: 'in_progress', text: '三联疫苗接种中' });
    expect(computeTripleProgress(triple(2, 2)).status).toBe('completed');
    expect(computeTripleProgress(triple(2, 3)).status).toBe('completed');
  });

  it('三针版本：1~2 接种中、≥3 完成', () => {
    expect(computeTripleProgress(triple(3, 1)).status).toBe('in_progress');
    expect(computeTripleProgress(triple(3, 2)).status).toBe('in_progress');
    expect(computeTripleProgress(triple(3, 3)).status).toBe('completed');
    expect(computeTripleProgress(triple(3, 4)).status).toBe('completed');
  });

  it('进度不因「仅保留最近 4 条」的展示裁剪而回退', () => {
    // 累计 5 针，但展示只保留最近 4 条 → 仍判为完成
    const records = [vrec('2024-06-01', validV), vrec('2024-05-01', validV), vrec('2024-04-01', validV), vrec('2024-03-01', validV)];
    const t = triple(3, 5, records, '2024-02-01');
    expect(records.length).toBe(4);
    const p = computeTripleProgress(t);
    expect(p.status).toBe('completed');
    expect(t.completionDate).toBe('2024-02-01'); // 完成日期固化，不随裁剪变化
  });
});

describe('vaccination: deriveTripleCompletionDate', () => {
  it('取升序第 version 条作为完成日期', () => {
    expect(deriveTripleCompletionDate(3, ['2024-03-01', '2024-01-01', '2024-02-01'])).toBe('2024-03-01');
    expect(deriveTripleCompletionDate(2, ['2024-03-01', '2024-01-01'])).toBe('2024-03-01');
    expect(deriveTripleCompletionDate(1, ['2024-01-01'])).toBe('2024-01-01');
  });

  it('针数不足返回 undefined', () => {
    expect(deriveTripleCompletionDate(2, ['2024-01-01'])).toBeUndefined();
    expect(deriveTripleCompletionDate(3, [])).toBeUndefined();
  });
});

describe('vaccination: latestVaccinationRecord', () => {
  it('取最近一条', () => {
    expect(latestVaccinationRecord([])).toBeUndefined();
    const latest = latestVaccinationRecord([
      vrec('2024-01-01', validV),
      vrec('2024-06-01', validV),
      vrec('2024-03-01', validV)
    ]);
    expect(latest?.date).toBe('2024-06-01');
  });
});

describe('vaccination: isWithinNaturalMonthsInclusive（6 个月含端点）', () => {
  it('恰好 6 个月算在内，超过则否', () => {
    expect(isWithinNaturalMonthsInclusive('2024-01-10', '2024-07-10', 6)).toBe(true); // 恰好
    expect(isWithinNaturalMonthsInclusive('2024-01-10', '2024-07-11', 6)).toBe(false);
  });
});

describe('vaccination: computeVaccinationStatus 色块（只反映狂犬）', () => {
  it('狂犬有效（无三联）→ 绿「狂犬在有效期内」', () => {
    const s = computeVaccinationStatus({ rabies: [vrec('2024-06-01', validV)], now: NOW });
    expect(s).toMatchObject({ color: 'green', text: '狂犬在有效期内' });
  });

  it('狂犬有效且猫三联也在有效期 → 合并文案', () => {
    const t = triple(2, 2, [vrec('2024-06-01', validV)], '2024-06-01');
    const s = computeVaccinationStatus({ rabies: [vrec('2024-06-01', validV)], triple: t, now: NOW });
    expect(s.text).toBe('狂犬及猫三联均在有效期内');
  });

  it('狂犬有效但三联无记录 / 已过期 → 只显示狂犬文案', () => {
    const noRecords = triple(2, 2, [], '2024-01-01');
    expect(computeVaccinationStatus({ rabies: [vrec('2024-06-01', validV)], triple: noRecords, now: NOW }).text).toBe(
      '狂犬在有效期内'
    );
    const expiredTriple = triple(2, 2, [vrec('2020-01-01', expiredV)], '2020-01-01');
    expect(
      computeVaccinationStatus({ rabies: [vrec('2024-06-01', validV)], triple: expiredTriple, now: NOW }).text
    ).toBe('狂犬在有效期内');
  });

  it('狂犬有记录但过期 → 黄', () => {
    const s = computeVaccinationStatus({ rabies: [vrec('2020-01-01', expiredV)], now: NOW });
    expect(s).toMatchObject({ color: 'yellow', text: '狂犬疫苗已过期' });
  });

  it('无狂犬 + 三联接种中 → 绿 +「正在按顺序接受免疫」', () => {
    const s = computeVaccinationStatus({ rabies: [], triple: triple(3, 1, [vrec('2024-06-01', validV)]), now: NOW });
    expect(s).toMatchObject({ color: 'green', text: '正在按顺序接受免疫' });
  });

  it('无狂犬 + 三联完成且恰好 6 个月内 → 绿豁免', () => {
    const t = triple(2, 2, [vrec('2024-01-10', validV)], '2024-01-10');
    const s = computeVaccinationStatus({ rabies: [], triple: t, now: '2024-07-10' });
    expect(s).toMatchObject({ color: 'green', text: '正在按顺序接受免疫' });
  });

  it('无狂犬 + 三联完成但超过 6 个月 → 红', () => {
    const t = triple(2, 2, [vrec('2024-01-10', validV)], '2024-01-10');
    const s = computeVaccinationStatus({ rabies: [], triple: t, now: '2024-07-11' });
    expect(s).toMatchObject({ color: 'red', text: '无狂犬疫苗接种信息' });
  });

  it('无狂犬 + 三联完成但无完成日期 → 红', () => {
    const s = computeVaccinationStatus({ rabies: [], triple: triple(2, 2), now: NOW });
    expect(s.color).toBe('red');
  });

  it('无狂犬 + 三联未开始 / 无三联 → 红', () => {
    expect(computeVaccinationStatus({ rabies: [], triple: triple(2, 0), now: NOW }).color).toBe('red');
    expect(computeVaccinationStatus({ rabies: [], now: NOW }).color).toBe('red');
  });
});

describe('vaccination: 猫未达免疫年龄绿色豁免', () => {
  const cat5 = { species: 'cat' as const, birth: { year: 2024, month: 2 }, now: NOW };
  const cat6 = { species: 'cat' as const, birth: { year: 2024, month: 1 }, now: NOW };

  it('猫 + 5 月龄 + 完全无疫苗记录 → 绿「未达到免疫接种年龄」', () => {
    const s = computeVaccinationStatus({ rabies: [], ...cat5 });
    expect(s).toMatchObject({ color: 'green', text: '未达到免疫接种年龄' });
  });

  it('猫 + 6 月龄 + 完全无疫苗记录 → 绿「未达到免疫接种年龄」（恰好 6 个月豁免）', () => {
    const s = computeVaccinationStatus({ rabies: [], ...cat6 });
    expect(s).toMatchObject({ color: 'green', text: '未达到免疫接种年龄' });
  });

  it('猫 + 7 月龄 + 完全无疫苗记录 → 红「无狂犬疫苗接种信息」（超过 6 个月不豁免）', () => {
    const s = computeVaccinationStatus({
      rabies: [],
      species: 'cat',
      birth: { year: 2023, month: 12 },
      now: NOW
    });
    expect(s).toMatchObject({ color: 'red', text: '无狂犬疫苗接种信息' });
  });

  it('猫 + 5 月龄 + 一条狂犬记录已过期 → 黄「狂犬疫苗已过期」（有记录不豁免）', () => {
    const s = computeVaccinationStatus({ rabies: [vrec('2020-01-01', expiredV)], ...cat5 });
    expect(s).toMatchObject({ color: 'yellow', text: '狂犬疫苗已过期' });
  });

  it('猫 + 5 月龄 + 三联接种中、无狂犬记录 → 绿「正在按顺序接受免疫」（文案不变）', () => {
    const s = computeVaccinationStatus({
      rabies: [],
      triple: triple(3, 1, [vrec('2024-06-01', validV)]),
      ...cat5
    });
    expect(s).toMatchObject({ color: 'green', text: '正在按顺序接受免疫' });
  });

  it('猫 + 5 月龄 + 三联已完成且完成后 6 个月内 → 绿「正在按顺序接受免疫」', () => {
    const s = computeVaccinationStatus({
      rabies: [],
      triple: triple(2, 2, [vrec('2024-05-01', validV)], '2024-05-01'),
      ...cat5
    });
    expect(s).toMatchObject({ color: 'green', text: '正在按顺序接受免疫' });
  });

  it('猫 + 5 月龄 + 三联已完成但超过 6 个月 → 红「无狂犬疫苗接种信息」（不豁免）', () => {
    const s = computeVaccinationStatus({
      rabies: [],
      triple: triple(2, 2, [vrec('2023-01-01', validV)], '2023-01-01'),
      ...cat5
    });
    expect(s).toMatchObject({ color: 'red', text: '无狂犬疫苗接种信息' });
  });

  it('狗 + 5 月龄 + 完全无疫苗记录 → 红「无狂犬疫苗接种信息」（狗不豁免）', () => {
    const s = computeVaccinationStatus({
      rabies: [],
      species: 'dog',
      birth: { year: 2024, month: 2 },
      now: NOW
    });
    expect(s).toMatchObject({ color: 'red', text: '无狂犬疫苗接种信息' });
  });

  it('不传年龄/物种参数时行为与改动前一致 → 红', () => {
    expect(computeVaccinationStatus({ rabies: [], now: NOW })).toMatchObject({
      color: 'red',
      text: '无狂犬疫苗接种信息'
    });
  });

  it('猫 + 5 月龄 + rabies 为空 + 三联 records 非空但 cumulativeDoses 为 0 → 红（数据不一致不豁免）', () => {
    const s = computeVaccinationStatus({
      rabies: [],
      triple: triple(2, 0, [vrec('2024-06-01', validV)]),
      species: 'cat',
      birth: { year: 2024, month: 2 },
      now: NOW
    });
    expect(s).toMatchObject({ color: 'red', text: '无狂犬疫苗接种信息' });
  });
});
