import { isDeepStrictEqual } from "node:util";

import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import { SYNC_UPLOAD_PHASES } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncProgressService } from "@repo/core/modules/sync/services/sync-progress/sync-progress.service";
import {
  TASK_ACTIVITY_DB,
  type TaskActivityDb,
} from "@repo/core/modules/task-activity/database/task-activity.tables";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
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
import { REFUSED } from "@repo/core/test-utils/sync-delivery-carriers";
import {
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { changeActivity } from "@repo/core/test-utils/task-activity-testing";
import { TASK_ACTIVITY_FEATURE } from "@repo/server-contract/protocol";
import { vi } from "vitest";

export interface DeliveryWorld {
  bed: SyncDeliveryBed;
  refused: string[];
}

type Lines = readonly string[];

interface Sides {
  device: Lines;
  server: Lines;
  pending: boolean;
  behind: boolean;
}

export interface DeliverySeen {
  written: Lines;
  refused: Lines;
  atOnce: Sides;
  afterAStart: Sides;
}

export interface Edit {
  name: string;
  proof: ((nth: number) => string) | null;
  sent: ((nth: number) => string) | null;
  write: (world: DeliveryWorld, nth: number) => Promise<unknown>;
}

const TITLE = "Fix the login";
const FOLDER = "fix-the-login";
const NOTES = "notes.md";
const PLAN = "plan.md";
const THREAD = "0190a3c2-7b1e-7c00-8000-000000010001";
const COMMENT = "0190a3c2-7b1e-7c00-8000-000000020001";
const TASK = documentTaskId(1);
const BEFORE = 1;
const DURING = 2;
const ELSEWHERE = "Renamed on another device";

function replyId(nth: number): string {
  return `0190a3c2-7b1e-7c00-8000-00000002010${String(nth)}`;
}

function bothOf({ atOnce, afterAStart }: DeliverySeen): readonly Sides[] {
  return [atOnce, afterAStart];
}

export const DELIVERY_LAWS: readonly ServiceLaw<DeliverySeen>[] = [
  {
    id: "no-edit-is-lost",
    statement:
      "an edit the user was told is written is on the device and on the server, whatever the sync was doing",
    authority:
      'ADR-0097 "remove an entry only when the revision it sent is still the entry\'s"; sync GLOSSARY "a row whose Outbox entry still waits and the echo of its own writes are left alone"',
    offence: (seen) => {
      const lost = bothOf(seen).map(({ device, server }) => ({
        device: seen.written.filter((line) => !device.includes(line)),
        server: seen.written.filter((line) => !server.includes(line)),
      }));
      return lost.some(
        ({ device, server }) => device.length > 0 || server.length > 0,
      )
        ? lost
        : null;
    },
  },
  {
    id: "nothing-waits-for-good",
    statement:
      "once the server answers again and a trigger comes, every outbox is empty and the pull caught up",
    authority:
      'ADR-0125 "Every one of the seven outboxes is empty", "the cursor reached the highest number the server announced"; ADR-0097 "a push that fails is tried again at the next trigger"',
    offence: (seen) =>
      bothOf(seen).some(({ pending, behind }) => pending || behind)
        ? bothOf(seen).map(({ pending, behind }) => ({ pending, behind }))
        : null,
  },
  {
    id: "the-device-and-the-server-agree",
    statement:
      "once nothing waits, the member's rows are the same on the device and on the server",
    authority:
      'ADR-0125 "The page never says more than the host": synced is said over the same rows; ADR-0098, the own rows of a pull apply through `TaskService.applyRemote`',
    offence: (seen) =>
      bothOf(seen).every(({ device, server }) =>
        isDeepStrictEqual(device, server),
      )
        ? null
        : bothOf(seen).map(({ device, server }) => ({ device, server })),
  },
];

const NOTHING_WAITS = DELIVERY_LAWS.filter(
  ({ id }) => id === "nothing-waits-for-good",
);

export const REFUSAL_LAWS: readonly ServiceLaw<DeliverySeen>[] = [
  ...NOTHING_WAITS,
  {
    id: "an-edit-made-since-a-refusal-goes-up",
    statement:
      "a refused write stays on the device, and an edit the refused push did not carry reaches the server",
    authority:
      'ADR-0097 "remove an entry only when the revision it sent is still the entry\'s"',
    offence: (seen) => {
      const lost = bothOf(seen).map(({ device, server }) => ({
        device: seen.written.filter((line) => !device.includes(line)),
        server: seen.written.filter(
          (line) => !server.includes(line) && !seen.refused.includes(line),
        ),
      }));
      return lost.some(
        ({ device, server }) => device.length > 0 || server.length > 0,
      )
        ? { lost, refused: seen.refused }
        : null;
    },
  },
];

function notesOf({ bed }: DeliveryWorld): string {
  return `${bed.core.taskFolderOf(FOLDER)}/${NOTES}`;
}

async function writeNotes(world: DeliveryWorld, text: string): Promise<void> {
  const { core } = world.bed;
  core.disk.writeFile({
    path: notesOf(world),
    content: text,
    at: core.clock.now(),
  });
  await core.shareable.scan(TASK);
}

const NOTES_TEXTS = ["Shared", "Written before the push", "Written meanwhile"];

const NOTES_SIZE = new Map(
  NOTES_TEXTS.map((text) => [text.length, text] as const),
);

export const EDITS = {
  task: {
    name: "a task is renamed",
    proof: (nth) => `task Renamed ${String(nth)}`,
    sent: (nth) => `"title":"Renamed ${String(nth)}"`,
    write: ({ bed }, nth) => bed.rename(1, `Renamed ${String(nth)}`),
  },
  comment: {
    name: "a reply is written",
    proof: (nth) => `comment ${replyId(nth)}`,
    sent: (nth) => `"id":"${replyId(nth)}"`,
    write: ({ bed }, nth) =>
      replyInThread(bed.core.commands, {
        threadId: THREAD,
        commentId: replyId(nth),
      }),
  },
  document: {
    name: "a document is written",
    proof: (nth) => `document ${NOTES} ${NOTES_TEXTS[nth] ?? ""}`,
    sent: (nth) => `"size":${String(NOTES_TEXTS[nth]?.length)}`,
    write: (world, nth) => writeNotes(world, NOTES_TEXTS[nth] ?? ""),
  },
  activity: {
    name: "a task activity changes",
    proof: null,
    sent: null,
    write: async ({ bed }) => {
      const writer = await writerOf(bed);
      await changeActivity({ bed: bed.core, index: 1, writer });
      await bed.engine.wake(bed.orgId);
    },
  },
} satisfies Readonly<Record<string, Edit>>;

async function writerOf(
  bed: SyncDeliveryBed,
): Promise<{ orgId: string; owner: string }> {
  const { tasks } = databasesOf(bed);
  const { org_id: orgId, owner } = await tasks
    .selectFrom("task")
    .select(["org_id", "owner"])
    .where("id", "=", TASK)
    .executeTakeFirstOrThrow();
  return { orgId, owner };
}

function databasesOf(bed: SyncDeliveryBed): {
  tasks: TaskDb;
  comments: CommentDb;
  documents: ShareableDocumentDb;
  activities: TaskActivityDb;
} {
  const { module } = bed.core;
  return {
    tasks: module.get<symbol, TaskDb>(TASK_DB),
    comments: module.get<symbol, CommentDb>(COMMENT_DB),
    documents: module.get<symbol, ShareableDocumentDb>(SHAREABLE_DOCUMENT_DB),
    activities: module.get<symbol, TaskActivityDb>(TASK_ACTIVITY_DB),
  };
}

function sorted(lines: Lines): Lines {
  return lines.toSorted((left, right) => left.localeCompare(right));
}

function documentLine(path: string, size: number): string {
  const name = path.split("/").at(-1) ?? "";
  return `document ${name} ${NOTES_SIZE.get(size) ?? String(size)}`;
}

async function deviceOf({ bed }: DeliveryWorld): Promise<Lines> {
  const { tasks, comments, documents, activities } = databasesOf(bed);
  const [titles, replies, files, doing] = await Promise.all([
    tasks.selectFrom("task").select("title").execute(),
    comments.selectFrom("comment").select("id").execute(),
    documents
      .selectFrom("document")
      .select(["path", "size"])
      .where("deleted_at", "is", null)
      .execute(),
    activities.selectFrom("task_activity").select("sessions").execute(),
  ]);
  return sorted([
    ...titles.map(({ title }) => `task ${title}`),
    ...replies.map(({ id }) => `comment ${id}`),
    ...files.map(({ path, size }) => documentLine(path, size)),
    ...doing.map(({ sessions }) => `activity ${String(sessions)}`),
  ]);
}

function serverOf({ bed }: DeliveryWorld): Lines {
  return sorted([
    ...bed.rowsOnServer("task").map(({ title }) => `task ${String(title)}`),
    ...bed.rowsOnServer("comment").map(({ id }) => `comment ${String(id)}`),
    ...bed
      .rowsOnServer("document")
      .filter(({ deletedAt }) => deletedAt === null)
      .map(({ path, size }) => documentLine(String(path), Number(size))),
    ...bed
      .rowsOnServer("task_activity")
      .map(({ sessions }) => `activity ${String(sessions)}`),
  ]);
}

async function sidesOf(world: DeliveryWorld): Promise<Sides> {
  const { module } = world.bed.core;
  const { pending, behind } = await module
    .get(SyncProgressService)
    .progress(world.bed.orgId);
  return {
    device: await deviceOf(world),
    server: serverOf(world),
    pending,
    behind,
  };
}

async function open(
  edits: readonly Edit[],
  { elsewhere, refusal }: { elsewhere: boolean; refusal: boolean },
): Promise<DeliveryWorld> {
  const bed = await bootSyncDelivery({
    restarts: true,
    keepsDisk: true,
    features: [TASK_ACTIVITY_FEATURE],
  });
  const world: DeliveryWorld = { bed, refused: [] };
  await bed.connect();
  await bed.createTask(1, TITLE);
  await writeCommentThread(bed.core.commands, {
    threadId: THREAD,
    taskId: TASK,
    path: PLAN,
    commentIds: [COMMENT],
  });
  await writeNotes(world, NOTES_TEXTS[0] ?? "");
  bed.tick();
  await bed.settle();
  bed.outOfReach.add(bed.orgId);
  for (const { write } of edits) await write(world, BEFORE);
  await bed.settle();
  bed.tick(1000);
  if (elsewhere) bed.renameOnAnotherDevice(1, ELSEWHERE);
  bed.tick(1000);
  bed.outOfReach.clear();
  if (refusal) refuseTheNextPush(world);
  return world;
}

function refuseTheNextPush({ bed, refused }: DeliveryWorld): void {
  bed.pushThrough((batch, deliver) => {
    bed.pushThrough(null);
    refused.push(JSON.stringify(batch.mutations));
    return REFUSED(batch, deliver);
  });
}

function linesRefused(
  { refused }: DeliveryWorld,
  edits: readonly Edit[],
): Lines {
  return edits.flatMap(({ proof, sent }) =>
    proof !== null &&
    sent !== null &&
    refused.some((mutations) => mutations.includes(sent(DURING)))
      ? [proof(DURING)]
      : [],
  );
}

function control(ports: PortCalls, { bed }: DeliveryWorld): void {
  ports.watchModule(bed.core.module);
  ports.watch({
    port: SERVER_LINK,
    adapter: bed.server,
    methods: ["pushMutations", "pullChanges"],
  });
}

async function answersAgain({ bed }: DeliveryWorld): Promise<void> {
  await bed.server.check(bed.orgId);
  if ((await bed.server.connection(bed.orgId)) === null) await bed.connect();
  await bed.settle();
}

async function startAgain(
  { bed }: DeliveryWorld,
  { stopped, startAgain: resume }: PlayedScenario,
): Promise<void> {
  if (stopped) {
    await resume();
    vi.spyOn(bed.core.module, "close").mockResolvedValue();
  }
  await bed.restart();
}

async function observe(
  world: DeliveryWorld,
  { edits, played }: { edits: readonly Edit[]; played: PlayedScenario },
): Promise<DeliverySeen> {
  if (played.stopped) await startAgain(world, played);
  if (played.mode === "faults") await world.bed.core.shareable.scan(TASK);
  await answersAgain(world);
  const atOnce = await sidesOf(world);
  if (!played.stopped) {
    await startAgain(world, played);
    await answersAgain(world);
  }
  return {
    written: edits
      .filter(({ name }) => played.outcomes[name] === ENDED)
      .flatMap(({ proof }) => (proof === null ? [] : [proof(DURING)])),
    refused: linesRefused(world, edits),
    atOnce,
    afterAStart: await sidesOf(world),
  };
}

const ACKNOWLEDGES_ANY_REVISION: Omit<Sabotage<DeliveryWorld>, "laws"> = {
  name: "an acknowledgement that ignores the revision sent",
  mode: "orders",
  apply: ({ bed }) => {
    const outboxes = bed.core.module.get(SyncOutboxesService);
    for (const outbox of SYNC_UPLOAD_PHASES.map((phase) =>
      outboxes.of(phase),
    )) {
      vi.spyOn(outbox, "acknowledge").mockImplementation((orgId, sent) =>
        outbox.drop(
          orgId,
          sent.map(({ id }) => id),
        ),
      );
    }
  },
};

export function deliveryScenario(
  edits: readonly Edit[],
  {
    elsewhere = false,
    refusal = false,
    acknowledgesAnyRevision = false,
  }: {
    elsewhere?: boolean;
    refusal?: boolean;
    acknowledgesAnyRevision?: boolean;
  } = {},
): ServiceScenario<DeliveryWorld, DeliverySeen> {
  const names = edits.map(({ name }) => name);
  const laws = refusal ? REFUSAL_LAWS : DELIVERY_LAWS;
  return {
    name: `sending what waits${elsewhere ? " and pulling another device's rename" : ""}${refusal ? " to a server that refuses the first push" : ""} while ${names.join(" and ")}`,
    owns: [
      "packages/core/src/modules/sync/services/sync-engine/sync-engine.service.ts",
      "packages/core/src/modules/sync/services/sync-push/sync-push.service.ts",
      "packages/core/src/modules/sync/services/sync-pull/sync-pull.service.ts",
    ],
    laws,
    limits:
      "One device and one member of one organisation, already past its first upload, with one edit of each kind waiting. SQLite in one process; the server is the fake ledger, and the calls that push to it and pull from it are controlled at `ServerService`. The activity is written through its repository, not worked out from sessions, and the host works it out again at its start, so only its agreement with the server is judged. After a fault the documents are scanned once more, as at the next change of a file, and a member the server signed out signs in again. The server refuses at most the first push, whole, and then only for the edits the scenario names.",
    modes: ["orders", "faults"],
    open: () => open(edits, { elsewhere, refusal }),
    control,
    operations: {
      sync: ({ bed }) => bed.engine.wake(bed.orgId),
      ...Object.fromEntries(
        edits.map(({ name, write }) => [
          name,
          (world: DeliveryWorld) => write(world, DURING),
        ]),
      ),
    },
    failures: portFailures,
    stops: true,
    observe: (world, played) => observe(world, { edits, played }),
    close: ({ bed }) => bed.close(),
    sabotages: acknowledgesAnyRevision
      ? [{ ...ACKNOWLEDGES_ANY_REVISION, laws: laws.map(({ id }) => id) }]
      : [],
  };
}
