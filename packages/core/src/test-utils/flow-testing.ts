import type { INestApplicationContext } from "@nestjs/common";
import { oneSpace } from "@repo/core/libs/space/space-read";
import type { DatabaseDialectPort } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import {
  FakeFlowDiskAdapter,
  type FakeScriptEntry,
} from "@repo/core/modules/flow/adapters/flow-disk/fake-flow-disk.adapter";
import { FLOW_DISK_PORT } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { FsFlowDiskAdapter } from "@repo/core/modules/flow/adapters/flow-disk/fs-flow-disk.adapter";
import { DeleteFlowCommand } from "@repo/core/modules/flow/commands/delete-flow/delete-flow.command";
import type { DeleteFlowResponseDto } from "@repo/core/modules/flow/commands/delete-flow/delete-flow.response.dto";
import { RunFlowAgainCommand } from "@repo/core/modules/flow/commands/run-flow-again/run-flow-again.command";
import { StopRunCommand } from "@repo/core/modules/flow/commands/stop-run/stop-run.command";
import { TrustStepTestCommand } from "@repo/core/modules/flow/commands/trust-step-test/trust-step-test.command";
import {
  FLOW_CONVERSATION_REPOSITORY,
  type FlowConversationRepositoryPort,
} from "@repo/core/modules/flow/database/flow-conversation/flow-conversation.repository.port";
import { FlowConversationAggregate } from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.aggregate";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type {
  FlowStart,
  PreparedStart,
} from "@repo/core/modules/flow/flow.service";
import { GetFlowChangesQuery } from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.query";
import type { FlowChangesResponseDto } from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.response.dto";
import { GetFlowDeletionQuery } from "@repo/core/modules/flow/queries/get-flow-deletion/get-flow-deletion.query";
import {
  GetRunAgainQuery,
  type GetRunAgainResult,
} from "@repo/core/modules/flow/queries/get-run-again/get-run-again.query";
import { PrepareFlowQuery } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query";
import { PrepareStepTestQuery } from "@repo/core/modules/flow/queries/prepare-step-test/prepare-step-test.query";
import type { PrepareStepTestResponseDto } from "@repo/core/modules/flow/queries/prepare-step-test/prepare-step-test.response.dto";
import type {
  StepTestPlace,
  StepTestTrustInput,
} from "@repo/core/modules/flow/services/flow-step-test/flow-step-test.service";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { MCP_DISK_PORT } from "@repo/core/modules/mcp-server/adapters/mcp-disk/mcp-disk.port";
import { NodeMcpDiskAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-disk/node-mcp-disk.adapter";
import { DisconnectRepoCommand } from "@repo/core/modules/repo/commands/disconnect-repo/disconnect-repo.command";
import { CONVERSATION_STORE_PORT } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
import { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import {
  type FlowCheckVerdict,
  HOOK_RECEIVER_PORT,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { FakeWorkflowRunAdapter } from "@repo/core/modules/session/adapters/workflow-run/fake-workflow-run.adapter";
import { WORKFLOW_RUN_PORT } from "@repo/core/modules/session/adapters/workflow-run/workflow-run.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { SessionHooksService } from "@repo/core/modules/session/services/session-hooks/session-hooks.service";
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
import type { FlowConversationTaskResponseDto } from "@repo/core/modules/task/commands/change-flow/change-flow.response.dto";
import {
  CreateTaskCommand,
  type CreateTaskProps,
} from "@repo/core/modules/task/commands/create-task/create-task.command";
import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";
import {
  NewFlowCommand,
  type NewFlowProps,
} from "@repo/core/modules/task/commands/new-flow/new-flow.command";
import { RetryWorktreeCommand } from "@repo/core/modules/task/commands/retry-worktree/retry-worktree.command";
import { ListArchivedQuery } from "@repo/core/modules/task/queries/list-archived/list-archived.query";
import type {
  ArchivedTask,
  ListArchivedResponseDto,
} from "@repo/core/modules/task/queries/list-archived/list-archived.response.dto";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import type { ListTasksResponseDto } from "@repo/core/modules/task/queries/list-tasks/list-tasks.response.dto";
import { InMemoryToolDiskAdapter } from "@repo/core/modules/tool/adapters/tool-disk/in-memory-tool-disk.adapter";
import { NodeToolDiskAdapter } from "@repo/core/modules/tool/adapters/tool-disk/node-tool-disk.adapter";
import { TOOL_DISK_PORT } from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import { CoreVariantModule } from "@repo/core/modules/variant/variant.module";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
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
  toolDisk: InMemoryToolDiskAdapter;
  claudePlugins: InMemoryClaudePluginsAdapter;
  receiver: FakeHookReceiverAdapter;
  workflowRuns: FakeWorkflowRunAdapter;
  repoId: string;
}

export interface FlowBedOptions {
  dialect?: DatabaseDialectPort;
  imports?: NonNullable<TaskCreationBedOptions["imports"]>;
  overrides?: NonNullable<TaskCreationBedOptions["overrides"]>;
  models?: NonNullable<TaskCreationBedOptions["models"]>;
}

function forgetsRemovedFiles({ git }: Pick<TaskCreationBed, "git">): void {
  const remove = git.removeWorktree.bind(git);
  git.removeWorktree = async (input) => {
    const removal = await remove(input);
    if (removal === "removed") git.filesOf(input.path).clear();
    return removal;
  };
}

export async function bootFlows(
  options: FlowBedOptions = {},
): Promise<FlowBed> {
  const flowDisk = new FakeFlowDiskAdapter();
  const skillDisk = new InMemorySkillDiskAdapter();
  const skillStore = new InMemorySkillStoreAdapter();
  const toolDisk = new InMemoryToolDiskAdapter();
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
      { provide: TOOL_DISK_PORT, useValue: toolDisk },
      { provide: CLAUDE_PLUGINS_PORT, useValue: claudePlugins },
      { provide: HOOK_RECEIVER_PORT, useValue: receiver },
      { provide: WORKFLOW_RUN_PORT, useValue: workflowRuns },
      ...(options.overrides ?? []),
    ],
  });
  forgetsRemovedFiles(bed);
  const repo = await bed.addRepo({ root: FLOW_BED_ROOT, userName: "Ada" });
  return {
    ...bed,
    flowDisk,
    skillDisk,
    skillStore,
    toolDisk,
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
    { provide: MCP_DISK_PORT, useValue: new NodeMcpDiskAdapter() },
  ];
}

