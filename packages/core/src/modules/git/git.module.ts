import { Module } from "@nestjs/common";
import type { HostPlatform } from "@repo/core/modules/config/config.config";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CliGitHistoryAdapter } from "@repo/core/modules/git/adapters/git-history/cli-git-history.adapter";
import { FakeGitHistoryAdapter } from "@repo/core/modules/git/adapters/git-history/fake-git-history.adapter";
import {
  GIT_HISTORY_PORT,
  type GitHistoryPort,
} from "@repo/core/modules/git/adapters/git-history/git-history.port";
import { CliGitStorageAdapter } from "@repo/core/modules/git/adapters/git-storage/cli-git-storage.adapter";
import { FakeGitStorageAdapter } from "@repo/core/modules/git/adapters/git-storage/fake-git-storage.adapter";
import {
  GIT_STORAGE_PORT,
  type GitStoragePort,
} from "@repo/core/modules/git/adapters/git-storage/git-storage.port";
import { CliGitSwitchAdapter } from "@repo/core/modules/git/adapters/git-switch/cli-git-switch.adapter";
import { FakeGitSwitchAdapter } from "@repo/core/modules/git/adapters/git-switch/fake-git-switch.adapter";
import {
  GIT_SWITCH_PORT,
  type GitSwitchPort,
} from "@repo/core/modules/git/adapters/git-switch/git-switch.port";
import { CliGitAdapter } from "@repo/core/modules/git/adapters/git/cli-git.adapter";
import { FakeGitAdapter } from "@repo/core/modules/git/adapters/git/fake-git.adapter";
import {
  GIT_PORT,
  type GitPort,
} from "@repo/core/modules/git/adapters/git/git.port";
import { GitService } from "@repo/core/modules/git/git.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const NEEDS_DEVELOPER_TOOLS: Record<HostPlatform, boolean> = {
  darwin: true,
  linux: false,
};

@Module({
  providers: [
    {
      provide: GIT_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
        shell: ShellEnvironmentService,
        logging: LoggingService,
      ): GitPort =>
        config.getAdapterMode() === "fake"
          ? new FakeGitAdapter()
          : new CliGitAdapter({
              processes,
              shell,
              logger: logging.child({ context: "git" }),
              needsDeveloperTools:
                NEEDS_DEVELOPER_TOOLS[config.getHostPlatform()],
            }),
      inject: [
        CoreConfigService,
        ProcessService,
        ShellEnvironmentService,
        LoggingService,
      ],
    },
    {
      provide: GIT_SWITCH_PORT,
      useFactory: (
        git: GitPort,
        config: CoreConfigService,
        processes: ProcessService,
        shell: ShellEnvironmentService,
        logging: LoggingService,
      ): GitSwitchPort =>
        git instanceof FakeGitAdapter
          ? new FakeGitSwitchAdapter(git)
          : new CliGitSwitchAdapter({
              processes,
              shell,
              logger: logging.child({ context: "git" }),
              needsDeveloperTools:
                NEEDS_DEVELOPER_TOOLS[config.getHostPlatform()],
            }),
      inject: [
        GIT_PORT,
        CoreConfigService,
        ProcessService,
        ShellEnvironmentService,
        LoggingService,
      ],
    },
    {
      provide: GIT_HISTORY_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
        shell: ShellEnvironmentService,
        logging: LoggingService,
      ): GitHistoryPort =>
        config.getAdapterMode() === "fake"
          ? new FakeGitHistoryAdapter()
          : new CliGitHistoryAdapter({
              processes,
              shell,
              logger: logging.child({ context: "git" }),
              needsDeveloperTools:
                NEEDS_DEVELOPER_TOOLS[config.getHostPlatform()],
            }),
      inject: [
        CoreConfigService,
        ProcessService,
        ShellEnvironmentService,
        LoggingService,
      ],
    },
    {
      provide: GIT_STORAGE_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
        shell: ShellEnvironmentService,
        logging: LoggingService,
      ): GitStoragePort =>
        config.getAdapterMode() === "fake"
          ? new FakeGitStorageAdapter()
          : new CliGitStorageAdapter({
              processes,
              shell,
              logger: logging.child({ context: "git" }),
              needsDeveloperTools:
                NEEDS_DEVELOPER_TOOLS[config.getHostPlatform()],
            }),
      inject: [
        CoreConfigService,
        ProcessService,
        ShellEnvironmentService,
        LoggingService,
      ],
    },
    GitService,
  ],
  exports: [GitService],
})
export class CoreGitModule {}
