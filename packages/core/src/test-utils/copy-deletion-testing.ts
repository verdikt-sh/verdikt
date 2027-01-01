import type { INestApplicationContext } from "@nestjs/common";
import { CommandBus } from "@nestjs/cqrs";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { MoveTaskToOrganisationCommand } from "@repo/core/modules/sync/commands/move-task-to-organisation/move-task-to-organisation.command";
import { MoveTaskToPersonalCommand } from "@repo/core/modules/sync/commands/move-task-to-personal/move-task-to-personal.command";
import {
  SYNC_DB,
  type SyncDb,
} from "@repo/core/modules/sync/database/sync.tables";
import { SyncEngineService } from "@repo/core/modules/sync/services/sync-engine/sync-engine.service";
import { sql } from "kysely";

type Context = Pick<INestApplicationContext, "get">;

export function runSync(context: Context): Promise<void> {
  return context.get(SyncEngineService).wake(null);
}

export function returnTask(context: Context, taskId: string): Promise<void> {
  return context
    .get(CommandBus)
    .execute(new MoveTaskToPersonalCommand({ taskId, leavesBehind: false }));
}

export function moveTask(
  context: Context,
  task: { taskId: string; orgId: string },
): Promise<void> {
  return context
    .get(CommandBus)
    .execute(new MoveTaskToOrganisationCommand(task));
}

export function leaveOrganisation(
  context: Context,
  orgId: string,
): Promise<void> {
  return context
    .get(CommandBus)
    .execute(new DisconnectCommand({ orgId, leavesBehind: false }));
}

export async function copyDeletionStates(context: Context): Promise<string[]> {
  const rows = await context
    .get<symbol, SyncDb>(SYNC_DB)
    .selectFrom("returned_task")
    .select("conversations")
    .execute();
  return rows.map(({ conversations }) => conversations);
}

export async function backUpDatabase(
  context: Context,
  file: string,
): Promise<void> {
  await sql`vacuum into ${file}`.execute(context.get<symbol, SyncDb>(SYNC_DB));
}
