import { isDeepStrictEqual } from "node:util";

import { UNAUTHORIZED } from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import {
  SERVER_API_PORT,
  type ServerApiPort,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerConnectionsService } from "@repo/core/modules/server/services/server-connections/server-connections.service";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import type { PortCalls } from "@repo/core/test-utils/port-calls";
import { portFailures } from "@repo/core/test-utils/port-failures";
import type { DecreedAnswer } from "@repo/core/test-utils/port-faults";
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

export interface ServerSessionWorld {
  bed: SyncDeliveryBed;
}

interface Signed {
  state: string;
  titles: readonly string[];
}

export interface ServerSessionSeen {
  signedOut: boolean;
  mayBeSignedOut: boolean;
  endedByTheServer: boolean;
  atOnce: Signed;
  afterAStart: Signed;
  onServer: readonly string[];
}

export interface ServerSessionOperation {
  name: string;
  run: (world: ServerSessionWorld) => Promise<unknown>;
}

export type ServerSessionStart = "signed in" | "kept in a locked keychain";

const TITLE = "Fix the login";
const RENAMED = "Fix the login on Safari";
const NEW_ROLE = "admin";

function bothOf({ atOnce, afterAStart }: ServerSessionSeen): readonly Signed[] {
  return [atOnce, afterAStart];
}

export const SERVER_SESSION_LAWS: readonly ServiceLaw<ServerSessionSeen>[] = [
  {
    id: "a-sign-out-lasts",
    statement:
      "once the user was told an organisation is left, no session of it is back, at once or at the next start",
    authority:
      'ADR-0183 "It forgets the session, so `ServerService.connections()` stops listing the organisation at once"; ADR-0172 "Only a disconnect [...] goes back to solo and detaches"',
    offence: (seen) =>
      seen.signedOut && bothOf(seen).some(({ state }) => state !== "signed-out")
        ? bothOf(seen)
        : null,
  },
  {
    id: "an-unreadable-session-is-not-a-sign-out",
    statement:
      "a session neither the user nor the server ended is read again once the keychain answers, its organisation still attached",
    authority:
      'ADR-0172 "A secret the keychain cannot read is a temporary failure, not an absent secret", "Only a disconnect, from the user or because the server ended the session, goes back to solo and detaches"; ADR-0034 "forgets the session when the server no longer authorizes it"',
    offence: (seen) => {
      const { mayBeSignedOut, endedByTheServer } = seen;
      const isAllowed = ({ state }: Signed): boolean =>
        state === "signed-in" || (endedByTheServer && state === "signed-out");
      return mayBeSignedOut || bothOf(seen).every(isAllowed)
        ? null
        : bothOf(seen);
    },
  },
  {
    id: "the-waiting-write-survives",
    statement:
      "a write made before the keychain was read is on the device, and on the server when the session goes on",
    authority:
      'ADR-0172 "leaves the Outboxes and their waiting writes as they are"; ADR-0183 "My tasks, comments and documents of it go back to Personal"',
    offence: (seen) => {
      const { onServer, mayBeSignedOut, endedByTheServer } = seen;
      const goesOn = !mayBeSignedOut && !endedByTheServer;
      const isOnDevice = bothOf(seen).every(({ titles }) =>
        titles.includes(RENAMED),
      );
      return isOnDevice && (!goesOn || onServer.includes(RENAMED))
        ? null
        : { onDevice: bothOf(seen), onServer };
    },
  },
];

export const SERVER_SESSION_OPERATIONS = {
  check: {
    name: "the server is checked",
    run: ({ bed }) => bed.server.check(bed.orgId),
  },
  signOut: {
    name: "its organisation is left",
    run: ({ bed }) =>
      bed.core.commands.execute(
        new DisconnectCommand({ orgId: bed.orgId, leavesBehind: false }),
      ),
  },
  unlock: {
    name: "the keychain opens",
    run: async ({ bed }) => {
      bed.lockKeychain(false);
      await bed.engine.wake(null);
    },
  },
  signIn: {
    name: "the member signs in again",
    run: ({ bed }) => bed.connect(),
  },
} satisfies Readonly<Record<string, ServerSessionOperation>>;

function giveANewRole({ core }: SyncDeliveryBed): void {
  const api = core.module.get<symbol, ServerApiPort>(SERVER_API_PORT, {
    strict: false,
  });
  const me = api.me.bind(api);
  vi.spyOn(api, "me").mockImplementation(async (session) => {
    const answer = await me(session);
    return answer.ok
      ? { ok: true, value: { ...answer.value, role: NEW_ROLE } }
      : answer;
  });
}

