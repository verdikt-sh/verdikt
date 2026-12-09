export type Space = string | null;

export function inSpace(row: { orgId: string | null }, space: Space): boolean {
  return row.orgId === space;
}
