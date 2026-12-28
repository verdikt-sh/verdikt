import type { StoredSize } from "~/storage/storage.service";

export const STORED_CONTENT_REPOSITORY = Symbol("STORED_CONTENT_REPOSITORY");

export interface StoredContentRepositoryPort {
  documents(organizationId: string): Promise<StoredSize>;
  comments(organizationId: string): Promise<StoredSize>;
}
