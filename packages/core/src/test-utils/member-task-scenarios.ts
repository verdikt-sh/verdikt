import type { SyncMutation } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { SessionService } from "@repo/core/modules/session/session.service";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import {
  PICKED_UP_TASK_REPOSITORY,
  type PickedUpTaskRepositoryPort,
} from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository.port";
import { TaskService } from "@repo/core/modules/task/task.service";
import { PickUpMemberTaskCommand } from "@repo/core/modules/team/commands/pick-up-member-task/pick-up-member-task.command";
import { PutDownMemberTaskCommand } from "@repo/core/modules/team/commands/put-down-member-task/put-down-member-task.command";
import { PickedUpStateService } from "@repo/core/modules/team/services/picked-up-state/picked-up-state.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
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
import { theirDocument, theirTaskId } from "@repo/core/test-utils/team-testing";
import { vi } from "vitest";

export interface MemberTaskWorld {
  bed: SyncDeliveryBed;
}

interface PickedUp {
  orgId: string;
  putDown: boolean;
  state: string;
  memberTaskState: string;
}

export interface MemberTaskSeen {
  left: boolean;
  archived: boolean;
  putDown: boolean;
  row: PickedUp | null;
  mirrored: boolean;
  sessionsOn: number;
  worktreeMissing: boolean;
  worktrees: number;
  again: string;
}

export type Start = "shared" | "picked up" | "put down";

export interface MemberTaskOperation {
  name: string;
  run: (world: MemberTaskWorld) => Promise<unknown>;
}

const TASK = theirTaskId(1);
const ROOT = "/code/platform";
const FOLDER = "ship-the-sync";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const LATER_SESSION = "0190a3c2-7b1e-7c00-9000-000000000002";
const TITLE = "Ship the sync";
const DONE = "picked up, with its worktree";

const OF_THE_LEAVE =
  'ADR-0183, Disconnect step 3: "A task of another member I picked up is turned off and forgotten, while its worktree stays on disk. The tasks, documents, comments and document copies of the other members leave the device"';

export const MEMBER_TASK_LAWS: readonly ServiceLaw<MemberTaskSeen>[] = [
  {
    id: "a-leave-forgets-the-member-task",
    statement:
      "once the organisation is left, the device holds neither its member task nor the pick up of it",
    authority: OF_THE_LEAVE,
    offence: ({ left, row, mirrored }) =>
      left && (row !== null || mirrored) ? { row, mirrored } : null,
  },
  {
    id: "an-ended-task-runs-no-session",
    statement:
      "no session is on once the task is put down, its member archived it, or its organisation was left",
    authority:
      'ADR-0145 "every session of the picked-up task turns off, the task reads `off` and no session of it can start"; ADR-0144 "turns off every session of the task"; ADR-0183 "turned off and forgotten"',
    offence: ({ left, archived, row, sessionsOn }) => {
      const ended = left || archived || row === null || row.putDown;
      return ended && (sessionsOn > 0 || row?.state === "on")
        ? { left, archived, row, sessionsOn }
        : null;
    },
  },
  {
    id: "a-picked-up-task-follows-its-member-task",
    statement:
      "a task still picked up says archived once a pull brought its member's archive",
    authority:
      'ADR-0145 "gives each picked-up task the state of its member task", "`archived` when the member task is archived"',
    offence: ({ left, archived, row }) =>
      !left && archived && row?.putDown === false
        ? row.memberTaskState === "archived"
          ? null
          : row
        : null,
  },
  {
    id: "a-put-down-task-stays-put-down",
    statement:
      "a task the user was told is put down is off the list until it is picked up again",
    authority:
      'ADR-0144 "marks its row put down [...] the task leaves the task list"',
    offence: ({ left, putDown: wasPutDown, row }) =>
      !left && wasPutDown && row?.putDown === false ? row : null,
  },
  {
    id: "it-can-be-picked-up-again-in-its-worktree",
    statement:
      "once nothing fails any more, a member task still shared, whose worktree was made, is put down and picked up again, in one worktree",
    authority:
      'ADR-0144 "gives back the same task with its worktree and sessions, never a second worktree"; task GLOSSARY "One forgotten with the organisation this device left is picked up again in the worktree it kept, never a second one"',
    offence: ({ worktreeMissing, again, worktrees }) =>
      worktreeMissing || (again === DONE && worktrees === 1)
        ? null
        : { again, worktrees },
  },
];

