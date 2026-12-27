import type { DocumentReading } from "@repo/core/modules/document/document.service";

export type ArchivedDocumentsPlace = "here" | "server" | "unreachable";

export interface ArchivedDocumentResponseDto extends DocumentReading {
  path: string;
  initialPrompt: boolean;
}

export interface ListArchivedDocumentsResponseDto {
  place: ArchivedDocumentsPlace;
  documents: ArchivedDocumentResponseDto[];
}
