import type {
  ServerUpdate,
  StartServerUpdateInput,
} from "@repo/server-contract/server-update.contract";

import type { Viewer } from "~/access/viewer";
import { StartServerUpdateCommand } from "~/server-update/commands/start-server-update/start-server-update.command";
import { GetServerUpdateQuery } from "~/server-update/queries/get-server-update/get-server-update.query";
import type { GetServerUpdateResponseDto } from "~/server-update/queries/get-server-update/get-server-update.response.dto";

export function toGetServerUpdateQuery(): GetServerUpdateQuery {
  return new GetServerUpdateQuery();
}

export function toStartServerUpdateCommand(
  { version }: StartServerUpdateInput,
  viewer: Viewer,
): StartServerUpdateCommand {
  return new StartServerUpdateCommand({ memberId: viewer.memberId, version });
}

export function toServerUpdate({
  version,
  way,
  run,
  appVersions,
}: GetServerUpdateResponseDto): ServerUpdate {
  return {
    version,
    way,
    run:
      run === null
        ? null
        : {
            version: run.version,
            digest: run.digest,
            state: run.state,
            startedAt: run.startedAt?.toISOString() ?? null,
            failure: run.failure,
          },
    appVersions: appVersions.map((count) => ({
      version: count.version,
      devices: count.devices,
    })),
  };
}
