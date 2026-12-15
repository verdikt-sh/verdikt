import { readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import type { Logger } from "@repo/logging/logger";

const TRANSLOCATION_FOLDER = "/AppTranslocation/";
const APPLICATIONS_FOLDER = "/Applications";
const BUNDLE_ID = /<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/;

export type MoveConflict = "exists" | "existsAndRunning";

export type ApplicationsFolderApp = {
  moveToApplicationsFolder(options: {
    conflictHandler(conflict: MoveConflict): boolean;
  }): boolean;
};

export type ApplicationsFolderMoveOptions = {
  logger: Pick<Logger, "info" | "warn" | "error">;
  appId: string | null;
  execPath: string;
  app: ApplicationsFolderApp;
  ask(): Promise<boolean>;
  readFile(path: string): Promise<string>;
};

export function isTranslocated(execPath: string): boolean {
  return execPath.includes(TRANSLOCATION_FOLDER);
}

export function bundleIdOf(plist: string): string | null {
  return BUNDLE_ID.exec(plist)?.[1]?.trim() ?? null;
}

export function bundlePathOf(execPath: string): string {
  return dirname(dirname(dirname(execPath)));
}

export async function readText(path: string): Promise<string> {
  return readFile(path, "utf8");
}

export class ApplicationsFolderMove {
  private declined = false;

  public constructor(private readonly options: ApplicationsFolderMoveOptions) {}

  public async offer(): Promise<void> {
    if (this.declined) {
      return;
    }
    if (!(await this.options.ask())) {
      this.declined = true;
      this.options.logger.info("move to the Applications folder declined");
      return;
    }
    await this.move();
  }

  public async move(): Promise<void> {
    const { logger } = this.options;
    const target = join(
      APPLICATIONS_FOLDER,
      basename(bundlePathOf(this.options.execPath)),
    );
    const found = await this.bundleIdAt(target);
    try {
      const moved = this.options.app.moveToApplicationsFolder({
        conflictHandler: (conflict) =>
          this.replaces({ target, found, conflict }),
      });
      if (!moved) {
        logger.warn("app not moved to the Applications folder", { target });
      }
    } catch (error) {
      logger.error("moving the app to the Applications folder failed", {
        target,
        err: error,
      });
    }
  }

  private replaces(seen: {
    target: string;
    found: string | null;
    conflict: MoveConflict;
  }): boolean {
    const { target, found, conflict } = seen;
    if (found !== null && found === this.options.appId) {
      return true;
    }
    this.options.logger.warn(
      "another app holds this name in the Applications folder, left in place",
      { target, conflict, bundleId: found },
    );
    return false;
  }

  private async bundleIdAt(target: string): Promise<string | null> {
    try {
      return bundleIdOf(
        await this.options.readFile(join(target, "Contents", "Info.plist")),
      );
    } catch {
      return null;
    }
  }
}
