import { dirname, isAbsolute, join, normalize } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  COMMAND_FOLDER_PORT,
  type CommandFolderPort,
} from "@repo/core/modules/command-install/adapters/command-folder/command-folder.port";
import {
  CommandLauncherInTheWayException,
  CommandLauncherNotWrittenException,
  CommandLauncherUnavailableException,
} from "@repo/core/modules/command-install/domain/command-launcher/command-launcher.exceptions";
import type {
  CommandLauncher,
  CommandLauncherTarget,
} from "@repo/core/modules/command-install/domain/command-launcher/command-launcher.types";
import { CommandLauncherDomainService } from "@repo/core/modules/command-install/domain/services/command-launcher/command-launcher.domain-service";
import type { ReleaseChannel } from "@repo/core/modules/config/config.config";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const NAMES: Record<ReleaseChannel, string> = {
  stable: "verdikt",
  beta: "verdikt-beta",
  test: "verdikt-test",
  dev: "verdikt-dev",
};

const SHARED_FOLDERS: Record<ReleaseChannel, string | null> = {
  stable: "/usr/local/bin",
  beta: "/usr/local/bin",
  test: null,
  dev: null,
};

const USER_FOLDER = join(".local", "bin");

function foldersOf(path: string): string[] {
  return [
    ...new Set(
      path
        .split(":")
        .filter((folder) => isAbsolute(folder))
        .map((folder) => normalize(folder).replace(/(?<=.)\/$/u, "")),
    ),
  ];
}

@Injectable()
export class CommandLauncherPlaceService {
  public constructor(
    @Inject(COMMAND_FOLDER_PORT) private readonly folders: CommandFolderPort,
    private readonly launchers: CommandLauncherDomainService,
    private readonly shell: ShellEnvironmentService,
    private readonly config: CoreConfigService,
  ) {}

  public async find(): Promise<CommandLauncher> {
    const { path, home, shell } = await this.shell.terminal();
    const name = NAMES[this.config.getReleaseChannel()];
    const onPath = foldersOf(path);
    const user = join(home, USER_FOLDER);
    const looked = [...new Set([...onPath, user])].map((folder) =>
      join(folder, name),
    );
    const seen = await this.folders.see(looked);
    const at = seen.findIndex((file) => file !== null);
    const file =
      looked[at] ?? join(await this.targetFolder(onPath, user), name);
    const folder = dirname(file);
    return {
      name,
      file,
      state: this.launchers.stateOf(seen[at] ?? null, this.target()),
      onPath: onPath.includes(folder),
      pathLine: onPath.includes(folder)
        ? null
        : this.launchers.pathLineOf({ folder, home, shell }),
    };
  }

  public async install(): Promise<CommandLauncher> {
    const target = this.target();
    if (target === null) {
      throw new CommandLauncherUnavailableException();
    }
    const { state, file } = await this.find();
    if (state === "in-the-way") {
      throw new CommandLauncherInTheWayException(file);
    }
    const written = await this.folders.write({
      file,
      text: this.launchers.scriptOf(target),
      replaces: state !== "absent",
    });
    if (written === "taken") {
      throw new CommandLauncherInTheWayException(file);
    }
    if (written === "refused") {
      throw new CommandLauncherNotWrittenException(file);
    }
    return this.find();
  }

  public async remove(): Promise<CommandLauncher> {
    const { state, file } = await this.find();
    if (state === "in-the-way") {
      throw new CommandLauncherInTheWayException(file);
    }
    if (state !== "absent" && !(await this.folders.remove(file))) {
      throw new CommandLauncherNotWrittenException(file);
    }
    return this.find();
  }

  private async targetFolder(
    onPath: readonly string[],
    user: string,
  ): Promise<string> {
    const shared = SHARED_FOLDERS[this.config.getReleaseChannel()];
    return !onPath.includes(user) &&
      shared !== null &&
      onPath.includes(shared) &&
      (await this.folders.isWritable(shared))
      ? shared
      : user;
  }

  private target(): CommandLauncherTarget | null {
    const executable = this.config.getAgentCommandExecutable();
    const client = this.config.getCommandClient();
    const database = this.config.findSqlitePath();
    return executable === null || client === null || database === null
      ? null
      : {
          name: NAMES[this.config.getReleaseChannel()],
          executable,
          client,
          dataFolder: dirname(database),
          opens: this.config.getReleaseChannel() !== "dev",
        };
  }
}
