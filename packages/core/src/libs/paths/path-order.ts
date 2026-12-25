const SEPARATOR = 0x2f;
const FIRST_SURROGATE = 0xd8_00;
const AFTER_SURROGATES = 0xe0_00;
const PAST_PLANE = 0x1_00_00;

function rankOf(unit: number): number {
  if (unit === SEPARATOR) {
    return -1;
  }
  if (unit >= FIRST_SURROGATE && unit < AFTER_SURROGATES) {
    return unit - FIRST_SURROGATE + PAST_PLANE;
  }
  return unit;
}

export function comparePaths(left: string, right: string): number {
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const unit = left.charCodeAt(index);
    const other = right.charCodeAt(index);
    if (unit !== other) {
      return rankOf(unit) - rankOf(other);
    }
  }
  return left.length - right.length;
}
