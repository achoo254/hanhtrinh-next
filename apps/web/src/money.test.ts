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
});