function memberTask(
  change: Readonly<Record<string, unknown>> = {},
): Pick<SyncMutation, "name" | "args"> {
  return {
    name: "task.save",
    args: {
      id: TASK,
      visibility: "organization",
      createdAt: "2026-11-01T09:00:00.000Z",
      updatedAt: "2026-11-01T09:00:00.000Z",
      deletedAt: null,
      title: TITLE,
      state: "on",
      repoName: "platform",
      repoRemote: null,
      branch: null,
      archivedAt: null,
      ...change,
    },
  };
}

function share(bed: SyncDeliveryBed): void {
  const { owner, ...document } = theirDocument(1, {
    visibility: "organization",
    path: `.verdikt/tasks/${FOLDER}/plan.md`,
  });
  bed.writeAsAColleague([
    memberTask(),
    {
      name: "document.save",
      args: { ...document, id: String(document.id), writer: owner },
    },
  ]);
}

function pickUp({ bed }: MemberTaskWorld): Promise<unknown> {
  return bed.core.commands.execute(
    new PickUpMemberTaskCommand({ taskId: TASK, repoId: null }),
  );
}

function putDown({ bed }: MemberTaskWorld): Promise<unknown> {
  return bed.core.commands.execute(
    new PutDownMemberTaskCommand({ taskId: TASK }),
  );
}

function leave({ bed }: MemberTaskWorld): Promise<unknown> {
  return bed.core.commands.execute(
    new DisconnectCommand({ orgId: bed.orgId, leavesBehind: false }),
  );
}

function startSession({ bed }: MemberTaskWorld, id: string): Promise<unknown> {
  return bed.core.module.get(SessionService).create({
    id,
    taskId: TASK,
    prompt: "Read their plan",
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
  });
}

async function pullTheArchive({ bed }: MemberTaskWorld): Promise<void> {
  const at = bed.core.clock.now().toISOString();
  bed.writeAsAColleague([memberTask({ updatedAt: at, archivedAt: at })]);
  await bed.engine.wake(bed.orgId);
}

export const MEMBER_TASK_OPERATIONS = {
  pickUp: { name: "it is picked up", run: pickUp },
  putDown: { name: "it is put down", run: putDown },
  archive: { name: "its member archives it", run: pullTheArchive },
  leave: { name: "its organisation is left", run: leave },
  session: {
    name: "a session of it starts",
    run: (world) => startSession(world, LATER_SESSION),
  },
} satisfies Readonly<Record<string, MemberTaskOperation>>;

async function open(start: Start): Promise<MemberTaskWorld> {
  const bed = await bootSyncDelivery({ restarts: true, keepsDisk: true });
  const world = { bed };
  await bed.connect();
  share(bed);
  bed.tick(1000);
  await bed.settle();
  if (start !== "shared") {
    await pickUp(world);
    await startSession(world, SESSION);
  }
  if (start === "put down") await putDown(world);
  bed.tick(1000);
  await bed.settle();
  return world;
}

function control(ports: PortCalls, { bed }: MemberTaskWorld): void {
  ports.watchModule(bed.core.module);
  ports.watch({
    port: SERVER_LINK,
    adapter: bed.server,
    methods: ["pushMutations", "pullChanges"],
  });
}

async function startAgain(
  { bed }: MemberTaskWorld,
  { stopped, startAgain: resume }: PlayedScenario,
): Promise<void> {
  if (stopped) {
    await resume();
    vi.spyOn(bed.core.module, "close").mockResolvedValue();
  }
  await bed.restart();
}

async function isConnected({ bed }: MemberTaskWorld): Promise<boolean> {
  const connections = await bed.server.connections();
  return connections.some(({ orgId }) => orgId === bed.orgId);
}

async function rowOf({ bed }: MemberTaskWorld): Promise<PickedUp | null> {
  const row = await bed.core.module
    .get<symbol, PickedUpTaskRepositoryPort>(PICKED_UP_TASK_REPOSITORY)
    .getById(TASK);
  return row === null
    ? null
    : {
        orgId: row.orgId,
        putDown: row.isPutDown(),
        state: row.state,
        memberTaskState: row.memberTaskState,
      };
}

async function sessionsOnOf({ bed }: MemberTaskWorld): Promise<number> {
  const sessions = await bed.core.module.get(SessionService).forTasks([TASK]);
  return (sessions.get(TASK) ?? []).filter(({ state }) => state === "on")
    .length;
}

function worktreesOf({ bed }: MemberTaskWorld): number {
  return bed.core.git.worktreesOf(ROOT).length;
}

