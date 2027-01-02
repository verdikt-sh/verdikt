import type {
  PruneLimits,
  StoredShare,
  StoredSize,
} from "~/storage/storage.service";
import type {
  OrganizationPrune,
  StoredContent,
} from "~/sync/database/sync-prune.repository.port";

export const REPLACED_DOCUMENT_REPOSITORY = Symbol(
  "REPLACED_DOCUMENT_REPOSITORY",
);

export interface ReplacedContent extends StoredContent {
  replacedAt: Date;
}

export interface LeavingContent {
  content: ReplacedContent;
  limits: PruneLimits;
  erase: () => Promise<void>;
}

export interface ReplacedDocumentRepositoryPort {
  stored(organizationId: string): Promise<StoredSize>;
  shares(organizationId: string): Promise<StoredShare[]>;
  sizeOfLeaving(prune: OrganizationPrune): Promise<StoredSize>;
  listLeaving(prune: OrganizationPrune): Promise<ReplacedContent[]>;
  forget(leaving: LeavingContent): Promise<StoredSize | null>;
}
