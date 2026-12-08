export const MIN_INT64 = -9223372036854775808n;
export const MAX_INT64 = 9223372036854775807n;

function groupDigits(value: string): string {
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Parses VND input (plain digits or dot-separated groups), without floating-point arithmetic. */
export function parseVnd(input: string): bigint {
  if (typeof input !== 'string') throw new TypeError('Số tiền phải là chuỗi.');
  const text = input
    .trim()
    .replace(/\s*(?:₫|đ|VND)$/i, '')
    .trim();
  if (!/^-?(?:0|[1-9]\d*|[1-9]\d{0,2}(?:\.\d{3})+)$/.test(text)) {
    throw new RangeError('Số tiền VND không hợp lệ.');
  }
  return BigInt(text.replaceAll('.', ''));
}

export function formatVnd(value: bigint): string {
  const sign = value < 0n ? '-' : '';
  return `${sign}${groupDigits((value < 0n ? -value : value).toString())} ₫`;
}

/** Display-only rounding to one decimal, half away from zero; promotes 1000k to 1tr. */
export function formatVndShort(value: bigint): string {
  const absolute = value < 0n ? -value : value;
  const sign = value < 0n ? '-' : '';
  if (absolute < 1000n) return `${sign}${absolute}`;
  const levels = [
    { unit: 1000n, suffix: 'k' },
    { unit: 1000000n, suffix: 'tr' },
    { unit: 1000000000n, suffix: 'tỷ' },
  ] as const;
  let level = absolute >= 1000000000n ? levels[2] : absolute >= 1000000n ? levels[1] : levels[0];
  let tenths = (absolute * 10n + level.unit / 2n) / level.unit;
  if (tenths >= 10000n && level.unit < levels[2].unit) {
    level = level.unit === levels[0].unit ? levels[1] : levels[2];
    tenths = (absolute * 10n + level.unit / 2n) / level.unit;
  }
  const fraction = tenths % 10n;
  const whole = groupDigits((tenths / 10n).toString());
  return `${sign}${whole}${fraction === 0n ? '' : `,${fraction}`}${level.suffix}`;
}
