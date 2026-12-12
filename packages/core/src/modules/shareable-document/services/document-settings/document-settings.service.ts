import { Injectable } from "@nestjs/common";
import {
  type DocumentSettings,
  sameDocumentSettings,
} from "@repo/core/libs/document-kind/document-kind";
import { LEGACY_DOCUMENT_SETTINGS } from "@repo/server-contract/document-path";

@Injectable()
export class DocumentSettingsService {
  readonly #followed = new Map<string, DocumentSettings>();

  public followed(orgId: string | null): DocumentSettings | null {
    return orgId === null ? null : (this.#followed.get(orgId) ?? null);
  }

  public of(orgId: string | null): DocumentSettings {
    return this.followed(orgId) ?? LEGACY_DOCUMENT_SETTINGS;
  }

  public follow(orgId: string, settings: DocumentSettings): boolean {
    const changed = !sameDocumentSettings(this.of(orgId), settings);
    this.#followed.set(orgId, settings);
    return changed;
  }
}
