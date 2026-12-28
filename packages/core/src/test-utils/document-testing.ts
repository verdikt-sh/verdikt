import { CoreDocumentModule } from "@repo/core/modules/document/document.module";
import { DocumentService } from "@repo/core/modules/document/document.service";
import { TaskFolderSignalService } from "@repo/core/modules/document/services/task-folder-signal/task-folder-signal.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  DOCUMENT_REPOSITORY,
  type DocumentRepositoryPort,
} from "@repo/core/modules/shareable-document/database/document/document.repository.port";
import { CoreShareableDocumentModule } from "@repo/core/modules/shareable-document/shareable-document.module";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { TurnTaskCommand } from "@repo/core/modules/task/commands/turn-task/turn-task.command";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import type { TaskState } from "@repo/core/modules/task/task.service";
import {
  bootTaskCreation,
  firstSessionOf,
  type TaskCreationBed,
  type TaskCreationBedOptions,
} from "@repo/core/test-utils/task-creation-testing";
import type { Label } from "@repo/sdk/label";
import { vi } from "vitest";

const DOCUMENT_TEST_ROOT = "/code/platform";
const DOCUMENT_TEST_WORKTREES = "/fake/home/Verdikt/worktrees/platform";

export interface DocumentBed extends TaskCreationBed {
  repoId: string;
  documents: DocumentService;
  shareable: ShareableDocumentService;
  createTask: (input: {
    index: number;
    title: string;
    orgId?: string | null;
    labels?: readonly Label[];
  }) => Promise<void>;
  turnTask: (input: { index: number; state: TaskState }) => Promise<void>;
  settled: () => Promise<void>;
  taskFolderOf: (slug: string) => string;
  worktreeOf: (slug: string) => string;
}

export function documentTaskId(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

export async function documentTaskTitle(
  bed: TaskCreationBed,
  index: number,
): Promise<string | null> {
  const { tasks } = await bed.queries.execute(new ListTasksQuery());
  return tasks.find(({ id }) => id === documentTaskId(index))?.title ?? null;
}

export function documentRowsOf(
  bed: DocumentBed,
  taskId: string,
): ReturnType<DocumentRepositoryPort["findByTask"]> {
  return bed.module
    .get<symbol, DocumentRepositoryPort>(DOCUMENT_REPOSITORY)
    .findByTask(taskId);
}

export async function bootDocuments({
  imports = [],
  env = {},
  overrides = [],
  dialect,
  beforeInit,
}: Pick<
  TaskCreationBedOptions,
  "imports" | "env" | "overrides" | "dialect" | "beforeInit"
> = {}): Promise<DocumentBed> {
  const bed = await bootTaskCreation({
    env,
    overrides,
    ...(dialect === undefined ? {} : { dialect }),
    ...(beforeInit === undefined ? {} : { beforeInit }),
    imports: [CoreDocumentModule, CoreShareableDocumentModule, ...imports],
  });
  const repo = await bed.addRepo({
    root: DOCUMENT_TEST_ROOT,
    userName: "Ada Lovelace",
  });
  return {
    ...bed,
    repoId: repo.id,
    documents: bed.module.get(DocumentService),
    shareable: bed.module.get(ShareableDocumentService),
    createTask: async ({ index, title, orgId, labels = [] }) => {
      await bed.commands.execute(
        new CreateTaskCommand({
          labels,
          withoutTools: [],
          askToolsOf: [],
          stepsAgent: null,
          startRef: null,
          inputs: null,
          from: "base",
          orgId:
            orgId === undefined
              ? await bed.module.get(ServerService).shownOrganisation()
              : orgId,
          id: documentTaskId(index),
          prompt: title,
          repoId: repo.id,
          session: firstSessionOf(documentTaskId(index)),
        }),
      );
    },
    turnTask: ({ index, state }) =>
      bed.commands.execute(
        new TurnTaskCommand({ taskId: documentTaskId(index), state }),
      ),
    worktreeOf: (slug) => `${DOCUMENT_TEST_WORKTREES}/${slug}`,
    settled: () => bed.module.get(TaskFolderSignalService).settled(),
    taskFolderOf: (slug) =>
      `${DOCUMENT_TEST_WORKTREES}/${slug}/.verdikt/tasks/${slug}`,
  };
}

export function failDocumentsFollowing(
  context: Pick<TaskCreationBed["module"], "get">,
  error: Error,
): void {
  vi.spyOn(
    context.get<symbol, DocumentRepositoryPort>(DOCUMENT_REPOSITORY),
    "followTasks",
  ).mockRejectedValueOnce(error);
}
