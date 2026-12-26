import {
  type SyncOutbox,
  syncOutboxNamed,
  type SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import { EditCommentCommand } from "@repo/core/modules/comment/commands/edit-comment/edit-comment.command";
import { ReopenCommentThreadCommand } from "@repo/core/modules/comment/commands/reopen-comment-thread/reopen-comment-thread.command";
import { ResolveCommentThreadCommand } from "@repo/core/modules/comment/commands/resolve-comment-thread/resolve-comment-thread.command";
import { CoreCommentModule } from "@repo/core/modules/comment/comment.module";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerFeaturesService } from "@repo/core/modules/server/services/server-features/server-features.service";
import {
  DOCUMENT_REPOSITORY,
  type DocumentRepositoryPort,
} from "@repo/core/modules/shareable-document/database/document/document.repository.port";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { CoreTaskActivityModule } from "@repo/core/modules/task-activity/task-activity.module";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { RenameTaskCommand } from "@repo/core/modules/task/commands/rename-task/rename-task.command";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskService } from "@repo/core/modules/task/task.service";
import { taskBedResetOf } from "@repo/core/test-utils/bed-reset";
import {
  deleteComment,
  resolveTheirThread,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import {
  changeActivity,
  deleteActivity,
  writeActivity,
} from "@repo/core/test-utils/task-activity-testing";
import { TASK_ACTIVITY_FEATURE } from "@repo/server-contract/protocol";
import type { SyncMutationName } from "@repo/server-contract/sync.contract";

export interface SyncOutboxBed {
  outbox: SyncOutbox;
  attach: (writer: SyncWriter) => Promise<void>;
  write: (index: number) => Promise<string>;
  rewrite: (index: number) => Promise<void>;
  erase: (index: number) => Promise<void>;
  advance: (ms: number) => void;
  now: () => Date;
  close: () => Promise<void>;
  resets: () => Promise<() => Promise<void>>;
}

export interface SyncOutboxImplementation {
  name: string;
  queues: boolean;
  writableWhenClosed: boolean;
  uploads: boolean;
  byMember: boolean;
  writeTakesMs: number;
  sendsDroppedAgain: boolean;
  erases: boolean;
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

type Rewriter = (context: WriteContext) => Promise<void>;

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

interface BedOptions {
  choose: Choose;
  write: Writer;
  rewrite: Rewriter;
  erase?: Rewriter;
}

const ERASES_NOTHING: Rewriter = () =>
  Promise.reject(new Error("this bed deletes no row"));

async function bootWith({
  choose,
  write,
  rewrite,
  erase = ERASES_NOTHING,
}: BedOptions): Promise<SyncOutboxBed> {
  const bed = await bootDocuments({
    imports: [
      ...soloServerModules(),
      CoreCommentModule,
      CoreTaskActivityModule,
    ],
  });
  let watching = new AbortController();
  let writer = SOLO_WRITER;
  const outbox = choose(outboxesOf(bed));
  const at = (index: number): WriteContext => ({
    bed,
    outbox,
    index,
    writer,
    signal: watching.signal,
  });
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
    write: (index) => write(at(index)),
    rewrite: (index) => rewrite(at(index)),
    erase: (index) => erase(at(index)),
    advance: (ms) => {
      bed.clock.advance(ms);
    },
    now: () => bed.clock.now(),
    close: async () => {
      watching.abort();
      await bed.module.close();
    },
    resets: async () => {
      const reset = await taskBedResetOf(bed);
      return async () => {
        watching.abort();
        watching = new AbortController();
        writer = SOLO_WRITER;
        await reset();
      };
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

async function renameTask({ bed, index }: WriteContext): Promise<void> {
  await bed.commands.execute(
    new RenameTaskCommand({
      taskId: documentTaskId(index),
      title: `Task ${String(index)} at ${bed.clock.now().toISOString()}`,
    }),
  );
}

async function deleteTask({ bed, index }: WriteContext): Promise<void> {
  const tasks = bed.module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY);
  const task = await tasks.getById(documentTaskId(index));
  if (task === null) {
    throw new Error(`no task to delete at ${String(index)}`);
  }
  task.delete(bed.clock.now());
  await tasks.delete(task);
}

function threadToggler(kind: number, theirs: boolean): Rewriter {
  const toggled = new Set<number>();
  return async ({ bed, outbox, index, writer }) => {
    if (theirs) {
      await outbox.open(writer.orgId);
    }
    const threadId = rowId(kind, index);
    const resolving = toggled.has(index) === theirs;
    await bed.commands.execute(
      resolving
        ? new ResolveCommentThreadCommand({ threadId })
        : new ReopenCommentThreadCommand({ threadId }),
    );
    if (toggled.has(index)) {
      toggled.delete(index);
    } else {
      toggled.add(index);
    }
  };
}

async function editComment({ bed, index }: WriteContext): Promise<void> {
  await bed.commands.execute(
    new EditCommentCommand({
      threadId: rowId(1, index),
      commentId: rowId(2, index),
      body: `Edited at ${bed.clock.now().toISOString()}`,
    }),
  );
}

async function eraseComment({ bed, index }: WriteContext): Promise<void> {
  await deleteComment(bed.commands, {
    threadId: rowId(1, index),
    commentId: rowId(2, index),
  });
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

function documentRewriter(extra: string | null): Rewriter {
  const edits = new Map<number, number>();
  return async ({ bed, index, writer }) => {
    const slug = `document-${String(index)}`;
    const edit = (edits.get(index) ?? 0) + 1;
    edits.set(index, edit);
    bed.disk.writeFile({
      path: `${bed.taskFolderOf(slug)}/${extra ?? "task.md"}`,
      content: `<p>Document ${String(index)}</p>${"<p>Edited.</p>".repeat(edit)}`,
    });
    await bed.shareable.scan(documentTaskId(index));
    await bed.shareable.inventory({ ...writer, since: null });
    bed.clock.advance(1000);
  };
}

export const SYNC_OUTBOX_IMPLEMENTATIONS: SyncOutboxImplementation[] = [
  {
    name: "the task outbox",
    queues: true,
    writableWhenClosed: true,
    uploads: true,
    byMember: true,
    writeTakesMs: 0,
    sendsDroppedAgain: false,
    erases: true,
    boot: () =>
      bootWith({
        choose: named("task.save"),
        write: writeTask,
        rewrite: renameTask,
        erase: deleteTask,
      }),
  },
  {
    name: "the task activity outbox",
    queues: true,
    writableWhenClosed: true,
    uploads: true,
    byMember: true,
    writeTakesMs: 0,
    sendsDroppedAgain: false,
    erases: true,
    boot: () =>
      bootWith({
        choose: named("taskActivity.save"),
        write: writeActivity,
        rewrite: changeActivity,
        erase: deleteActivity,
      }),
  },
  {
    name: "the comment thread outbox",
    queues: true,
    writableWhenClosed: true,
    uploads: true,
    byMember: true,
    writeTakesMs: 0,
    sendsDroppedAgain: false,
    erases: false,
    boot: () =>
      bootWith({
        choose: named("commentThread.save"),
        write: writeThread,
        rewrite: threadToggler(1, false),
      }),
  },
  {
    name: "the comment outbox",
    queues: true,
    writableWhenClosed: true,
    uploads: true,
    byMember: true,
    writeTakesMs: 0,
    sendsDroppedAgain: false,
    erases: true,
    boot: () =>
      bootWith({
        choose: named("comment.save"),
        write: writeComment,
        rewrite: editComment,
        erase: eraseComment,
      }),
  },
  {
    name: "the resolution outbox",
    queues: true,
    writableWhenClosed: false,
    uploads: false,
    byMember: false,
    writeTakesMs: 0,
    sendsDroppedAgain: false,
    erases: false,
    boot: () =>
      bootWith({
        choose: named("commentThread.resolve"),
        write: resolveTheirs,
        rewrite: threadToggler(3, true),
      }),
  },
  {
    name: "the document outbox, with the displayed documents",
    queues: true,
    writableWhenClosed: true,
    uploads: true,
    byMember: true,
    writeTakesMs: 1000,
    sendsDroppedAgain: true,
    erases: false,
    boot: () =>
      bootWith({
        choose: documentAt(0),
        write: documentWriter(null, true),
        rewrite: documentRewriter(null),
      }),
  },
  {
    name: "the Markdown documents",
    queues: false,
    writableWhenClosed: true,
    uploads: true,
    byMember: true,
    writeTakesMs: 1000,
    sendsDroppedAgain: true,
    erases: false,
    boot: () =>
      bootWith({
        choose: documentAt(1),
        write: documentWriter(null, false),
        rewrite: documentRewriter(null),
      }),
  },
  {
    name: "the HTML documents",
    queues: false,
    writableWhenClosed: true,
    uploads: true,
    byMember: true,
    writeTakesMs: 1000,
    sendsDroppedAgain: true,
    erases: false,
    boot: () =>
      bootWith({
        choose: documentAt(2),
        write: documentWriter("page.html", false),
        rewrite: documentRewriter("page.html"),
      }),
  },
];