async function pickUpAgain(
  world: MemberTaskWorld,
  before: PickedUp | null,
): Promise<string> {
  const { bed } = world;
  try {
    if (!(await isConnected(world))) await bed.connect();
    bed.tick(1000);
    const at = bed.core.clock.now().toISOString();
    bed.writeAsAColleague([memberTask({ updatedAt: at })]);
    await bed.settle();
    if (before?.putDown === false) {
      const now = await rowOf(world);
      if (now?.putDown === false) await putDown(world);
    }
    await pickUp(world);
    await bed.core.settled();
    const row = await rowOf(world);
    return row?.state === "on" ? DONE : `not picked up: ${String(row?.state)}`;
  } catch (error) {
    return String(error);
  }
}

async function observe(
  world: MemberTaskWorld,
  {
    operations,
    played,
  }: { operations: readonly MemberTaskOperation[]; played: PlayedScenario },
): Promise<MemberTaskSeen> {
  const { bed } = world;
  const asked = new Set(operations.map(({ name }) => name));
  const { archive, leave: leaving, putDown: down } = MEMBER_TASK_OPERATIONS;
  if (played.mode === "faults") {
    await startAgain(world, played);
    await bed.server.check(bed.orgId);
    const isLeaving = asked.has(leaving.name);
    if ((await isConnected(world)) === isLeaving) {
      await (isLeaving ? leave(world) : bed.connect());
    }
  }
  await bed.settle();
  const row = await rowOf(world);
  const archivedAt = bed
    .rowsOnServer("task")
    .find(({ id }) => id === TASK)?.archivedAt;
  const placed = await bed.core.module
    .get(TeamService)
    .placed(bed.orgId, [TASK]);
  const left = asked.has(leaving.name);
  const seen = {
    left,
    archived: asked.has(archive.name) && !left && (archivedAt ?? null) !== null,
    putDown:
      played.outcomes[down.name] === ENDED &&
      !asked.has(MEMBER_TASK_OPERATIONS.pickUp.name),
    row,
    mirrored: placed.mirrored.size > 0,
    sessionsOn: await sessionsOnOf(world),
  };
  const worktrees = bed.core.module.get(WorktreeService);
  const worktreeMissing =
    (row !== null || (await worktrees.failureOf(TASK)) !== null) &&
    (await worktrees.placeOf(TASK)) === null;
  const again = await pickUpAgain(world, row);
  return { ...seen, worktreeMissing, again, worktrees: worktreesOf(world) };
}

export const FOLLOWS_NOTHING: Sabotage<MemberTaskWorld> = {
  name: "a picked-up task that never follows its member task",
  mode: "orders",
  laws: [
    "a-picked-up-task-follows-its-member-task",
    "an-ended-task-runs-no-session",
  ],
  apply: ({ bed }) => {
    const states = bed.core.module.get(PickedUpStateService);
    vi.spyOn(states, "follow").mockResolvedValue();
  },
};

export const FORGETS_NOTHING: Sabotage<MemberTaskWorld> = {
  name: "a leave that forgets no picked-up task",
  mode: "orders",
  laws: ["a-leave-forgets-the-member-task", "an-ended-task-runs-no-session"],
  apply: ({ bed }) => {
    const tasks = bed.core.module.get(TaskService);
    Reflect.set(Reflect.get(tasks, "list"), "forgetPickedUp", () =>
      Promise.resolve(),
    );
  },
};

export function memberTaskScenario(
  start: Start,
  {
    operations,
    sabotages = [],
  }: {
    operations: readonly MemberTaskOperation[];
    sabotages?: readonly Sabotage<MemberTaskWorld>[];
  },
): ServiceScenario<MemberTaskWorld, MemberTaskSeen> {
  const names = operations.map(({ name }) => name);
  return {
    name: `a member task ${start} while ${names.join(" and ")}`,
    owns: [
      "packages/core/src/modules/task/services/task-pick-up/task-pick-up.service.ts",
      "packages/core/src/modules/team/services/picked-up-state/picked-up-state.service.ts",
      "packages/core/src/modules/team/commands/pick-up-member-task/pick-up-member-task.command-handler.ts",
    ],
    laws: MEMBER_TASK_LAWS,
    limits:
      "One device, one member task of one colleague, with one document whose content the server does not give. SQLite in one process; git, the disk and the server are the fakes. A pick up whose worktree was never made is judged by every law but the last: the glossaries do not say how it is picked up again. No `launch` nor `teardown` runs, and a session is its row, with no terminal.",
    modes: ["orders", "faults"],
    open: () => open(start),
    control,
    operations: Object.fromEntries(
      operations.map(({ name, run }) => [name, run]),
    ),
    failures: portFailures,
    stops: true,
    observe: (world, played) => observe(world, { operations, played }),
    close: ({ bed }) => bed.close(),
    sabotages,
  };
}
