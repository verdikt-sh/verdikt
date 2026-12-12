import type { DocumentKind } from "@repo/server-contract/document-path";

export interface ReadDocumentResponseDto {
  kind: DocumentKind;
  mediaType: string;
  bytes: Uint8Array;
}
