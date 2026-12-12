export const DOCUMENT_KINDS = [
  "markdown",
  "html",
  "image",
  "pdf",
  "other-file",
] as const;

export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export interface DocumentSettings {
  keptKinds: DocumentKind[];
  maxBytes: number;
}

export function sameDocumentSettings(
  left: DocumentSettings,
  right: DocumentSettings,
): boolean {
  return (
    left.maxBytes === right.maxBytes &&
    left.keptKinds.length === right.keptKinds.length &&
    left.keptKinds.every((kind) => right.keptKinds.includes(kind))
  );
}
