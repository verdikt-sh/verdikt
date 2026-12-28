export interface TrimmedChunk {
  seq: number;
  hash: string;
  size: number;
}

export function sizeOf(chunks: readonly TrimmedChunk[]): number {
  return chunks.reduce((total, { size }) => total + size, 0);
}
