import { isDeepStrictEqual } from "node:util";

import type { Type } from "@nestjs/common";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import { CommentOwnerService } from "@repo/core/modules/comment/services/comment-owner/comment-owner.service";
import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import { DocumentOwnerService } from "@repo/core/modules/shareable-document/services/document-owner/document-owner.service";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { MoveTaskToOrganisationCommand } from "@repo/core/modules/sync/commands/move-task-to-organisation/move-task-to-organisation.command";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import { TaskOrganisationService } from "@repo/core/modules/task/services/task-organisation/task-organisation.service";
import {
  replyInThread,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import type { PortCalls } from "@repo/core/test-utils/port-calls";
import { portFailures, SERVER_LINK } from "@repo/core/test-utils/port-failures";
import { ENDED } from "@repo/core/test-utils/port-orders";
import type {
  PlayedScenario,
  Sabotage,
  ServiceLaw,
  ServiceScenario,
} from "@repo/core/test-utils/service-player";
import {
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { vi } from "vitest";

export interface LeaveWorld {
  bed: SyncDeliveryBed;
}

export interface OwnedRow {
  table: "task" | "comment_thread" | "comment" | "document";
  id: string;
  org: string;
  owner: string;
  task: string;
}

export interface LeaveSeen {
  written: readonly string[];
  orgId: string;
  afterLeave: {
    rows: readonly OwnedRow[];
    waiting: readonly string[];
    organisations: number;
    connected: boolean;
    texts: readonly string[];
  };
  serverAfterLeave: Readonly<Record<string, unknown>>;
  serverLater: Readonly<Record<string, unknown>>;
  sharedLater: readonly OwnedRow[];
}

export interface Writing {
  name: string;
  proof: string;
  write: (world: LeaveWorld) => Promise<unknown>;
}

const TITLE = "Fix the login";
const FOLDER = "fix-the-login";
const NOTES = "notes.md";
const PERSONAL_TASK = 3;
const THREAD = "0190a3c2-7b1e-7c00-8000-000000010001";
const COMMENT = "0190a3c2-7b1e-7c00-8000-000000020001";
const NEW_THREAD = "0190a3c2-7b1e-7c00-8000-000000010002";
const NEW_COMMENT = "0190a3c2-7b1e-7c00-8000-000000020002";
const REPLY = "0190a3c2-7b1e-7c00-8000-000000020003";
const PRIVATE_REPLY = "0190a3c2-7b1e-7c00-8000-000000020004";
const PLAN = "plan.md";

const LEAVE_IN_ADR = "ADR-0183, Disconnect";

export const LEAVE_LAWS: readonly ServiceLaw<LeaveSeen>[] = [
  {
    id: "nothing-of-mine-stays-under-the-organisation",
    statement:
      "once an organisation is left, my tasks, threads, comments and documents of it are Personal",
    authority: `${LEAVE_IN_ADR} step 3: "My tasks, comments and documents of it go back to Personal, under the local identity"`,
    offence: ({ orgId, afterLeave }) =>
      some(afterLeave.rows.filter(({ org }) => org === orgId)),
  },
  {
    id: "nothing-waits-for-the-organisation",
    statement: "once an organisation is left, no write waits for its server",
    authority: `${LEAVE_IN_ADR} step 3: "what still waited in its outboxes is deleted, never sent"`,
    offence: ({ afterLeave }) => some(afterLeave.waiting),
  },
  {
    id: "the-leave-ends",
    statement:
      "a leave ends with no session and no row of the organisation, at the next start when it was cut or a step failed",
    authority: `${LEAVE_IN_ADR} steps 2 and 4, and "A leave the app did not finish, because it quit or a step failed, is taken up again at the next start"`,
    offence: ({ afterLeave: { organisations, connected } }) =>
      organisations > 0 || connected ? { organisations, connected } : null,
  },
  {
    id: "a-row-follows-its-task",
    statement:
      "a thread, a comment and a document are written under the organisation and the owner of their task",
    authority:
      'ADR-0183: "A comment and a shareable document take both from their task through `TaskService.ownerOf`"',
    offence: ({ afterLeave: { rows } }) =>
      some(rows.filter((row) => !followsItsTask(row, rows))),
  },
  {
    id: "no-writing-is-lost",
    statement: "what the user wrote and was told is written is on the device",
    authority: `${LEAVE_IN_ADR} step 3: my work "goes back to Personal", which deletes none of it`,
    offence: ({ written, afterLeave: { texts } }) =>
      some(written.filter((text) => !texts.includes(text))),
  },
  {
    id: "nothing-written-after-a-leave-reaches-the-organisation",
    statement:
      "what is written after a leave never reaches the organisation, even once it is joined again",
    authority:
      'ADR-0183: Personal "never goes up to a server"; "what was Personal stays Personal"',
    offence: ({ serverAfterLeave, serverLater }) =>
      isDeepStrictEqual(serverAfterLeave, serverLater)
        ? null
        : { serverAfterLeave, serverLater },
  },
  {
    id: "joining-again-shares-nothing-personal",
    statement: "joining the organisation again leaves Personal work Personal",
    authority: 'ADR-0183: "attaching an organisation writes nothing"',
    offence: ({ sharedLater }) => some(sharedLater),
  },
];

function some<Item>(items: readonly Item[]): readonly Item[] | null {
  return items.length === 0 ? null : items;
}

function followsItsTask(row: OwnedRow, rows: readonly OwnedRow[]): boolean {
  const task = rows.find(
    ({ table, id }) => table === "task" && id === row.task,
  );
  return (
    task === undefined || (task.org === row.org && task.owner === row.owner)
  );
}

function databasesOf({ bed }: LeaveWorld): {
  tasks: TaskDb;
  comments: CommentDb;
  documents: ShareableDocumentDb;
} {
  const { module } = bed.core;
  return {
    tasks: module.get<symbol, TaskDb>(TASK_DB),
    comments: module.get<symbol, CommentDb>(COMMENT_DB),
    documents: module.get<symbol, ShareableDocumentDb>(SHAREABLE_DOCUMENT_DB),
  };
}

async function rowsOf(world: LeaveWorld): Promise<OwnedRow[]> {
  const { tasks, comments, documents } = databasesOf(world);
  const [mine, threads, replies, files] = await Promise.all([
    tasks
      .selectFrom("task")
      .select(["id", "org_id as org", "owner", "id as task"])
      .execute(),
    comments
      .selectFrom("comment_thread")
      .select(["id", "org_id as org", "owner", "task_id as task"])
      .execute(),
    comments
      .selectFrom("comment")
      .innerJoin("comment_thread", "comment_thread.id", "comment.thread_id")
      .select([
        "comment.id",
        "comment.org_id as org",
        "comment.owner",
        "comment_thread.task_id as task",
      ])
      .execute(),
    documents
      .selectFrom("document")
      .select(["id", "org_id as org", "owner", "task_id as task"])
      .execute(),
  ]);
  return [
    ...mine.map((row): OwnedRow => ({ ...row, table: "task" })),
    ...threads.map((row): OwnedRow => ({ ...row, table: "comment_thread" })),
    ...replies.map((row): OwnedRow => ({ ...row, table: "comment" })),
    ...files.map((row): OwnedRow => ({ ...row, table: "document" })),
  ].toSorted((left, right) =>
    `${left.table} ${left.id}`.localeCompare(`${right.table} ${right.id}`),
  );
}

async function waitingIn(world: LeaveWorld): Promise<string[]> {
  const { orgId } = world.bed;
  const { tasks, comments, documents } = databasesOf(world);
  const [mine, replies, resolutions, files] = await Promise.all([
    tasks
      .selectFrom("task_outbox")
      .select("task_id as id")
      .where("org_id", "=", orgId)
      .execute(),
    comments
      .selectFrom("comment_outbox")
      .select("row_id as id")
      .where("org_id", "=", orgId)
      .execute(),
    comments
      .selectFrom("comment_resolution_outbox")
      .select("org_id as id")
      .where("org_id", "=", orgId)
      .execute(),
    documents
      .selectFrom("document_outbox")
      .select("document_id as id")
      .where("org_id", "=", orgId)
      .execute(),
  ]);
  return [...mine, ...replies, ...resolutions, ...files].map(({ id }) => id);
}

async function textsOn(world: LeaveWorld): Promise<string[]> {
  const { tasks, comments } = databasesOf(world);
  const [titles, ids] = await Promise.all([
    tasks.selectFrom("task").select("title").execute(),
    comments.selectFrom("comment").select("id").execute(),
  ]);
  const { disk } = world.bed.core;
  return [
    ...titles.map(({ title }) => title),
    ...ids.map(({ id }) => id),
    disk.files.get(notesOf(world)) ?? "",
  ];
}

function onServer({ bed }: LeaveWorld): Readonly<Record<string, unknown>> {
  return {
    tasks: bed.onServer(),
    threads: bed.threadsOnServer().toSorted((a, b) => a.localeCompare(b)),
    comments: bed.commentsOnServer(),
    documents: bed.documentsOnServer(),
    notes: bed.contentHashOnServer(NOTES),
  };
}

function notesOf({ bed }: LeaveWorld): string {
  return `${bed.core.taskFolderOf(FOLDER)}/${NOTES}`;
}

async function writeNotes(world: LeaveWorld, content: string): Promise<void> {
  const { core } = world.bed;
  core.disk.writeFile({
    path: notesOf(world),
    content,
    at: core.clock.now(),
  });
  await core.shareable.scan(documentTaskId(1));
}

function leave({ bed }: LeaveWorld): Promise<unknown> {
  return bed.core.commands.execute(
    new DisconnectCommand({ orgId: bed.orgId, leavesBehind: false }),
  );
}

function openThread(
  { bed }: LeaveWorld,
  { threadId, commentId }: { threadId: string; commentId: string },
): Promise<void> {
  return writeCommentThread(bed.core.commands, {
    threadId,
    taskId: documentTaskId(1),
    path: PLAN,
    commentIds: [commentId],
  });
}

export const WRITINGS = {
  reply: {
    name: "a reply is written",
    proof: REPLY,
    write: ({ bed }) =>
      replyInThread(bed.core.commands, { threadId: THREAD, commentId: REPLY }),
  },
  thread: {
    name: "a comment thread is opened",
    proof: NEW_COMMENT,
    write: (world) =>
      openThread(world, { threadId: NEW_THREAD, commentId: NEW_COMMENT }),
  },
  task: {
    name: "a task is created",
    proof: "Ship the export",
    write: ({ bed }) => bed.createTask(2, "Ship the export"),
  },
  rename: {
    name: "a task is renamed",
    proof: "Renamed meanwhile",
    write: ({ bed }) => bed.rename(1, "Renamed meanwhile"),
  },
  document: {
    name: "a document is written",
    proof: "Written meanwhile",
    write: (world) => writeNotes(world, "Written meanwhile"),
  },
  move: {
    name: "a Personal task joins it",
    proof: "Personal so far",
    write: ({ bed }) =>
      bed.core.commands.execute(
        new MoveTaskToOrganisationCommand({
          taskId: documentTaskId(PERSONAL_TASK),
          orgId: bed.orgId,
        }),
      ),
  },
} satisfies Operations;

const NO_QUEUE = {
  run: <Result>(_key: string, work: () => Promise<Result>): Promise<Result> =>
    work(),
};

function withoutTurns(
  service: Type<
    CommentOwnerService | DocumentOwnerService | TaskOrganisationService
  >,
): Sabotage<LeaveWorld> {
  return {
    name: `no turns in ${service.name}`,
    mode: "orders",
    laws: LEAVE_LAWS.map(({ id }) => id),
    apply: ({ bed }) => {
      Reflect.set(bed.core.module.get(service), "turns", NO_QUEUE);
    },
  };
}

export const WITHOUT_TURNS = {
  comments: withoutTurns(CommentOwnerService),
  documents: withoutTurns(DocumentOwnerService),
  tasks: withoutTurns(TaskOrganisationService),
};

async function open(writings: Operations): Promise<LeaveWorld> {
  const world: LeaveWorld = { bed: await bootSyncDelivery({ restarts: true }) };
  const { bed } = world;
  if ("move" in writings) {
    await bed.core.createTask({
      index: PERSONAL_TASK,
      title: "Personal so far",
    });
    bed.tick();
  }
  await bed.connect();
  await bed.createTask(1, TITLE);
  await openThread(world, { threadId: THREAD, commentId: COMMENT });
  await writeNotes(world, "Shared");
  bed.tick();
  await bed.settle();
  return world;
}

type Operations = Readonly<Record<string, Writing>>;

function control(ports: PortCalls, { bed }: LeaveWorld): void {
  ports.watchModule(bed.core.module);
  ports.watch({
    port: SERVER_LINK,
    adapter: bed.server,
    methods: ["pushMutations", "pullChanges"],
  });
}

async function startAgain(
  { bed }: LeaveWorld,
  { stopped, startAgain: resume }: PlayedScenario,
): Promise<void> {
  if (stopped) {
    await resume();
    vi.spyOn(bed.core.module, "close").mockResolvedValue();
  }
  await bed.restart();
  await bed.settle();
}

async function organisationsOf({ bed }: LeaveWorld): Promise<number> {
  const rows = await bed.core.module
    .get<symbol, SyncOrganisationRepositoryPort>(SYNC_ORGANISATION_REPOSITORY)
    .findOfOrganisation(bed.orgId);
  return rows.length;
}

async function isConnected({ bed }: LeaveWorld): Promise<boolean> {
  const connections = await bed.server.connections();
  return connections.some(({ orgId }) => orgId === bed.orgId);
}

async function observe(
  world: LeaveWorld,
  { writings, played }: { writings: Operations; played: PlayedScenario },
): Promise<LeaveSeen> {
  const { bed } = world;
  if (played.mode === "faults") {
    await startAgain(world, played);
    if (await isConnected(world)) await leave(world);
  }
  const written = Object.entries(writings)
    .filter(([name]) => played.outcomes[name] === ENDED)
    .map(([, { proof }]) => proof);
  const afterLeave = {
    rows: await rowsOf(world),
    waiting: await waitingIn(world),
    organisations: await organisationsOf(world),
    connected: await isConnected(world),
    texts: await textsOn(world),
  };
  const serverAfterLeave = onServer(world);
  bed.tick(1000);
  for (const { table, id } of afterLeave.rows) {
    if (table === "task") {
      await bed.rename(Number(id.slice(-12)), "Private after the leave");
    }
  }
  await replyInThread(bed.core.commands, {
    threadId: THREAD,
    commentId: PRIVATE_REPLY,
  });
  await writeNotes(world, "Private after the leave");
  bed.tick(1000);
  await bed.connect();
  await bed.settle();
  const later = await rowsOf(world);
  return {
    written,
    orgId: bed.orgId,
    afterLeave,
    serverAfterLeave,
    serverLater: onServer(world),
    sharedLater: later.filter(({ org }) => org === bed.orgId),
  };
}

export function leaveScenario(
  writings: Operations,
  sabotages: readonly Sabotage<LeaveWorld>[] = [],
): ServiceScenario<LeaveWorld, LeaveSeen> {
  const names = Object.values(writings).map(({ name }) => name);
  return {
    name: `leaving an organisation while ${names.join(" and ")}`,
    owns: [
      "packages/core/src/modules/sync/services/sync-leave/sync-leave.service.ts",
    ],
    laws: LEAVE_LAWS,
    limits:
      "One device, one member and one organisation, on SQLite in one process; the server is the fake ledger, and the calls that push to it and pull from it are controlled at `ServerService`. The bed starts again on an empty disk, so the fault at every call leaves out the documents.",
    modes: "document" in writings ? ["orders"] : ["orders", "faults"],
    open: () => open(writings),
    control,
    operations: {
      ...Object.fromEntries(
        Object.entries(writings).map(([name, { write }]) => [name, write]),
      ),
      leave,
    },
    failures: portFailures,
    stops: true,
    observe: (world, played) => observe(world, { writings, played }),
    close: ({ bed }) => bed.close(),
    sabotages,
  };
}
