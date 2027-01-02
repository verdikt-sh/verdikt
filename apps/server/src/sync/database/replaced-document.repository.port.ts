import type { StoredSize } from "~/storage/storage.service";
import type { StoredContent } from "~/sync/database/sync-prune.repository.port";

export const REPLACED_DOCUMENT_REPOSITORY = Symbol(
  "REPLACED_DOCUMENT_REPOSITORY",
);

export interface ReplacedContent extends StoredContent {
  replacedAt: Date;
}

export interface ReplacedBefore {
  organizationId: string;
  before: Date;
}

export interface ReplacedDocumentRepositoryPort {
  listReplaced(asked: ReplacedBefore): Promise<ReplacedContent[]>;
  forget(
    content: ReplacedContent,
    erase: () => Promise<void>,
  ): Promise<StoredSize | null>;
}
