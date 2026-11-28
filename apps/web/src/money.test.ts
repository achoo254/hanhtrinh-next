import { describe, expect, it } from 'vitest';
import { formatMoney, formatMoneyShort, parseMoney } from './money';

const value = (input: string): number | null | 'invalid' => {
  const parsed = parseMoney(input);
  return parsed.ok ? parsed.value : 'invalid';
};

describe('parseMoney', () => {
  it('reads plain amounts with or without thousand separators', () => {
    expect(value('35000000')).toBe(35_000_000);
    expect(value('35.000.000')).toBe(35_000_000);
    expect(value('35,000,000')).toBe(35_000_000);
    expect(value(' 35.000.000 đ ')).toBe(35_000_000);
    expect(value('35000000 VND')).toBe(35_000_000);
    expect(value('0')).toBe(0);
  });

  it('reads Vietnamese units, with a decimal mark before them', () => {
    expect(value('35tr')).toBe(35_000_000);
    expect(value('35 triệu')).toBe(35_000_000);
    expect(value('35 TRIỆU')).toBe(35_000_000);
    expect(value('1,2 tỷ')).toBe(1_200_000_000);
    expect(value('1.5tr')).toBe(1_500_000);
    expect(value('500k')).toBe(500_000);
    expect(value('500 nghìn')).toBe(500_000);
    expect(value('2 tỉ')).toBe(2_000_000_000);
    expect(value('1.500k')).toBe(1_500_000);
    expect(value('12m')).toBe(12_000_000);
  });

  it('reads a comma before a unit as the decimal mark and a dot as thousands, whatever the digit count', () => {
    expect(value('0,500 tr')).toBe(500_000);
    expect(value('1,250 tỷ')).toBe(1_250_000_000);
    expect(value('2,500tr')).toBe(2_500_000);
    expect(value('1,25 tỷ')).toBe(1_250_000_000);
    expect(value('1.500k')).toBe(1_500_000);
    expect(value('1.500tr')).toBe(1_500_000_000);
    expect(value('1.250,5 tr')).toBe(1_250_500_000);
    expect(value('2,5 triệu')).toBe(2_500_000);
    for (const input of ['1,2,3 tr', '1.50.000k', '1,5.000tr', ',5tr', '1,2345k']) expect(value(input), input).toBe('invalid');
  });

  it('keeps reading dotted and comma groups of three without a unit as thousands', () => {
    expect(value('35.000.000')).toBe(35_000_000);
    expect(value('2,500')).toBe(2_500);
    expect(value('1.250')).toBe(1_250);
  });

  it('treats blank as no amount', () => {
    expect(parseMoney('')).toEqual({ ok: true, value: null });
    expect(parseMoney('   ')).toEqual({ ok: true, value: null });
  });

  it('refuses negatives, fractions of a đồng, broken groups and words', () => {
    for (const input of ['-5', '35.5', '1.2345k', '35.00.000', 'abc', '35trx', '1e9', 'tr', '99999999999999999999']) {
      expect(value(input), input).toBe('invalid');
    }
  });
});

describe('formatMoney', () => {
  it('puts dots between thousands', () => {
    expect(formatMoney(0)).toBe('0');
    expect(formatMoney(999)).toBe('999');
    expect(formatMoney(35_000_000)).toBe('35.000.000');
    expect(formatMoney(1_234_567_890)).toBe('1.234.567.890');
  });

  it('round-trips through the parser', () => {
    for (const n of [0, 1, 1000, 35_000_000, 1_200_000_000]) expect(value(formatMoney(n))).toBe(n);
  });

  it('shortens amounts for chart axes in each language', () => {
    expect(formatMoneyShort(35_000_000, 'vi')).toBe('35 tr');
    expect(formatMoneyShort(1_200_000_000, 'vi')).toBe('1,2 tỷ');
    expect(formatMoneyShort(1_200_000_000, 'en')).toBe('1.2B');
    expect(formatMoneyShort(500_000, 'en')).toBe('500K');
    expect(formatMoneyShort(35_000_000, 'zh-CN')).toBe('3500万');
    expect(formatMoneyShort(120_000_000, 'zh-CN')).toBe('1.2亿');
  });

  it('picks the unit after rounding, so an amount just under one never reads as a thousand of the smaller unit', () => {
    expect(formatMoneyShort(999_950_000, 'vi')).toBe('1 tỷ');
    expect(formatMoneyShort(999_999, 'vi')).toBe('1 tr');
    expect(formatMoneyShort(999_949_999, 'vi')).toBe('999,9 tr');
    expect(formatMoneyShort(999_950_000, 'en')).toBe('1B');
    expect(formatMoneyShort(999_999, 'en')).toBe('1M');
    expect(formatMoneyShort(99_999_500, 'zh-CN')).toBe('1亿');
    expect(formatMoneyShort(99_990_000, 'zh-CN')).toBe('9999万');
    expect(formatMoneyShort(950_000_000, 'vi')).toBe('950 tr');
    expect(formatMoneyShort(999, 'vi')).toBe('999');
    expect(formatMoneyShort(940, 'vi')).toBe('940');
    expect(formatMoneyShort(0, 'en')).toBe('0');
  });
});
