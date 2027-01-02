export interface PreviewStoragePolicyResponseDto {
  bytes: number;
  count: number;
  revision: number;
  heldBytes: number | null;
  effectiveAt: Date | null;
}
