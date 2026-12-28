import { isAbsolute } from "node:path";

import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { AddRepoFolderCommand } from "@repo/core/modules/repo/commands/add-repo-folder/add-repo-folder.command";
import type { AddRepoResponseDto } from "@repo/core/modules/repo/commands/add-repo/add-repo.response.dto";
import { RepoAddingService } from "@repo/core/modules/repo/services/repo-adding/repo-adding.service";

@CommandHandler(AddRepoFolderCommand)
@Injectable()
export class AddRepoFolderCommandHandler implements ICommandHandler<AddRepoFolderCommand> {
  public constructor(private readonly adding: RepoAddingService) {}

  public async execute({
    props: { path },
  }: AddRepoFolderCommand): Promise<AddRepoResponseDto> {
    if (!isAbsolute(path)) {
      throw new ArgumentInvalidException("a folder is given by its full path", {
        metadata: { path },
      });
    }
    return this.adding.add(path);
  }
}
