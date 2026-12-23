import type { INestApplicationContext } from "@nestjs/common";
import {
  FakeFlowDiskAdapter,
  type FakeScriptEntry,
} from "@repo/core/modules/flow/adapters/flow-disk/fake-flow-disk.adapter";
import { FLOW_DISK_PORT } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { DeleteFlowCommand } from "@repo/core/modules/flow/commands/delete-flow/delete-flow.command";
import {
  FLOW_CONVERSATION_REPOSITORY,
  type FlowConversationRepositoryPort,
} from "@repo/core/modules/flow/database/flow-conversation/flow-conversation.repository.port";
import { FlowConversationAggregate } from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.aggregate";
import type { FlowStart } from "@repo/core/modules/flow/flow.service";
import { GetFlowChangesQuery } from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.query";
import type { FlowChangesResponseDto } from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.response.dto";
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
import { SessionHooksService } from "@repo/core/modules/session/services/session-hooks/session-hooks.service";
import { CLAUDE_PLUGINS_PORT } from "@repo/core/modules/skill/adapters/claude-plugins/claude-plugins.port";
import { InMemoryClaudePluginsAdapter } from "@repo/core/modules/skill/adapters/claude-plugins/in-memory-claude-plugins.adapter";
import { InMemorySkillDiskAdapter } from "@repo/core/modules/skill/adapters/skill-disk/in-memory-skill-disk.adapter";
import { SKILL_DISK_PORT } from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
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
import { ListArchivedQuery } from "@repo/core/modules/task/queries/list-archived/list-archived.query";
import type { ListArchivedResponseDto } from "@repo/core/modules/task/queries/list-archived/list-archived.response.dto";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import type { ListTasksResponseDto } from "@repo/core/modules/task/queries/list-tasks/list-tasks.response.dto";
import { CoreVariantModule } from "@repo/core/modules/variant/variant.module";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import type { PluginBedOptions } from "@repo/core/test-utils/organisation-plugin-testing";
import {
  bootTaskCreation,
  type TaskCreationBed,
  type TaskCreationBedOptions,
} from "@repo/core/test-utils/task-creation-testing";
import { vi } from "vitest";

export { FAKE_HOME } from "@repo/core/modules/flow/adapters/flow-disk/fake-flow-disk.adapter";
export type { FakeTree } from "@repo/core/modules/git/adapters/git/fake-git-tree.mapper";

export const FLOW_BED_ROOT = "/code/platform";

export interface FlowBed extends TaskCreationBed {
  flowDisk: FakeFlowDiskAdapter;
  skillDisk: InMemorySkillDiskAdapter;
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
  const claudePlugins = new InMemoryClaudePluginsAdapter();
  const receiver = new FakeHookReceiverAdapter();
  const workflowRuns = new FakeWorkflowRunAdapter();
  const bed = await bootTaskCreation({
    ...options,
    imports: [CoreVariantModule, ...(options.imports ?? [])],
    overrides: [
      { provide: FLOW_DISK_PORT, useValue: flowDisk },
      { provide: SKILL_DISK_PORT, useValue: skillDisk },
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
    claudePlugins,
    receiver,
    workflowRuns,
    repoId: repo.id,
  };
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

export function deleteFlow(bed: FlowBed, id: string): Promise<void> {
  return bed.commands.execute(new DeleteFlowCommand({ id }));
}

export function archivedOf(bed: FlowBed): Promise<ListArchivedResponseDto> {
  return bed.queries.execute(new ListArchivedQuery());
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
    model: null,
    effort: null,
    claudeCodeVersion: null,
  });
  return bed.receiver.askFlowCheck({
    token: hooks?.env.VERDIKT_HOOK_TOKEN ?? "",
    name,
  });
}

export async function recordFlowConversation(
  module: INestApplicationContext,
  taskId: string,
): Promise<void> {
  await module
    .get<symbol, FlowConversationRepositoryPort>(FLOW_CONVERSATION_REPOSITORY, {
      strict: false,
    })
    .save(
      FlowConversationAggregate.of({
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

export async function disconnectBedRepo(bed: FlowBed): Promise<void> {
  await bed.commands.execute(new DisconnectRepoCommand({ repoId: bed.repoId }));
}

export function addFlowSession(
  bed: FlowBed,
  props: AddSessionProps,
): Promise<FlowStart> {
  return bed.commands.execute(new AddSessionCommand(props));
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
