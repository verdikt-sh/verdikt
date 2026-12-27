import { Inject, Injectable } from "@nestjs/common";
import type {
  LogFields,
  LoggerPort,
} from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import type { ServerDocument } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { TaskService } from "@repo/core/modules/task/task.service";

export type SyncDocumentContents = Pick<ShareableDocumentService, "accepts">;

export type SyncDocumentTasks = Pick<TaskService, "ownerOf">;

export interface SyncDocumentLogging {
  child(bindings: LogFields): Pick<LoggerPort, "warn">;
}

export type ServerDocumentList =
  | { kind: "listed"; identity: WriteIdentity; documents: ServerDocument[] }
  | { kind: "no-server" }
  | { kind: "unreachable" };

export type ServerDocumentRead =
  | { kind: "read"; bytes: Uint8Array }
  | { kind: "refused" }
  | { kind: "unreachable" };

export interface ServerDocumentReadInput {
  identity: WriteIdentity;
  taskId: string;
  document: ServerDocument;
}

@Injectable()
export class SyncDocumentService {
  private readonly logger: Pick<LoggerPort, "warn">;

  public constructor(
    private readonly sync: SyncSessionService,
    @Inject(ShareableDocumentService)
    private readonly contents: SyncDocumentContents,
    @Inject(TaskService) private readonly tasks: SyncDocumentTasks,
    @Inject(LoggingService) logging: SyncDocumentLogging,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async list(taskId: string): Promise<ServerDocumentList> {
    const owner = await this.tasks.ownerOf(taskId);
    const identity =
      owner === null ? null : await this.sync.memberIdentity(owner.orgId);
    if (identity === null) {
      return { kind: "no-server" };
    }
    const listed = await this.sync.documents({ identity, taskId });
    if (!listed.ok) {
      this.logger.warn("the server did not list the documents of a task", {
        taskId,
        failure: listed.failure,
      });
      return { kind: "unreachable" };
    }
    return { kind: "listed", identity, documents: listed.value };
  }

  public async read({
    identity,
    taskId,
    document,
  }: ServerDocumentReadInput): Promise<ServerDocumentRead> {
    const { id } = document;
    const answer = await this.sync
      .readDocument({ identity, id })
      .catch((error: unknown) => {
        this.logger.warn("a document of the server could not be read", {
          taskId,
          id,
          err: error,
        });
        return null;
      });
    if (answer === null || !answer.ok || answer.value === null) {
      this.logger.warn("the server did not give a document back", {
        taskId,
        id,
      });
      return { kind: answer?.ok === true ? "refused" : "unreachable" };
    }
    const { bytes } = answer.value;
    if (!(await this.contents.accepts(document, bytes))) {
      this.logger.warn("a document of the server is not the one it listed", {
        taskId,
        id,
      });
      return { kind: "refused" };
    }
    return { kind: "read", bytes };
  }
}
