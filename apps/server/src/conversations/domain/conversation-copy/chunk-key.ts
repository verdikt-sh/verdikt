export interface ChunkKeyParts {
  organizationId: string;
  copyId: string;
  seq: number;
  hash: string;
}

export function copyFolderOf({
  organizationId,
  copyId,
}: Pick<ChunkKeyParts, "organizationId" | "copyId">): string {
  return `conversations/${organizationId}/${copyId}`;
}

export function chunkKeyOf({
  organizationId,
  copyId,
  seq,
  hash,
}: ChunkKeyParts): string {
  return `${copyFolderOf({ organizationId, copyId })}/${seq}_${hash}`;
}
