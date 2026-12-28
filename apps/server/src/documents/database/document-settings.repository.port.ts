import type { DocumentSettings } from "@repo/server-contract/document-path";

export const DOCUMENT_SETTINGS_REPOSITORY = Symbol(
  "DOCUMENT_SETTINGS_REPOSITORY",
);

export interface DocumentSettingsRepositoryPort {
  read(): Promise<DocumentSettings>;
}
