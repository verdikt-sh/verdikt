import {
  type SyncOutbox,
  syncOutboxNamed,
  type SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import { CoreCommentModule } from "@repo/core/modules/comment/comment.module";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerFeaturesService } from "@repo/core/modules/server/services/server-features/server-features.service";
import {
  DOCUMENT_REPOSITORY,
  type DocumentRepositoryPort,
} from "@repo/core/modules/shareable-document/database/document/document.repository.port";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import {
  TASK_ACTIVITY_REPOSITORY,
  type TaskActivityRepositoryPort,
} from "@repo/core/modules/task-activity/database/task-activity/task-activity.repository.port";
import { CoreTaskActivityModule } from "@repo/core/modules/task-activity/task-activity.module";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  resolveTheirThread,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import { TASK_ACTIVITY_FEATURE } from "@repo/server-contract/protocol";
import type { SyncMutationName } from "@repo/server-contract/sync.contract";
import { vi } from "vitest";

export interface SyncOutboxBed {
  outbox: SyncOutbox;
  attach: (writer: SyncWriter) => Promise<void>;
  write: (index: number) => Promise<string>;
  close: () => Promise<void>;
}

export interface SyncOutboxImplementation {
  name: string;
  queues: boolean;
  writableWhenClosed: boolean;
  uploads: boolean;
  byMember: boolean;
  boot: () => Promise<SyncOutboxBed>;
}

interface WriteContext {
  bed: DocumentBed;
  outbox: SyncOutbox;
  index: number;
  writer: SyncWriter;
  signal: AbortSignal;
}

type Writer = (context: WriteContext) => Promise<string>;

const SOLO_WRITER: SyncWriter = {
  orgId: "0193f5a0-7c1e-7a00-8000-0000000000aa",
  owner: "0193f5a0-7c1e-7a00-8000-0000000000ab",
};

