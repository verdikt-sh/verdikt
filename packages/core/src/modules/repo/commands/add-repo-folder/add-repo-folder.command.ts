import { Command } from "@nestjs/cqrs";
import type { AddRepoResponseDto } from "@repo/core/modules/repo/commands/add-repo/add-repo.response.dto";

export interface AddRepoFolderProps {
  path: string;
}

export class AddRepoFolderCommand extends Command<AddRepoResponseDto> {
  public constructor(public readonly props: AddRepoFolderProps) {
    super();
  }
}
