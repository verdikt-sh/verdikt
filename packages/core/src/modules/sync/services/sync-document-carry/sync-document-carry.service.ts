import { Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import {
  type DocumentSaveArgs,
  ShareableDocumentService,
} from "@repo/core/modules/shareable-document/shareable-document.service";
import type { Carried } from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { documentContentHash } from "@repo/server-contract/document-content";
import { documentKindOf } from "@repo/server-contract/document-path";

const UPLOADS_AT_ONCE = 4;

type CarryOutcome = "carried" | "moved" | "refused" | "unreachable";

export interface SyncDocumentCarryInput {
  identity: WriteIdentity;
  rows: readonly DocumentSaveArgs[];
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

  public async carry({
    identity,
    rows,
  }: SyncDocumentCarryInput): Promise<Carried | null> {
    const outcomes = await inBatches(rows, {
      size: UPLOADS_AT_ONCE,
      map: (row) => this.carryOne(identity, row),
    });
    if (outcomes.includes("unreachable")) {
      return null;
    }
    return {
      rows: rows.filter((_row, index) => outcomes[index] === "carried"),
      refused: outcomes.filter((outcome) => outcome === "refused").length,
    };
  }

  private async carryOne(
    identity: WriteIdentity,
    row: DocumentSaveArgs,
  ): Promise<CarryOutcome> {
    if (row.deletedAt !== null) {
      return "carried";
    }
    const bytes = await this.documents.read({
      taskId: row.taskId,
      path: row.path,
    });
    const hash = bytes === null ? null : await documentContentHash(bytes);
    if (bytes === null || hash !== row.contentHash) {
      await this.documents.scan(row.taskId);
      return "moved";
    }
    const answer = await this.sync.putDocument({
      identity,
      upload: {
        hash,
        kind: documentKindOf(row.path) ?? "other-file",
        bytes,
      },
    });
    if (!answer.ok) {
      return "unreachable";
    }
    if (!answer.value) {
      this.logger.warn("the server refused the content of a document", {
        id: row.id,
      });
      await this.documents.refuse({ taskId: row.taskId, path: row.path });
      return "refused";
    }
    return "carried";
  }
}
