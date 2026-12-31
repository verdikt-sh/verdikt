import { type INestApplicationContext, Module } from "@nestjs/common";
import type { DatabaseDialectPort } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { flowSnapshotJson } from "@repo/core/modules/flow/mappers/flow-snapshot.mapper";
import { GIT_PORT } from "@repo/core/modules/git/adapters/git/git.port";
import { FakeProcessAdapter } from "@repo/core/modules/process/adapters/process/fake-process.adapter";
import { PROCESS_PORT } from "@repo/core/modules/process/adapters/process/process.port";
import { InMemoryScriptDiskAdapter } from "@repo/core/modules/script/adapters/script-disk/in-memory-script-disk.adapter";
import { SCRIPT_DISK_PORT } from "@repo/core/modules/script/adapters/script-disk/script-disk.port";
import type { ScriptRunResponseDto } from "@repo/core/modules/script/mappers/script-run.response.dto";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import {
  type ScriptName,
  ScriptService,
} from "@repo/core/modules/script/script.service";
import { ScriptViewService } from "@repo/core/modules/script/services/script-view/script-view.service";
import { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import { HOOK_RECEIVER_PORT } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";
import { TurnTaskCommand } from "@repo/core/modules/task/commands/turn-task/turn-task.command";
import type { TaskState } from "@repo/core/modules/task/task.service";
import { WORKTREE_DISK_PORT } from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { WORKTREE_FILES_PORT } from "@repo/core/modules/worktree/adapters/worktree-files/worktree-files.port";
import {
  bootTaskCreation,
  firstSessionOf,
  type TaskCreationBed,
  type TaskCreationBedOptions,
} from "@repo/core/test-utils/task-creation-testing";
import { sql } from "kysely";
import { expect, vi } from "vitest";

export const SCRIPT_TEST_ROOT = "/code/platform";
export const SCRIPT_TEST_WORKTREES = "/fake/home/Verdikt/worktrees/platform";

export interface ScriptBed extends TaskCreationBed {
  processes: FakeProcessAdapter;
  scripts: InMemoryScriptDiskAdapter;
  receiver: FakeHookReceiverAdapter;
  service: ScriptService;
  views: ScriptViewService;
  createTask: (input: {
    index: number;
    title: string;
    repoId?: string;
  }) => Promise<CreateTaskResponseDto>;
  turnTask: (input: { index: number; state: TaskState }) => Promise<void>;
  launchOf: (worktree: string) => string;
}

export function scriptTaskId(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

export async function bootScripts({
  imports = [],
  overrides,
  dialect,
}: Pick<
  TaskCreationBedOptions,
  "imports" | "overrides" | "dialect"
> = {}): Promise<ScriptBed> {
  const bed = await bootTaskCreation({
    imports: [CoreScriptModule, ...imports],
    ...(overrides === undefined ? {} : { overrides }),
    ...(dialect === undefined ? {} : { dialect }),
  });
  const { processes, scripts } = fakeScriptsOf(bed.module);
  const receiver = bed.module.get<symbol, unknown>(HOOK_RECEIVER_PORT, {
    strict: false,
  });
  if (!(receiver instanceof FakeHookReceiverAdapter)) {
    throw new TypeError("the app does not run the fake hook receiver");
  }
  const repo = await bed.addRepo({
    root: SCRIPT_TEST_ROOT,
    userName: "Ada Lovelace",
  });
  return {
    ...bed,
    processes,
    scripts,
    receiver,
    service: bed.module.get(ScriptService),
    views: bed.module.get(ScriptViewService),
    createTask: ({ index, title, repoId = repo.id }) =>
      bed.commands.execute(
        new CreateTaskCommand({
          labels: [],
          withoutTools: [],
          askToolsOf: [],
          stepsAgent: null,
          startRef: null,
          inputs: null,
          from: "base",
          orgId: null,
          id: scriptTaskId(index),
          prompt: title,
          repoId,
          session: firstSessionOf(scriptTaskId(index)),
        }),
      ),
    turnTask: ({ index, state }) =>
      bed.commands.execute(
        new TurnTaskCommand({ taskId: scriptTaskId(index), state }),
      ),
    launchOf: (worktree) => `${worktree}/.verdikt/launch.sh`,
  };
}

export function fileDatabase(filename: string): DatabaseDialectPort {
  return new SqliteDatabaseDialectAdapter({ filename });
}

export function reopenScripts(
  first: ScriptBed,
  {
    imports = [],
    overrides = [],
    ...options
  }: Pick<
    TaskCreationBedOptions,
    "imports" | "overrides" | "dialect" | "env" | "init"
  > = {},
): Promise<TaskCreationBed> {
  return bootTaskCreation({
    ...options,
    imports: [CoreScriptModule, ...imports],
    overrides: [
      { provide: GIT_PORT, useValue: first.git },
      { provide: WORKTREE_DISK_PORT, useValue: first.disk },
      { provide: WORKTREE_FILES_PORT, useValue: first.files },
      { provide: SCRIPT_DISK_PORT, useValue: first.scripts },
      { provide: PROCESS_PORT, useValue: first.processes },
      ...overrides,
    ],
  });
}

export interface FakeScripts {
  processes: FakeProcessAdapter;
  scripts: InMemoryScriptDiskAdapter;
}

export function fakeScriptsOf(app: INestApplicationContext): FakeScripts {
  const processes = app.get<symbol, unknown>(PROCESS_PORT, { strict: false });
  const scripts = app.get<symbol, unknown>(SCRIPT_DISK_PORT, {
    strict: false,
  });
  if (
    !(processes instanceof FakeProcessAdapter) ||
    !(scripts instanceof InMemoryScriptDiskAdapter)
  ) {
    throw new TypeError(
      "the app does not run the fakes of the process and the script disk",
    );
  }
  return { processes, scripts };
}

export async function settledScript(
  app: INestApplicationContext,
  {
    taskId,
    script,
    statuses,
  }: { taskId: string; script: ScriptName; statuses: readonly string[] },
): Promise<ScriptRunResponseDto> {
  const views = app.get(ScriptViewService);
  return vi.waitFor(async () => {
    const view = await views.view(taskId, script);
    expect(statuses).toContain(view.state.status);
    return view;
  });
}

@Module({ providers: [CoreDatabaseModule.provideTables(FLOW_DB)] })
export class FlowRunSeedModule {}

const SEEDED_STEPS = 10;

export async function seedFlowRun(
  app: INestApplicationContext,
  {
    runId,
    taskId,
    steps = SEEDED_STEPS,
  }: { runId: string; taskId: string; steps?: number },
): Promise<void> {
  const db = app.get<symbol, FlowDb>(FLOW_DB, { strict: false });
  const at = new Date(0);
  await db
    .insertInto("flow_run")
    .values({
      id: runId,
      task_id: taskId,
      flow_name: "checked",
      flow_level: "project",
      flow_repo_path: SCRIPT_TEST_ROOT,
      flow_source: null,
      flow_snapshot: flowSnapshotJson(new StepIdDomainService()).stringify({
        name: "checked",
        argument: "",
        argumentSecret: false,
        labels: [],
        inputs: [],
        steps: [],
        launch: null,
        skills: null,
        brought: [],
        skillVersions: [],
        toolTrust: null,
        outside: null,
      }),
      status: "running",
      started_at: at,
      ended_at: null,
      updated_at: at,
    })
    .execute();
  if (steps === 0) {
    return;
  }
  await db
    .insertInto("flow_run_step")
    .values(
      Array.from({ length: steps }, (_, seq) => ({
        run_id: runId,
        seq,
        step_id: "check",
        round: seq,
        status: "running" as const,
        started_at: at,
      })),
    )
    .execute();
}

export async function seedTasks(
  app: INestApplicationContext,
  ids: readonly string[],
): Promise<void> {
  const db = app.get<symbol, FlowDb>(FLOW_DB, { strict: false });
  for (const [index, id] of ids.entries()) {
    await sql`insert into task (id, org_id, owner, title, repo_name, position) values (${id}, 'org', 'owner', 'Checked', 'platform', ${index})`.execute(
      db,
    );
  }
}
