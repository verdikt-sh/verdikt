import type { ServerConnection } from "@repo/sdk";

export type Space = string | null;

export function spaceOf(
  chosen: string | null | undefined,
  connections: readonly Pick<ServerConnection, "orgId">[] | undefined,
): Space {
  const kept = connections?.some(({ orgId }) => orgId === chosen) ?? false;
  return kept ? (chosen ?? null) : null;
}

export function inSpace(row: { orgId: string | null }, space: Space): boolean {
  return row.orgId === space;
}