async function open(start: ServerSessionStart): Promise<ServerSessionWorld> {
  const bed = await bootSyncDelivery({ restarts: true, keepsDisk: true });
  await bed.connect();
  await bed.createTask(1, TITLE);
  bed.tick();
  await bed.settle();
  bed.outOfReach.add(bed.orgId);
  await bed.rename(1, RENAMED);
  await bed.settle();
  if (start === "kept in a locked keychain") {
    bed.lockKeychain(true);
    await bed.restart();
    await bed.settle();
  }
  bed.outOfReach.clear();
  bed.tick(1000);
  giveANewRole(bed);
  return { bed };
}

function control(ports: PortCalls, { bed }: ServerSessionWorld): void {
  ports.watchModule(bed.core.module);
}

async function signedOf({ bed }: ServerSessionWorld): Promise<Signed> {
  const state = await bed.server.sessionState();
  const { tasks } = await bed.core.queries.execute(new ListTasksQuery());
  return {
    state,
    titles: tasks.map(({ title }) => title),
  };
}

async function answersAgain({ bed }: ServerSessionWorld): Promise<void> {
  bed.lockKeychain(false);
  await bed.settle();
  await bed.server.check(bed.orgId);
  await bed.settle();
}

async function startAgain(
  { bed }: ServerSessionWorld,
  { stopped, startAgain: resume }: PlayedScenario,
): Promise<void> {
  if (stopped) {
    await resume();
    vi.spyOn(bed.core.module, "close").mockResolvedValue();
  }
  await bed.restart();
}

function endsTheSession({ call, value }: DecreedAnswer): boolean {
  return (
    call.startsWith("SERVER_API.") &&
    call !== "SERVER_API.signOut" &&
    isDeepStrictEqual(value, UNAUTHORIZED)
  );
}

async function observe(
  world: ServerSessionWorld,
  played: PlayedScenario,
): Promise<ServerSessionSeen> {
  const { signOut, signIn } = SERVER_SESSION_OPERATIONS;
  if (played.stopped) await startAgain(world, played);
  await answersAgain(world);
  const atOnce = await signedOf(world);
  if (!played.stopped) await startAgain(world, played);
  await answersAgain(world);
  return {
    signedOut:
      played.outcomes[signOut.name] === ENDED &&
      played.outcomes[signIn.name] === undefined,
    mayBeSignedOut: played.outcomes[signOut.name] !== undefined,
    endedByTheServer: played.answers.some(endsTheSession),
    atOnce,
    afterAStart: await signedOf(world),
    onServer: world.bed.titlesOn(world.bed.orgId),
  };
}

export const KEEPS_WHATEVER_ENDED: Sabotage<ServerSessionWorld> = {
  name: "a refreshed session kept after the sign-out",
  mode: "orders",
  laws: ["a-sign-out-lasts"],
  apply: ({ bed }) => {
    vi.spyOn(
      bed.core.module.get(ServerConnectionsService),
      "isCurrent",
    ).mockReturnValue(true);
  },
};

export function serverSessionScenario(
  start: ServerSessionStart,
  {
    operations,
    sabotages = [],
  }: {
    operations: readonly ServerSessionOperation[];
    sabotages?: readonly Sabotage<ServerSessionWorld>[];
  },
): ServiceScenario<ServerSessionWorld, ServerSessionSeen> {
  return {
    name: `a session ${start} while ${operations.map(({ name }) => name).join(" and ")}`,
    owns: [
      "packages/core/src/modules/server/services/server-calls/server-calls.service.ts",
      "packages/core/src/modules/server/services/server-connections/server-connections.service.ts",
      "packages/core/src/modules/server/services/session-secret/session-secret.service.ts",
      "packages/core/src/modules/sync/services/sync-leave/sync-leave.service.ts",
    ],
    laws: SERVER_SESSION_LAWS,
    limits:
      "One organisation, one member and one renamed task waiting, on SQLite in one process. The server is the fake, which gives the member a new role at each check, so that a check writes the keychain; the keychain is in memory and opens for good. A sign-out that failed is not judged for what it left.",
    modes: ["orders", "faults"],
    open: () => open(start),
    control,
    operations: Object.fromEntries(
      operations.map(({ name, run }) => [name, run]),
    ),
    failures: portFailures,
    stops: true,
    observe,
    close: ({ bed }) => bed.close(),
    sabotages,
  };
}
