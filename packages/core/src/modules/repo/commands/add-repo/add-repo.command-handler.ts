import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import {
  FOLDER_PICKER_PORT,
  type FolderPickerPort,
} from "@repo/core/modules/repo/adapters/folder-picker/folder-picker.port";
import { AddRepoCommand } from "@repo/core/modules/repo/commands/add-repo/add-repo.command";
import type { AddRepoResponseDto } from "@repo/core/modules/repo/commands/add-repo/add-repo.response.dto";
import { RepoAddingService } from "@repo/core/modules/repo/services/repo-adding/repo-adding.service";

@CommandHandler(AddRepoCommand)
@Injectable()
export class AddRepoCommandHandler implements ICommandHandler<AddRepoCommand> {
  public constructor(
    @Inject(FOLDER_PICKER_PORT) private readonly picker: FolderPickerPort,
    private readonly adding: RepoAddingService,
  ) {}

  public async execute(
    _command: AddRepoCommand,
  ): Promise<AddRepoResponseDto | null> {
    const folder = await this.picker.pick();
    return folder === null ? null : this.adding.add(folder);
  }
}