function rowId(kind: number, index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(kind * 1000 + index).padStart(12, "0")}`;
}

function outboxesOf(bed: DocumentBed): readonly SyncOutbox[] {
  return [
    ...bed.module.get(TaskService).syncOutboxes(),
    ...bed.module.get(CommentService).syncOutboxes(),
    ...bed.module.get(ShareableDocumentService).syncOutboxes(),
    ...bed.module.get(TaskActivityService).syncOutboxes(),
  ];
}

type Choose = (outboxes: readonly SyncOutbox[]) => SyncOutbox;

function named(name: SyncMutationName): Choose {
  return (outboxes) => syncOutboxNamed(outboxes, name);
}

function documentAt(index: number): Choose {
  return (outboxes) => {
    const outbox = outboxes.filter(({ name }) => name === "document.save")[
      index
    ];
    if (outbox === undefined) {
      throw new Error(`no document outbox at ${String(index)}`);
    }
    return outbox;
  };
}

async function bootWith(choose: Choose, write: Writer): Promise<SyncOutboxBed> {
  const bed = await bootDocuments({
    imports: [
      ...soloServerModules(),
      CoreCommentModule,
      CoreTaskActivityModule,
    ],
  });
  const watching = new AbortController();
  let writer = SOLO_WRITER;
  const outbox = choose(outboxesOf(bed));
  return {
    outbox,
    attach: async (attached) => {
      writer = attached;
      bed.module.get(ServerFeaturesService).saw(attached.orgId, {
        features: [TASK_ACTIVITY_FEATURE],
        release: "0.1.0",
      });
      await bed.module.get(PreferenceService).attachOrganisation(attached);
    },
    write: (index) =>
      write({
        bed,
        outbox,
        index,
        writer,
        signal: watching.signal,
      }),
    close: async () => {
      watching.abort();
      await bed.module.close();
    },
  };
}

function createTaskOf(
  { bed, writer }: { bed: DocumentBed; writer: SyncWriter },
  task: { index: number; title: string },
): Promise<void> {
  return writer === SOLO_WRITER
    ? bed.createTask(task)
    : bed.createTask({ ...task, orgId: writer.orgId });
}

async function writeTask({
  bed,
  index,
  writer,
}: WriteContext): Promise<string> {
  await createTaskOf(
    { bed, writer },
    { index, title: `Task ${String(index)}` },
  );
  return documentTaskId(index);
}

async function writeActivity(context: WriteContext): Promise<string> {
  const taskId = await writeTask(context);
  const activities = context.bed.module.get<symbol, TaskActivityRepositoryPort>(
    TASK_ACTIVITY_REPOSITORY,
  );
  await vi.waitFor(async () => {
    if ((await activities.getById(taskId)) === null) {
      throw new Error(`the activity of ${taskId} is not recorded yet`);
    }
  });
  return taskId;
}

async function writeThread(context: WriteContext): Promise<string> {
  const { bed, index } = context;
  await writeTask(context);
  const threadId = rowId(1, index);
  await writeCommentThread(bed.commands, {
    threadId,
    taskId: documentTaskId(index),
    path: "plan.md",
    commentIds: [rowId(2, index)],
  });
  return threadId;
}

async function writeComment(context: WriteContext): Promise<string> {
  await writeThread(context);
  return rowId(2, context.index);
}

async function resolveTheirs({
  bed,
  outbox,
  index,
  writer,
}: WriteContext): Promise<string> {
  const threadId = rowId(3, index);
  await outbox.open(writer.orgId);
  await createTaskOf(
    { bed, writer },
    { index, title: `Task ${String(index)}` },
  );
  await resolveTheirThread(bed.module, {
    ...writer,
    threadId,
    taskId: documentTaskId(index),
  });
  return threadId;
}

interface ScannedDocument {
  taskId: string;
  name: string;
}

async function scannedDocument(
  bed: DocumentBed,
  { taskId, name }: ScannedDocument,
): Promise<string | null> {
  const rows = await bed.module
    .get<symbol, DocumentRepositoryPort>(DOCUMENT_REPOSITORY)
    .findByTask(taskId);
  return rows.find(({ path }) => path.endsWith(`/${name}`))?.id ?? null;
}

function documentWriter(extra: string | null, watched: boolean): Writer {
  return async ({ bed, index, writer, signal }) => {
    const taskId = documentTaskId(index);
    await createTaskOf(
      { bed, writer },
      { index, title: `Document ${String(index)}` },
    );
    if (extra !== null) {
      bed.disk.writeFile({
        path: `${bed.taskFolderOf(`document-${String(index)}`)}/${extra}`,
        content: `<p>Document ${String(index)}</p>`,
      });
    }
    const scanned = { taskId, name: extra ?? "task.md" };
    await bed.shareable.scan(taskId);
    await bed.shareable.inventory({ ...writer, since: null });
    const id = await scannedDocument(bed, scanned);
    if (id === null) {
      throw new Error(`no document was scanned for ${taskId}`);
    }
    if (watched) {
      const watching = bed.documents.watchList(
        { taskId, after: 0 },
        { signal },
      );
      await watching[Symbol.asyncIterator]().next();
    }
    bed.clock.advance(1000);
    return id;
  };
}

export const SYNC_OUTBOX_IMPLEMENTATIONS: SyncOutboxImplementation[] = [
  {
    name: "the task outbox",
    queues: true,
    writableWhenClosed: true,
    uploads: true,
    byMember: true,
    boot: () => bootWith(named("task.save"), writeTask),
  },
  {
    name: "the comment thread outbox",
    queues: true,
    writableWhenClosed: true,
    uploads: true,
    byMember: true,
    boot: () => bootWith(named("commentThread.save"), writeThread),
  },
  {
    name: "the comment outbox",
    queues: true,
    writableWhenClosed: true,
    uploads: true,
    byMember: true,
    boot: () => bootWith(named("comment.save"), writeComment),
  },
  {
    name: "the task activity outbox",
    queues: true,
    writableWhenClosed: true,
    uploads: true,
    byMember: true,
    boot: () => bootWith(named("taskActivity.save"), writeActivity),
  },
  {
    name: "the resolution outbox",
    queues: true,
    writableWhenClosed: false,
    uploads: false,
    byMember: false,
    boot: () => bootWith(named("commentThread.resolve"), resolveTheirs),
  },
  {
    name: "the document outbox, with the displayed documents",
    queues: true,
    writableWhenClosed: true,
    uploads: true,
    byMember: true,
    boot: () => bootWith(documentAt(0), documentWriter(null, true)),
  },
  {
    name: "the Markdown documents",
    queues: false,
    writableWhenClosed: true,
    uploads: true,
    byMember: true,
    boot: () => bootWith(documentAt(1), documentWriter(null, false)),
  },
  {
    name: "the HTML documents",
    queues: false,
    writableWhenClosed: true,
    uploads: true,
    byMember: true,
    boot: () => bootWith(documentAt(2), documentWriter("page.html", false)),
  },
];