export function realToolDisk(): NonNullable<FlowBedOptions["overrides"]> {
  return [
    {
      provide: TOOL_DISK_PORT,
      useValue: new NodeToolDiskAdapter(new FakeLoggerAdapter()),
    },
  ];
}

export function retryTaskWorktree(
  { commands }: Pick<FlowBed, "commands">,
  taskId: string,
): Promise<void> {
  return commands.execute(new RetryWorktreeCommand({ taskId }));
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
  bed: Pick<FlowBed, "commands" | "repoId">,
  {
    labels = [],
    withoutTools = [],
    askToolsOf = [],
    stepsAgent = null,
    ...props
  }: Omit<
    CreateTaskProps,
    "repoId" | "labels" | "withoutTools" | "askToolsOf" | "stepsAgent"
  > & {
    labels?: CreateTaskProps["labels"];
    withoutTools?: CreateTaskProps["withoutTools"];
    askToolsOf?: CreateTaskProps["askToolsOf"];
    stepsAgent?: CreateTaskProps["stepsAgent"];
  },
): Promise<CreateTaskResponseDto> {
  return bed.commands.execute(
    new CreateTaskCommand({
      ...props,
      labels,
      withoutTools,
      askToolsOf,
      stepsAgent,
      repoId: bed.repoId,
    }),
  );
}

export async function taskTitles(bed: FlowBed): Promise<string[]> {
  const { tasks } = await bed.queries.execute(new ListTasksQuery());
  return tasks.map((task) => task.title);
}

export async function flowConversationsOf(
  bed: FlowBed,
): Promise<ListTasksResponseDto["flowConversations"]> {
  const { flowConversations } = await bed.queries.execute(new ListTasksQuery());
  return flowConversations;
}

export function flowChangesOf(
  bed: FlowBed,
  { id, taskId = null }: { id: string; taskId?: string | null },
): Promise<FlowChangesResponseDto | null> {
  return bed.queries.execute(new GetFlowChangesQuery({ id, taskId }));
}

export function changeFlow(
  bed: FlowBed,
  props: ChangeFlowProps,
): Promise<FlowConversationTaskResponseDto> {
  return bed.commands.execute(new ChangeFlowCommand(props));
}

export function writeNewFlow(
  bed: FlowBed,
  props: NewFlowProps,
): Promise<FlowConversationTaskResponseDto> {
  return bed.commands.execute(new NewFlowCommand(props));
}

