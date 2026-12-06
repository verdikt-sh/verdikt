import type { DocumentKind } from "@repo/core/modules/document/domain/document/document.types";

export interface DocumentResponseDto {
  name: string;
  path: string;
  kind: DocumentKind;
  title: string;
  excerpt: string;
  modifiedAt: string;
  initialPrompt: boolean;
}

export interface ListDocumentsResponseDto {
  documents: DocumentResponseDto[];
}
