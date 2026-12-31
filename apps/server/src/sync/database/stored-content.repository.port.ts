import type {
  StoredShare,
  StoredSize,
  StoredTask,
} from "~/storage/storage.service";

export const STORED_CONTENT_REPOSITORY = Symbol("STORED_CONTENT_REPOSITORY");

export interface StoredContentRepositoryPort {
  documents(organizationId: string): Promise<StoredSize>;
  comments(organizationId: string): Promise<StoredSize>;
  tasks(): Promise<StoredSize>;
  automations(): Promise<StoredSize>;
  documentShares(organizationId: string): Promise<StoredShare[]>;
  commentShares(organizationId: string): Promise<StoredShare[]>;
  findTasks(
    organizationId: string,
    ids: readonly string[],
  ): Promise<StoredTask[]>;
}
