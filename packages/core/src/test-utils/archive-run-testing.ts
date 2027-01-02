import { CoreArchiveModule } from "@repo/core/modules/archive/archive.module";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { ArchiveTaskCommand } from "@repo/core/modules/archive/commands/archive-task/archive-task.command";
import { RestoreTaskCommand } from "@repo/core/modules/archive/commands/restore-task/restore-task.command";
import type { RestoredTaskResponseDto } from "@repo/core/modules/archive/commands/restore-task/restore-task.response.dto";
import { RestoreWorktreeCommand } from "@repo/core/modules/archive/commands/restore-worktree/restore-worktree.command";
import {
  ARCHIVE_RUN_REPOSITORY,
  type ArchiveRunRepositoryPort,
} from "@repo/core/modules/archive/database/archive-run/archive-run.repository.port";
import {
  RESTORE_RUN_REPOSITORY,
  type RestoreRunRepositoryPort,
} from "@repo/core/modules/archive/database/restore-run/restore-run.repository.port";
import { AwaitArchiveQuery } from "@repo/core/modules/archive/queries/await-archive/await-archive.query";
import type { AwaitArchiveResponseDto } from "@repo/core/modules/archive/queries/await-archive/await-archive.response.dto";
import { AwaitRestoreQuery } from "@repo/core/modules/archive/queries/await-restore/await-restore.query";
import type { AwaitRestoreResponseDto } from "@repo/core/modules/archive/queries/await-restore/await-restore.response.dto";
import { GetRestoreRunQuery } from "@repo/core/modules/archive/queries/get-restore-run/get-restore-run.query";
import type { RestoreRunSnapshotResponseDto } from "@repo/core/modules/archive/queries/get-restore-run/get-restore-run.response.dto";
import { GetWorktreePresenceQuery } from "@repo/core/modules/archive/queries/get-worktree-presence/get-worktree-presence.query";
import type { WorktreePresenceResponseDto } from "@repo/core/modules/archive/queries/get-worktree-presence/get-worktree-presence.response.dto";
import type { RecreateBranch } from "@repo/core/modules/archive/services/restore-run/restore-run.service";
import type { DatabaseDialectPort } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { CoreDocumentModule } from "@repo/core/modules/document/document.module";
import type { ProcessService } from "@repo/core/modules/process/process.service";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { TEARDOWN_TIMINGS } from "@repo/core/modules/script/services/teardown-wait/teardown-wait.config";
import { CONVERSATION_STORE_PORT } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import type { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { ListArchivedQuery } from "@repo/core/modules/task/queries/list-archived/list-archived.query";
import type { ArchivedTask } from "@repo/core/modules/task/queries/list-archived/list-archived.response.dto";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import { bootFlows, type FlowBed } from "@repo/core/test-utils/flow-testing";
import {
  bootScripts,
  reopenScripts,
  type ScriptBed,
  scriptTaskId,
} from "@repo/core/test-utils/script-testing";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import {
  bootTaskCreation,
  firstSessionOf,
  realGitAndDisk,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";

export interface ArchiveSteps {
  archives: ArchiveService;
  runs: ArchiveRunRepositoryPort;
  archive: (index: number) => Promise<void>;
  settled: (index: number) => Promise<AwaitArchiveResponseDto>;
  listedIds: () => Promise<string[]>;
  archivedTasks: () => Promise<ArchivedTask[]>;
  restoreRuns: RestoreRunRepositoryPort;
  restore: (index: number) => Promise<RestoredTaskResponseDto>;
  restoreRun: (index: number) => Promise<RestoreRunSnapshotResponseDto>;
  restoreSettled: (index: number) => Promise<AwaitRestoreResponseDto>;
  worktreePresence: (index: number) => Promise<WorktreePresenceResponseDto>;
  restoreWorktree: (
    index: number,
    branch: RecreateBranch,
  ) => Promise<RestoredTaskResponseDto>;
}

export interface ArchiveBed extends ScriptBed, ArchiveSteps {}

export interface ArchiveReopenedBed extends TaskCreationBed, ArchiveSteps {}

interface CreateRealTaskInput {
  index: number;
  title: string;
  repoId: string;
  startRef?: string;
}

export interface RealArchiveBed extends TaskCreationBed, ArchiveSteps {
  createTask: (input: CreateRealTaskInput) => Promise<void>;
}

export interface ArchiveBedOptions {
  teardownMs: number;
  dialect?: DatabaseDialectPort;
}

export interface RealArchiveBedOptions {
  processes: Pick<ProcessService, "run">;
  path: string;
  keptDocuments: string;
  overrides?: ReturnType<typeof realGitAndDisk>;
}

export const ARCHIVE_IMPORTS = [
  CoreDocumentModule,
  ...soloServerModules(),
  CoreSyncModule.forRoot({ scriptFile: null }),
  CoreArchiveModule,
];

export async function bootArchives({
  teardownMs,
  dialect,
}: ArchiveBedOptions): Promise<ArchiveBed> {
  const bed = await bootScripts({
    imports: ARCHIVE_IMPORTS,
    overrides: [{ provide: TEARDOWN_TIMINGS, useValue: { teardownMs } }],
    ...(dialect === undefined ? {} : { dialect }),
  });
  return { ...bed, ...archiveStepsOf(bed) };
}

export async function locateConversation(
  { module, clock }: Pick<ArchiveBed, "clock" | "module">,
  { sessionId, file }: { sessionId: string; file: string },
): Promise<InMemoryConversationStoreAdapter> {
  const sessions = module.get<symbol, SessionRepositoryPort>(
    SESSION_REPOSITORY,
  );
  const session = await sessions.getById(sessionId);
  if (session === null) throw new Error(`no session ${sessionId}`);
  session.locate(file, clock.now());
  await sessions.save(session);
  return module.get<symbol, InMemoryConversationStoreAdapter>(
    CONVERSATION_STORE_PORT,
  );
}

export async function archiveTask(
  { commands }: Pick<TaskCreationBed, "commands">,
  taskId: string,
): Promise<void> {
  await commands.execute(new ArchiveTaskCommand({ taskId }));
}

export function bootFlowArchives(): Promise<FlowBed> {
  return bootFlows({ imports: [CoreScriptModule, ...ARCHIVE_IMPORTS] });
}

export async function reopenArchives(
  first: ScriptBed,
  { teardownMs, dialect }: ArchiveBedOptions,
): Promise<ArchiveReopenedBed> {
  const bed = await reopenScripts(first, {
    imports: ARCHIVE_IMPORTS,
    overrides: [{ provide: TEARDOWN_TIMINGS, useValue: { teardownMs } }],
    ...(dialect === undefined ? {} : { dialect }),
  });
  return { ...bed, ...archiveStepsOf(bed) };
}

export async function bootRealArchives({
  overrides = [],
  ...options
}: RealArchiveBedOptions): Promise<RealArchiveBed> {
  const bed = await bootTaskCreation({
    imports: [CoreScriptModule, ...ARCHIVE_IMPORTS],
    overrides: [...realGitAndDisk(options), ...overrides],
  });
  return {
    ...bed,
    ...archiveStepsOf(bed),
    createTask: async ({ index, title, repoId, startRef }) => {
      await bed.commands.execute(
        new CreateTaskCommand({
          labels: [],
          withoutTools: [],
          askToolsOf: [],
          stepsAgent: null,
          startRef: startRef ?? null,
          inputs: null,
          from: "base",
          orgId: null,
          id: scriptTaskId(index),
          prompt: title,
          repoId,
          session: firstSessionOf(scriptTaskId(index)),
        }),
      );
    },
  };
}

function archiveStepsOf(bed: TaskCreationBed): ArchiveSteps {
  return {
    archives: bed.module.get(ArchiveService),
    runs: bed.module.get<symbol, ArchiveRunRepositoryPort>(
      ARCHIVE_RUN_REPOSITORY,
    ),
    archive: (index) =>
      bed.commands.execute(
        new ArchiveTaskCommand({ taskId: scriptTaskId(index) }),
      ),
    settled: (index) =>
      bed.queries.execute(
        new AwaitArchiveQuery({ taskId: scriptTaskId(index) }),
      ),
    listedIds: async () => {
      const { tasks } = await bed.queries.execute(new ListTasksQuery());
      return tasks.map((task) => task.id);
    },
    archivedTasks: async () =>
      (await bed.queries.execute(new ListArchivedQuery())).tasks,
    restoreRuns: bed.module.get<symbol, RestoreRunRepositoryPort>(
      RESTORE_RUN_REPOSITORY,
    ),
    restore: (index) =>
      bed.commands.execute(
        new RestoreTaskCommand({ taskId: scriptTaskId(index) }),
      ),
    restoreRun: (index) =>
      bed.queries.execute(
        new GetRestoreRunQuery({ taskId: scriptTaskId(index) }),
      ),
    restoreSettled: (index) =>
      bed.queries.execute(
        new AwaitRestoreQuery({ taskId: scriptTaskId(index) }),
      ),
    worktreePresence: (index) =>
      bed.queries.execute(
        new GetWorktreePresenceQuery({ taskId: scriptTaskId(index) }),
      ),
    restoreWorktree: (index, branch) =>
      bed.commands.execute(
        new RestoreWorktreeCommand({ taskId: scriptTaskId(index), branch }),
      ),
  };
}
