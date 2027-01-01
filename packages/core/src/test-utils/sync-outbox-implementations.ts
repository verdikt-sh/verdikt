import {
  type SyncOutbox,
  syncOutboxNamed,
  type SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import { CoreAutomationModule } from "@repo/core/modules/automation/automation.module";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { EditCommentCommand } from "@repo/core/modules/comment/commands/edit-comment/edit-comment.command";
import { ReopenCommentThreadCommand } from "@repo/core/modules/comment/commands/reopen-comment-thread/reopen-comment-thread.command";
import { ResolveCommentThreadCommand } from "@repo/core/modules/comment/commands/resolve-comment-thread/resolve-comment-thread.command";
import { CoreCommentModule } from "@repo/core/modules/comment/comment.module";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { CoreLabelModule } from "@repo/core/modules/label/label.module";
import { LabelService } from "@repo/core/modules/label/label.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { CoreTaskActivityModule } from "@repo/core/modules/task-activity/task-activity.module";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { RenameTaskCommand } from "@repo/core/modules/task/commands/rename-task/rename-task.command";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  removeSyncedAutomation,
  renameSyncedAutomation,
  writeSyncedAutomation,
} from "@repo/core/test-utils/automation-copy-testing";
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
import {
  nameLabel,
  labelRenamer,
  writeSyncedLabel,
} from "@repo/core/test-utils/label-sync-testing";
import {
  openServerConnection,
  soloServerModules,
} from "@repo/core/test-utils/server-testing";
import {
  createTaskOf,
  documentRewriter,
  documentWriter,
  type Rewriter,
  SOLO_WRITER,
  type WriteContext,
  type Writer,
} from "@repo/core/test-utils/sync-outbox-writers";
import {
  changeActivity,
  deleteActivity,
  writeActivity,
} from "@repo/core/test-utils/task-activity-testing";
import {
  AUTOMATIONS_FEATURE,
  LABELS_FEATURE,
  TASK_ACTIVITY_FEATURE,
} from "@repo/server-contract/protocol";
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

function rowId(kind: number, index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(kind * 1000 + index).padStart(12, "0")}`;
}

function outboxesOf(bed: DocumentBed): readonly SyncOutbox[] {
  return [
    ...bed.module.get(TaskService).syncOutboxes(),
    ...bed.module.get(CommentService).syncOutboxes(),
    ...bed.module.get(ShareableDocumentService).syncOutboxes(),
    ...bed.module.get(TaskActivityService).syncOutboxes(),
    ...bed.module.get(AutomationService).syncOutboxes(),
    ...bed.module.get(LabelService).syncOutboxes(),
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
      CoreAutomationModule,
      CoreLabelModule,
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
      openServerConnection(bed.module, {
        orgId: attached.orgId,
        memberId: attached.owner,
        features: [TASK_ACTIVITY_FEATURE, AUTOMATIONS_FEATURE, LABELS_FEATURE],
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

async function writeAutomation(context: WriteContext): Promise<string> {
  await context.outbox.open(context.writer.orgId);
  return writeSyncedAutomation(context);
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
      writtenWith: null,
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
    name: "the automation outbox",
    queues: true,
    writableWhenClosed: false,
    uploads: false,
    byMember: true,
    writeTakesMs: 0,
    sendsDroppedAgain: false,
    erases: true,
    boot: () =>
      bootWith({
        choose: named("automation.save"),
        write: writeAutomation,
        rewrite: renameSyncedAutomation,
        erase: removeSyncedAutomation,
      }),
  },
  {
    name: "the task label outbox",
    queues: true,
    writableWhenClosed: false,
    uploads: false,
    byMember: true,
    writeTakesMs: 0,
    sendsDroppedAgain: false,
    erases: false,
    boot: () =>
      bootWith({
        choose: named("task.label"),
        write: writeSyncedLabel,
        rewrite: labelRenamer(),
      }),
  },
  {
    name: "the label name outbox",
    queues: true,
    writableWhenClosed: false,
    uploads: false,
    byMember: true,
    writeTakesMs: 0,
    sendsDroppedAgain: false,
    erases: false,
    boot: () =>
      bootWith({
        choose: named("labelName.save"),
        write: nameLabel,
        rewrite: async (context) => {
          await nameLabel(context);
        },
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
