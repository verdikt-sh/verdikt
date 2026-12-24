import type { INestApplicationContext } from "@nestjs/common";
import {
  FakeFlowDiskAdapter,
  type FakeScriptEntry,
} from "@repo/core/modules/flow/adapters/flow-disk/fake-flow-disk.adapter";
import { FLOW_DISK_PORT } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { FsFlowDiskAdapter } from "@repo/core/modules/flow/adapters/flow-disk/fs-flow-disk.adapter";
import { TrustStepTestCommand } from "@repo/core/modules/flow/commands/trust-step-test/trust-step-test.command";
import type { FlowStart } from "@repo/core/modules/flow/flow.service";
import { GetFlowChangesQuery } from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.query";
import type { FlowChangesResponseDto } from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.response.dto";
import { GetNewFlowQuery } from "@repo/core/modules/flow/queries/get-new-flow/get-new-flow.query";
import type { NewFlowResponseDto } from "@repo/core/modules/flow/queries/get-new-flow/get-new-flow.response.dto";
import { PrepareStepTestQuery } from "@repo/core/modules/flow/queries/prepare-step-test/prepare-step-test.query";
import type { PrepareStepTestResponseDto } from "@repo/core/modules/flow/queries/prepare-step-test/prepare-step-test.response.dto";
import type {
  StepTestTarget,
  StepTestTrustInput,
} from "@repo/core/modules/flow/services/flow-step-test/flow-step-test.service";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { CONVERSATION_STORE_PORT } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
import { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import { HOOK_RECEIVER_PORT } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { FakeWorkflowRunAdapter } from "@repo/core/modules/session/adapters/workflow-run/fake-workflow-run.adapter";
import { WORKFLOW_RUN_PORT } from "@repo/core/modules/session/adapters/workflow-run/workflow-run.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { CLAUDE_PLUGINS_PORT } from "@repo/core/modules/skill/adapters/claude-plugins/claude-plugins.port";
import { InMemoryClaudePluginsAdapter } from "@repo/core/modules/skill/adapters/claude-plugins/in-memory-claude-plugins.adapter";
import { InMemorySkillDiskAdapter } from "@repo/core/modules/skill/adapters/skill-disk/in-memory-skill-disk.adapter";
import { NodeSkillDiskAdapter } from "@repo/core/modules/skill/adapters/skill-disk/node-skill-disk.adapter";
import { SKILL_DISK_PORT } from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import { InMemorySkillStoreAdapter } from "@repo/core/modules/skill/adapters/skill-store/in-memory-skill-store.adapter";
import { SKILL_STORE_PORT } from "@repo/core/modules/skill/adapters/skill-store/skill-store.port";
import {
  AddSessionCommand,
  type AddSessionProps,
} from "@repo/core/modules/task/commands/add-session/add-session.command";
import {
  ChangeFlowCommand,
  type ChangeFlowProps,
} from "@repo/core/modules/task/commands/change-flow/change-flow.command";
import {
  CreateTaskCommand,
  type CreateTaskProps,
} from "@repo/core/modules/task/commands/create-task/create-task.command";
import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";
import { ListArchivedQuery } from "@repo/core/modules/task/queries/list-archived/list-archived.query";
import type { ArchivedTask } from "@repo/core/modules/task/queries/list-archived/list-archived.response.dto";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import { CoreVariantModule } from "@repo/core/modules/variant/variant.module";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import type { PluginBedOptions } from "@repo/core/test-utils/organisation-plugin-testing";
import {
  bootTaskCreation,
  type TaskCreationBed,
  type TaskCreationBedOptions,
} from "@repo/core/test-utils/task-creation-testing";
import { vi } from "vitest";

export { FAKE_HEAD } from "@repo/core/test-utils/task-creation-testing";
export { FAKE_HOME } from "@repo/core/modules/flow/adapters/flow-disk/fake-flow-disk.adapter";
export type { FakeTree } from "@repo/core/modules/git/adapters/git/fake-git-tree.mapper";

export const FLOW_BED_ROOT = "/code/platform";

export interface FlowBed extends TaskCreationBed {
  flowDisk: FakeFlowDiskAdapter;
  skillDisk: InMemorySkillDiskAdapter;
  skillStore: InMemorySkillStoreAdapter;
  claudePlugins: InMemoryClaudePluginsAdapter;
  receiver: FakeHookReceiverAdapter;
  workflowRuns: FakeWorkflowRunAdapter;
  repoId: string;
}

export interface FlowBedOptions {
  plugin?: PluginBedOptions;
  imports?: NonNullable<TaskCreationBedOptions["imports"]>;
  overrides?: NonNullable<TaskCreationBedOptions["overrides"]>;
}

export async function bootFlows(
  options: FlowBedOptions = {},
): Promise<FlowBed> {
  const flowDisk = new FakeFlowDiskAdapter();
  const skillDisk = new InMemorySkillDiskAdapter();
  const skillStore = new InMemorySkillStoreAdapter();
  const claudePlugins = new InMemoryClaudePluginsAdapter();
  const receiver = new FakeHookReceiverAdapter();
  const workflowRuns = new FakeWorkflowRunAdapter();
  const bed = await bootTaskCreation({
    ...options,
    imports: [CoreVariantModule, ...(options.imports ?? [])],
    overrides: [
      { provide: FLOW_DISK_PORT, useValue: flowDisk },
      { provide: SKILL_DISK_PORT, useValue: skillDisk },
      { provide: SKILL_STORE_PORT, useValue: skillStore },
      { provide: CLAUDE_PLUGINS_PORT, useValue: claudePlugins },
      { provide: HOOK_RECEIVER_PORT, useValue: receiver },
      { provide: WORKFLOW_RUN_PORT, useValue: workflowRuns },
      ...(options.overrides ?? []),
    ],
  });
  const repo = await bed.addRepo({ root: FLOW_BED_ROOT, userName: "Ada" });
  return {
    ...bed,
    flowDisk,
    skillDisk,
    skillStore,
    claudePlugins,
    receiver,
    workflowRuns,
    repoId: repo.id,
  };
}

export function realFlowDisks(): NonNullable<FlowBedOptions["overrides"]> {
  const logger = new FakeLoggerAdapter();
  return [
    { provide: FLOW_DISK_PORT, useValue: new FsFlowDiskAdapter(logger) },
    { provide: SKILL_DISK_PORT, useValue: new NodeSkillDiskAdapter(logger) },
  ];
}

export function fakeFlowDiskOf(
  app: INestApplicationContext,
): FakeFlowDiskAdapter {
  const disk = app.get<symbol, unknown>(FLOW_DISK_PORT, { strict: false });
  if (!(disk instanceof FakeFlowDiskAdapter)) {
    throw new TypeError("the app does not run the fake flow disk");
  }
  return disk;
}

export function createFlowTask(
  bed: FlowBed,
  props: Omit<CreateTaskProps, "repoId">,
): Promise<CreateTaskResponseDto> {
  return bed.commands.execute(
    new CreateTaskCommand({ ...props, repoId: bed.repoId }),
  );
}

export async function taskTitles(bed: FlowBed): Promise<string[]> {
  const { tasks } = await bed.queries.execute(new ListTasksQuery());
  return tasks.map((task) => task.title);
}

export function newFlowOf(
  bed: FlowBed,
  id: string,
): Promise<NewFlowResponseDto | null> {
  return bed.queries.execute(new GetNewFlowQuery({ id }));
}

export function flowChangesOf(
  bed: FlowBed,
  id: string,
): Promise<FlowChangesResponseDto | null> {
  return bed.queries.execute(new GetFlowChangesQuery({ id }));
}

export function changeFlow(
  bed: FlowBed,
  props: ChangeFlowProps,
): Promise<CreateTaskResponseDto> {
  return bed.commands.execute(new ChangeFlowCommand(props));
}

export function addFlowSession(
  bed: FlowBed,
  {
    from = "base",
    ...props
  }: Omit<AddSessionProps, "from"> & {
    from?: AddSessionProps["from"];
  },
): Promise<FlowStart> {
  return bed.commands.execute(new AddSessionCommand({ from, ...props }));
}

export function keepConversationFile(
  bed: FlowBed,
  file: { path: string; content: string },
): void {
  const store: unknown = bed.module.get(CONVERSATION_STORE_PORT);
  if (!(store instanceof InMemoryConversationStoreAdapter)) {
    throw new TypeError("the flow bed keeps no conversation in memory");
  }
  store.write(file.path, file.content);
}

export interface BranchScripts {
  taskId: string;
  scripts: Readonly<Record<string, FakeScriptEntry>>;
}

export async function putOnBranch(
  bed: FlowBed,
  { taskId, scripts }: BranchScripts,
): Promise<void> {
  const place = await vi.waitFor(async () => {
    const ready = await bed.module.get(WorktreeService).placeOf(taskId);
    if (ready === null) {
      throw new Error("the worktree of the task is not ready");
    }
    return ready;
  });
  bed.flowDisk.putScripts(place.path, scripts);
}

export function storedSession(
  bed: FlowBed,
  sessionId: string,
): Promise<SessionAggregate | null> {
  return bed.module
    .get<symbol, SessionRepositoryPort>(SESSION_REPOSITORY)
    .getById(sessionId);
}

export async function conversationBegun(
  bed: FlowBed,
  sessionId: string,
): Promise<void> {
  const file = `/home/.claude/projects/${sessionId}.jsonl`;
  bed.module
    .get<symbol, InMemoryConversationStoreAdapter>(CONVERSATION_STORE_PORT)
    .write(file, "{}\n");
  const session = await storedSession(bed, sessionId);
  session?.locate(file, new Date());
  await bed.module
    .get<symbol, SessionRepositoryPort>(SESSION_REPOSITORY)
    .save(session ?? []);
}

export function prepareStepTest(
  bed: FlowBed,
  target: StepTestTarget,
): Promise<PrepareStepTestResponseDto | null> {
  return bed.queries.execute(new PrepareStepTestQuery(target));
}

export function trustStepTest(
  bed: FlowBed,
  input: StepTestTrustInput,
): Promise<number> {
  return bed.commands.execute(new TrustStepTestCommand(input));
}

export async function archivedTasks(
  bed: Pick<TaskCreationBed, "queries">,
): Promise<ArchivedTask[]> {
  return (await bed.queries.execute(new ListArchivedQuery())).tasks;
}
