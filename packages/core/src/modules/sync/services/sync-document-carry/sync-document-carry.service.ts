import { Injectable } from "@nestjs/common";
import {
  type SyncOutboxEntry,
  type SyncRow,
  WITHDRAWN_REVISION,
} from "@repo/core/libs/sync/sync-outbox";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  PutDocumentRefusal,
  SentDocument,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  type DocumentSaveArgs,
  ShareableDocumentService,
} from "@repo/core/modules/shareable-document/shareable-document.service";
import { CONTENTS_AT_ONCE } from "@repo/core/modules/sync/domain/sync-pace/sync-pace.catalog";
import type { UnsentReason } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";
import type { SyncPass } from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import {
  type SendFailure,
  sendFailureOf,
} from "@repo/core/modules/sync/services/sync-push/sync-push.types";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { documentContentHash } from "@repo/server-contract/document-content";
import { documentKindOf } from "@repo/server-contract/document-path";

type RefusedContent =
  | { reason: UnsentReason }
  | { reason: null; notShared: "kind" | "size" };

const REFUSED_CONTENTS: Record<PutDocumentRefusal, RefusedContent> = {
  "hash-mismatch": { reason: "content-missing" },
  "not-text": { reason: "invalid" },
  "kind-not-kept": { reason: null, notShared: "kind" },
  "too-large": { reason: null, notShared: "size" },
};

export type CarryOutcome =
  | { kind: "carried" | "moved" | "held-back" | "waits" }
  | { kind: "unsent"; reason: UnsentReason }
  | { kind: "failed"; failure: SendFailure };

const WAITS: CarryOutcome = { kind: "waits" };

export interface CarriedEntry {
  entry: SyncOutboxEntry;
  outcome: CarryOutcome;
}

interface Content {
  entry: SyncOutboxEntry;
  row: DocumentSaveArgs;
  bytes: Uint8Array;
}

type Prepared =
  | { entry: SyncOutboxEntry; content: null; outcome: CarryOutcome }
  | { entry: SyncOutboxEntry; content: Content; outcome: null };

function isDocumentSave(row: SyncRow): row is DocumentSaveArgs {
  return "contentHash" in row;
}

@Injectable()
export class SyncDocumentCarryService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly sync: SyncSessionService,
    private readonly documents: ShareableDocumentService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async carry(
    pass: SyncPass,
    entries: readonly SyncOutboxEntry[],
  ): Promise<CarriedEntry[]> {
    const group = await this.group(entries, await this.waiting(pass, entries));
    const sentTogether = group.reduce(
      (sum, { content }) => sum + (content?.bytes.byteLength ?? 0),
      0,
    );
    const carried = await Promise.all(
      group.map(async ({ entry, content, outcome }) => ({
        entry,
        outcome: outcome ?? (await this.put(pass, { content, sentTogether })),
      })),
    );
    const waiting = await this.waiting(
      pass,
      carried
        .filter(({ outcome }) => outcome.kind === "carried")
        .map(({ entry }) => entry),
    );
    return carried.map(({ entry, outcome }) => ({
      entry,
      outcome: waiting.has(entry) ? WAITS : outcome,
    }));
  }

  private async waiting(
    { organisation: { orgId } }: SyncPass,
    entries: readonly SyncOutboxEntry[],
  ): Promise<ReadonlySet<SyncOutboxEntry>> {
    const rows = entries.flatMap(({ args, revision }) =>
      isDocumentSave(args) && revision !== WITHDRAWN_REVISION ? [args] : [],
    );
    const sendable = await this.documents.sendableOf(orgId, rows);
    const waiting = new Set<SyncRow>(rows.filter((row) => !sendable.has(row)));
    return new Set(entries.filter(({ args }) => waiting.has(args)));
  }

  private async group(
    entries: readonly SyncOutboxEntry[],
    waiting: ReadonlySet<SyncOutboxEntry>,
  ): Promise<Prepared[]> {
    const group: Prepared[] = [];
    let bytes = 0;
    let contents = 0;
    for (const entry of entries) {
      if (contents === CONTENTS_AT_ONCE.rows) {
        break;
      }
      const prepared: Prepared = waiting.has(entry)
        ? { entry, content: null, outcome: WAITS }
        : await this.readable(entry);
      if (prepared.content !== null) {
        const size = prepared.content.bytes.byteLength;
        if (contents > 0 && bytes + size > CONTENTS_AT_ONCE.bytes) {
          break;
        }
        contents += 1;
        bytes += size;
      }
      group.push(prepared);
    }
    return group;
  }

  private async readable(entry: SyncOutboxEntry): Promise<Prepared> {
    try {
      return await this.prepare(entry);
    } catch (error) {
      this.logger.warn("a document could not be read to be sent", {
        id: entry.args.id,
        err: error,
      });
      return {
        entry,
        content: null,
        outcome: { kind: "unsent", reason: "unreadable" },
      };
    }
  }

  private async prepare(entry: SyncOutboxEntry): Promise<Prepared> {
    const row = entry.args;
    if (!isDocumentSave(row) || row.deletedAt !== null) {
      return { entry, content: null, outcome: { kind: "carried" } };
    }
    const document = { taskId: row.taskId, path: row.path };
    const bytes =
      (await this.asSaved(row, await this.documents.read(document))) ??
      (await this.asSaved(row, await this.documents.readKept(document)));
    if (bytes === null) {
      await this.documents.scan(row.taskId);
      return { entry, content: null, outcome: { kind: "moved" } };
    }
    return { entry, content: { entry, row, bytes }, outcome: null };
  }

  private async asSaved(
    { contentHash }: DocumentSaveArgs,
    bytes: Uint8Array | null,
  ): Promise<Uint8Array | null> {
    return bytes !== null && (await documentContentHash(bytes)) === contentHash
      ? bytes
      : null;
  }

  private async put(
    { organisation, signal }: SyncPass,
    {
      content: { row, bytes },
      sentTogether,
    }: { content: Content; sentTogether: number },
  ): Promise<CarryOutcome> {
    const answer = await this.sync.putDocument({
      identity: organisation.writer,
      upload: {
        hash: row.contentHash,
        kind: documentKindOf(row.path) ?? "other-file",
        bytes,
      },
      signal,
      sentTogether,
    });
    return answer.ok
      ? this.stored(row, answer.value)
      : { kind: "failed", failure: sendFailureOf(answer) };
  }

  private async stored(
    row: DocumentSaveArgs,
    sent: SentDocument,
  ): Promise<CarryOutcome> {
    if (sent === "stored") {
      return { kind: "carried" };
    }
    this.logger.warn("the server refused the content of a document", {
      id: row.id,
      reason: sent,
    });
    const refused = REFUSED_CONTENTS[sent];
    if (refused.reason !== null) {
      return { kind: "unsent", reason: refused.reason };
    }
    await this.documents.refuse({
      taskId: row.taskId,
      path: row.path,
      notShared: refused.notShared,
    });
    return { kind: "held-back" };
  }
}
