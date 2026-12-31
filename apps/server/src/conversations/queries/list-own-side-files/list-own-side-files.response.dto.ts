interface OwnSideFileDto {
  id: string;
  path: string;
  chunks: number;
  rawBytes: number;
  hash: string;
  isComplete: boolean;
}

export interface ListOwnSideFilesResponseDto {
  files: OwnSideFileDto[];
  nextCursor: string | null;
}
