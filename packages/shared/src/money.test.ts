import { describe, expect, it } from 'vitest';

import { formatVnd, formatVndShort, parseVnd } from './money.js';

describe('VND money helpers', () => {
  it.each([
    ['0', 0n],
    ['1.234.000', 1234000n],
    ['1234000', 1234000n],
    ['-1.234.000', -1234000n],
    [' 1.234.000 ₫ ', 1234000n],
    ['1.234.000 VND', 1234000n],
    ['1.000 đ', 1000n],
    ['9.223.372.036.854.775.807', 9223372036854775807n],
    ['-9.223.372.036.854.775.808 ₫', -9223372036854775808n],
  ] as const)('parses %s exactly', (input, expected) => {
    expect(parseVnd(input)).toBe(expected);
  });

  it.each([
    '',
    ' ',
    '₫',
    '1.23',
    '1234.000',
    '1.234.56',
    '1,000',
    '1.000,50',
    '1 000',
    '1e6',
    '+1000',
    '001',
    '--1',
    'Infinity',
    '1.000USD',
  ])('rejects invalid or ambiguous VND input %s', (input) => {
    expect(() => parseVnd(input)).toThrow();
  });

  it.each([
    [0n, '0 ₫'],
    [1000n, '1.000 ₫'],
    [-1234000n, '-1.234.000 ₫'],
    [10000000000000001n, '10.000.000.000.000.001 ₫'],
  ] as const)('formats %s without losing digits', (value, expected) => {
    expect(formatVnd(value)).toBe(expected);
    expect(parseVnd(formatVnd(value))).toBe(value);
  });

  it.each([
    [0n, '0'],
    [999n, '999'],
    [1000n, '1k'],
    [566000n, '566k'],
    [1200000n, '1,2tr'],
    [1250000n, '1,3tr'],
    [-1250000n, '-1,3tr'],
    [999949n, '999,9k'],
    [999950n, '1tr'],
    [999950000n, '1tỷ'],
    [1000000000n, '1tỷ'],
    [9223372036854775807n, '9.223.372.036,9tỷ'],
  ] as const)('shortens %s with integer-only rounding', (value, expected) => {
    expect(formatVndShort(value)).toBe(expected);
  });
});
