import { constants } from "node:fs";
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import { ENV_FILE_PORT } from "@repo/core/modules/flow-secret/adapters/env-file/env-file.port";
import { NodeEnvFileAdapter } from "@repo/core/modules/flow-secret/adapters/env-file/node-env-file.adapter";
import { FakeGitHistoryAdapter } from "@repo/core/modules/git/adapters/git-history/fake-git-history.adapter";
import { GIT_HISTORY_PORT } from "@repo/core/modules/git/adapters/git-history/git-history.port";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { InMemoryProcessRegistryAdapter } from "@repo/core/modules/process/adapters/process-registry/in-memory-process-registry.adapter";
import { PROCESS_REGISTRY_PORT } from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import { NodeProcessAdapter } from "@repo/core/modules/process/adapters/process/node-process.adapter";
import { PROCESS_PORT } from "@repo/core/modules/process/adapters/process/process.port";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { FakeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/fake-shell-environment.adapter";
import { SHELL_ENVIRONMENT_PORT } from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";
import { NodeToolDiskAdapter } from "@repo/core/modules/tool/adapters/tool-disk/node-tool-disk.adapter";
import { TOOL_DISK_PORT } from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import type { ToolQuestionResponseDto } from "@repo/core/modules/tool/mappers/tool-question.response.dto";
import { CoreToolModule } from "@repo/core/modules/tool/tool.module";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { hostPlatform } from "@repo/core/test-utils/platform-testing";
import {
  bootTaskCreation,
  type TaskCreationBed,
  type TaskCreationBedOptions,
} from "@repo/core/test-utils/task-creation-testing";

const EXECUTABLE = 0o755;

class PathShellAdapter extends FakeShellEnvironmentAdapter {
  public beforeSearch: (() => Promise<void>) | null = null;

  public override async runnable(path: string): Promise<boolean> {
    const before = this.beforeSearch;
    this.beforeSearch = null;
    await before?.();
    return isRunnable(path);
  }
}

class HomedToolDiskAdapter extends NodeToolDiskAdapter {
  public constructor(private readonly folder: string) {
    super(new FakeLoggerAdapter());
  }

  public override home(): string {
    return this.folder;
  }
}

async function isRunnable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export interface RealToolBed extends TaskCreationBed {
  tools: ToolService;
  top: string;
  root: string;
  bin: string;
  shell: PathShellAdapter;
  repoId: string;
  put: (path: string, content: string) => Promise<string>;
}

export interface RealToolBedOptions {
  top: string;
  imports?: NonNullable<TaskCreationBedOptions["imports"]>;
  folders?: readonly string[];
  launch?: Readonly<Record<string, string>>;
  overrides?: NonNullable<TaskCreationBedOptions["overrides"]>;
}

export type AskedToolQuestion = ToolQuestionResponseDto;

export type ToolAnswer = Parameters<ToolService["answer"]>[0];

export async function openToolQuestions(
  tools: ToolService,
): Promise<AskedToolQuestion[]> {
  const stream = tools.watchQuestions({});
  const next = await stream.next();
  await stream.return(undefined);
  return next.done === true ? [] : next.value.questions;
}

export async function hasProgram(name: string): Promise<boolean> {
  const found = await Promise.all(
    (process.env.PATH ?? "")
      .split(delimiter)
      .map((folder) => isRunnable(join(folder, name))),
  );
  return found.includes(true);
}

export async function realToolsFolder(): Promise<string> {
  return realpath(await mkdtemp(join(tmpdir(), "verdikt-tools-")));
}

export async function bootRealTools({
  top,
  imports = [],
  folders = [],
  launch = {},
  overrides = [],
}: RealToolBedOptions): Promise<RealToolBed> {
  const root = join(top, "a repo");
  const home = join(top, "home");
  const bin = join(top, "bin");
  await Promise.all(
    [root, home, bin].map((folder) => mkdir(folder, { recursive: true })),
  );
  const shell = new PathShellAdapter();
  shell.launchEnv = {
    ...launch,
    PATH: [...folders, bin, process.env.PATH ?? ""].join(delimiter),
    HOME: home,
  };
  const port = new NodeProcessAdapter(new FakeLoggerAdapter(), hostPlatform());
  await port.onModuleInit();
  const bed = await bootTaskCreation({
    dialect: new SqliteDatabaseDialectAdapter({
      filename: join(top, "verdikt.sqlite"),
    }),
    env: { VERDIKT_SHELL_ENV: "skip" },
    imports: [CoreToolModule, ...imports],
    overrides: [
      { provide: TOOL_DISK_PORT, useValue: new HomedToolDiskAdapter(home) },
      { provide: GIT_HISTORY_PORT, useValue: new FakeGitHistoryAdapter() },
      { provide: ENV_FILE_PORT, useValue: new NodeEnvFileAdapter() },
      { provide: SHELL_ENVIRONMENT_PORT, useValue: shell },
      { provide: PROCESS_PORT, useValue: port },
      {
        provide: PROCESS_REGISTRY_PORT,
        useValue: new InMemoryProcessRegistryAdapter(),
      },
      ...overrides,
    ],
  });
  await bed.module.get(ProcessService, { strict: false }).whenReady();
  return {
    ...bed,
    tools: bed.module.get(ToolService),
    top,
    root,
    bin,
    shell,
    repoId: await bed.seedRepo(root),
    put: async (path, content) => {
      const file = join(top, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, content);
      await chmod(file, EXECUTABLE);
      return file;
    },
  };
}
