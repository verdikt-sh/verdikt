import { Inject, Injectable } from "@nestjs/common";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import {
  DEFAULT_DOCUMENT_SETTINGS,
  DOCUMENT_UPLOAD_CEILING_BYTES,
  type DocumentSettings,
  documentSettingsOf,
} from "@repo/server-contract/document-path";
import { documentSettingsSchema } from "@repo/server-contract/documents.contract";

import type { DocumentSettingsRepositoryPort } from "~/documents/database/document-settings.repository.port";
import {
  DOCUMENTS_DB,
  type DocumentsDb,
} from "~/documents/database/document.tables";

export const DOCUMENT_SETTINGS = "document-settings";

const SETTINGS_JSON = versionedJson(documentSettingsSchema);

@Injectable()
export class DocumentSettingsRepository implements DocumentSettingsRepositoryPort {
  public constructor(@Inject(DOCUMENTS_DB) private readonly db: DocumentsDb) {}

  public async read(): Promise<DocumentSettings> {
    const row = await this.db
      .selectFrom("server_setting")
      .select("value")
      .where("name", "=", DOCUMENT_SETTINGS)
      .executeTakeFirst();
    if (row === undefined) {
      return DEFAULT_DOCUMENT_SETTINGS;
    }
    const settings = documentSettingsOf(SETTINGS_JSON.parse(row.value));
    return {
      ...settings,
      maxBytes: Math.min(settings.maxBytes, DOCUMENT_UPLOAD_CEILING_BYTES),
    };
  }
}
