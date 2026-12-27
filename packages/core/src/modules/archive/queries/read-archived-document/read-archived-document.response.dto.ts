import type { UndatedFileContent } from "@repo/core/modules/document/document.service";

export type ReadArchivedDocumentResponseDto =
  | { kind: "read"; file: UndatedFileContent }
  | { kind: "missing" | "unreachable"; file: null };
