import type { SyncMutationName } from "@repo/server-contract/sync.contract";

export type SyncRow = {
  id: string;
  updatedAt: string;
};

export interface SyncWriter {
  orgId: string;
  owner: string;
}

export function writerOf({ orgId, owner }: SyncWriter): SyncWriter {
  return { orgId, owner };
}

export interface SyncUploadScope extends SyncWriter {
  since: Date | null;
}

export interface SyncUploadPageInput extends SyncUploadScope {
  after: { updatedAt: Date; id: string } | null;
  limit: number;
}

export interface SyncOutboxEntry<Args extends SyncRow = SyncRow> {
  args: Args;
  revision: number;
}

export interface SyncSent {
  id: string;
  revision: number;
}

export interface SyncOutbox<Args extends SyncRow = SyncRow> {
  readonly name: SyncMutationName;
  open(orgId: string): Promise<void>;
  close(orgId: string): Promise<void>;
  waiting(writer: SyncWriter): Promise<number>;
  uploadPage(input: SyncUploadPageInput): Promise<readonly Args[]>;
  uploadCount(scope: SyncUploadScope): Promise<number>;
  outboxPage(
    writer: SyncWriter,
    limit: number,
  ): Promise<readonly SyncOutboxEntry<Args>[]>;
  acknowledge(writer: SyncWriter, sent: readonly SyncSent[]): Promise<void>;
  drop(writer: SyncWriter, ids: readonly string[]): Promise<void>;
}

export function syncOutboxNamed(
  outboxes: readonly SyncOutbox[],
  name: SyncMutationName,
): SyncOutbox {
  const outbox = outboxes.find((candidate) => candidate.name === name);
  if (outbox === undefined) {
    throw new Error(`no outbox sends ${name}`);
  }
  return outbox;
}
