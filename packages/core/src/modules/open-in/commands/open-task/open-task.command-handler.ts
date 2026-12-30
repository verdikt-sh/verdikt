import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  OPEN_IN_DISK_PORT,
  type OpenInDiskPort,
} from "@repo/core/modules/open-in/adapters/open-in-disk/open-in-disk.port";
import { OpenTaskCommand } from "@repo/core/modules/open-in/commands/open-task/open-task.command";
import type { OpenTaskResponseDto } from "@repo/core/modules/open-in/commands/open-task/open-task.response.dto";
import {
  OpenInFolderMissingException,
  OpenInWorktreeNotReadyException,
} from "@repo/core/modules/open-in/domain/open-in/open-in.exceptions";
import { OpenInLaunchDomainService } from "@repo/core/modules/open-in/domain/services/open-in-launch/open-in-launch.domain-service";
import { OpenInListDomainService } from "@repo/core/modules/open-in/domain/services/open-in-list/open-in-list.domain-service";
import { OpenInLauncherService } from "@repo/core/modules/open-in/services/open-in-launcher/open-in-launcher.service";
import { OpenInReaderService } from "@repo/core/modules/open-in/services/open-in-reader/open-in-reader.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@CommandHandler(OpenTaskCommand)
@Injectable()
export class OpenTaskCommandHandler implements ICommandHandler<OpenTaskCommand> {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly reader: OpenInReaderService,
    private readonly list: OpenInListDomainService,
    private readonly launch: OpenInLaunchDomainService,
    private readonly launches: OpenInLauncherService,
    @Inject(OPEN_IN_DISK_PORT) private readonly disk: OpenInDiskPort,
  ) {}

  public async execute({
    props,
  }: OpenTaskCommand): Promise<OpenTaskResponseDto> {
    const place = await this.worktrees.placeOf(props.taskId);
    if (place === null) {
      throw new OpenInWorktreeNotReadyException(
        "the worktree of the task is not ready",
        { metadata: { taskId: props.taskId } },
      );
    }
    const folder = await this.disk.resolve(place.path);
    if (folder?.kind !== "directory") {
      throw new OpenInFolderMissingException(
        "the folder of the task is missing",
        { metadata: { taskId: props.taskId } },
      );
    }
    const target = this.list.targetOf(await this.reader.stored(), props.itemId);
    if (target === null) {
      throw new ArgumentInvalidException(
        "the item is neither an app Verdikt knows nor a custom command",
      );
    }
    await this.launches.open({
      target,
      path: place.path,
      worktree: place.path,
    });
    return { shown: this.launch.shown(target, this.disk.shown(place.path)) };
  }
}
