import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { DetectedAppsPort } from "@repo/core/modules/open-in/adapters/detected-apps/detected-apps.port";
import type { OpenInApp } from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import type { ProcessService } from "@repo/core/modules/process/process.service";

const OSASCRIPT = "/usr/bin/osascript";
const DETECTION_TIMEOUT_MS = 2000;
const FIND_APPLICATIONS = `function run(bundleIds) {
  ObjC.import("AppKit");
  const workspace = $.NSWorkspace.sharedWorkspace;
  return bundleIds
    .filter((bundleId) => !workspace.URLForApplicationWithBundleIdentifier(bundleId).isNil())
    .join("\\n");
}`;

export class LaunchServicesDetectedAppsAdapter implements DetectedAppsPort {
  public constructor(
    private readonly processes: Pick<ProcessService, "readOutput">,
    private readonly logger: Pick<LoggerPort, "warn">,
  ) {}

  public async detect(
    apps: readonly OpenInApp[],
  ): Promise<readonly string[] | null> {
    const bundleIds = apps.flatMap((app) =>
      app.bundleId === null ? [] : [app.bundleId],
    );
    try {
      const { exit, output } = await this.processes.readOutput({
        owner: { kind: "open-in", id: "detected-apps" },
        command: OSASCRIPT,
        args: ["-l", "JavaScript", "-e", FIND_APPLICATIONS, ...bundleIds],
        cwd: "/",
        timeoutMs: DETECTION_TIMEOUT_MS,
      });
      if (exit.code !== 0) {
        this.logger.warn("the apps of the catalog could not be detected", {
          code: exit.code,
          signal: exit.signal,
          error: exit.error,
        });
        return null;
      }
      const found = new Set(output.split("\n").map((line) => line.trim()));
      return apps
        .filter((app) => app.bundleId !== null && found.has(app.bundleId))
        .map((app) => app.id);
    } catch (error) {
      this.logger.warn("the apps of the catalog could not be detected", {
        err: error,
      });
      return null;
    }
  }
}
