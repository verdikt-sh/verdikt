import { Inject, Injectable } from "@nestjs/common";
import {
  LAUNCHER_PORT,
  type LauncherPort,
} from "@repo/core/modules/open-in/adapters/launcher/launcher.port";
import {
  OPEN_IN_DISK_PORT,
  type OpenInDiskPort,
} from "@repo/core/modules/open-in/adapters/open-in-disk/open-in-disk.port";
import { OpenInProgramRefusedException } from "@repo/core/modules/open-in/domain/open-in/open-in.exceptions";
import type { LaunchTarget } from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import { OpenInLaunchDomainService } from "@repo/core/modules/open-in/domain/services/open-in-launch/open-in-launch.domain-service";
import { ProgramFileDomainService } from "@repo/core/modules/open-in/domain/services/program-file/program-file.domain-service";

export interface LaunchInput {
  target: LaunchTarget;
  path: string;
  worktree: string;
}

@Injectable()
export class OpenInLauncherService {
  public constructor(
    private readonly launch: OpenInLaunchDomainService,
    private readonly programs: ProgramFileDomainService,
    @Inject(LAUNCHER_PORT) private readonly launcher: LauncherPort,
    @Inject(OPEN_IN_DISK_PORT) private readonly disk: OpenInDiskPort,
  ) {}

  public async open({ target, path, worktree }: LaunchInput): Promise<void> {
    const opened = this.launch.letsTheSystemChoose(target)
      ? await this.withoutProgram(target, path)
      : path;
    const outcome = await this.launcher.launch(
      this.launch.plan({ target, path: opened, worktree }),
    );
    this.launch.settle(target, outcome);
  }

  private async withoutProgram(
    target: LaunchTarget,
    path: string,
  ): Promise<string> {
    const inspected = (await this.disk.inspect(path)) ?? {
      real: path,
      kind: "file",
      isExecutable: false,
      firstBytes: "",
    };
    if (this.programs.isProgram(inspected)) {
      throw new OpenInProgramRefusedException(
        "Verdikt doesn't open programs or installers, show the file in the file manager instead",
        { metadata: { itemId: target.id } },
      );
    }
    return inspected.real;
  }
}
