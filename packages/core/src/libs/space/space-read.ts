export type SpaceRead =
  | { readonly kind: "one"; readonly orgId: string | null }
  | { readonly kind: "every" };

export function oneSpace(orgId: string | null): SpaceRead {
  return { kind: "one", orgId };
}

export const EVERY_SPACE: SpaceRead = { kind: "every" };

export function isRead(read: SpaceRead, space: string | null): boolean {
  return read.kind === "every" || read.orgId === space;
}
