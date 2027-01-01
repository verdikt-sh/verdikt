import { dirname } from "node:path";

import type {
  DynamicModule,
  INestApplicationContext,
  InjectionToken,
  Type,
} from "@nestjs/common";
import { CommandBus, CqrsModule, EventBus, QueryBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CLAUDE_CODE_PORT } from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import type { ProbeAnswer } from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";
import {
  FakeClaudeCodeAdapter,
  type FakeClaudeCodeFile,
} from "@repo/core/modules/claude-code/adapters/claude-code/fake-claude-code.adapter";
import type { FakeClockAdapter } from "@repo/core/modules/clock/adapters/clock/fake-clock.adapter";
import type { DatabaseDialectPort } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";
import { CommandStoredFilesAdapter } from "@repo/core/modules/device-storage/adapters/stored-files/command-stored-files.adapter";
import { STORED_FILES_PORT } from "@repo/core/modules/device-storage/adapters/stored-files/stored-files.port";
import { FakeFileWatcherAdapter } from "@repo/core/modules/file-watcher/adapters/file-watcher/fake-file-watcher.adapter";
import { FILE_WATCHER_PORT } from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
import { CliGitStorageAdapter } from "@repo/core/modules/git/adapters/git-storage/cli-git-storage.adapter";
import { GIT_STORAGE_PORT } from "@repo/core/modules/git/adapters/git-storage/git-storage.port";
import { CliGitSwitchAdapter } from "@repo/core/modules/git/adapters/git-switch/cli-git-switch.adapter";
import { GIT_SWITCH_PORT } from "@repo/core/modules/git/adapters/git-switch/git-switch.port";
import { CliGitAdapter } from "@repo/core/modules/git/adapters/git/cli-git.adapter";
import { FAKE_HEAD } from "@repo/core/modules/git/adapters/git/fake-git-tree.mapper";
import {
  FAKE_GIT,
  FakeGitAdapter,
  type FakeGitRepositoryInput,
} from "@repo/core/modules/git/adapters/git/fake-git.adapter";
import { GIT_PORT } from "@repo/core/modules/git/adapters/git/git.port";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { FakeProcessAdapter } from "@repo/core/modules/process/adapters/process/fake-process.adapter";
import { PROCESS_PORT } from "@repo/core/modules/process/adapters/process/process.port";
import { CoreProcessModule } from "@repo/core/modules/process/process.module";
import type { ProcessService } from "@repo/core/modules/process/process.service";
import { FakeFolderPickerAdapter } from "@repo/core/modules/repo/adapters/folder-picker/fake-folder-picker.adapter";
import { FOLDER_PICKER_PORT } from "@repo/core/modules/repo/adapters/folder-picker/folder-picker.port";
import { AddRepoCommand } from "@repo/core/modules/repo/commands/add-repo/add-repo.command";
import type { AddRepoResponseDto } from "@repo/core/modules/repo/commands/add-repo/add-repo.response.dto";
import {
  ChooseStartBranchCommand,
  type ChooseStartBranchProps,
} from "@repo/core/modules/repo/commands/choose-start-branch/choose-start-branch.command";
import {
  REPO_REPOSITORY,
  type RepoRepositoryPort,
} from "@repo/core/modules/repo/database/repo/repo.repository.port";
import { RepoAggregate } from "@repo/core/modules/repo/domain/repo/repo.aggregate";
import { CoreRepoModule } from "@repo/core/modules/repo/repo.module";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { SessionService } from "@repo/core/modules/session/session.service";
import { FakeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/fake-shell-environment.adapter";
import { SHELL_ENVIRONMENT_PORT } from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";
import {
  CreateTaskCommand,
  type CreateTaskSession,
} from "@repo/core/modules/task/commands/create-task/create-task.command";
import { RetryWorktreeCommand } from "@repo/core/modules/task/commands/retry-worktree/retry-worktree.command";
import {
  PICKED_UP_TASK_REPOSITORY,
  type PickedUpTaskRepositoryPort,
} from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository.port";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskAggregate } from "@repo/core/modules/task/domain/task/task.aggregate";
import { TaskCutLaunchService } from "@repo/core/modules/task/services/task-cut-launch/task-cut-launch.service";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import {
  type TaskResponseDto,
  TaskService,
} from "@repo/core/modules/task/task.service";
import { IGNORED_FILES_DISK_PORT } from "@repo/core/modules/worktree/adapters/ignored-files-disk/ignored-files-disk.port";
import { NodeIgnoredFilesDiskAdapter } from "@repo/core/modules/worktree/adapters/ignored-files-disk/node-ignored-files-disk.adapter";
import { InMemoryLockedCopiesDiskAdapter } from "@repo/core/modules/worktree/adapters/locked-copies-disk/in-memory-locked-copies-disk.adapter";
import { LOCKED_COPIES_DISK_PORT } from "@repo/core/modules/worktree/adapters/locked-copies-disk/locked-copies-disk.port";
import { NodeLockedCopiesDiskAdapter } from "@repo/core/modules/worktree/adapters/locked-copies-disk/node-locked-copies-disk.adapter";
import { InMemoryWorktreeDiskAdapter } from "@repo/core/modules/worktree/adapters/worktree-disk/in-memory-worktree-disk.adapter";
import { NodeWorktreeDiskAdapter } from "@repo/core/modules/worktree/adapters/worktree-disk/node-worktree-disk.adapter";
import { WORKTREE_DISK_PORT } from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { FakeWorktreeFilesAdapter } from "@repo/core/modules/worktree/adapters/worktree-files/fake-worktree-files.adapter";
import { WORKTREE_FILES_PORT } from "@repo/core/modules/worktree/adapters/worktree-files/worktree-files.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { LockedCopiesPathService } from "@repo/core/modules/worktree/services/locked-copies-path/locked-copies-path.service";
import {
  type CoreTestingModule,
  createCoreTestingModule,
} from "@repo/core/test-utils/core-testing";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { vi } from "vitest";

export { FAKE_GIT, FAKE_HEAD };

export const WITH_COMMAND = {
  VERDIKT_AGENT_COMMAND_EXECUTABLE: "/Applications/Verdikt",
  VERDIKT_COMMAND_CLIENT: "/Applications/cli/verdikt.cjs",
};

export function takesCommands(module: INestApplicationContext): void {
  module.get(SessionService, { strict: false }).answerHooksWith({
    commands: {
      run: () => Promise.resolve(),
      ended: () => Promise.resolve(),
    },
  });
}

export const FAKE_CLAUDE: FakeClaudeCodeFile = {
  path: "/fake/bin/claude",
  executable: true,
  prints: "2.4.1 (Claude Code)",
};

export interface TaskCreationBed {
  module: TestingModule;
  claudeCode: FakeClaudeCodeAdapter;
  clock: FakeClockAdapter;
  logger: FakeLoggerAdapter;
  git: FakeGitAdapter;
  disk: InMemoryWorktreeDiskAdapter;
  watcher: FakeFileWatcherAdapter;
  files: FakeWorktreeFilesAdapter;
  picker: FakeFolderPickerAdapter;
  shell: FakeShellEnvironmentAdapter;
  commands: CommandBus;
  queries: QueryBus;
  events: EventBus;
  worktreeRows: WorktreeRepositoryPort;
  addRepo: (repository: FakeGitRepositoryInput) => Promise<AddRepoResponseDto>;
  seedRepo: (root: string) => Promise<string>;
}

export interface TaskCreationBedOptions {
  dialect?: DatabaseDialectPort;
  env?: Record<string, string>;
  init?: boolean;
  beforeInit?: (app: Pick<CoreTestingModule, "module" | "clock">) => void;
  imports?: (Type | DynamicModule)[];
  models?: ProbeAnswer;
  overrides?: { provide: InjectionToken; useValue: unknown }[];
}

export interface RealGitAndDiskInput {
  processes: Pick<ProcessService, "run">;
  path: string;
  keptDocuments: string;
  env?: Record<string, string>;
}

type Override = NonNullable<TaskCreationBedOptions["overrides"]>[number];

export function realGitAndDisk({
  processes,
  path,
  keptDocuments,
  env = {},
}: RealGitAndDiskInput): Override[] {
  const shell = new FakeShellEnvironmentAdapter();
  shell.launchEnv = { PATH: `${path}:${dirname(FAKE_CLAUDE.path)}` };
  const options = {
    processes,
    shell: {
      whenUsable: () => Promise.resolve(),
      agentEnvironment: (extra: Record<string, string>) => ({
        PATH: path,
        ...env,
        ...extra,
      }),
    },
    logger: new FakeLoggerAdapter(),
    needsDeveloperTools: false,
  };
  return [
    { provide: GIT_PORT, useValue: new CliGitAdapter(options) },
    { provide: GIT_SWITCH_PORT, useValue: new CliGitSwitchAdapter(options) },
    { provide: GIT_STORAGE_PORT, useValue: new CliGitStorageAdapter(options) },
    {
      provide: STORED_FILES_PORT,
      useValue: new CommandStoredFilesAdapter(processes),
    },
    { provide: SHELL_ENVIRONMENT_PORT, useValue: shell },
    ...realDisks(keptDocuments),
  ];
}

export function realDisks(keptDocuments: string): Override[] {
  return [
    {
      provide: WORKTREE_DISK_PORT,
      useValue: new NodeWorktreeDiskAdapter({ keptDocuments }),
    },
    {
      provide: IGNORED_FILES_DISK_PORT,
      useValue: new NodeIgnoredFilesDiskAdapter({ warn: () => undefined }),
    },
    {
      provide: LOCKED_COPIES_DISK_PORT,
      useValue: new NodeLockedCopiesDiskAdapter(new LockedCopiesPathService()),
    },
  ];
}

export function fakeLockedCopiesDiskOf(
  app: INestApplicationContext,
): InMemoryLockedCopiesDiskAdapter {
  const disk = app.get<symbol, unknown>(LOCKED_COPIES_DISK_PORT, {
    strict: false,
  });
  if (!(disk instanceof InMemoryLockedCopiesDiskAdapter)) {
    throw new TypeError("the app does not run the fake locked copies disk");
  }
  return disk;
}

function soloServerUnlessGiven(
  imports: readonly (Type | DynamicModule)[],
): DynamicModule[] {
  const given = imports.some(
    (imported) => "module" in imported && imported.module === CoreServerModule,
  );
  return given ? [] : soloServerModules();
}

export async function bootTaskCreation(
  options: TaskCreationBedOptions = {},
): Promise<TaskCreationBed> {
  const git = new FakeGitAdapter();
  const shell = new FakeShellEnvironmentAdapter();
  shell.launchEnv = { PATH: FAKE_GIT.slice(0, -"/git".length) };
  const disk = new InMemoryWorktreeDiskAdapter();
  const watcher = new FakeFileWatcherAdapter();
  const files = new FakeWorktreeFilesAdapter();
  const picker = new FakeFolderPickerAdapter();
  const claudeCode = new FakeClaudeCodeAdapter([FAKE_CLAUDE], options.models);
  const { module, clock, logger } = await createCoreTestingModule({
    dialect: options.dialect ?? new InMemoryDatabaseDialectAdapter(),
    migrations: sqliteMigrations,
    env: { VERDIKT_HOST_ADAPTERS: "fake", ...options.env },
    imports: [
      CqrsModule.forRoot(),
      CoreProcessModule.forRoot({ watchdogArgs: [] }),
      ...soloServerUnlessGiven(options.imports ?? []),
      CorePreferenceModule,
      CoreRepoModule.forRoot({ pickFolder: () => picker.pick() }),
      CoreTaskModule,
      ...(options.imports ?? []),
    ],
    overrides: [
      { provide: GIT_PORT, useValue: git },
      { provide: SHELL_ENVIRONMENT_PORT, useValue: shell },
      { provide: WORKTREE_DISK_PORT, useValue: disk },
      { provide: FILE_WATCHER_PORT, useValue: watcher },
      { provide: WORKTREE_FILES_PORT, useValue: files },
      { provide: FOLDER_PICKER_PORT, useValue: picker },
      { provide: CLAUDE_CODE_PORT, useValue: claudeCode },
      ...(options.overrides ?? []),
    ],
  });
  if (options.init !== false) {
    options.beforeInit?.({ module, clock });
    await module.init();
  }
  const commands = module.get(CommandBus);
  return {
    module,
    claudeCode,
    clock,
    logger,
    git,
    disk,
    watcher,
    files,
    picker,
    shell,
    commands,
    queries: module.get(QueryBus),
    events: module.get(EventBus),
    worktreeRows: module.get<symbol, WorktreeRepositoryPort>(
      WORKTREE_REPOSITORY,
    ),
    addRepo: async (repository) => {
      git.addRepository(repository);
      picker.answer(repository.root);
      const added = await commands.execute(new AddRepoCommand());
      if (added === null) {
        throw new Error("the fake picker gave no folder");
      }
      return added;
    },
    seedRepo: async (root) => {
      const repo = RepoAggregate.add({
        id: "0190a3c2-7b1e-7c00-8000-0000000000aa",
        root,
        at: clock.now(),
      });
      await module.get<symbol, RepoRepositoryPort>(REPO_REPOSITORY).save(repo);
      return repo.id;
    },
  };
}

export const NO_CLAUDE = {
  provide: CLAUDE_CODE_PORT,
  useValue: new FakeClaudeCodeAdapter([]),
};

export function fakeProcessesOf(
  app: INestApplicationContext,
): FakeProcessAdapter {
  const processes = app.get<symbol, unknown>(PROCESS_PORT, { strict: false });
  if (!(processes instanceof FakeProcessAdapter)) {
    throw new TypeError("the app does not run the fake process port");
  }
  return processes;
}

export interface FakeTaskCreation {
  git: FakeGitAdapter;
  picker: FakeFolderPickerAdapter;
  disk: InMemoryWorktreeDiskAdapter;
  files: FakeWorktreeFilesAdapter;
}

export function fakeTaskCreationOf(
  app: INestApplicationContext,
): FakeTaskCreation {
  const git = app.get<symbol, unknown>(GIT_PORT, { strict: false });
  const picker = app.get<symbol, unknown>(FOLDER_PICKER_PORT, {
    strict: false,
  });
  const disk = app.get<symbol, unknown>(WORKTREE_DISK_PORT, { strict: false });
  const files = app.get<symbol, unknown>(WORKTREE_FILES_PORT, {
    strict: false,
  });
  if (
    !(git instanceof FakeGitAdapter) ||
    !(picker instanceof FakeFolderPickerAdapter) ||
    !(disk instanceof InMemoryWorktreeDiskAdapter) ||
    !(files instanceof FakeWorktreeFilesAdapter)
  ) {
    throw new TypeError(
      "the app does not run the fakes of git, the folder picker and the worktree disk and files",
    );
  }
  git.executables.set("/usr/bin/git", "git version 2.50.0");
  return { git, picker, disk, files };
}

export function storedTaskTitleOf(prompt: string): string {
  return TaskAggregate.create({
    id: "0190a3c2-7b1e-7c00-8000-000000000001",
    prompt,
    repoName: "platform",
    repoRemote: null,
    position: -1,
    ownership: { orgId: "org", owner: "me" },
    at: new Date("2026-11-14T10:00:00.000Z"),
  }).title;
}

export function firstSessionIdOf(taskId: string): string {
  return `${taskId.slice(0, 19)}9${taskId.slice(20)}`;
}

export function pickUpATask(
  bed: TaskCreationBed,
  {
    taskId,
    repoId,
    orgId = "org-1",
  }: { taskId: string; repoId: string; orgId?: string },
): Promise<TaskResponseDto> {
  return bed.module.get(TaskService).pickUp({
    taskId,
    repoId,
    orgId,
    memberId: "member-grace",
    memberName: "Grace",
    title: "Their task",
    taskFolder: null,
    memberTaskState: "on",
    lockedCopies: () => Promise.resolve(null),
  });
}

export function firstSessionOf(
  taskId: string,
  choices: Partial<Omit<CreateTaskSession, "id">> = {},
): CreateTaskSession {
  return {
    id: firstSessionIdOf(taskId),
    agent: null,
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
    ...choices,
  };
}

export interface TaskInRepoInput {
  prompt?: string;
  taskId: string;
  root: string;
  originUrl: string;
  orgId?: string | null;
}

export async function createTaskInRepo(
  bed: TaskCreationBed,
  {
    taskId,
    root,
    originUrl,
    orgId = null,
    prompt = "Fix the login",
  }: TaskInRepoInput,
): Promise<void> {
  const repo = await bed.addRepo({ root, originUrl });
  await bed.commands.execute(
    new CreateTaskCommand({
      labels: [],
      withoutTools: [],
      askToolsOf: [],
      stepsAgent: null,
      startRef: null,
      inputs: null,
      from: "base",
      id: taskId,
      prompt,
      repoId: repo.id,
      orgId,
      session: firstSessionOf(taskId),
    }),
  );
}

export function chooseStartBranch(
  { commands }: Pick<TaskCreationBed, "commands">,
  props: ChooseStartBranchProps,
): Promise<void> {
  return commands.execute(new ChooseStartBranchCommand(props));
}

export function retryWorktree(
  { commands }: Pick<TaskCreationBed, "commands">,
  taskId: string,
): Promise<void> {
  return commands.execute(new RetryWorktreeCommand({ taskId }));
}

export function cutBeforeTheTask(module: TestingModule): void {
  vi.spyOn(
    module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY),
    "save",
  ).mockRejectedValue(new Error("the app stopped here"));
}

export function reopenTasks(module: TestingModule): Promise<void> {
  return module.get(TaskCutLaunchService).onModuleInit();
}

export function refusePickedUpTurnOff(module: TestingModule): void {
  vi.spyOn(
    module.get<symbol, PickedUpTaskRepositoryPort>(PICKED_UP_TASK_REPOSITORY),
    "turnTogether",
  ).mockRejectedValue(new Error("boom"));
}
