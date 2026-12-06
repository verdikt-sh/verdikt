import { Inject, Injectable } from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import { DocumentSavedEvent } from "@repo/core/modules/shareable-document/domain/document/document-saved.event";
import { TaskMovedToOrganisationEvent } from "@repo/core/modules/task/domain/task/task-moved-to-organisation.event";
import { sql } from "kysely";

export interface DocumentWriter {
  orgId: string;
  owner: string;
}

@EventsHandler(TaskMovedToOrganisationEvent)
@Injectable()
export class DocumentRelabelService implements IEventHandler<TaskMovedToOrganisationEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(SHAREABLE_DOCUMENT_DB) private readonly db: ShareableDocumentDb,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "document" });
  }

  public async handle({
    taskId,
    from,
    to,
  }: TaskMovedToOrganisationEvent): Promise<void> {
    try {
      await this.moveTask({ taskId, from, to });
      this.events.publish(new DocumentSavedEvent(taskId));
    } catch (error) {
      this.logger.warn("the documents of a moved task could not follow it", {
        err: error,
      });
    }
  }

  public async returnToPersonal(
    orgId: string,
    to: DocumentWriter,
  ): Promise<void> {
    await this.db
      .deleteFrom("document_outbox")
      .where("org_id", "=", orgId)
      .execute();
    const returned = await this.db
      .updateTable("document")
      .set({ org_id: to.orgId, owner: to.owner })
      .where("org_id", "=", orgId)
      .returning("task_id")
      .execute();
    const taskIds = new Set(returned.map(({ task_id }) => task_id));
    this.events.publishAll(
      [...taskIds].map((taskId) => new DocumentSavedEvent(taskId)),
    );
  }

  private async moveTask({
    taskId,
    from,
    to,
  }: {
    taskId: string;
    from: DocumentWriter;
    to: DocumentWriter;
  }): Promise<void> {
    const moved = await this.db
      .updateTable("document")
      .set({ org_id: to.orgId, owner: to.owner })
      .where("task_id", "=", taskId)
      .where("org_id", "=", from.orgId)
      .returning("id")
      .execute();
    if (moved.length === 0) {
      return;
    }
    await this.db
      .insertInto("document_outbox")
      .columns(["org_id", "document_id", "revision"])
      .expression(
        this.db
          .selectFrom("document_outbox_target")
          .innerJoin(
            "document",
            "document.org_id",
            "document_outbox_target.org_id",
          )
          .select([
            "document_outbox_target.org_id",
            "document.id",
            sql.lit(1).as("revision"),
          ])
          .where(
            "document.id",
            "in",
            moved.map(({ id }) => id),
          ),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "document_id"]).doUpdateSet({
          revision: sql`document_outbox.revision + 1`,
        }),
      )
      .execute();
  }
}
