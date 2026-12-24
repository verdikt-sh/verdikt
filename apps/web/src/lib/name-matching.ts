export function matching<T extends { name: string }>(
  items: readonly T[],
  typed: string,
): T[] {
  const wanted = typed.toLowerCase();
  const at = (item: T): number => item.name.toLowerCase().indexOf(wanted);
  return [
    ...items.filter((item) => at(item) === 0),
    ...items.filter((item) => at(item) > 0),
  ];
}
