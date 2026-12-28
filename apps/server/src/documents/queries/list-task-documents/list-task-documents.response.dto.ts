import type { VisibleDocument } from "~/documents/database/document.repository.port";

export interface ListTaskDocumentsResponseDto {
  documents: VisibleDocument[];
}
