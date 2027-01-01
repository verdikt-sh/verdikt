import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { UndoStoragePolicyCommand } from "@repo/core/modules/insights/commands/undo-storage-policy/undo-storage-policy.command";
import type { UndoStoragePolicyResponseDto } from "@repo/core/modules/insights/commands/undo-storage-policy/undo-storage-policy.response.dto";
import {
  StorageNothingPendingException,
  StoragePolicyChangedException,
} from "@repo/core/modules/insights/domain/insights/insights.exceptions";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";

@CommandHandler(UndoStoragePolicyCommand)
@Injectable()
export class UndoStoragePolicyCommandHandler implements ICommandHandler<UndoStoragePolicyCommand> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: UndoStoragePolicyCommand): Promise<UndoStoragePolicyResponseDto> {
    const { orgId, ...undo } = props;
    return this.server.offered.storage({
      orgId,
      needsPolicies: true,
      send: (storage, session) => storage.undoPolicy(session, undo),
      refusals: {
        forbidden: () =>
          new ServerNotAllowedException("The server no longer allows this"),
        "nothing-pending": () =>
          new StorageNothingPendingException(
            "No deletion waits for this kind any more",
          ),
        "policy-changed": () =>
          new StoragePolicyChangedException(
            "The policy changed since it was read",
          ),
      },
    });
  }
}
