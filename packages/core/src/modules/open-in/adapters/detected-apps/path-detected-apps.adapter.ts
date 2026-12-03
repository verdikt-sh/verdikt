import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

import type { DetectedAppsPort } from "@repo/core/modules/open-in/adapters/detected-apps/detected-apps.port";
import type { OpenInApp } from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import type { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export class PathDetectedAppsAdapter implements DetectedAppsPort {
  public constructor(
    private readonly shell: Pick<
      ShellEnvironmentService,
      "agentEnvironment" | "whenUsable"
    >,
  ) {}

  public async detect(
    apps: readonly OpenInApp[],
  ): Promise<readonly string[] | null> {
    await this.shell.whenUsable();
    const folders = (this.shell.agentEnvironment({}).PATH ?? "")
      .split(":")
      .filter((folder) => isAbsolute(folder));
    const present = await Promise.all(
      apps.map((app) => this.isPresent(app, folders)),
    );
    return apps.filter((_, index) => present[index]).map((app) => app.id);
  }

  private async isPresent(
    app: OpenInApp,
    folders: readonly string[],
  ): Promise<boolean> {
    if (app.command === null) {
      return true;
    }
    const [program = ""] = app.command.split(" ");
    const found = await Promise.all(
      folders.map((folder) => isRunnableFile(join(folder, program))),
    );
    return found.includes(true);
  }
}

async function isRunnableFile(path: string): Promise<boolean> {
  try {
    const [found] = await Promise.all([
      stat(path),
      access(path, constants.X_OK),
    ]);
    return found.isFile();
  } catch {
    return false;
  }
}
