import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import { CoreLabelModule } from "@repo/core/modules/label/label.module";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { MoveTaskToOrganisationCommand } from "@repo/core/modules/sync/commands/move-task-to-organisation/move-task-to-organisation.command";
import { MoveTaskToPersonalCommand } from "@repo/core/modules/sync/commands/move-task-to-personal/move-task-to-personal.command";
import {
  PICKED_UP_TASK_REPOSITORY,
  type PickedUpTaskRepositoryPort,
} from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository.port";
import { PickedUpTaskAggregate } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import {
  bootDocuments,
  type DocumentBed,
} from "@repo/core/test-utils/document-testing";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import { COLLEAGUE_ID } from "@repo/core/test-utils/sync-delivery-server";
import type { SyncDeliveryBed } from "@repo/core/test-utils/sync-delivery-testing";
import { type Label, readLabel } from "@repo/sdk/label";
import { vi } from "vitest";

export function labelOf(text: string): Label {
  const read = readLabel(text);
  if (read.kind === "refused") {
    throw new Error(`${text} is refused: ${read.reason}`);
  }
  return read.label;
}

export function bootLabelsOn(filename: string): Promise<DocumentBed> {
  return bootDocuments({
    dialect: new SqliteDatabaseDialectAdapter({ filename }),
    imports: [...soloServerModules(), CoreLabelModule],
  });
}

export function shareTask(bed: SyncDeliveryBed, taskId: string): Promise<void> {
  return bed.core.commands.execute(
    new MoveTaskToOrganisationCommand({ taskId, orgId: bed.orgId }),
  );
}

export function takeTaskBack(
  bed: SyncDeliveryBed,
  taskId: string,
): Promise<void> {
  return bed.core.commands.execute(new MoveTaskToPersonalCommand({ taskId }));
}

export function leaveTheOrganisation(bed: SyncDeliveryBed): Promise<void> {
  return bed.core.commands.execute(new DisconnectCommand({ orgId: bed.orgId }));
}

export function holdPickedUpTask(
  bed: SyncDeliveryBed,
  taskId: string,
): Promise<void> {
  return bed.core.module
    .get<symbol, PickedUpTaskRepositoryPort>(PICKED_UP_TASK_REPOSITORY)
    .save(
      PickedUpTaskAggregate.pickUp({
        taskId,
        orgId: bed.orgId,
        memberId: COLLEAGUE_ID,
        memberName: "Grace",
        title: "Their task",
        repoName: "platform",
        taskFolder: null,
        memberTaskState: "on",
        at: bed.core.clock.now(),
      }),
    );
}

export async function pullFromAColleague(
  bed: SyncDeliveryBed,
  task: { id: string; archivedAt?: string; deletedAt?: string },
): Promise<void> {
  const at = bed.core.clock.now().toISOString();
  bed.writeAsAColleague([
    {
      name: "task.save",
      args: {
        visibility: "organization",
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
        title: "Their task",
        state: "on",
        repoName: "platform",
        repoRemote: null,
        branch: null,
        archivedAt: null,
        ...task,
      },
    },
  ]);
  await bed.settle();
}

export function becomeAdmin({ server }: SyncDeliveryBed): void {
  const connection = server.connection.bind(server);
  vi.spyOn(server, "connection").mockImplementation(async (orgId) => {
    const known = await connection(orgId);
    return known === null
      ? null
      : { ...known, session: { ...known.session, role: "admin" } };
  });
}
