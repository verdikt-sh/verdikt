export function keysOf<Key extends string>(
  record: Readonly<Record<Key, unknown>>,
): Key[] {
  return Object.keys(record).filter((key): key is Key =>
    Object.hasOwn(record, key),
  );
}
