import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SetStorageLimitCommand } from "@repo/core/modules/insights/commands/set-storage-limit/set-storage-limit.command";
import type { SetStorageLimitResponseDto } from "@repo/core/modules/insights/commands/set-storage-limit/set-storage-limit.response.dto";
import { StoragePolicyChangedException } from "@repo/core/modules/insights/domain/insights/insights.exceptions";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";

@CommandHandler(SetStorageLimitCommand)
@Injectable()
export class SetStorageLimitCommandHandler implements ICommandHandler<SetStorageLimitCommand> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: SetStorageLimitCommand): Promise<SetStorageLimitResponseDto> {
    const { orgId, ...change } = props;
    return this.server.offered.storage({
      orgId,
      needsPolicies: true,
      send: (storage, session) => storage.setLimit(session, change),
      refusals: {
        forbidden: () =>
          new ServerNotAllowedException("The server no longer allows this"),
        "policy-changed": () =>
          new StoragePolicyChangedException(
            "The limit changed since it was read",
          ),
      },
    });
  }
}
