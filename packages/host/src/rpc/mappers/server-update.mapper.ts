import { AcknowledgeServerUpdateCommand } from "@repo/core/modules/server-update/commands/acknowledge-server-update/acknowledge-server-update.command";
import { StartServerUpdateCommand } from "@repo/core/modules/server-update/commands/start-server-update/start-server-update.command";
import { GetServerUpdateQuery } from "@repo/core/modules/server-update/queries/get-server-update/get-server-update.query";
import type { GetServerUpdateResponseDto } from "@repo/core/modules/server-update/queries/get-server-update/get-server-update.response.dto";
import { toBreakingChanges } from "@repo/host/rpc/mappers/release.mapper";
import type {
  AcknowledgeServerUpdateInput,
  OfferedServerUpdate,
  ReadServerUpdateInput,
  ServerUpdateDone,
  ServerUpdateProgress,
  ServerUpdateRead,
  StartServerUpdateInput,
} from "@repo/sdk";

type Read = NonNullable<GetServerUpdateResponseDto>;

export function toGetServerUpdateQuery({
  orgId,
}: ReadServerUpdateInput): GetServerUpdateQuery {
  return new GetServerUpdateQuery({ orgId });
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

function toOffered(offered: Read["offered"]): OfferedServerUpdate {
  if (offered === null) return null;
  return {
    version: offered.version,
    url: offered.url,
    breaking: toBreakingChanges(offered.breaking),
    outdatedDevices: offered.outdatedDevices,
  };
}

function toProgress(progress: Read["progress"]): ServerUpdateProgress {
  if (progress === null) return null;
  return {
    from: progress.from,
    to: progress.to,
    phase: progress.phase,
    failure: progress.failure,
    isWatched: progress.isWatched,
  };
}

export function toServerUpdateRead(
  update: GetServerUpdateResponseDto,
): ServerUpdateRead {
  if (update === null) return null;
  return {
    orgId: update.orgId,
    organisation: update.organisation,
    version: update.version,
    way: update.way,
    offered: toOffered(update.offered),
    progress: toProgress(update.progress),
  };
}

export function toServerUpdateDone(_done: void): ServerUpdateDone {
  return null;
}
