import type { NotShared } from "@repo/core/modules/shareable-document/domain/document/document.types";

export interface DocumentSharingResponseDto {
  items: NotShared[];
}
