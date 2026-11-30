import { describe, expect, it } from 'vitest';
import { mentionsMoney, splitAmounts, truncateOutsideAmounts } from './money-text';

const amounts = (text: string): string[] =>
  splitAmounts(text, mentionsMoney(text))
    .filter((part) => part.amount)
    .map((part) => part.text);

describe('splitAmounts', () => {
  it.each([
    ['P1 6 tr + P2+P3 32 tr = 38 tr.', ['6 tr', '32 tr', '38 tr']],
    ['P2+P3 tăng 32 → 34 tr (+2 tr, +5,3%)', ['32 → 34 tr', '2 tr']],
    ['net 417,8 + 30,2 tr', ['417,8 + 30,2 tr']],
    ['2022: 327,4 tr nhận / 296,5 tr kê khai; 2023: 389,2 / 373,8 (201,9 / 193,1)', ['327,4 tr', '296,5 tr', '389,2', '373,8', '201,9', '193,1']],
    ['BHXH chỉ 630.000 đ/tháng', ['630.000 đ']],
    ['Thưởng 1tr5, rồi 500k, 1,2 tỷ, 35 triệu đồng', ['1tr5', '500k', '1,2 tỷ', '35 triệu đồng']],
    ['Nhận 35.000.000 hôm nay', ['35.000.000']],
    ['$1,500 or USD 200, then 35M and 2 million', ['$1,500', 'USD 200', '35M', '2 million']],
    ['月薪3500万，奖金1.2亿', ['3500万', '1.2亿']],
  ])('finds the amounts of %j', (text, expected) => {
    expect(amounts(text)).toEqual(expected);
  });

  it.each([
    'Khoảng 5.800 commit từ 3/2026, 30.000 khách hàng',
    'QĐ 169/2026/QĐ-iNET (16/9/2026), ISO/IEC 27001:2022',
    'ASP.NET Core 3.0, Express 5, hơn 250 báo cáo, 4 người',
    'Tăng 8,6% trong 3 tháng, đọc 12 trang, lưu 16 MB',
  ])('leaves %j alone', (text) => {
    expect(mentionsMoney(text)).toBe(false);
    expect(amounts(text)).toEqual([]);
  });

  it('keeps dates, years and percentages in a text with amounts, and drops nothing', () => {
    const text = 'Lương cứng, +3 tr (+8,6%). Thư 10/4/2025, từ 1/1/2026 theo 3P.';
    expect(amounts(text)).toEqual(['3 tr']);
    expect(splitAmounts(text, true).map((part) => part.text).join('')).toBe(text);
  });

  it('reads Vietnamese typed with combining marks', () => {
    expect(amounts('1,2 tỷ'.normalize('NFD'))).toEqual(['1,2 tỷ']);
  });
});

it('truncateOutsideAmounts stops before an amount it would cut in two', () => {
  expect(truncateOutsideAmounts('Nhận 327,4 tr năm 2022', 10, true)).toBe('Nhận…');
  expect(truncateOutsideAmounts('Nhận 327,4 tr năm 2022', 17, true)).toBe('Nhận 327,4 tr năm…');
  expect(truncateOutsideAmounts('Ngắn', 10, false)).toBe('Ngắn');
});