export async function deleteFlow(
  bed: FlowBed,
  id: string,
): Promise<DeleteFlowResponseDto> {
  const files = await bed.queries.execute(new GetFlowDeletionQuery({ id }));
  return bed.commands.execute(
    new DeleteFlowCommand({ id, files: files ?? [] }),
  );
}

export function archivedOf(bed: FlowBed): Promise<ListArchivedResponseDto> {
  return bed.queries.execute(new ListArchivedQuery({ space: oneSpace(null) }));
}

export function runAgainView(
  bed: Pick<FlowBed, "queries">,
  runId: string,
): Promise<GetRunAgainResult> {
  return bed.queries.execute(new GetRunAgainQuery({ runId, from: "base" }));
}

export function prepareRunAgain(
  bed: Pick<FlowBed, "queries">,
  runId: string,
): Promise<PreparedStart> {
  return bed.queries.execute(
    new PrepareFlowQuery({ runId, from: "base", ab: null }),
  );
}

export async function stopThenRunAgain(
  bed: Pick<FlowBed, "module" | "commands">,
  taskId: string,
): Promise<void> {
  const [run] = await bed.module.get(FlowService).taskRuns([taskId]);
  const runId = run?.runId ?? "";
  await bed.commands.execute(new StopRunCommand({ runId }));
  await bed.commands.execute(
    new RunFlowAgainCommand({
      withoutTools: [],
      askToolsOf: [],
      runId,
      from: "base",
      ab: null,
    }),
  );
}

export async function askFlowCheckFrom(
  bed: FlowBed,
  {
    taskId,
    sessionId,
    name,
  }: { taskId: string; sessionId: string; name: string },
): Promise<FlowCheckVerdict | null> {
  const hooks = await bed.module.get(SessionHooksService).open(sessionId, {
    taskId,
    stepIndex: null,
    playsStepPrompt: false,
    model: null,
    effort: null,
    agentId: "claude",
    agentVersion: null,
    agent: null,
    attended: true,
    goesOn: false,
    folder: () => Promise.resolve(null),
  });
  return bed.receiver.askFlowCheck({
    token: hooks?.env.VERDIKT_HOOK_TOKEN ?? "",
    name,
  });
}

export function recordFlowConversation(
  module: INestApplicationContext,
  taskId: string,
): Promise<void> {
  return recordConversation(module, { taskId, kind: "flow" });
}

export async function recordConversation(
  module: INestApplicationContext,
  { taskId, kind }: { taskId: string; kind: "flow" | "tool" },
): Promise<void> {
  await module
    .get<symbol, FlowConversationRepositoryPort>(FLOW_CONVERSATION_REPOSITORY, {
      strict: false,
    })
    .save(
      FlowConversationAggregate.of({
        kind,
        repoId: null,
        taskId,
        sessionId: taskId,
        flowId: `project:${FLOW_BED_ROOT}:ship`,
        flowName: "ship",
        level: "project",
        path: ".verdikt/flows/ship.yaml",
        request: "Add a review",
        purpose: "change",
        before: null,
        writtenAt: null,
        at: new Date("2026-11-14T10:00:00.000Z"),
      }),
    );
}

export async function disconnectBedRepo(
  bed: Pick<FlowBed, "commands" | "repoId">,
): Promise<void> {
  await bed.commands.execute(new DisconnectRepoCommand({ repoId: bed.repoId }));
}

export function addFlowSession(
  bed: Pick<FlowBed, "commands">,
  {
    from = "base",
    inputs = null,
    withoutTools = [],
    askToolsOf = [],
    stepsAgent = null,
    ...props
  }: Omit<
    AddSessionProps,
    "from" | "inputs" | "withoutTools" | "askToolsOf" | "stepsAgent"
  > & {
    from?: AddSessionProps["from"];
    inputs?: AddSessionProps["inputs"];
    withoutTools?: AddSessionProps["withoutTools"];
    askToolsOf?: AddSessionProps["askToolsOf"];
    stepsAgent?: AddSessionProps["stepsAgent"];
  },
): Promise<FlowStart> {
  return bed.commands.execute(
    new AddSessionCommand({
      stepsAgent,
      from,
      inputs,
      withoutTools,
      askToolsOf,
      ...props,
    }),
  );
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
  target: StepTestPlace,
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
  return (
    await bed.queries.execute(new ListArchivedQuery({ space: oneSpace(null) }))
  ).tasks;
}
