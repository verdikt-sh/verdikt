export type DocumentView = "grid" | "list";

export const DEFAULT_DOCUMENT_VIEW: DocumentView = "grid";

export function parseDocumentView(value: unknown): DocumentView {
  return value === "list" ? "list" : DEFAULT_DOCUMENT_VIEW;
}
