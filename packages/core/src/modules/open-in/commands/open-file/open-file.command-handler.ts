import { isAbsolute, join, sep } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import {
  OPEN_IN_DISK_PORT,
  type OpenInDiskPort,
} from "@repo/core/modules/open-in/adapters/open-in-disk/open-in-disk.port";
import {
  OpenFileCommand,
  type OpenWith,
} from "@repo/core/modules/open-in/commands/open-file/open-file.command";
import type { OpenFileResponseDto } from "@repo/core/modules/open-in/commands/open-file/open-file.response.dto";
import {
  OpenInFolderMissingException,
  OpenInWorktreeNotReadyException,
} from "@repo/core/modules/open-in/domain/open-in/open-in.exceptions";
import type { ResolvedPath } from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import {
  type OpenedFile,
  OpenInService,
} from "@repo/core/modules/open-in/open-in.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

const NOT_FOUND: OpenFileResponseDto = {
  outcome: "not-found",
  name: null,
  shown: null,
};

@CommandHandler(OpenFileCommand)
@Injectable()
export class OpenFileCommandHandler implements ICommandHandler<OpenFileCommand> {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly openIn: OpenInService,
    @Inject(OPEN_IN_DISK_PORT) private readonly disk: OpenInDiskPort,
  ) {}

  public async execute({
    props,
  }: OpenFileCommand): Promise<OpenFileResponseDto> {
    const place = await this.worktrees.placeOf(props.taskId);
    if (place === null) {
      throw new OpenInWorktreeNotReadyException(
        "the worktree of the task is not ready",
        { metadata: { taskId: props.taskId } },
      );
    }
    const root = await this.disk.resolve(place.path);
    if (root?.kind !== "directory") {
      throw new OpenInFolderMissingException(
        "the folder of the task is missing",
        { metadata: { taskId: props.taskId } },
      );
    }
    const file = await this.disk.resolve(
      isAbsolute(props.path) ? props.path : join(place.path, props.path),
    );
    if (!this.isFileUnder(file, root.real)) {
      return NOT_FOUND;
    }
    const opened = await this.opened({
      using: props.with,
      path: file.real,
      cwd: place.path,
    });
    return { outcome: "opened", ...opened };
  }

  private opened({
    using,
    path,
    cwd,
  }: {
    using: OpenWith | null;
    path: string;
    cwd: string;
  }): Promise<OpenedFile> {
    if (using === "default-app") {
      return this.openIn.openInDefaultApp(path);
    }
    if (using === "file-manager") {
      return this.openIn.reveal(path);
    }
    return this.openIn.openInEditor({ path, cwd });
  }

  private isFileUnder(
    file: ResolvedPath | null,
    root: string,
  ): file is ResolvedPath {
    return file?.kind === "file" && file.real.startsWith(`${root}${sep}`);
  }
}
