type Newest<Value> = { key: string; value: Value; kept: number };

export function withNewest<Value>(
  entries: ReadonlyMap<string, Value>,
  { key, value, kept }: Newest<Value>,
): ReadonlyMap<string, Value> {
  const left = new Map(entries);
  left.delete(key);
  left.set(key, value);
  for (const oldest of left.keys()) {
    if (left.size <= kept) break;
    left.delete(oldest);
  }
  return left;
}
