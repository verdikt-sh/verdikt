import { AcknowledgeServerUpdateCommand } from "@repo/core/modules/server-update/commands/acknowledge-server-update/acknowledge-server-update.command";
import { StartServerUpdateCommand } from "@repo/core/modules/server-update/commands/start-server-update/start-server-update.command";
import { ListServerUpdatesQuery } from "@repo/core/modules/server-update/queries/list-server-updates/list-server-updates.query";
import type { ListServerUpdatesResponseDto } from "@repo/core/modules/server-update/queries/list-server-updates/list-server-updates.response.dto";
import { toBreakingChanges } from "@repo/host/rpc/mappers/release.mapper";
import type {
  AcknowledgeServerUpdateInput,
  OfferedServerUpdate,
  ServerUpdateDone,
  ServerUpdateProgress,
  ServerUpdates,
  StartServerUpdateInput,
} from "@repo/sdk";

type Listed = ListServerUpdatesResponseDto[number];

export function toListServerUpdatesQuery(): ListServerUpdatesQuery {
  return new ListServerUpdatesQuery();
}

export function toStartServerUpdateCommand({
  orgId,
  version,
}: StartServerUpdateInput): StartServerUpdateCommand {
  return new StartServerUpdateCommand({ orgId, version });
}

export function toAcknowledgeServerUpdateCommand({
  orgId,
}: AcknowledgeServerUpdateInput): AcknowledgeServerUpdateCommand {
  return new AcknowledgeServerUpdateCommand({ orgId });
}

function toOffered(offered: Listed["offered"]): OfferedServerUpdate {
  if (offered === null) return null;
  return {
    version: offered.version,
    url: offered.url,
    breaking: toBreakingChanges(offered.breaking),
    outdatedDevices: offered.outdatedDevices,
  };
}

function toProgress(progress: Listed["progress"]): ServerUpdateProgress {
  if (progress === null) return null;
  return {
    from: progress.from,
    to: progress.to,
    phase: progress.phase,
    failure: progress.failure,
  };
}

export function toServerUpdates(
  listed: ListServerUpdatesResponseDto,
): ServerUpdates {
  return {
    updates: listed.map((update) => ({
      orgId: update.orgId,
      organisation: update.organisation,
      version: update.version,
      way: update.way,
      offered: toOffered(update.offered),
      progress: toProgress(update.progress),
    })),
  };
}

export function toServerUpdateDone(_done: void): ServerUpdateDone {
  return null;
}
