export const LIST_PARAMETERS = 500;

export async function readList<Item, Row>(
  items: Iterable<Item>,
  read: (items: Item[]) => Promise<readonly Row[]>,
): Promise<Row[]> {
  const asked = [...new Set(items)];
  const rows: Row[] = [];
  for (let start = 0; start < asked.length; start += LIST_PARAMETERS) {
    rows.push(...(await read(asked.slice(start, start + LIST_PARAMETERS))));
  }
  return rows;
}
