import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SetStoragePolicyCommand } from "@repo/core/modules/insights/commands/set-storage-policy/set-storage-policy.command";
import type { SetStoragePolicyResponseDto } from "@repo/core/modules/insights/commands/set-storage-policy/set-storage-policy.response.dto";
import {
  StorageConfirmationNeededException,
  StoragePolicyChangedException,
} from "@repo/core/modules/insights/domain/insights/insights.exceptions";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";

@CommandHandler(SetStoragePolicyCommand)
@Injectable()
export class SetStoragePolicyCommandHandler implements ICommandHandler<SetStoragePolicyCommand> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: SetStoragePolicyCommand): Promise<SetStoragePolicyResponseDto> {
    const { orgId, ...change } = props;
    return this.server.callInsights({
      orgId,
      send: (insights, session) => insights.setStoragePolicy(session, change),
      refusals: {
        forbidden: () =>
          new ServerNotAllowedException("The server no longer allows this"),
        "confirmation-needed": () =>
          new StorageConfirmationNeededException(
            "The change deletes something and has to be confirmed",
          ),
        "policy-changed": () =>
          new StoragePolicyChangedException(
            "The policy changed since it was read",
          ),
      },
    });
  }
}
